import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { openCurriculumStore } from '../src/modules/curriculo/store.mjs';
const fixture={schoolYear:2027,segment:'fundamental',grade:5,className:'5º ano A fictício',subjectName:'Matemática'};
async function db(t){const dir=await mkdtemp(join(tmpdir(),'planeja-turmas-')); let store=openCurriculumStore(dir);t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true})});return {store,dir};}
test('salva turma e disciplina e repete igual sem duplicação',async t=>{
 const {store}=await db(t);const input={...fixture,operationId:randomUUID()};const a=store.saveClassAndSubject(input);const b=store.saveClassAndSubject(input);assert.deepEqual(b,a);assert.equal(store.listClassesAndSubjects().length,1);
});
test('reutilizar ID da operação com conteúdo diferente gera conflito sem alterar',async t=>{
 const {store}=await db(t);const input={...fixture,operationId:randomUUID()};store.saveClassAndSubject(input);assert.throws(()=>store.saveClassAndSubject({...input,className:'outra turma fictícia'}),{code:'operation_conflict'});assert.equal(store.listClassesAndSubjects().length,1);
});
test('campo obrigatório ausente não grava',async t=>{
 const {store}=await db(t);assert.throws(()=>store.saveClassAndSubject({...fixture,className:' ',operationId:randomUUID()}),{code:'validation_error'});assert.equal(store.listClassesAndSubjects().length,0);
});

test('reabertura do banco preserva turma, vínculo e recibo de operação',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-reopen-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const input={...fixture,operationId:randomUUID()};
 let first;
 const a=openCurriculumStore(dir);
 try{first=a.saveClassAndSubject(input);assert.equal(a.listClassesAndSubjects().length,1);}finally{a.close();}
 const b=openCurriculumStore(dir);
 try{assert.deepEqual(b.saveClassAndSubject(input),first);assert.equal(b.listClassesAndSubjects().length,1);}finally{b.close();}
});
test('duas conexões não duplicam turma nem sobrescrevem operação confirmada',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-duas-conexoes-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const a=openCurriculumStore(dir),b=openCurriculumStore(dir);
 try{
  const input={...fixture,operationId:randomUUID()},first=a.saveClassAndSubject(input);
  assert.deepEqual(b.saveClassAndSubject(input),first);
  assert.throws(()=>b.saveClassAndSubject({...input,className:'Reenvio alterado'}),{code:'operation_conflict'});
  assert.equal(a.listClassesAndSubjects().length,1);
 }finally{b.close();a.close();}
});
test('novas operações repetindo a mesma turma e matéria reutilizam os vínculos',async t=>{
 const {store}=await db(t);
 const first=store.saveClassAndSubject({...fixture,operationId:randomUUID()});
 const second=store.saveClassAndSubject({...fixture,operationId:randomUUID()});
 assert.deepEqual(second,first);assert.equal(store.listClassesAndSubjects().length,1);
});
test('SQLite bloqueado por outra conexão não confirma gravação, permanece íntegro e permite retomar',async t=>{
 const {store,dir}=await db(t);
 const {DatabaseSync}=await import('node:sqlite');
 const initial=store.saveClassAndSubject({...fixture,operationId:randomUUID()});
 const blocker=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 const input={...fixture,className:'5º ano B fictício',operationId:randomUUID()};
 try{
  blocker.exec('BEGIN IMMEDIATE');
  assert.throws(()=>store.saveClassAndSubject(input));
  blocker.exec('ROLLBACK');
  assert.equal(store.listClassesAndSubjects().length,1);
  assert.equal(blocker.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  assert.equal(blocker.prepare('PRAGMA foreign_key_check').all().length,0);
  assert.deepEqual(store.saveClassAndSubject({...fixture,operationId:randomUUID()}),initial);
  const next=store.saveClassAndSubject(input);assert.notEqual(next.classId,initial.classId);
  assert.equal(store.listClassesAndSubjects().length,2);
 }finally{try{blocker.exec('ROLLBACK')}catch{}blocker.close()}
});
test('symlink pendente do arquivo SQLite nunca cria alvo externo',async t=>{
 const {symlink,access}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'planeja-dangling-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const data=join(root,'dados');await (await import('node:fs/promises')).mkdir(data,{mode:0o700});
 const target=join(root,'nao-criar.sqlite3');
 await symlink(target,join(data,'planejatech.sqlite3'),'file');
 assert.throws(()=>openCurriculumStore(data),{code:'storage_error'});
 await assert.rejects(access(target));
});
test('sidecar SQLite com link é rejeitado antes de ler ou modificar sentinel',async t=>{
 const {symlink,mkdir,writeFile,readFile}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'planeja-sidecar-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const data=join(root,'dados');await mkdir(data,{mode:0o700});
 const sentinel=join(root,'sentinel');await writeFile(sentinel,'intacto');
 await symlink(sentinel,join(data,'planejatech.sqlite3-journal'),'file');
 assert.throws(()=>openCurriculumStore(data),{code:'storage_error'});
 assert.equal(await readFile(sentinel,'utf8'),'intacto');
});
test('diretório existente com acesso compartilhado não é considerado privado no POSIX',async t=>{
 const {chmod}=await import('node:fs/promises');
 const dir=await mkdtemp(join(tmpdir(),'planeja-shared-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 if(process.platform!=='win32'){
  await chmod(dir,0o755);
  assert.throws(()=>openCurriculumStore(dir),{code:'storage_error'});
 }
});
test('falha depois de inserir turma/discip disciplina não deixa gravação parcial',async t=>{
 const {store,dir}=await db(t);const {DatabaseSync}=await import('node:sqlite');
 const external=new DatabaseSync(join(dir,'planejatech.sqlite3'));
 try{
  external.exec("CREATE TRIGGER fixture_abort BEFORE INSERT ON operations BEGIN SELECT RAISE(ABORT,'fixture failure'); END;");
  const payload={...fixture,operationId:randomUUID()};
  assert.throws(()=>store.saveClassAndSubject(payload));assert.equal(store.listClassesAndSubjects().length,0);
  for(const table of ['classes','subjects','class_subjects','operations'])assert.equal(external.prepare('SELECT COUNT(*) AS count FROM '+table).get().count,0);
  external.exec('DROP TRIGGER fixture_abort');store.saveClassAndSubject(payload);assert.equal(store.listClassesAndSubjects().length,1);
 }finally{external.close()}
});
test('coordenador de migração preserva versão anterior em falha e permite evolução sem alterar módulo currículo',async t=>{
 const {openDatabase,curriculumMigrations}=await import('../src/runtime/database.mjs');
 const dir=await mkdtemp(join(tmpdir(),'planeja-migrate-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const data={...fixture,operationId:randomUUID()};
 const original=openCurriculumStore(dir);const saved=original.saveClassAndSubject(data);original.close();
 const migrations=[...curriculumMigrations,{version:2,sql:'CREATE TABLE fixture_periods(id TEXT PRIMARY KEY); INSERT INTO missing_table VALUES(1);'}];
 assert.throws(()=>openDatabase(dir,{migrations}),{code:'storage_error'});
 const old=openDatabase(dir);assert.equal(old.prepare('PRAGMA user_version').get().user_version,1);assert.equal(old.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='fixture_periods'").get().n,0);old.close();
 const next=[...curriculumMigrations,{version:2,sql:'CREATE TABLE fixture_periods(id TEXT PRIMARY KEY);'}];
 const upgraded=openCurriculumStore(dir,{migrations:next});assert.deepEqual(upgraded.saveClassAndSubject(data),saved);assert.equal(upgraded.listClassesAndSubjects().length,1);upgraded.close();
 const current=openDatabase(dir,{migrations:next});assert.equal(current.prepare('PRAGMA user_version').get().user_version,2);current.close();
 assert.throws(()=>openDatabase(dir),{code:'storage_error'});
});
