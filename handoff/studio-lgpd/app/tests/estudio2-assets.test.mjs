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
async function makePng(rows,{palette=Buffer.from([255,0,0]),end='IEND',width=1,height=1,tail=Buffer.alloc(0),extra=[]}={}){const {deflateSync}=await import('node:zlib');const ih=Buffer.alloc(13);ih.writeUInt32BE(width);ih.writeUInt32BE(height,4);ih[8]=8;ih[9]=3;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ih),pngChunk('PLTE',palette),...extra,pngChunk('IDAT',Buffer.concat([deflateSync(Buffer.from(rows)),tail])),pngChunk(end,Buffer.alloc(0))]);}
async function finishPng(f,p,b){const e='/api/studio2/assets',u=await good(f.r,e,meta(p.id,b,{kind:'image',mime:'image/png'}));await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});return {id:u.id,response:await f.r(e,{action:'complete',assetId:u.id})};}
test('PNG válido indexado com filtro Sub e Up preserva dimensão e bytes',async t=>{const f=await setup(t);await f.profile();const p=await create(f),b=await makePng([1,0,1,2,1,255],{width:2,height:2,palette:Buffer.from([255,0,0,0,255,0])});const x=await finishPng(f,p,b);assert.equal(x.response.status,200);const read=await good(f.r,'/api/studio2/assets',{action:'read',assetId:x.id,offset:0,length:b.length});assert.deepEqual(Buffer.from(read.data,'base64'),b);});
test('PNG rejeita tipo IEND com bit alto mesmo com CRC recalculado',async t=>{const f=await setup(t);await f.profile();const p=await create(f),b=await makePng([0,0],{end:Buffer.from([0xc9,0xc5,0xce,0xc4])});const x=await finishPng(f,p,b);assert.equal(x.response.status,422);});
test('PNG indexado rejeita índice fora da paleta bruto ou após filtro Sub',async t=>{const f=await setup(t);await f.profile();const p=await create(f);for(const [rows,w] of [[[0,255],1],[[1,0,1],2]]){const b=await makePng(rows,{width:w});const x=await finishPng(f,p,b);assert.equal(x.response.status,422);}});

// The same Buffer ASCII alias must not survive on the WAV path.
for(const [label,offset] of [['RIFF',0],['WAVE',8],['fmt',12],['data',36]])test('WAV rejeita identificador '+label+' com bit alto, hash certo e leitura bloqueada',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),b=wave(),e='/api/studio2/assets';b[offset]|=0x80;
 const u=await good(f.r,e,meta(p.id,b));await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});assert.equal((await f.r(e,{action:'complete',assetId:u.id})).status,422);assert.equal((await f.r(e,{action:'read',assetId:u.id,offset:0,length:4})).status,422);
});
test('PNG rejeita dados adicionais após único fluxo zlib do IDAT',async t=>{const f=await setup(t);await f.profile();const p=await create(f),b=await makePng([0,0],{tail:Buffer.from([1,2,3])});const x=await finishPng(f,p,b);assert.equal(x.response.status,422);});
test('PNG indexado aceita transparência válida e rejeita tRNS maior que a paleta',async t=>{const f=await setup(t);await f.profile();const p=await create(f);let v=await makePng([0,0],{extra:[pngChunk('tRNS',Buffer.from([40]))]});assert.equal((await finishPng(f,p,v)).response.status,200);let b=await makePng([0,0],{extra:[pngChunk('tRNS',Buffer.from([40,80]))]});assert.equal((await finishPng(f,p,b)).response.status,422);});
test('WAV PCM exige fmt antes de data',async t=>{const f=await setup(t);await f.profile();const p=await create(f),a=wave(),b=Buffer.concat([a.subarray(0,12),a.subarray(36),a.subarray(12,36)]),e='/api/studio2/assets';const u=await good(f.r,e,meta(p.id,b));await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});assert.equal((await f.r(e,{action:'complete',assetId:u.id})).status,422);});
test('WAV PCM WAVEFORMATEX de 18 bytes aceita extensão vazia e rejeita cbSize não zero',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),e='/api/studio2/assets',a=wave();
 for(const ext of [0,1]){const b=Buffer.concat([a.subarray(0,36),Buffer.from([ext,0]),a.subarray(36)]);b.writeUInt32LE(b.length-8,4);b.writeUInt32LE(18,16);const u=await good(f.r,e,meta(p.id,b));await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});assert.equal((await f.r(e,{action:'complete',assetId:u.id})).status,ext?422:200);}
});

// Last-candidate consultative review: bound parser work, total storage, and verify restored bytes.
test('PNG limita quantidade de chunks vazios sem rejeitar divisão IDAT pequena legítima',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f);
 const v=await makePng([0,0],{extra:[pngChunk('IDAT',Buffer.alloc(0))]});assert.equal((await finishPng(f,p,v)).response.status,200);
 const b=await makePng([0,0],{extra:Array(10001).fill(pngChunk('IDAT',Buffer.alloc(0)))});const u=await good(f.r,'/api/studio2/assets',meta(p.id,b,{kind:'image',mime:'image/png'}));
 for(let offset=0;offset<b.length;offset+=48000)await good(f.r,'/api/studio2/assets',{action:'append',assetId:u.id,offset,data:b.subarray(offset,offset+48000).toString('base64')});
 assert.equal((await f.r('/api/studio2/assets',{action:'complete',assetId:u.id})).status,422);
});
test('PNG estático bloqueia animação e metadados comprimidos não inspecionados',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f);
 const ph=Buffer.alloc(9);ph.writeUInt32BE(2835);ph.writeUInt32BE(2835,4);ph[8]=1;
 assert.equal((await finishPng(f,p,await makePng([0,0],{extra:[pngChunk('pHYs',ph)]}))).response.status,200);
 for(const name of ['acTL','fcTL','fdAT','iCCP','zTXt','iTXt']){const b=await makePng([0,0],{extra:[pngChunk(name,Buffer.from([1,2,3]))]});assert.equal((await finishPng(f,p,b)).response.status,422,name);}
});
test('quota global inclui reservas entre projetos e abortar incompleto libera espaço',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),q=await create(f);const {openMediaStore}=await import('../src/modules/estudio2/assets.mjs');const media=openMediaStore(f.dir,{libraryLimitBytes:30,diskStats:()=>({bavail:10000000000n,bsize:1n})});try{
  const b=Buffer.alloc(20),m=meta(p.id,b),n=meta(q.id,b);const one=media.beginUpload(m);assert.throws(()=>media.beginUpload(n),{code:'validation_error'});assert.equal(media.handle({action:'list',projectId:p.id}).length,1);assert.equal(media.handle({action:'list',projectId:q.id}).length,0);media.abort(one.id);assert.equal(media.beginUpload(n).projectId,q.id);
 }finally{media.close();}
});
test('reserva de disco insuficiente impede início e escrita de bloco sem comprometer reserva anterior',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f);const {openMediaStore}=await import('../src/modules/estudio2/assets.mjs');let free=1n;const media=openMediaStore(f.dir,{diskStats:()=>({bavail:free,bsize:1n})});try{
  const b=Buffer.alloc(20),m=meta(p.id,b);assert.throws(()=>media.beginUpload(m),{code:'validation_error'});assert.equal(media.handle({action:'list',projectId:p.id}).length,0);free=10000000000n;const one=media.beginUpload(m);free=1n;assert.throws(()=>media.appendChunk(one.id,0,b),{code:'validation_error'});assert.equal(media.handle({action:'list',projectId:p.id})[0].received,0);
 }finally{media.close();}
});
test('backup SQLite íntegro estruturalmente com BLOB adulterado não entrega mídia restaurada',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),b=wave(),e='/api/studio2/assets',u=await good(f.r,e,meta(p.id,b));await good(f.r,e,{action:'append',assetId:u.id,offset:0,data:b.toString('base64')});await good(f.r,e,{action:'complete',assetId:u.id});
 const restore=await mkdtemp(join(tmpdir(),'studio-corruption-'));t.after(()=>rm(restore,{recursive:true,force:true}));const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));try{db.prepare('VACUUM INTO ?').run(join(restore,'planejatech.sqlite3'))}finally{db.close()}
 const {chmod}=await import('node:fs/promises');if(process.platform!=='win32')await chmod(join(restore,'planejatech.sqlite3'),0o600);
 const copy=new DatabaseSync(join(restore,'planejatech.sqlite3'));try{const c=Buffer.from(copy.prepare('SELECT bytes FROM studio_asset_chunks WHERE asset_id=? AND offset=0').get(u.id).bytes);c[c.length-1]^=1;copy.prepare('UPDATE studio_asset_chunks SET bytes=? WHERE asset_id=? AND offset=0').run(c,u.id);assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok')}finally{copy.close();}
 const {openMediaStore}=await import('../src/modules/estudio2/assets.mjs');const media=openMediaStore(restore);try{assert.throws(()=>media.read(u.id,0,4),{code:'validation_error'});}finally{media.close();}
 assert.deepEqual(Buffer.from((await good(f.r,e,{action:'read',assetId:u.id,offset:0,length:b.length})).data,'base64'),b);
});
test('quota histórica global não elimina revisões nem altera projeto anterior',async t=>{
 const f=await setup(t);await f.profile();const a=await create(f);const {openStudioStore}=await import('../src/modules/estudio2/store.mjs');const limit=Buffer.byteLength(JSON.stringify(a.draft))+10,store=openStudioStore(f.dir,{libraryHistoryLimitBytes:limit});
 try{assert.throws(()=>store.handle({action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:a.draft}),{code:'validation_error'});assert.deepEqual(store.handle({action:'get',projectId:a.id}),a);}finally{store.close();}
});
test('abortar upload interrompido é idempotente e não permite apagar mídia pronta',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),b=wave(),e='/api/studio2/assets';
 const u=await good(f.r,e,meta(p.id,b));assert.equal((await good(f.r,e,{action:'abort',assetId:u.id})).aborted,true);assert.equal((await good(f.r,e,{action:'abort',assetId:u.id})).aborted,true);
 const v=await good(f.r,e,meta(p.id,b));await good(f.r,e,{action:'append',assetId:v.id,offset:0,data:b.toString('base64')});await good(f.r,e,{action:'complete',assetId:v.id});assert.equal((await f.r(e,{action:'abort',assetId:v.id})).status,409);
});
test('PNG estático aceita sRGB canônico e rejeita auxiliares não validados ou inválidos',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f);
 const valid=await makePng([0,0]); // Indexed PNG already verified; put colour info before PLTE.
 const ihEnd=8+25;const insert=(type,data)=>Buffer.concat([valid.subarray(0,ihEnd),pngChunk(type,data),valid.subarray(ihEnd)]);
 assert.equal((await finishPng(f,p,insert('sRGB',Buffer.from([0])))).response.status,200);
 for(const [type,data] of [['sRGB',Buffer.from([5])],['gAMA',Buffer.alloc(4)],['pHYs',Buffer.alloc(8)],['sBIT',Buffer.from([0,8,8])],['tEXt',Buffer.from('invalid uninspected metadata')]])assert.equal((await finishPng(f,p,insert(type,data))).response.status,422,type);
});

// R8: the operation receipt quota is shared with projects and remains bounded
// when uploads are repeatedly created/aborted; terminal actions consume no slot.
async function sharedQuotaFixture(t,options){
 const dir=await mkdtemp(join(tmpdir(),'studio2-shared-receipts-'));
 const {openStudioStore}=await import('../src/modules/estudio2/store.mjs'),{openMediaStore}=await import('../src/modules/estudio2/assets.mjs');
 const store=openStudioStore(dir,options),media=openMediaStore(dir,{...options,diskStats:()=>({bavail:10000000000n,bsize:1n})});
 const db=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 t.after(async()=>{db.close();media.close();store.close();await rm(dir,{recursive:true,force:true})});
 const input={action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Teste quota de operações',age:'infantil-3',kind:'video',theme:'Tema',objectives:'Objetivo',scenes:[],slides:[],tracks:[],characters:[]}};
 const project=store.handle(input);
 return {store,media,db,input,project};
}
function sharedReceipts(db){return db.prepare("SELECT * FROM operations WHERE action >= 'studio2.' AND action < 'studio2/' ORDER BY action,operation_id").all();}
test('quota compartilhada limita begin/abort repetidos, sem bloquear concluir ou abortar reserva anterior',async t=>{
 const {store,media,db,input,project}=await sharedQuotaFixture(t,{operationLimitCount:4}),b=wave();
 const old=media.beginUpload(meta(project.id,b));media.abort(old.id);
 const disposable=media.beginUpload(meta(project.id,b)),pending=meta(project.id,b),completable=media.beginUpload(pending);
 const snapshot=sharedReceipts(db);assert.equal(snapshot.length,4);
 assert.deepEqual(media.beginUpload(pending),completable);
 assert.throws(()=>media.beginUpload({...pending,provenance:'Alterado'}),{code:'operation_conflict'});
 assert.deepEqual(media.abort(disposable.id),{aborted:true,id:disposable.id});
 assert.deepEqual(media.abort(disposable.id),{aborted:true,id:disposable.id});
 assert.equal(media.appendChunk(completable.id,0,b).received,b.length);
 const complete=media.complete(completable.id);assert.equal(complete.status,'ready');assert.equal(complete.sha256,digest(b));
 assert.deepEqual(media.complete(completable.id),complete);
 assert.deepEqual(Buffer.from(media.read(completable.id,0,b.length).data,'base64'),b);
 assert.deepEqual(store.handle(input),project);
 assert.throws(()=>media.beginUpload(meta(project.id,b)),{code:'validation_error',field:'operationQuota'});
 assert.throws(()=>store.handle({...input,operationId:id(),expectedRevision:1,draft:{...project.draft,title:'Nova versão'}}),{code:'validation_error',field:'operationQuota'});
 assert.deepEqual(sharedReceipts(db),snapshot);
 assert.deepEqual(media.handle({action:'list',projectId:project.id}).map(a=>a.id),[completable.id]);
});
test('erro de begin não consome recibo e excesso legado de bytes não deixa reserva nova',async t=>{
 const {store,media,db,input,project}=await sharedQuotaFixture(t,{operationLimitCount:100,operationLimitBytes:4096}),b=wave();
 const initial=sharedReceipts(db);
 assert.throws(()=>media.beginUpload(meta(id(),b)),{code:'validation_error',field:'projectId'});
 assert.deepEqual(sharedReceipts(db),initial);
 const pending=media.beginUpload(meta(project.id,b));
 db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run('studio2.legacy',id(),'0'.repeat(64),JSON.stringify({text:'á'.repeat(2500)}));
 const snapshot=sharedReceipts(db);assert.deepEqual(store.handle(input),project);
 assert.throws(()=>media.beginUpload(meta(project.id,b)),{code:'validation_error',field:'operationQuota'});
 assert.deepEqual(media.handle({action:'list',projectId:project.id}).map(a=>a.id),[pending.id]);
 assert.equal(db.prepare('SELECT count(*) n FROM studio_asset_chunks').get().n,0);
 assert.equal(media.abort(pending.id).aborted,true);assert.deepEqual(sharedReceipts(db),snapshot);
});

// R8 correction 2: malformed metadata must be rejected as an input problem,
// not reported as storage unavailable or allowed to create durable reservations.
test('metadados de mídia inválidos retornam 422 sem reserva nem recibo',async t=>{
 const f=await setup(t);await f.profile();const p=await create(f),e='/api/studio2/assets',b=wave(),base=meta(p.id,b);
 const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));
 try{
  const original=sharedReceipts(db),bad=[
   ['SHA em array',{sha256:[base.sha256]}],
   ['tipo e MIME ausentes',{kind:undefined,mime:undefined}],
   ['SHA objeto com conversão inválida',{sha256:{toString:null,valueOf:null}}],
   ['SHA numérico',{sha256:123}],['SHA nulo',{sha256:null}],['SHA inválido',{sha256:'x'.repeat(64)}],
   ['MIME incompatível',{mime:'image/png'}],['MIME não suportado',{mime:'audio/mp3'}],
   ['tipo em array',{kind:['audio']}],['MIME em array',{mime:['audio/wav']}],
   ['tipo nulo',{kind:null}],['byte_count string',{bytes:String(b.length)}],
   ['byte_count zero',{bytes:0}],['byte_count fracionário',{bytes:1.5}],['byte_count excedente',{bytes:20*1024*1024+1}],
   ['UUID operação array',{operationId:[base.operationId]}],['UUID projeto array',{projectId:[p.id]}],
   ['autorização em array',{authorization:['own']}],['proveniência objeto',{provenance:{text:'Fictício'}}],['proveniência vazia',{provenance:' '}],
   ['campo extra',{filePath:'arquivo.wav'}]
  ];
  const results=[];
  for(const [label,change] of bad){
   const response=await f.r(e,{...base,operationId:id(),...change}),payload=await response.json();
   results.push([label,response.status,payload.error]);
  }
  assert.deepEqual(results,bad.map(([label])=>[label,422,'validation_error']));
  assert.deepEqual(sharedReceipts(db),original);assert.equal(db.prepare('SELECT count(*) n FROM studio_assets').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM studio_asset_chunks').get().n,0);
  // A correct request after the rejected cases remains usable.
  const goodAsset=await good(f.r,e,base);assert.equal(goodAsset.status,'uploading');
  assert.equal(goodAsset.sha256,base.sha256);
 }finally{db.close();}
});
test('início direto do upload aplica a mesma fronteira de campos do endpoint',async t=>{
 const {media,db,project}=await sharedQuotaFixture(t,{}),base=meta(project.id,wave()),snapshot=sharedReceipts(db);
 assert.throws(()=>media.beginUpload({...base,extra:{text:'Fictício'}}),{code:'validation_error'});
 assert.throws(()=>media.beginUpload({...base,action:{nested:true}}),{code:'validation_error'});
 assert.deepEqual(sharedReceipts(db),snapshot);
 assert.deepEqual(media.handle({action:'list',projectId:project.id}),[]);
 assert.equal(media.beginUpload(base).status,'uploading');
});
