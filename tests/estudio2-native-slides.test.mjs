// PROPOSTA RED EC05: reais bytes exportados pela API, bridge sintética somente
// para ACK/seletor. Nunca conta como arquivo nativo salvo/leitor reproduzido.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
import {allowedDownload} from '../desktop/policy.mjs';
const e='/api/studio2',a=e+'/assets',id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),chunk=256*1024;
const mime='application/vnd.openxmlformats-officedocument.presentationml.presentation';
function noise(){const frames=48000*12,b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);let n=0x12345678;for(let i=0;i<frames;i++){n^=n<<13;n^=n>>>17;n^=n<<5;b.writeInt16LE((n>>>0)%12001-6000,44+i*2);}return b;}
async function context(t){
 const f=await setup(t);await f.profile();const p=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Slides nativos QA',age:'infantil-3',kind:'slides',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const b=noise();let x=await good(f.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Sinal pseudorrandômico de calibração, não musical'});
 for(let offset=0;offset<b.length;offset+=chunk)x=await good(f.r,a,{action:'append',assetId:x.id,offset,data:b.subarray(offset,offset+chunk).toString('base64')});x=await good(f.r,a,{action:'complete',assetId:x.id});
 const slides=[0,1].map(i=>({id:id(),title:'Slide fictício '+(i+1),text:'Texto de teste',duration:6,transition:'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}));
 const track={id:id(),assetId:x.id,kind:'music',startMs:0,durationMs:12000,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false};
 const saved=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides,tracks:[track]}});
 const approved=await good(f.r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:saved.revision});
 const out=await good(f.r,e,{action:'preparePresentation',operationId:id(),projectId:p.id,expectedRevision:approved.revision,format:'pptx'});assert.equal(out.status,'ready');assert.ok(out.bytes>chunk,'runtime-shaped noncompressible fixture spans chunks');
 const manifest={id:out.id,format:'pptx',bytes:out.bytes,sha256:out.sha256,mime,fileName:'slides-qa.pptx'};
 const parts=[];const readPart=async(offset,length)=>{const res=await good(f.r,e,{action:'readPresentation',exportId:out.id,offset,length});assert.equal(res.offset,offset);assert.equal(res.sha256,out.sha256);const data=Buffer.from(res.data,'base64');assert.equal(data.length,length);parts.push({offset,data});return res;};
 return {f,p:approved,manifest,readPart,parts};
}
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
 const q=await context(t),bridge=installBridge(t);
 await assert.rejects(send({manifest:q.manifest,readPart:q.readPart}),/cancel|salv|export/i);
 const appends=bridge.calls.filter(x=>x.type==='append');assert.ok(appends.length>=2);let offset=0;for(const c of appends){assert.equal(c.off,offset);offset+=c.bytes;}assert.equal(offset,q.manifest.bytes);
 assert.equal(sha(Buffer.concat(q.parts.map(p=>p.data))),q.manifest.sha256);
 const transfer=bridge.calls[0].job;assert.ok(bridge.calls.every(c=>c.job===transfer));assert.equal(bridge.calls.filter(c=>c.type==='finish').length,1);assert.deepEqual(bridge.closed,[transfer]);
 assert.deepEqual(await good(q.f.r,e,{action:'get',projectId:q.p.id}),q.p);
});
for(const fault of ['wrong-ack','abort-transfer','write-fail'])test('Android '+fault+' sem falso destino salvo ou alteração de revisão',async t=>{
 const q=await context(t),c=new AbortController(),bridge=installBridge(t,{fault,signalController:c});await assert.rejects(send({manifest:q.manifest,readPart:q.readPart,signal:c.signal}));
 assert.equal(bridge.calls.filter(x=>x.type==='finish').length,fault==='write-fail'?1:0);
 if(fault!=='write-fail')assert.equal(bridge.calls.filter(x=>x.type==='append').length,1);
 assert.deepEqual(bridge.closed,[bridge.calls[0].job]);assert.deepEqual(await good(q.f.r,e,{action:'get',projectId:q.p.id}),q.p);
});
test('desktop permite exclusivamente blob local PPTX MIME exato; não amplia política de caminho/executável',()=>{
 const origin='http://127.0.0.1:44001',b='blob:'+origin+'/fixture';assert.equal(allowedDownload(b,'slides-qa.pptx',origin,mime),true);
 for(const [url,name,type] of [[b,'../slides.pptx',mime],[b,'slides.pptx','application/zip'],[b,'slides.pptx','application/octet-stream'],['blob:https://example.invalid/file','slides.pptx',mime],[b,'slides.pptm','application/vnd.ms-powerpoint.presentation.macroEnabled.12'],[b,'slides.exe',mime]])assert.equal(allowedDownload(url,name,origin,type),false);
});
