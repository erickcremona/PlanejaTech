// PROSPECTIVE v28 successor; historical source prospective-privacy-preservation-durability.test.mjs remains byte-identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {preservationStore} from '../src/modules/privacidade/backup.mjs';
const action='privacyPreservationCreate',limit=512*1024*1024;
function ctx(t){
 const dir=fs.mkdtempSync(join(tmpdir(),'preservation-stage-')),db=openDatabase(dir,{migrations:studioMigrations});
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})});
 const id=randomUUID(),file=join(dir,'planejatech-preservacao-'+id+'.sqlite3'),active=join(dir,'planejatech.sqlite3');
 const count=()=>db.prepare('SELECT count(*) AS n FROM operations WHERE action=? AND operation_id=?').get(action,id).n;
 return {dir,db,id,file,active,count};
}
function instrument(db,prepare,exec){
 return {prepare:sql=>prepare(sql,db.prepare(sql)),exec:sql=>{exec?.(sql);return db.exec(sql)}};
}
test('private oversize active DB fails exact quota before invoking VACUUM or creating a copy',t=>{
 const f=ctx(t);let vacuum=0;
 const p=instrument(f.db,(sql,stmt)=>{if(sql==='VACUUM INTO ?')vacuum++;return stmt;});
 // Disposable sparse extension, not a 512MiB memory allocation.
 const size=fs.statSync(f.active).size;fs.truncateSync(f.active,limit+1);
 try{
  assert.throws(()=>preservationStore(f.dir,p).create(f.id),{code:'validation_error',field:'preservation_quota'});
  assert.equal(vacuum,0);assert.equal(fs.existsSync(f.file),false);assert.equal(f.count(),0);
 }finally{fs.truncateSync(f.active,size)}
});
test('real valid VACUUM and verified snapshot precede receipt statement constraint failure; rollback removes only owned copy',t=>{
 const f=ctx(t),foreign=join(f.dir,'unrelated.txt');fs.writeFileSync(foreign,'foreign',{mode:0o600});let vacuum=0,attempt=0,rollback=0,constraint=false;
 const p=instrument(f.db,(sql,stmt)=>{
  if(sql==='VACUUM INTO ?')return {run:(...args)=>{const result=stmt.run(...args);vacuum++;return result;}};
  if(sql.startsWith('INSERT INTO operations(action,operation_id,payload_hash,result_json)'))return {run:(...args)=>{
   attempt++;assert.equal(vacuum,1);
   const b=new DatabaseSync(f.file,{readOnly:true});try{assert.equal(b.prepare('PRAGMA integrity_check(1)').get().integrity_check,'ok');assert.equal(b.prepare('PRAGMA user_version').get().user_version,28)}finally{b.close()}
   assert.equal(args[0],action);assert.equal(args[1],f.id);assert.equal(JSON.parse(args[3]).status,'verified_private_copy');
   // Force a genuine NOT NULL constraint violation at the real INSERT, keeping
   // the actual SQLite schema and real snapshot unchanged up to this stage.
   args[2]=null;try{return stmt.run(...args)}catch(error){constraint=error?.code==='ERR_SQLITE_ERROR'&&/NOT NULL constraint failed: operations.payload_hash/.test(error.message);throw error;}
  }};
  return stmt;
 },sql=>{if(sql==='ROLLBACK')rollback++});
 assert.throws(()=>preservationStore(f.dir,p).create(f.id),{code:'storage_error'});
 assert.equal(vacuum,1);assert.equal(attempt,1);assert.equal(constraint,true);assert.equal(rollback,1);assert.equal(f.count(),0);
 assert.equal(fs.existsSync(f.file),false);assert.equal(fs.readFileSync(foreign,'utf8'),'foreign');
});
test('Linux fsyncs containing directory before inserting the durable preservation receipt',{skip:process.platform!=='linux'},t=>{
 const f=ctx(t),events=[],original=fs.fsyncSync;
 const p=instrument(f.db,(sql,stmt)=>{
  if(sql.startsWith('INSERT INTO operations(action,operation_id,payload_hash,result_json)'))return {run:(...args)=>{events.push('receipt');return stmt.run(...args)}};
  return stmt;
 });
 fs.fsyncSync=fd=>{const stat=fs.fstatSync(fd);events.push(stat.isDirectory()?'directory':'file');return original(fd);};syncBuiltinESMExports();
 try{const r=preservationStore(f.dir,p).create(f.id);assert.equal(r.backupId,f.id);assert.equal(f.count(),1)}
 finally{fs.fsyncSync=original;syncBuiltinESMExports()}
 assert.deepEqual(events,['file','directory','receipt']);
});
test('Linux directory fsync failure prevents receipt and removes only the new owned copy',{skip:process.platform!=='linux'},t=>{
 const f=ctx(t),foreign=join(f.dir,'unrelated.txt');fs.writeFileSync(foreign,'foreign',{mode:0o600});
 const original=fs.fsyncSync;let directory=0;
 fs.fsyncSync=fd=>{if(fs.fstatSync(fd).isDirectory()){directory++;throw Object.assign(new Error('simulated fsync error'),{code:'EIO'})}return original(fd)};syncBuiltinESMExports();
 try{assert.throws(()=>preservationStore(f.dir,f.db).create(f.id));}
 finally{fs.fsyncSync=original;syncBuiltinESMExports()}
 assert.equal(directory,1);assert.equal(f.count(),0);assert.equal(fs.existsSync(f.file),false);assert.equal(fs.readFileSync(foreign,'utf8'),'foreign');
});

test('existing same-target uncommitted file is not overwritten or deleted',t=>{
 const f=ctx(t),bytes=Buffer.from('foreign uncommitted copy');fs.writeFileSync(f.file,bytes,{mode:0o600});let vacuum=0;
 const p=instrument(f.db,(sql,stmt)=>{if(sql==='VACUUM INTO ?')vacuum++;return stmt;});
 assert.throws(()=>preservationStore(f.dir,p).create(f.id),{code:'validation_error',field:'backup_uncommitted'});
 assert.equal(vacuum,0);assert.deepEqual(fs.readFileSync(f.file),bytes);assert.equal(f.count(),0);
});
