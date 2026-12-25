import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {openStudioStore} from '../src/modules/estudio2/store.mjs';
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
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,20);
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
test('migração v19→v20 indexa o mesmo personagem sem duplicar e preserva backup/vínculos originais',async t=>{
 const dir=await folder(t),seed=seedV19(dir),store=openStudioStore(dir),db=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 try{
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,20);
  assert.deepEqual(store.handle({action:'get',projectId:seed.a}).draft,seed.one);
  assert.deepEqual(store.handle({action:'get',projectId:seed.b}).draft,seed.two);
  assert.deepEqual(db.prepare('SELECT * FROM studio_revisions ORDER BY project_id').all(),seed.rows);
  assert.throws(()=>store.handle(save(draft({...seed.c,description:'Alterado'}))),{code:'operation_conflict'});
  assert.ok(store.handle(save(draft(seed.c))).id);
  const name=(await readdir(dir)).find(v=>/^planejatech-before-v20-.*\.sqlite3$/.test(v));assert.ok(name);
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
