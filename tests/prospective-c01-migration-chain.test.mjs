// Prospective test-only transition for C01-R12. Historical oracle is preserved
// unchanged. v22/23/24 are real migration prefixes; NEXT is not yet numbered.
// No production migration, no fake audio playback proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm,readdir,readFile,lstat,copyFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {openCompositionStore} from '../src/modules/estudio2/composition.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const oldOracle=await readFile(new URL('./estudio2-compose.test.mjs',import.meta.url));
assert.equal(sha(oldOracle),'1bbe1032c62d1eef67a74159c04bf0dcc447a2bdec475d5b1980c5ea28905d57');
const clipLine=oldOracle.toString().split('\n').find(x=>x.startsWith('const clipFixtures='));
assert.ok(clipLine&&clipLine.endsWith(';'));
const source=Buffer.from(JSON.parse(clipLine.slice('const clipFixtures='.length,-1))['calibration-720p-output.mp4'],'base64');
const hash=sha(source);
const prefix=version=>studioMigrations.filter(m=>m.version<=version);
const version=db=>db.prepare('PRAGMA user_version').get().user_version;
function healthy(db,v){
 assert.equal(version(db),v);assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
}
const tableNames=['studio_projects','studio_revisions','studio_composition_jobs','studio_composition_chunks','operations','essential_options','ui_preferences'];
function oldRows(db){return Object.fromEntries(tableNames.map(name=>[name,db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));}
function allHistory(db){
 const objects=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
 const rows={};for(const x of objects.filter(x=>x.type==='table')){
  assert.match(x.name,/^[a-zA-Z0-9_]+$/);
  rows[x.name]=db.prepare('SELECT * FROM "'+x.name+'" ORDER BY rowid').all();
 }
 return {objects,rows};
}
function historyUnchanged(db,expected){
 const actual=allHistory(db),obj=new Map(actual.objects.map(x=>[x.type+'|'+x.name,x]));
 for(const x of expected.objects)assert.deepEqual(obj.get(x.type+'|'+x.name),x,'historic schema object '+x.name);
 for(const [table,rows] of Object.entries(expected.rows))assert.deepEqual(actual.rows[table],rows,'historic table '+table);
}
async function privateBackup(path){
 const st=await lstat(path);assert.ok(st.isFile()&&!st.isSymbolicLink());assert.equal(st.nlink,1);
 if(process.platform!=='win32'){assert.equal(st.mode&0o777,0o600);if(typeof process.getuid==='function')assert.equal(st.uid,process.getuid());}
}
async function restoreBackup(path,start,history){
 const dir=await mkdtemp(join(tmpdir(),'c01-restore-fictional-'));
 try{
  const original=sha(await readFile(path)),copy=join(dir,'planejatech.sqlite3');await copyFile(path,copy);await chmod(copy,0o600);
  const db=openDatabase(dir,{migrations:prefix(start)});try{healthy(db,start);historyUnchanged(db,history);assert.deepEqual(allHistory(db),history);}finally{db.close();}
  assert.deepEqual(await backups(dir),[]);assert.equal(sha(await readFile(path)),original);
 }finally{await rm(dir,{recursive:true,force:true});}
}
async function seed(t){
 const dir=await mkdtemp(join(tmpdir(),'c01-r12-fictional-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const db=openDatabase(dir,{migrations:prefix(22)}),projectId=randomUUID(),jobId=randomUUID();
 const d={title:'Vídeo fictício QA',age:'infantil-3',kind:'video',theme:'Experiência fictícia',objectives:'Experimentar escuta e imaginação',scenes:[{id:randomUUID(),text:'História fictícia QA',duration:4,background:'plain',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]};
 const payload=JSON.stringify(d),snap=JSON.stringify({draft:d,assets:[],durationMs:4000}),result=JSON.stringify({width:1280,height:720,frameCount:96,durationMs:4000,videoCodec:'avc1',audioCodec:'mp4a',audioDurationMs:4021,audioPackets:189,format:'mp4-avc-aac',mime:'video/mp4',bytes:source.length,sha256:hash});
 try{
  healthy(db,22);
  db.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,1,1,?)').run(projectId,payload);
  db.prepare('INSERT INTO studio_revisions(project_id,revision,reviewed,payload_json) VALUES(?,1,1,?)').run(projectId,payload);
  db.prepare("INSERT INTO studio_composition_jobs(id,project_id,revision,snapshot_json,snapshot_hash,resolution,format,attempt,status,byte_count,received,sha256,result_json) VALUES(?,?,1,?,?,'720p','mp4-avc-aac',1,'completed',?,?,?,?)").run(jobId,projectId,snap,sha(Buffer.from(snap)),source.length,source.length,hash,result);
  db.prepare('INSERT INTO studio_composition_chunks VALUES(?,1,0,?)').run(jobId,source);
  return {dir,projectId,jobId,snap,rows:oldRows(db),history:allHistory(db)};
 }finally{db.close();}
}
async function backups(dir){return (await readdir(dir)).filter(x=>/^planejatech-before-v\d+-.*\.sqlite3$/.test(x)).sort();}
async function checkBackup(dir,targetVersion,start,rows,known,expectedHistory){
 const files=await backups(dir),matches=files.filter(x=>x.startsWith('planejatech-before-v'+targetVersion+'-'));
 assert.equal(matches.length,1);
 const file=join(dir,matches[0]);await privateBackup(file);const digest=sha(await readFile(file)),db=new DatabaseSync(file,{readOnly:true});
 let history;try{healthy(db,start);assert.deepEqual(oldRows(db),rows);history=allHistory(db);assert.deepEqual(history,expectedHistory);}finally{db.close();}
 await restoreBackup(file,start,history);
 assert.equal(sha(await readFile(file)),digest);
 for(const [old,expected] of known)assert.equal(sha(await readFile(join(dir,old))),expected,'prior backup must remain unchanged');
 known.set(matches[0],digest);return known;
}
function historyAt(dir,expectedVersion){
 const db=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});
 try{healthy(db,expectedVersion);return allHistory(db);}finally{db.close();}
}
async function stage(f,to,from,known){
 const before=historyAt(f.dir,from);
 const db=openDatabase(f.dir,{migrations:prefix(to)});
 try{healthy(db,to);assert.deepEqual(oldRows(db),f.rows);historyUnchanged(db,f.history);if(to>=23)assert.equal(db.prepare('SELECT count(*) n FROM studio_clip_metadata').get().n,0);if(to>=24)assert.equal(db.prepare('SELECT count(*) n FROM studio_presentation_exports').get().n,0);}
 finally{db.close();}
 return checkBackup(f.dir,to,from,f.rows,known,before);
}
async function reopenCompleted(f){
 const db=openCompositionStore(f.dir);
 try{
  const actual=db.handle({action:'status',jobId:f.jobId});assert.equal(actual.status,'completed');assert.equal(actual.snapshotHash,sha(Buffer.from(f.snap)));assert.deepEqual(actual.snapshot,JSON.parse(f.snap));
  const read=db.handle({action:'readOutput',jobId:f.jobId,attempt:1,offset:0,length:source.length});assert.deepEqual(Buffer.from(read.data,'base64'),source);assert.equal(read.sha256,hash);
 }finally{db.close();}
}
test('R12 historical prefix 22 to 23 retains exact old oracle data and before-v23 backup',async t=>{
 const f=await seed(t),known=new Map();await stage(f,23,22,known);
 assert.equal((await backups(f.dir)).length,1);
 // Do not invoke current composition entry point here: it opens latest schema;
 // the historical exact prefix and snapshot are the subject of this test.
 const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'),{readOnly:true});
 try{healthy(db,23);assert.equal(db.prepare('SELECT snapshot_json FROM studio_composition_jobs WHERE id=?').get(f.jobId).snapshot_json,f.snap);assert.deepEqual(Buffer.from(db.prepare('SELECT bytes FROM studio_composition_chunks WHERE job_id=?').get(f.jobId).bytes),source);}finally{db.close();}
});
test('R12 direct historical 22 to 24 preserves job and exact backup; reopen does not add backup',async t=>{
 const f=await seed(t),known=new Map();await stage(f,24,22,known);
 if(studioMigrations.at(-1).version===24){await reopenCompleted(f);assert.equal((await backups(f.dir)).length,1);}
 else assert.ok(studioMigrations.at(-1).version>24,'migration sequence is monotone');
 for(const [old,expected] of known)assert.equal(sha(await readFile(join(f.dir,old))),expected);
});
test('R12 staged 22 to 23 to 24 preserves both backups and exact job',async t=>{
 const f=await seed(t),known=new Map();await stage(f,23,22,known);await stage(f,24,23,known);
 assert.equal((await backups(f.dir)).length,2);
 if(studioMigrations.at(-1).version===24){await reopenCompleted(f);assert.equal((await backups(f.dir)).length,2);}
 for(const [old,expected] of known)assert.equal(sha(await readFile(join(f.dir,old))),expected);
});
for(const route of ['direct','staged'])test('C01-R12 '+route+' actual successor migration opens empty durable intent slot and preserves historical data',async t=>{
 const f=await seed(t),known=new Map();
 if(route==='staged'){await stage(f,23,22,known);await stage(f,24,23,known);}
 const initial=route==='direct'?22:24,before=historyAt(f.dir,initial);
 await reopenCompleted(f);
 const target=studioMigrations.at(-1).version;
 const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'),{readOnly:true});
 try{
  healthy(db,target);assert.deepEqual(oldRows(db),f.rows);historyUnchanged(db,before);
  assert.ok(target>24,'successor schema version must be assigned by actual integrated owner');
  assert.equal(db.prepare('SELECT count(*) n FROM studio_presentation_intents').get().n,0);
  assert.deepEqual(db.prepare('SELECT singleton,generation,active_intent_id FROM studio_presentation_slot').all().map(x=>({...x})),[{singleton:1,generation:0,active_intent_id:null}]);
 }finally{db.close();}
 await checkBackup(f.dir,target,initial,f.rows,known,before);
 assert.equal((await backups(f.dir)).length,route==='direct'?1:3);
 await reopenCompleted(f);
 assert.equal((await backups(f.dir)).length,route==='direct'?1:3);
 for(const [old,expected] of known)assert.equal(sha(await readFile(join(f.dir,old))),expected);
});

const archived=new URL('./fixtures/c01-migration/v24-generated.sqlite3',import.meta.url);
const provenance=JSON.parse(await readFile(new URL('./fixtures/c01-migration/v24-provenance.json',import.meta.url),'utf8'));
async function historicalPptxFixture(t){
 const {copyFile,chmod}=await import('node:fs/promises');
 assert.equal(sha(await readFile(archived)),provenance.fixtureSha256);
 assert.equal(provenance.version,24);
 const dir=await mkdtemp(join(tmpdir(),'c01-v24-archived-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'planejatech.sqlite3');await copyFile(archived,file);await chmod(file,0o600);
 const before=new DatabaseSync(file,{readOnly:true});
 let rows,history;
 try{
  healthy(before,24);history=allHistory(before);
  rows={...oldRows(before),studio_presentation_exports:before.prepare('SELECT * FROM studio_presentation_exports ORDER BY id').all()};
  assert.equal(rows.studio_presentation_exports.length,1);
  assert.equal(rows.operations.length,1);
  const [exportRow]=rows.studio_presentation_exports;
  assert.equal(exportRow.id,provenance.manifest.id);assert.equal(exportRow.project_id,provenance.projectId);
  assert.equal(exportRow.byte_count,provenance.manifest.bytes);assert.equal(exportRow.data.length,exportRow.byte_count);
  assert.equal(sha(exportRow.data),provenance.manifest.sha256);
  assert.equal(rows.operations[0].operation_id,provenance.operationId);
  assert.equal(rows.operations[0].action,'studio2.presentation.preparePresentation');
 }finally{before.close();}
 return {dir,file,rows,history};
}
const archivedRows=db=>({...oldRows(db),studio_presentation_exports:db.prepare('SELECT * FROM studio_presentation_exports ORDER BY id').all()});
test('R12 archived actual silent v24 PPTX and receipt fixture remains readable as historical SQLite data',async t=>{
 const f=await historicalPptxFixture(t),db=openDatabase(f.dir,{migrations:prefix(24)});
 try{healthy(db,24);assert.deepEqual(archivedRows(db),f.rows);assert.deepEqual(allHistory(db),f.history);}finally{db.close();}
 assert.deepEqual(await backups(f.dir),[]);
 // Only current baseline v24 has this old store contract; after migration,
 // historical preservation is checked through SQLite rather than accidentally
 // invoking a newer store and pretending it was the old implementation.
 if(studioMigrations.at(-1).version===24){
  const {openPresentationStore}=await import('../src/modules/estudio2/presentation.mjs'),store=openPresentationStore(f.dir);
  try{
   const read=store.handle({action:'readPresentation',exportId:provenance.manifest.id,offset:0,length:provenance.manifest.bytes});
   assert.deepEqual(Buffer.from(read.data,'base64'),Buffer.from(f.rows.studio_presentation_exports[0].data));
   assert.equal(read.sha256,provenance.manifest.sha256);
  }finally{store.close();}
  assert.deepEqual(historyAt(f.dir,24),f.history);
 }
 assert.equal(sha(await readFile(archived)),provenance.fixtureSha256);
});
test('C01-R12 v24 actual historical PPTX plus prepare receipt survive migration without creating an active intent or extra BLOB',async t=>{
 const f=await historicalPptxFixture(t);
 const {openPresentationStore}=await import('../src/modules/estudio2/presentation.mjs');
 // The real store entry opens the successor; do not call prepare to manufacture an intent.
 const store=openPresentationStore(f.dir);store.close();
 const target=studioMigrations.at(-1).version,db=new DatabaseSync(f.file,{readOnly:true});
 try{
  healthy(db,target);assert.deepEqual(archivedRows(db),f.rows);historyUnchanged(db,f.history);
  assert.ok(target>24,'successor schema version must be assigned by actual integrated owner');
  assert.equal(db.prepare('SELECT count(*) n FROM studio_presentation_intents').get().n,0);
  assert.deepEqual(db.prepare('SELECT singleton,generation,active_intent_id FROM studio_presentation_slot').all().map(x=>({...x})),[{singleton:1,generation:0,active_intent_id:null}]);
 }finally{db.close();}
 const files=await backups(f.dir);assert.equal(files.length,1);assert.ok(files[0].startsWith('planejatech-before-v'+target+'-'));
 const backupFile=join(f.dir,files[0]);await privateBackup(backupFile);const digest=sha(await readFile(backupFile)),backup=new DatabaseSync(backupFile,{readOnly:true});
 try{healthy(backup,24);assert.deepEqual(archivedRows(backup),f.rows);assert.deepEqual(allHistory(backup),f.history);}finally{backup.close();}
 await restoreBackup(backupFile,24,f.history);
 const reopened=openPresentationStore(f.dir);
 try{
  // Historical exact receipt never grants a new preparation under the retired path.
  // The source bytes remain durable; the new plan must bind any historical
  // read-only UI explicitly, and must NOT re-open an old intent.
  assert.throws(()=>reopened.handle({action:'preparePresentation',operationId:provenance.operationId,projectId:provenance.projectId,expectedRevision:1,format:'pptx',readerProfile:'libreoffice-compatible'}),e=>['operation_conflict','validation_error'].includes(e?.code));
 }finally{reopened.close();}
 const verify=new DatabaseSync(f.file,{readOnly:true});
 try{healthy(verify,target);historyUnchanged(verify,f.history);assert.deepEqual(archivedRows(verify),f.rows);assert.equal(verify.prepare('SELECT count(*) n FROM studio_presentation_intents').get().n,0);assert.deepEqual(verify.prepare('SELECT singleton,generation,active_intent_id FROM studio_presentation_slot').all().map(x=>({...x})),[{singleton:1,generation:0,active_intent_id:null}]);}finally{verify.close();}
 assert.equal(sha(await readFile(backupFile)),digest);
 assert.deepEqual(await backups(f.dir),files);
 assert.equal(sha(await readFile(archived)),provenance.fixtureSha256);
});
