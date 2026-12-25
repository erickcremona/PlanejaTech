import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setup,good} from './acomp-fixture.mjs';
const id=()=>randomUUID(),digest=b=>createHash('sha256').update(b).digest('hex');
function wave(){const n=8000,buf=Buffer.alloc(44+n*2);buf.write('RIFF');buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8);buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(8000,24);buf.writeUInt32LE(16000,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);buf.write('data',36);buf.writeUInt32LE(n*2,40);return buf;}
async function create(f){return good(f.r,'/api/studio2',{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Teste áudio',age:'infantil-3',kind:'video',theme:'Tema',objectives:'Objetivo',scenes:[],slides:[],tracks:[],characters:[]}})}
const meta=(projectId,bytes,extra={})=>({action:'begin',operationId:id(),projectId,kind:'audio',mime:'audio/wav',bytes:bytes.length,sha256:digest(bytes),authorization:'own',provenance:'Fixture não musical sintética',...extra});
test('upload por partes, hash, conteúdo, retomada e backup de mídia',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),b=wave(),e='/api/studio2/assets';
 const u=await good(f.r,e,meta(p.id,b));
 assert.equal((await f.r(e,{action:'append',assetId:u.id,offset:2,data:b.subarray(0,10).toString('base64')})).status,409);
 await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.subarray(0,1000).toString('base64')});
 const {r}=await f.restart();
 await good(r,e,{action:'append',assetId:u.id,offset:1000,data:b.subarray(1000).toString('base64')});
 const result=await good(r,e,{action:'complete',assetId:u.id});assert.equal(result.sha256,digest(b));assert.equal(result.durationMs,1000);
 const part=await good(r,e,{action:'read',assetId:u.id,offset:0,length:b.length});assert.deepEqual(Buffer.from(part.data,'base64'),b);
 // SQLite backup transaction contains committed chunks and metadata.
 const target=join(f.dir,'studio-test-backup.sqlite3');const d=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));try{d.prepare('VACUUM INTO ?').run(target)}finally{d.close()}
 const copy=new DatabaseSync(target,{readOnly:true});try{assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(copy.prepare("SELECT sum(length(bytes)) n FROM studio_asset_chunks WHERE asset_id=?").get(u.id).n,b.length)}finally{copy.close()}
});
test('rejeita conteúdo falso, sha divergente, caminho, custo de memória e aborta upload',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),e='/api/studio2/assets',b=wave();
 assert.equal((await f.r(e,meta(p.id,b,{authorization:'unknown'}))).status,422);
 assert.equal((await f.r(e,meta(p.id,b,{bytes:21*1024*1024}))).status,422);
 const q=await good(f.r,e,meta(p.id,b,{sha256:'0'.repeat(64)}));
 assert.equal((await f.r(e,{action:'append',assetId:'../planejatech.sqlite3',offset:0,data:'AAAA'})).status,422);
 assert.equal((await f.r(e,{action:'append',assetId:q.id,offset:0,data:'bad!'})).status,422);
 await good(f.r,e,{action:'append',assetId:q.id,offset:0,data:b.toString('base64')});
 assert.equal((await f.r(e,{action:'complete',assetId:q.id})).status,422);
 assert.equal((await f.r(e,{action:'read',assetId:q.id,offset:0,length:4})).status,422);
 await good(f.r,e,{action:'abort',assetId:q.id});
 const fake=Buffer.from('isto não é WAV'),u=await good(f.r,e,meta(p.id,fake));
 await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:fake.toString('base64')});
 assert.equal((await f.r(e,{action:'complete',assetId:u.id})).status,422);
 await good(f.r,e,{action:'abort',assetId:u.id});
 assert.equal((await f.r(e,{action:'read',assetId:u.id,offset:0,length:4})).status,422);
});
test('upload retries are idempotent and tiny chunks are limited, JPEG not falsely ready',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),e='/api/studio2/assets',b=wave();
 const m=meta(p.id,b),a=await good(f.r,e,m);assert.equal((await good(f.r,e,m)).id,a.id);
 const first={action:'append',assetId:a.id,offset:0,data:b.subarray(0,1000).toString('base64')};
 assert.equal((await good(f.r,e,first)).received,1000);assert.equal((await good(f.r,e,first)).received,1000);
 assert.equal((await f.r(e,{...first,data:Buffer.alloc(1000,1).toString('base64')})).status,409);
 for(let i=0;i<31;i++)await good(f.r,e,{action:'append',assetId:a.id,offset:1000+i,data:'AA=='});
 assert.equal((await f.r(e,{action:'append',assetId:a.id,offset:1031,data:'AA=='})).status,422);
 await good(f.r,e,{action:'abort',assetId:a.id});
 const fake=Buffer.from('ffd8ffc00008080001000100ffda0002ffd9','hex');
 assert.equal((await f.r(e,meta(p.id,fake,{kind:'image',mime:'image/jpeg'}))).status,422);
});
test('cópia reaproveita mídia original com referência visível e restauração idêntica',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),e='/api/studio2/assets',b=wave(),u=await good(f.r,e,meta(p.id,b));
 await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});await good(f.r,e,{action:'complete',assetId:u.id});
 const studio='/api/studio2',next=await good(f.r,studio,{action:'save',operationId:id(),projectId:p.id,expectedRevision:1,draft:{...p.draft,tracks:[{id:id(),assetId:u.id,kind:'music',startMs:0,durationMs:1000,volume:50,ducking:false}]}});
 const approval=await good(f.r,studio,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:next.revision});assert.equal(approval.reviewed,true);
 const cp=await good(f.r,studio,{action:'duplicate',operationId:id(),projectId:id(),sourceId:p.id,sourceRevision:next.revision});
 assert.equal(cp.reviewed,false);assert.equal((await good(f.r,e,{action:'list',projectId:cp.id})).find(x=>x.id===u.id)?.sha256,digest(b));
 const restore=await mkdtemp(join(tmpdir(),'studio2-restore-'));t.after(async()=>{await rm(restore,{recursive:true,force:true})});const d=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));
 try{d.prepare('VACUUM INTO ?').run(join(restore,'planejatech.sqlite3'))}finally{d.close()}
 const {chmod}=await import('node:fs/promises');if(process.platform!=='win32')await chmod(join(restore,'planejatech.sqlite3'),0o600);
 const {openStudioStore}=await import('../src/modules/estudio2/store.mjs'),{openMediaStore}=await import('../src/modules/estudio2/assets.mjs');
 const store=openStudioStore(restore),media=openMediaStore(restore);
 try{assert.deepEqual(store.handle({action:'get',projectId:p.id}),approval);assert.deepEqual(store.handle({action:'get',projectId:cp.id}),cp);assert.equal(digest(Buffer.from(media.read(u.id,0,b.length).data,'base64')),digest(b))}finally{media.close();store.close()}
 assert.equal((await f.r(studio,{action:'save',operationId:id(),projectId:p.id,expectedRevision:next.revision,draft:{...next.draft,tracks:[{...next.draft.tracks[0],ducking:'false'}]}})).status,422);
 assert.equal((await f.r(studio,{action:'save',operationId:id(),projectId:p.id,expectedRevision:next.revision,draft:{...next.draft,tracks:[{...next.draft.tracks[0],durationMs:2000}]}})).status,422);
});

// Native code/security findings: genuine PNG structure and palette semantics.
function pngChunk(type,data){const t=Buffer.isBuffer(type)?type:Buffer.from(type,'ascii'),body=Buffer.concat([t,data]),out=Buffer.alloc(12+data.length);out.writeUInt32BE(data.length);body.copy(out,4);let c=0xffffffff;for(const b of body){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}out.writeUInt32BE((c^0xffffffff)>>>0,8+data.length);return out;}
async function makePng(rows,{palette=Buffer.from([255,0,0]),end='IEND',width=1,height=1}={}){const {deflateSync}=await import('node:zlib');const ih=Buffer.alloc(13);ih.writeUInt32BE(width);ih.writeUInt32BE(height,4);ih[8]=8;ih[9]=3;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ih),pngChunk('PLTE',palette),pngChunk('IDAT',deflateSync(Buffer.from(rows))),pngChunk(end,Buffer.alloc(0))]);}
async function finishPng(f,p,b){const e='/api/studio2/assets',u=await good(f.r,e,meta(p.id,b,{kind:'image',mime:'image/png'}));await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});return {id:u.id,response:await f.r(e,{action:'complete',assetId:u.id})};}
test('PNG válido indexado com filtro Sub e Up preserva dimensão e bytes',async t=>{const f=await setup(t);await f.profile();const p=await create(f),b=await makePng([1,0,1,2,1,255],{width:2,height:2,palette:Buffer.from([255,0,0,0,255,0])});const x=await finishPng(f,p,b);assert.equal(x.response.status,200);const read=await good(f.r,'/api/studio2/assets',{action:'read',assetId:x.id,offset:0,length:b.length});assert.deepEqual(Buffer.from(read.data,'base64'),b);});
test('PNG rejeita tipo IEND com bit alto mesmo com CRC recalculado',async t=>{const f=await setup(t);await f.profile();const p=await create(f),b=await makePng([0,0],{end:Buffer.from([0xc9,0xc5,0xce,0xc4])});const x=await finishPng(f,p,b);assert.equal(x.response.status,422);});
test('PNG indexado rejeita índice fora da paleta bruto ou após filtro Sub',async t=>{const f=await setup(t);await f.profile();const p=await create(f);for(const [rows,w] of [[[0,255],1],[[1,0,1],2]]){const b=await makePng(rows,{width:w});const x=await finishPng(f,p,b);assert.equal(x.response.status,422);}});
