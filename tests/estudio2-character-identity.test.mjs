import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {openStudioStore} from '../src/modules/estudio2/store.mjs';
// Historically v20; active-store tests must match the exact approved current schema.
// Historical seed/version and backup content assertions remain fixed.
const activeVersion=studioMigrations.at(-1).version;
const activeBackup=name=>name.startsWith('planejatech-before-v'+activeVersion+'-')&&name.endsWith('.sqlite3');
const id=()=>randomUUID();
const char=(extra={})=>({id:id(),revision:1,name:'Luna fictícia',description:'Raposa alegre com laço roxo',style:'Aquarela',approvedAssetId:null,...extra});
const draft=(c,kind='video')=>({title:'Bosque fictício',age:'infantil-3',kind,theme:'Bosque',objectives:'Imaginação',scenes:kind==='video'?[{id:id(),text:'Cena fictícia',duration:3,background:'forest',characterVersionId:c.id,imageAssetId:null,motion:'still'}]:[],slides:kind==='slides'?[{id:id(),title:'Pergunta fictícia',text:'Qual a cor do laço?',imageAssetId:null,videoAssetId:null,characterVersionId:c.id,transition:'none',duration:6,audioAssetId:null,question:''}]:[],tracks:[],characters:[c]});
const save=(d,projectId=id(),expectedRevision=0)=>({action:'save',operationId:id(),projectId,expectedRevision,draft:d});
const receipts=db=>db.prepare("SELECT * FROM operations WHERE action >= 'studio2.' AND action < 'studio2/' ORDER BY action,operation_id").all();
async function folder(t){const dir=await mkdtemp(join(tmpdir(),'studio-character-v20-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;}

test('identidade global de personagem é imutável e reutilizável em filme e slides, edição cria identidade distinta',async t=>{
 const dir=await folder(t),store=openStudioStore(dir),db=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 try{
  const c=char(),movie=store.handle(save(draft(c))),slides=store.handle(save(draft(c,'slides')));
  assert.deepEqual(movie.draft.characters[0],slides.draft.characters[0]);assert.equal(movie.draft.scenes[0].characterVersionId,c.id);assert.equal(slides.draft.slides[0].characterVersionId,c.id);
  const before=receipts(db),projects=store.handle({action:'list'});
  for(const changed of [{...c,name:'Nome alterado'},{...c,description:'Outra aparência'},{...c,style:'Outro estilo'},{...c,revision:2}]){
   assert.throws(()=>store.handle(save(draft(changed))),{code:'operation_conflict'});
   assert.throws(()=>store.handle(save(draft(changed),movie.id,1)),{code:'operation_conflict'});
  }
  assert.deepEqual(receipts(db),before);assert.deepEqual(store.handle({action:'list'}),projects);
  const newC={...c,id:id(),revision:2,description:'Raposa alegre com laço azul'},next={...movie.draft,characters:[c,newC],scenes:[...movie.draft.scenes,{...movie.draft.scenes[0],id:id(),characterVersionId:newC.id}]};
  const changed=store.handle(save(next,movie.id,1));assert.equal(changed.revision,2);
  assert.equal(changed.draft.scenes[0].characterVersionId,c.id);assert.equal(changed.draft.scenes[1].characterVersionId,newC.id);
  assert.deepEqual(store.handle({action:'getRevision',projectId:movie.id,revision:1}),movie);
  assert.deepEqual(store.handle({action:'get',projectId:slides.id}),slides);
  const approved=store.handle({action:'approve',operationId:id(),projectId:movie.id,expectedRevision:2});
  const copied=store.handle({action:'duplicate',operationId:id(),projectId:id(),sourceId:movie.id,sourceRevision:2});
  assert.equal(approved.reviewed,true);assert.equal(copied.reviewed,false);assert.deepEqual(copied.draft.characters,approved.draft.characters);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,activeVersion);
 }finally{db.close();store.close();}
});
function seedV19(dir,conflicting=false){
 const c=char(),a=id(),b=id(),one=draft(c),two=draft(conflicting?{...c,description:'Conteúdo conflitante'}:c,'slides');
 const db=openDatabase(dir,{migrations:studioMigrations.slice(0,19)});
 try{
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,19);
  const put=db.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,1,NULL,?)'),rev=db.prepare('INSERT INTO studio_revisions VALUES(?,1,0,?)');
  for(const [project,d] of [[a,one],[b,two]]){const raw=JSON.stringify(d);put.run(project,raw);rev.run(project,raw);}
  return {c,a,b,one,two,rows:db.prepare('SELECT * FROM studio_revisions ORDER BY project_id').all()};
 }finally{db.close();}
}
test('migração v19→schema ativo indexa o mesmo personagem sem duplicar e preserva backup/vínculos originais',async t=>{
 const dir=await folder(t),seed=seedV19(dir),store=openStudioStore(dir),db=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 try{
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,activeVersion);
  assert.deepEqual(store.handle({action:'get',projectId:seed.a}).draft,seed.one);
  assert.deepEqual(store.handle({action:'get',projectId:seed.b}).draft,seed.two);
  assert.deepEqual(db.prepare('SELECT * FROM studio_revisions ORDER BY project_id').all(),seed.rows);
  assert.throws(()=>store.handle(save(draft({...seed.c,description:'Alterado'}))),{code:'operation_conflict'});
  assert.ok(store.handle(save(draft(seed.c))).id);
  const name=(await readdir(dir)).find(activeBackup);assert.ok(name);
  const backup=new DatabaseSync(join(dir,name),{readOnly:true});try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,19);assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(backup.prepare('SELECT * FROM studio_revisions ORDER BY project_id').all(),seed.rows);}finally{backup.close();}
 }finally{db.close();store.close();}
});
test('backfill v19 com identidade divergente bloqueia migração sem sobrescrever revisão nem usuário',async t=>{
 const dir=await folder(t),seed=seedV19(dir,true);
 assert.throws(()=>{const store=openStudioStore(dir);store.close();},{code:'storage_error'});
 const db=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});
 try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,19);assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(db.prepare('SELECT * FROM studio_revisions ORDER BY project_id').all(),seed.rows);assert.deepEqual(receipts(db),[]);}
 finally{db.close();}
});

test('v19→schema ativo preserva PNG original autorizado, aprovação, histórico e backup v19 restaurável',async t=>{
 const {createHash}=await import('node:crypto'),{copyFile,chmod}=await import('node:fs/promises');
 const dir=await folder(t),restoredDir=await folder(t),projectId=id(),assetId=id(),assetBytes=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082','hex'),assetHash=createHash('sha256').update(assetBytes).digest('hex');
 // Validate the actual fixture through the unchanged EC01 PNG parser,
 // then seed the historical v19 tables directly without prematurely migrating.
 const validationDir=await folder(t),validationStore=openStudioStore(validationDir),{openMediaStore}=await import('../src/modules/estudio2/assets.mjs'),validationMedia=openMediaStore(validationDir);
 try{const source=validationStore.handle(save({...draft(char()),characters:[],scenes:[]}));const pending=validationMedia.beginUpload({action:'begin',operationId:id(),projectId:source.id,kind:'image',mime:'image/png',bytes:assetBytes.length,sha256:assetHash,authorization:'authorized',provenance:'PNG fictício autorizado por professor'});validationMedia.appendChunk(pending.id,0,assetBytes);const valid=validationMedia.complete(pending.id);assert.equal(valid.status,'ready');assert.equal(valid.width,1);assert.equal(valid.height,1);assert.equal(valid.sha256,assetHash);}finally{validationMedia.close();validationStore.close();}
 const character=char({approvedAssetId:assetId}),one=draft(character),two={...one,title:'Revisão posterior fictícia'};
 let v19=openDatabase(dir,{migrations:studioMigrations.slice(0,19)}),sourceRows,sourceAsset;
 try{
  // Actual v19 schema, two historical revisions and the committed original.
  v19.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,2,2,?)').run(projectId,JSON.stringify(two));
  v19.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(projectId,JSON.stringify(one));
  v19.prepare('INSERT INTO studio_revisions VALUES(?,2,1,?)').run(projectId,JSON.stringify(two));
  v19.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received,width,height) VALUES(?,?,'image','image/png',?,?, 'authorized','PNG fictício autorizado por professor','ready',?,1,1)").run(assetId,projectId,assetBytes.length,assetHash,assetBytes.length);
  v19.prepare('INSERT INTO studio_asset_chunks VALUES(?,0,?)').run(assetId,assetBytes.subarray(0,20));v19.prepare('INSERT INTO studio_asset_chunks VALUES(?,20,?)').run(assetId,assetBytes.subarray(20));
  sourceRows=v19.prepare('SELECT * FROM studio_revisions ORDER BY revision').all();sourceAsset=v19.prepare('SELECT * FROM studio_assets WHERE id=?').get(assetId);
 }finally{v19.close();}
 const verify=async(folderName)=>{
  const store=openStudioStore(folderName),{openMediaStore}=await import('../src/modules/estudio2/assets.mjs'),media=openMediaStore(folderName),db=new DatabaseSync(join(folderName,'planejatech.sqlite3'),{readOnly:true});
  try{
   assert.equal(db.prepare('PRAGMA user_version').get().user_version,activeVersion);assert.deepEqual(db.prepare('SELECT * FROM studio_revisions ORDER BY revision').all(),sourceRows);assert.deepEqual(db.prepare('SELECT * FROM studio_assets WHERE id=?').get(assetId),sourceAsset);
   const current=store.handle({action:'get',projectId});assert.equal(current.reviewed,true);assert.equal(current.draft.characters[0].approvedAssetId,assetId);
   const historical=store.handle({action:'getRevision',projectId,revision:1});assert.equal(historical.reviewed,true);assert.deepEqual(historical.draft,one);
   assert.deepEqual(Buffer.from(media.read(assetId,0,assetBytes.length).data,'base64'),assetBytes);assert.equal(media.handle({action:'inspect',assetId}).sha256,assetHash);
  }finally{db.close();media.close();store.close();}
 };
 await verify(dir);
 const backup=(await readdir(dir)).find(activeBackup);assert.ok(backup);
 const copy=join(restoredDir,'planejatech.sqlite3');await copyFile(join(dir,backup),copy);if(process.platform!=='win32')await chmod(copy,0o600);
 const historicalDb=new DatabaseSync(copy,{readOnly:true});try{assert.equal(historicalDb.prepare('PRAGMA user_version').get().user_version,19);assert.deepEqual(historicalDb.prepare('SELECT * FROM studio_revisions ORDER BY revision').all(),sourceRows);assert.deepEqual(historicalDb.prepare('SELECT * FROM studio_assets WHERE id=?').get(assetId),sourceAsset);assert.deepEqual(Buffer.concat(historicalDb.prepare('SELECT bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset').all(assetId).map(r=>Buffer.from(r.bytes))),assetBytes);}finally{historicalDb.close();}
 await verify(restoredDir);
});
