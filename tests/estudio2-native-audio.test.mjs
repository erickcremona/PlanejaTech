// DRAFT RED: renderer transport tests exercise real EC03 code once implemented,
// simulating ONLY the Android picker boundary (not claiming native device proof).
// Native installed QA remains in already approved android/qa-e2e.mjs,
// qa-media-checkpoint.sh and desktop/installed-e2e.mjs; no qa-picker edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';

const e='/api/studio2',assets=e+'/assets',sha=b=>createHash('sha256').update(b).digest('hex'),chunk=256*1024;
const id=()=>randomUUID();
function wav(seconds=180){
 const frames=seconds*48000,b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);
 for(let i=0;i<frames;i++)b.writeInt16LE(i%32<16?3000:-3000,44+i*2);return b;
}
async function context(t){
 const f=await setup(t);await f.profile();const p=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Áudio QA fictício',age:'infantil-3',kind:'video',theme:'Experiência fictícia',objectives:'Escuta',characters:[],scenes:[],slides:[],tracks:[],materials:[]}});
 return {f,p,post:(path,payload)=>good(f.r,path,payload)};
}
// Proposed names mirror EC02 media.mjs protocol:
// pickNativeWav(signal) -> File, bridge chooseStudioWav,readStudioWav,closeStudioWav,
// event planeja-android-studio-wav with id/state/bytes or offset/data.
// Only the provider is synthetic; original bytes and renderer parsing are real.
function installPicker(t,bytes,{fault=null}={}){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),window=new EventTarget(),calls=[],closed=[],send=(detail)=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent('planeja-android-studio-wav',{detail})));
 window.PlanejaAndroid={
  chooseStudioWav(job){calls.push(['choose',job]);if(fault==='cancel')send({id:job,state:'cancelled'});else send({id:job,state:'ready',bytes:fault==='oversized'?20*1024*1024+1:bytes.length});},
  readStudioWav(job,offset){calls.push(['read',job,offset]);const part=bytes.subarray(offset,offset+chunk);
   if(fault==='unexpected-offset')send({id:job,state:'chunk',offset:offset+1,data:part.toString('base64')});
   else if(fault==='oversized-chunk')send({id:job,state:'chunk',offset,data:Buffer.alloc(chunk+1).toString('base64')});
   else if(fault==='noncanonical-base64')send({id:job,state:'chunk',offset,data:'YR=='});
   else send({id:job,state:'chunk',offset,data:part.toString('base64')});
  },
  closeStudioWav(job){closed.push(job)}
 };
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window;});
 return {calls,closed};
}
test('seletor nativo transporta WAV 180s em blocos ordenados <=256KiB e conserva hash',async t=>{
 const {pickNativeWav}=await import('../frontend/src/studio2/audio-media.mjs'),bytes=wav(),bridge=installPicker(t,bytes);
 const file=await pickNativeWav();assert.equal(file.type,'audio/wav');assert.equal(file.size,bytes.length);assert.equal(sha(Buffer.from(await file.arrayBuffer())),sha(bytes));
 const read=bridge.calls.filter(x=>x[0]==='read');assert.ok(read.length>1);
 const job=bridge.calls[0][1];assert.ok(/^[0-9a-f-]{36}$/i.test(job));assert.deepEqual(read.map(x=>x[2]),Array.from({length:Math.ceil(bytes.length/chunk)},(_,i)=>i*chunk));assert.ok(read.every(x=>x[1]===job));assert.deepEqual(bridge.closed,[job]);
});
for(const fault of ['cancel','oversized','unexpected-offset','oversized-chunk','noncanonical-base64']){
 test('seletor nativo rejeita '+fault+' sem File falso ou handle pendente',async t=>{
  const {pickNativeWav}=await import('../frontend/src/studio2/audio-media.mjs'),bridge=installPicker(t,wav(1),{fault});
  await assert.rejects(pickNativeWav());assert.equal(bridge.closed.length,1);
  if(fault==='cancel'||fault==='oversized')assert.equal(bridge.calls.filter(x=>x[0]==='read').length,0);
 });
}
test('abortar antes de seleção não abre câmera/arquivo nem cria resultado',async t=>{
 const {pickNativeWav}=await import('../frontend/src/studio2/audio-media.mjs'),bridge=installPicker(t,wav(1)),controller=new AbortController();controller.abort();
 await assert.rejects(pickNativeWav(controller.signal));assert.deepEqual(bridge.calls,[]);
});
test('upload WAV selecionado recebe autorização, usa partes bounded e backend mantém/hash original',async t=>{
 const {uploadOriginalWav}=await import('../frontend/src/studio2/audio-media.mjs'),{p,post}=await context(t),bytes=wav(),calls=[];
 const payload={projectId:p.id,file:new File([bytes],'calibracao.wav',{type:'audio/wav'}),authorization:'own',provenance:'Sinal próprio QA',operationId:id()};
 const d=await uploadOriginalWav({...payload,post:async(path,b)=>{calls.push({path,b});return post(path,b);}});
 assert.equal(d.status,'ready');assert.equal(d.sha256,sha(bytes));assert.equal(d.bytes,bytes.length);assert.equal(d.durationMs,180000);
 assert.ok(calls.every(x=>x.path===assets));const parts=calls.filter(x=>x.b.action==='append');assert.ok(parts.length>1);let offset=0;
 for(const {b} of parts){assert.equal(b.offset,offset);const n=Buffer.from(b.data,'base64').length;assert.ok(n>0&&n<=chunk);offset+=n;}assert.equal(offset,bytes.length);
 // Neither a base64 giant nor bytes passed as a file path.
 assert.ok(calls.every(x=>JSON.stringify(x.b).length<=4*Math.ceil(chunk/3)+4096));
 const list=await post(assets,{action:'list',projectId:p.id});assert.equal(list.length,1);assert.equal(list[0].id,d.id);
});
test('upload cancelado e autorização ausente não produzem trilha ou arquivo ready',async t=>{
 const {uploadOriginalWav}=await import('../frontend/src/studio2/audio-media.mjs'),{p,post}=await context(t),bytes=wav(1),before=await post(e,{action:'get',projectId:p.id}),calls=[];
 const file=new File([bytes],'sinal.wav',{type:'audio/wav'});
 const base={file,projectId:p.id,provenance:'Fixture',operationId:id()};
 const trace=async(path,b)=>{calls.push(b.action);return post(path,b)};
 await assert.rejects(uploadOriginalWav({...base,authorization:'unknown',post:trace}));assert.deepEqual(calls,[]);
 const abort=new AbortController();
 await assert.rejects(uploadOriginalWav({...base,authorization:'own',signal:abort.signal,post:async(path,b)=>{const r=await trace(path,b);if(b.action==='begin')abort.abort();return r;}}));
 assert.ok(calls.includes('abort'));assert.deepEqual(await post(assets,{action:'list',projectId:p.id}),[]);assert.deepEqual(await post(e,{action:'get',projectId:p.id}),before);
});

// Proposed pure policy predicate used by Electron actual request handler.
// Native interaction test separately asserts real dialog and media track.
// Request permission handler must require user-approved token (dialog), not a
// renderer boolean; this pure function receives the trusted native decision.
test('Electron restringe captura a áudio do main frame, origem local exata e confirmação nativa',async()=>{
 const {allowedAudioCapture}=await import('../desktop/policy.mjs');
 const request={origin:'http://127.0.0.1:47811',requestingOrigin:'http://127.0.0.1:47811',isMainFrame:true,isMainWebContents:true,permission:'media',mediaTypes:['audio'],consentGranted:true};
 assert.equal(allowedAudioCapture(request),true);
 for(const override of [{consentGranted:false},{isMainFrame:false},{isMainWebContents:false},{requestingOrigin:'https://example.invalid'},{requestingOrigin:'http://127.0.0.1:47812'},{mediaTypes:['audio','video']},{mediaTypes:['video']},{mediaTypes:[]},{permission:'geolocation'},{requestingOrigin:'null'}])assert.equal(allowedAudioCapture({...request,...override}),false);
});
