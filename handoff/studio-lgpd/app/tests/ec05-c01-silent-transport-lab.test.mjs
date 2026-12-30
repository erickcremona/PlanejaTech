// New isolated C01 actual silent transport lab. Historical bridge oracles remain untouched.
// PROPOSTA RED EC05: reais bytes exportados pela API, bridge sintética somente
// para ACK/seletor. Nunca conta como arquivo nativo salvo/leitor reproduzido.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
import {deflateSync,crc32} from 'node:zlib';
import {bindC01TransportLab} from '../frontend/src/studio2/c01-transport-lab.mjs';
import {presentationBlob} from '../frontend/src/studio2/presentation-media.mjs';
import {writeFile} from 'node:fs/promises';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';
const e='/api/studio2',a=e+'/assets',id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),chunk=256*1024;
const mime='application/vnd.openxmlformats-officedocument.presentationml.presentation';
// Deterministic, original 512x512 RGB PNG; nonmusical transfer fixture.
function noiseImage(){
 const w=512,h=512,raw=Buffer.alloc(h*(1+w*3));let n=0x12345678;
 for(let y=0;y<h;y++)for(let x=1;x<=w*3;x++){n^=n<<13;n^=n>>>17;n^=n<<5;raw[y*(1+w*3)+x]=n&255;}
 const box=(name,data)=>{const tag=Buffer.from(name),b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);tag.copy(b,4);data.copy(b,8);b.writeUInt32BE(crc32(Buffer.concat([tag,data])),8+data.length);return b;};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),box('IHDR',ihdr),box('IDAT',deflateSync(raw)),box('IEND',Buffer.alloc(0))]);
}
async function context(t,choice={}){
 const f=await setup(t);await f.profile();const p=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Slides nativos QA',age:'infantil-3',kind:'slides',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const b=noiseImage();let x=await good(f.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'image',mime:'image/png',bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Imagem RGB pseudorrandômica própria de QA'});
 for(let offset=0;offset<b.length;offset+=chunk)x=await good(f.r,a,{action:'append',assetId:x.id,offset,data:b.subarray(offset,offset+chunk).toString('base64')});x=await good(f.r,a,{action:'complete',assetId:x.id});
 const slides=[0,1].map(i=>({id:id(),title:'Slide fictício '+(i+1),text:'Texto de teste',duration:6,transition:'none',imageAssetId:x.id,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}));
 const saved=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides,tracks:[]}});
 const approved=await good(f.r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:saved.revision});
 const status=await good(f.r,e,{action:'presentationIntentStatus'}),q={intentId:id(),expectedGeneration:status.generation,projectId:p.id,expectedRevision:approved.revision,format:'pptx',readerProfile:'libreoffice-compatible',...choice};
 await good(f.r,e,{action:'reservePresentationIntent',...q});const out=(await good(f.r,e,{action:'prepareReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration})).manifest;
 assert.equal(out.status,'ready');assert.ok(out.bytes>chunk*2,'actual PPTX spans at least three chunks');
 const transport=await bindC01TransportLab((path,body)=>good(f.r,path,body),q,{fileName:'slides-qa.pptx'}),manifest=transport.manifest;
 assert.deepEqual({id:manifest.id,bytes:manifest.bytes,sha256:manifest.sha256},{id:out.id,bytes:out.bytes,sha256:out.sha256});
 const parts=[];const readPart=async(offset,length)=>{const res=await transport.readPart(offset,length);assert.equal(res.offset,offset);assert.equal(res.sha256,out.sha256);const data=Buffer.from(res.data,'base64');assert.equal(data.length,length);parts.push({offset,data});return res;};
 const original=[];for(let offset=0;offset<b.length;offset+=chunk){const length=Math.min(chunk,b.length-offset),v=await good(f.r,a,{action:'read',assetId:x.id,offset,length});assert.equal(v.offset,offset);assert.equal(v.sha256,sha(b));original.push(Buffer.from(v.data,'base64'));}assert.deepEqual(Buffer.concat(original),b);
 return {f,p:approved,manifest,readPart,parts,q,originalHash:sha(b),before:state(f),assetId:x.id};
}
function state(f){const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'),{readOnly:true});try{return Object.fromEntries(['studio_projects','studio_revisions','studio_assets','studio_asset_chunks','operations','studio_presentation_intents','studio_presentation_slot','studio_presentation_exports'].map(n=>[n,db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]))}finally{db.close()}}
function installBridge(t,{fault='cancel-picker',signalController=null}={}){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),window=new EventTarget(),calls=[],closed=[],h=createHash('sha256');let offset=0,manifest;
 const send=detail=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent('planeja-android-studio-presentation',{detail})));
 window.PlanejaAndroid={
  beginStudioPresentation(job,m){calls.push({type:'begin',job,m});manifest=m;send({id:job,state:'ready'});},
  appendStudioPresentation(job,off,base64){const b=Buffer.from(base64,'base64');assert.ok(b.length>0&&b.length<=chunk);assert.equal(b.toString('base64'),base64);assert.equal(off,offset);h.update(b);offset+=b.length;calls.push({type:'append',job,off,bytes:b.length});
   if(fault==='abort-transfer'){signalController.abort();return;}
   if(fault==='wrong-ack'){send({id:job,state:'ack',offset:offset+1});return;}
   send({id:job,state:'ack',offset});
  },
  finishStudioPresentation(job){calls.push({type:'finish',job});assert.equal(offset,manifest.bytes);assert.equal(h.digest('hex'),manifest.sha256);
   // Native callback fixture explicitly reports cancellation (no file saved).
   if(fault==='write-fail')send({id:job,state:'failed'});else send({id:job,state:'cancelled'});},
  closeStudioPresentation(job){closed.push(job);}
 };
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});t.after(()=>previous?Object.defineProperty(globalThis,'window',previous):delete globalThis.window);
 return {calls,closed};
}
async function send(opts){const {saveNativePresentation}=await import('../frontend/src/studio2/presentation-media.mjs');return saveNativePresentation(opts);}
test('envio Android por blocos bounded dos bytes PPTX exportados reais; desistência no seletor não é sucesso',async t=>{
 const q=await context(t),bridge=installBridge(t);if(process.env.EC05_LAB_ARTIFACT){const blob=await presentationBlob({manifest:q.manifest,readPart:q.readPart});await writeFile(process.env.EC05_LAB_ARTIFACT,Buffer.from(await blob.arrayBuffer()));q.parts.length=0;console.info('actual silent PPTX',q.manifest.bytes,q.manifest.sha256,'authorized PNG',q.originalHash);}
 await assert.rejects(send({manifest:q.manifest,readPart:q.readPart}),/cancel|salv|export/i);
 const appends=bridge.calls.filter(x=>x.type==='append');assert.ok(appends.length>=2);let offset=0;for(const c of appends){assert.equal(c.off,offset);offset+=c.bytes;}assert.equal(offset,q.manifest.bytes);
 assert.equal(sha(Buffer.concat(q.parts.map(p=>p.data))),q.manifest.sha256);
 const transfer=bridge.calls[0].job;assert.ok(bridge.calls.every(c=>c.job===transfer));assert.equal(bridge.calls.filter(c=>c.type==='finish').length,1);assert.deepEqual(bridge.closed,[transfer]);
 assert.deepEqual(await good(q.f.r,e,{action:'get',projectId:q.p.id}),q.p);assert.deepEqual(state(q.f),q.before);
});
for(const fault of ['wrong-ack','abort-transfer','write-fail'])test('Android '+fault+' sem falso destino salvo ou alteração de revisão',async t=>{
 const q=await context(t),c=new AbortController(),bridge=installBridge(t,{fault,signalController:c});await assert.rejects(send({manifest:q.manifest,readPart:q.readPart,signal:c.signal}));
 assert.equal(bridge.calls.filter(x=>x.type==='finish').length,fault==='write-fail'?1:0);
 if(fault!=='write-fail')assert.equal(bridge.calls.filter(x=>x.type==='append').length,1);
 assert.deepEqual(bridge.closed,[bridge.calls[0].job]);assert.deepEqual(await good(q.f.r,e,{action:'get',projectId:q.p.id}),q.p);assert.deepEqual(state(q.f),q.before);
});

test('bound transport refuses closed generation before further chunks; no BLOB removal',async t=>{
 const q=await context(t);const first=await q.readPart(0,chunk);assert.equal(first.offset,0);
 await good(q.f.r,e,{action:'closePresentationIntent',intentId:q.q.intentId,expectedGeneration:q.q.expectedGeneration,confirmed:true});
 const closed=state(q.f);await assert.rejects(q.readPart(chunk,chunk));assert.deepEqual(state(q.f),closed);assert.deepEqual(closed.studio_presentation_exports,q.before.studio_presentation_exports);
});

test('C01 exact consent tri-state mismatch rejects before any part request',async t=>{
 const a=await context(t),b=await context(t,{videoOmission:true,omitPerSlideAudioConfirmed:true});
 for(const q of [a,b]){
  const before=state(q.f),calls=[];const post=async(path,body)=>{calls.push(body.action);return good(q.f.r,path,body)};
  const missing={...q.q};delete missing.videoOmission;delete missing.omitPerSlideAudioConfirmed;
  const bad=q===a?[{...q.q,videoOmission:true},{...q.q,omitPerSlideAudioConfirmed:true},{...q.q,videoOmission:false}]:[missing,{...q.q,videoOmission:false},{...q.q,omitPerSlideAudioConfirmed:false}];
  for(const intent of bad){await assert.rejects(bindC01TransportLab(post,intent,{fileName:'slides-qa.pptx'}));assert.ok(!calls.includes('readReservedPresentation'));}
  assert.deepEqual(state(q.f),before);
 }
});
test('C01 exact closed choice/manifest/status/intent shape and safe basename deny before part requests',async t=>{
 const q=await context(t),before=state(q.f),calls=[];const post=async(path,body)=>{calls.push(body.action);return good(q.f.r,path,body)};
 for(const fileName of ['../slides.pptx','folder/slides.pptx','slides..pptx','slides.pptm',' slides.pptx','a'.repeat(129)+'.pptx',''])await assert.rejects(bindC01TransportLab(post,q.q,{fileName}));
 await assert.rejects(bindC01TransportLab(post,{...q.q,unexpected:'fixture'},{fileName:'slides.pptx'}));
 for(const mutate of [s=>({...s,choice:{...s.choice,format:'pdf'}}),s=>({...s,choice:{...s.choice,unexpected:true}}),s=>({...s,manifest:{...s.manifest,unexpected:true}}),s=>({...s,extra:true})]){
  const fake=async(path,body)=>{const actual=await post(path,body);return body.action==='presentationIntentStatus'?mutate(actual):actual};
  await assert.rejects(bindC01TransportLab(fake,q.q,{fileName:'slides.pptx'}));
 }
 assert.ok(!calls.includes('readReservedPresentation'));assert.deepEqual(state(q.f),before);
});
