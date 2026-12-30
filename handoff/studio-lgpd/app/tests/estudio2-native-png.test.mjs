import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {setup,good} from './acomp-fixture.mjs';
import {uploadOriginalPng} from '../frontend/src/studio2/media.mjs';
const id=()=>randomUUID(),digest=b=>createHash('sha256').update(b).digest('hex');
function chunk(name,data){const type=Buffer.from(name),body=Buffer.concat([type,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);let c=0xffffffff;for(const b of body){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}out.writeUInt32BE((c^0xffffffff)>>>0,8+data.length);return out;}
function png(){const w=512,h=256,header=Buffer.alloc(13),pixels=Buffer.alloc((w*3+1)*h);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;for(let y=0;y<h;y++)randomBytes(w*3).copy(pixels,y*(w*3+1)+1);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);}
async function context(t){
 const f=await setup(t);await f.profile();const e='/api/studio2',project=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'PNG fictício',age:'infantil-3',kind:'video',theme:'Tema',objectives:'Objetivo',scenes:[],slides:[],tracks:[],characters:[]}});
 const post=(path,payload)=>good(f.r,path,payload);
 return {f,e,project,post};
}
test('adaptador envia PNG original em blocos limitados, hash validado no backend e personagem mantém ativo entre projetos',async t=>{
 const {f,e,project,post}=await context(t),bytes=png(),calls=[];
 const trace=async(path,payload)=>{calls.push({path,payload});return post(path,payload);};
 const asset=await uploadOriginalPng({file:new File([bytes],'ficticio.png',{type:'image/png'}),projectId:project.id,authorization:'own',provenance:'Desenho próprio fictício',post:trace,operationId:id()});
 assert.equal(asset.status,'ready');assert.equal(asset.sha256,digest(bytes));assert.equal(asset.bytes,bytes.length);
 assert.ok(calls.every(x=>x.path==='/api/studio2/assets'));
 const blocks=calls.filter(x=>x.payload.action==='append');assert.ok(blocks.length>1);let offset=0;
 for(const {payload:b} of blocks){assert.equal(b.offset,offset);const size=Buffer.from(b.data,'base64').length;assert.ok(size<=256*1024);offset+=size;}
 assert.equal(offset,bytes.length);
 const read=await post('/api/studio2/assets',{action:'read',assetId:asset.id,offset:0,length:bytes.length});assert.deepEqual(Buffer.from(read.data,'base64'),bytes);
 const c={id:id(),revision:1,name:'Personagem fictício',description:'Descrição',style:'Aquarela',approvedAssetId:asset.id},movie=await post(e,{action:'save',operationId:id(),projectId:project.id,expectedRevision:1,draft:{...project.draft,characters:[c]}});
 const slides=await post(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{...movie.draft,kind:'slides'}});
 assert.deepEqual(slides.draft.characters[0],movie.draft.characters[0]);
 assert.equal((await f.r(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{...movie.draft,characters:[{...c,approvedAssetId:null}]}})).status,409);
});
test('adaptador rejeita MIME falso/limite e aborta upload cancelado sem criar personagem ou versão',async t=>{
 const {f,e,project,post}=await context(t),bytes=png(),before=await post(e,{action:'get',projectId:project.id});
 const common={projectId:project.id,authorization:'own',provenance:'Desenho fictício',post};
 let sent=0;const noSend=async(...args)=>{sent++;return post(...args)};
 for(const file of [new File([bytes],'falsificado.jpg',{type:'image/jpeg'}),new File([Buffer.alloc(8*1024*1024+1)],'grande.png',{type:'image/png'})])await assert.rejects(uploadOriginalPng({...common,operationId:id(),file,post:noSend}));
 assert.equal(sent,0);
 const cancel=new AbortController();let started=false,aborted=false;
 const transport=async(path,payload)=>{const result=await post(path,payload);if(payload.action==='begin'){started=true;cancel.abort();}if(payload.action==='abort')aborted=true;return result;};
 await assert.rejects(uploadOriginalPng({...common,operationId:id(),file:new File([bytes],'ficticio.png',{type:'image/png'}),post:transport,signal:cancel.signal}));
 assert.equal(started,true);assert.equal(aborted,true);
 assert.deepEqual(await post('/api/studio2/assets',{action:'list',projectId:project.id}),[]);
 assert.deepEqual(await post(e,{action:'get',projectId:project.id}),before);
 assert.equal((await f.r('/api/studio2/assets',{action:'read',assetId:'../ficticio.png',offset:0,length:4})).status,422);
});

test('cancelar seletor nativo encerra promessa e ignora eventos atrasados da mesma requisição',async()=>{
 const {pickNativePng}=await import('../frontend/src/studio2/media.mjs'),windowBefore=globalThis.window;
 const events=new EventTarget(),called=[];let request;
 events.PlanejaAndroid={chooseStudioPng(id){request=id;called.push(['choose',id]);},readStudioPng(id,offset){called.push(['read',id,offset]);},closeStudioPng(id){called.push(['close',id]);}};
 globalThis.window=events;
 try{
  const controller=new AbortController(),pending=pickNativePng(controller.signal);
  controller.abort();await assert.rejects(pending,{name:'AbortError'});
  events.dispatchEvent(new CustomEvent('planeja-android-studio-png',{detail:{id:request,state:'ready',bytes:1000}}));
  assert.deepEqual(called,[['choose',request],['close',request]]);
 }finally{if(windowBefore===undefined)delete globalThis.window;else globalThis.window=windowBefore;}
});

test('timeout nativo simulado encerra espera do renderer e evento atrasado não contamina nova seleção',async()=>{
 const {pickNativePng}=await import('../frontend/src/studio2/media.mjs'),previous=globalThis.window;
 const events=new EventTarget(),calls=[],ids=[];
 const emit=detail=>events.dispatchEvent(new CustomEvent('planeja-android-studio-png',{detail}));
 events.PlanejaAndroid={chooseStudioPng(id){ids.push(id);calls.push(['choose',id]);},readStudioPng(id,offset){calls.push(['read',id,offset]);},closeStudioPng(id){calls.push(['close',id]);}};
 globalThis.window=events;
 try{
  const first=pickNativePng();emit({id:ids[0],state:'timeout'});await assert.rejects(first,{code:'native_png_timeout'});
  const second=pickNativePng();emit({id:ids[0],state:'ready',bytes:33});expectNoRead();
  const bytes=Buffer.alloc(33,1);emit({id:ids[1],state:'ready',bytes:bytes.length});
  emit({id:ids[1],state:'chunk',offset:0,data:bytes.toString('base64')});
  const file=await second;assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);
  assert.deepEqual(calls,[['choose',ids[0]],['close',ids[0]],['choose',ids[1]],['read',ids[1],0],['close',ids[1]]]);
  function expectNoRead(){assert.deepEqual(calls,[['choose',ids[0]],['close',ids[0]],['choose',ids[1]]]);}
 }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});

test('retomada interrompida usa mesma reserva e recibo, preserva parcial ao cancelar e original pronto ao repetir',async t=>{
 const {f,project}=await context(t),bytes=png(),endpoint='/api/studio2/assets',request={action:'begin',operationId:id(),projectId:project.id,kind:'image',mime:'image/png',bytes:bytes.length,sha256:digest(bytes),authorization:'authorized',provenance:'Original autorizado fictício'};
 const pending=await good(f.r,endpoint,request);await good(f.r,endpoint,{action:'append',assetId:pending.id,offset:0,data:bytes.subarray(0,200).toString('base64')});
 const {DatabaseSync}=await import('node:sqlite'),{join}=await import('node:path');
 const receiptCount=()=>{const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'),{readOnly:true});try{return db.prepare("SELECT count(*) n FROM operations WHERE action='studio2.upload.begin'").get().n;}finally{db.close();}};
 const before=receiptCount();assert.equal(before,1);
 const restarted=await f.restart(),post=(path,payload)=>good(restarted.r,path,payload),cancel=new AbortController();
 const common={file:new File([bytes],'referencia.png',{type:'image/png'}),projectId:project.id,authorization:request.authorization,provenance:request.provenance,pendingAssetId:pending.id,operationId:id()};
 await assert.rejects(uploadOriginalPng({...common,post,authorization:'own'}),{code:'resume_mismatch'});
 await assert.rejects(uploadOriginalPng({...common,post,provenance:'Outra origem'}),{code:'resume_mismatch'});
 assert.equal((await post(endpoint,{action:'inspect',assetId:pending.id})).received,200);assert.equal(receiptCount(),before);
 await assert.rejects(uploadOriginalPng({...common,signal:cancel.signal,post:async(path,payload)=>{const result=await post(path,payload);if(payload.action==='append')cancel.abort();return result;}}),{name:'AbortError'});
 const partial=await post(endpoint,{action:'inspect',assetId:pending.id});assert.equal(partial.status,'uploading');assert.ok(partial.received>200);assert.equal(receiptCount(),before);
 const ready=await uploadOriginalPng({...common,post});assert.equal(ready.id,pending.id);assert.equal(ready.status,'ready');assert.equal(ready.sha256,digest(bytes));assert.equal(receiptCount(),before);
 const replay=await uploadOriginalPng({...common,post});assert.deepEqual(replay,ready);assert.equal(receiptCount(),before);
 const read=await post(endpoint,{action:'read',assetId:ready.id,offset:0,length:bytes.length});assert.deepEqual(Buffer.from(read.data,'base64'),bytes);
});
