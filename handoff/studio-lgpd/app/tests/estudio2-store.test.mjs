import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {appMigrations,studioMigrations,openDatabase} from '../src/runtime/database.mjs';
import {setup,good} from './acomp-fixture.mjs';
const id=()=>randomUUID();
const draft=(extra={})=>({title:'Floresta fictícia',age:'infantil-3',kind:'video',theme:'Animais',objectives:'Imaginação e interação',scenes:[{id:id(),text:'Uma amiga na floresta',duration:3,background:'forest',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],...extra});
const body=(p,extra={})=>({action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:p,...extra});
test('acervo usa API autenticada, aprovação separada, revisões imutáveis e duplicação sem aceite',async t=>{
 const f=await setup(t),e='/api/studio2';
 assert.equal((await f.r(e,{action:'list'},{Authorization:'Bearer invalid'})).status,401);
 assert.equal((await f.r(e,{action:'list'})).status,428);await f.profile();
 assert.equal((await f.r(e,{action:'list'},{'X-CSRF-Token':'bad'})).status,403);
 const input=body(draft()),first=await good(f.r,e,input);
 assert.equal(first.revision,1);assert.equal(first.reviewed,false);assert.deepEqual(await good(f.r,e,input),first);
 assert.equal((await f.r(e,{...input,operationId:id(),draft:draft()})).status,409);
 const approved=await good(f.r,e,{action:'approve',operationId:id(),projectId:first.id,expectedRevision:1});
 assert.equal(approved.revision,1);assert.equal(approved.reviewed,true);
 const p=await good(f.r,e,{action:'save',operationId:id(),projectId:first.id,expectedRevision:1,draft:{...first.draft,title:'Nova versão'}});
 assert.equal(p.revision,2);assert.equal(p.reviewed,false);
 const historical=await good(f.r,e,{action:'getRevision',projectId:first.id,revision:1});
 assert.equal(historical.draft.title,'Floresta fictícia');assert.equal(historical.reviewed,true);
 const cp=await good(f.r,e,{action:'duplicate',operationId:id(),projectId:id(),sourceId:first.id,sourceRevision:2});
 assert.equal(cp.reviewed,false);assert.equal(cp.revision,1);
 const {r}=await f.restart();assert.equal((await good(r,e,{action:'get',projectId:first.id})).draft.title,'Nova versão');
 assert.equal((await r(e,body(draft({scenes:[{...draft().scenes[0],imageAssetId:id()}]})))).status,422);
});
test('migração v19 preserva projeto v18, cria backup e permite leitura dos módulos antigos',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'studio2-upgrade-'));let db,old,copy;
 t.after(async()=>{copy?.close();old?.close();db?.close();await rm(dir,{recursive:true,force:true})});
 db=openDatabase(dir,{migrations:appMigrations});assert.equal(db.prepare('PRAGMA user_version').get().user_version,18);
 db.prepare('INSERT INTO animation_projects VALUES(?,1,0,?)').run(id(),JSON.stringify({title:'legado'}));db.close();db=null;
 // Prove the historical v18→v19 migration itself even when the active
 // studio store subsequently advances to v20. The untouched R8 oracle is archived.
 const s=openDatabase(dir,{migrations:studioMigrations.slice(0,19)});s.close();
 old=openDatabase(dir,{migrations:studioMigrations.slice(0,19)});assert.equal(old.prepare('PRAGMA user_version').get().user_version,19);
 assert.equal(old.prepare('SELECT count(*) n FROM animation_projects').get().n,1);
 const name=(await readdir(dir)).find(n=>/^planejatech-before-v19-.*\.sqlite3$/.test(n));assert.ok(name);
 copy=new DatabaseSync(join(dir,name),{readOnly:true});assert.equal(copy.prepare('PRAGMA user_version').get().user_version,18);
 assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(copy.prepare('SELECT count(*) n FROM animation_projects').get().n,1);
});
test('biblioteca retorna sumários paginados, sem materializar os conteúdos de todos os projetos',async t=>{
 const f=await setup(t);await f.profile();const e='/api/studio2';
 for(let i=0;i<4;i++)await good(f.r,e,body(draft({title:'Projeto '+i})));
 const first=await good(f.r,e,{action:'list',limit:2});assert.equal(first.length,2);assert.equal(first[0].title,'Projeto 3');assert.equal(first[0].draft,undefined);assert.ok(Number.isSafeInteger(first[0].cursor));
 const next=await good(f.r,e,{action:'list',limit:2,before:first[1].cursor});assert.equal(next.length,2);assert.equal(next[0].title,'Projeto 1');
});

// R8: durable studio operation receipts must be bounded without losing replay.
async function quotaFixture(t,options){
 const dir=await mkdtemp(join(tmpdir(),'studio2-operation-quota-'));
 const {openStudioStore}=await import('../src/modules/estudio2/store.mjs');
 const store=openStudioStore(dir,options),db=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 t.after(async()=>{db.close();store.close();await rm(dir,{recursive:true,force:true})});
 return {store,db};
}
function receipts(db){return db.prepare("SELECT * FROM operations WHERE action >= 'studio2.' AND action < 'studio2/' ORDER BY action,operation_id").all();}
function historyCount(db){return db.prepare('SELECT count(*) n FROM studio_revisions').get().n;}
const operationQuota={code:'validation_error',field:'operationQuota'};
test('quota de recibos preserva aceite e permite replay ou conflito no limite, sem gravações novas',async t=>{
 const {store,db}=await quotaFixture(t,{operationLimitCount:2}),first=body(draft()),saved=store.handle(first);
 const accept={action:'approve',operationId:id(),projectId:saved.id,expectedRevision:1},reviewed=store.handle(accept);
 const snapshot=receipts(db);assert.equal(snapshot.length,2);assert.ok(snapshot.every(r=>Buffer.byteLength(r.result_json,'utf8')<=512));
 assert.deepEqual(store.handle(accept),reviewed);
 assert.throws(()=>store.handle({...accept,expectedRevision:2}),{code:'operation_conflict'});
 assert.throws(()=>store.handle(body(draft())),operationQuota);
 assert.throws(()=>store.handle({action:'duplicate',operationId:id(),projectId:id(),sourceId:saved.id,sourceRevision:1}),operationQuota);
 assert.throws(()=>store.handle({...accept,operationId:id()}),{code:'validation_error'});
 assert.deepEqual(receipts(db),snapshot);assert.equal(historyCount(db),1);
 assert.deepEqual(store.handle({action:'get',projectId:saved.id}),reviewed);
});
test('quota conta recibos anteriores de qualquer ação studio2 e não conta outros módulos',async t=>{
 const {store,db}=await quotaFixture(t,{operationLimitCount:2});
 const insert=db.prepare('INSERT INTO operations VALUES(?,?,?,?)');
 for(let i=0;i<4;i++)insert.run('lesson.save',id(),'0'.repeat(64),'{}');
 insert.run('studio2.legacy',id(),'0'.repeat(64),'{}');
 const first=body(draft()),saved=store.handle(first);assert.equal(receipts(db).length,2);
 // A database restored from a previous unbounded version can already exceed the cap.
 insert.run('studio2.old',id(),'0'.repeat(64),'{}');
 const snapshot=receipts(db);assert.deepEqual(store.handle(first),saved);
 assert.throws(()=>store.handle({...first,draft:{...first.draft,title:'Outro conteúdo'}}),{code:'operation_conflict'});
 assert.throws(()=>store.handle(body(draft())),operationQuota);
 assert.deepEqual(receipts(db),snapshot);assert.equal(historyCount(db),1);
 assert.equal(db.prepare("SELECT count(*) n FROM operations WHERE action = 'lesson.save'").get().n,4);
});
test('quota de bytes UTF-8 conta recibos legados sem removê-los e falha sem alteração de estado',async t=>{
 const {store,db}=await quotaFixture(t,{operationLimitCount:100,operationLimitBytes:4096});
 // A legacy receipt may be large but must not be silently discarded. Multi-byte
 // text also catches counting characters instead of logical UTF-8 bytes.
 const large=JSON.stringify({text:'á'.repeat(2500)});assert.ok(large.length<4096&&Buffer.byteLength(large,'utf8')>4096);
 db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run('studio2.old',id(),'0'.repeat(64),large);
 const snapshot=receipts(db),first=body(draft());
 assert.throws(()=>store.handle(first),operationQuota);
 assert.deepEqual(receipts(db),snapshot);assert.equal(historyCount(db),0);
 assert.deepEqual(store.handle({action:'list'}),[]);
});
test('tentativa com revisão inválida não consome quota e replay não usa outro recibo',async t=>{
 const {store,db}=await quotaFixture(t,{operationLimitCount:1});
 const first=body(draft());assert.throws(()=>store.handle({...first,expectedRevision:1}),{code:'operation_conflict'});
 assert.equal(receipts(db).length,0);assert.equal(historyCount(db),0);
 const saved=store.handle(first);assert.deepEqual(store.handle(first),saved);
 assert.equal(receipts(db).length,1);
});
test('recibo que excede quota disponível não deixa mutação parcial mesmo com projeto válido',async t=>{
 const {store,db}=await quotaFixture(t,{operationLimitCount:10,operationLimitBytes:1});
 assert.throws(()=>store.handle(body(draft())),operationQuota);
 assert.deepEqual(receipts(db),[]);assert.equal(historyCount(db),0);
 assert.deepEqual(store.handle({action:'list'}),[]);
});
test('limite padrão não pode ser ultrapassado por base antiga com 50.000 operações',async t=>{
 const {store,db}=await quotaFixture(t,{});
 const insert=db.prepare('INSERT INTO operations VALUES(?,?,?,?)');db.exec('BEGIN IMMEDIATE');
 try{for(let i=0;i<50000;i++)insert.run('studio2.old',id(),'0'.repeat(64),'{}');db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
 assert.throws(()=>store.handle(body(draft())),operationQuota);
 assert.equal(db.prepare("SELECT count(*) n FROM operations WHERE action = 'studio2.old'").get().n,50000);
 assert.equal(historyCount(db),0);
});
test('limite padrão de 16 MiB considera bytes já persistidos sem apagar histórico',async t=>{
 const {store,db}=await quotaFixture(t,{}),legacyId=id();
 const old=JSON.stringify({text:'á'.repeat(8*1024*1024)});
 db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run('studio2.old',legacyId,'0'.repeat(64),old);
 assert.throws(()=>store.handle(body(draft())),operationQuota);
 assert.equal(db.prepare('SELECT length(CAST(result_json AS BLOB)) n FROM operations WHERE operation_id=?').get(legacyId).n,Buffer.byteLength(old));
 assert.equal(historyCount(db),0);
});

// R8 correction 1: Native review requires the same UUID and byte constraints
// on historical reads and duplicates, plus an explicit quota restart proof.
test('leitura histórica aceita UUID maiúsculo como leitura atual e duplicação',async t=>{
 const {store}=await quotaFixture(t,{}),projectId='abcdefab-cdef-4abc-8abc-abcdefabcdef',first=body(draft(),{projectId}),saved=store.handle(first);
 const uppercase=projectId.toUpperCase();
 assert.deepEqual(store.handle({action:'get',projectId:uppercase}),saved);
 assert.deepEqual(store.handle({action:'getRevision',projectId:uppercase,revision:1}),saved);
 const copy=store.handle({action:'duplicate',operationId:id(),projectId:id(),sourceId:uppercase,sourceRevision:1});
 assert.equal(copy.draft.title,saved.draft.title+' — cópia');assert.equal(copy.reviewed,false);
});
test('duplicar rascunho válido no limite de 192 KiB rejeita sufixo excedente, sem cópia nem recibo',async t=>{
 const {store,db}=await quotaFixture(t,{});
 const {validateDraft,limits}=await import('../src/modules/estudio2/validate.mjs');
 const sourceDraft=draft({title:'A',kind:'slides',scenes:[],slides:Array.from({length:40},()=>({id:id(),title:'Slide',text:''}))});
 // Derive the UTF-8 budget after normalization/default fields; fill it with
 // fictitious multibyte text without exceeding each slide's character bound.
 let remaining=limits.draftBytes-Buffer.byteLength(JSON.stringify(validateDraft(sourceDraft)));
 for(const slide of sourceDraft.slides){
  const emoji=Math.min(1400,Math.floor(remaining/4));
  slide.text='🌳'.repeat(emoji);remaining-=emoji*4;
  if(remaining>0&&remaining<4&&emoji+remaining<=1400){slide.text+='a'.repeat(remaining);remaining=0;}
  if(!remaining)break;
 }
 assert.equal(remaining,0);
 assert.equal(Buffer.byteLength(JSON.stringify(validateDraft(sourceDraft))),limits.draftBytes);
 const saved=store.handle(body(sourceDraft)),snapshot=receipts(db),target=id(),copy={action:'duplicate',operationId:id(),projectId:target,sourceId:saved.id,sourceRevision:1};
 assert.throws(()=>store.handle(copy),{code:'validation_error',field:'draftSize'});
 assert.throws(()=>store.handle(copy),{code:'validation_error',field:'draftSize'});
 assert.deepEqual(receipts(db),snapshot);assert.equal(historyCount(db),1);
 assert.throws(()=>store.handle({action:'get',projectId:target}),{code:'validation_error',field:'projectId'});
 assert.deepEqual(store.handle({action:'get',projectId:saved.id}),saved);
});
test('reabrir acervo no limite preserva recibo, rejeita conflito e não consome novo espaço',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'studio2-receipt-restart-'));
 const {openStudioStore}=await import('../src/modules/estudio2/store.mjs');
 let store,db;
 t.after(async()=>{db?.close();store?.close();await rm(dir,{recursive:true,force:true});});
 store=openStudioStore(dir,{operationLimitCount:1});const first=body(draft()),saved=store.handle(first);
 store.close();store=null;
 db=new DatabaseSync(join(dir,'planejatech.sqlite3'));const snapshot=receipts(db);db.close();db=null;
 store=openStudioStore(dir,{operationLimitCount:1});
 assert.deepEqual(store.handle(first),saved);
 assert.throws(()=>store.handle({...first,draft:{...first.draft,title:'Outra versão'}}),{code:'operation_conflict'});
 assert.throws(()=>store.handle(body(draft())),operationQuota);
 db=new DatabaseSync(join(dir,'planejatech.sqlite3'));assert.deepEqual(receipts(db),snapshot);assert.equal(historyCount(db),1);
});

// Validate nested-but-JSON-serializable scalar fields before canonicalizing
// the receipt input. Unbounded invalid nesting must not become a 503.
test('campos escalares aninhados inválidos retornam 422 sem mutação nem recibo',async t=>{
 const f=await setup(t);await f.profile();const e='/api/studio2',original=body(draft()),saved=await good(f.r,e,original);
 // Preserve exactly the 4000-child JSON payload without relying on platform
 // stack depth in the test client's JSON.stringify. Raw transport is QA-only.
 const nested='ec02-raw-depth-marker',marker=JSON.stringify(nested),literal='{"child":'.repeat(4000)+'1'+'}'.repeat(4000);
 let parsed=JSON.parse(literal);for(let i=0;i<4000;i++){assert.deepEqual(Object.keys(parsed),['child']);parsed=parsed.child;}assert.equal(parsed,1);
 const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));
 try{
  const snapshot=receipts(db),bad=[
   ['save expectedRevision',{...body(draft()),expectedRevision:nested}],
   ['approve expectedRevision',{action:'approve',operationId:id(),projectId:saved.id,expectedRevision:nested}],
   ['duplicate sourceId',{action:'duplicate',operationId:id(),projectId:id(),sourceId:nested,sourceRevision:1}],
   ['duplicate sourceRevision',{action:'duplicate',operationId:id(),projectId:id(),sourceId:saved.id,sourceRevision:nested}],
   ['save unknown draft field',body(draft({unknown:nested}))],
   ['save nested scene unknown field',body(draft({scenes:[{...draft().scenes[0],unknown:nested}]}))]
  ];
  const results=[];
  for(const [label,input] of bad){const shallow=JSON.stringify(input);assert.equal(shallow.split(marker).length,2);const raw=shallow.replace(marker,literal);const response=await f.r(e,input,{},raw),payload=await response.json();results.push([label,response.status,payload.error]);}
  assert.deepEqual(results,bad.map(([label])=>[label,422,'validation_error']));
  assert.deepEqual(receipts(db),snapshot);assert.equal(historyCount(db),1);
  assert.deepEqual(await good(f.r,e,{action:'get',projectId:saved.id}),saved);
  assert.deepEqual(await good(f.r,e,{...original,operationId:original.operationId.toUpperCase()}),saved);
  assert.equal((await f.r(e,{...original,expectedRevision:2})).status,409);
  assert.deepEqual(receipts(db),snapshot);
 }finally{db.close();}
});
