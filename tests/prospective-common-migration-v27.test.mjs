// Prospective reconciliation baseline only. Preserve both earlier historical
// v22/v23→v24 tests unchanged; actual current v27 prefix has a distinct backup.
// This is storage/compatible silent output, no reader/audio/native proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,readdir,readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {openPresentationStore} from '../src/modules/estudio2/presentation.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
for(const initial of [22,23])test('common baseline v27 direct migration from authentic v'+initial+' preserves reviewed slide, exact backup and separate compatible silent PPTX',async t=>{
 assert.equal(studioMigrations.at(-1).version,27,'historical common baseline, do not retarget future C01 silently');
 const dir=await mkdtemp(join(tmpdir(),'planeja-common-v27-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const projectId=randomUUID(),draft={title:'Histórico fictício',age:'infantil-3',kind:'slides',theme:'História',objectives:'Fictícios',scenes:[],tracks:[],characters:[],notes:'',materials:[],slides:[{id:randomUUID(),title:'Quadro histórico',text:'Texto histórico',imageAssetId:null,videoAssetId:null,characterVersionId:null,transition:'none',duration:4,audioAssetId:null,question:''}]},payload=JSON.stringify(draft);
 const old=openDatabase(dir,{migrations:studioMigrations.slice(0,initial)});
 try{assert.equal(old.prepare('PRAGMA user_version').get().user_version,initial);old.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(projectId,payload);old.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(projectId,payload);}finally{old.close();}
 const store=openPresentationStore(dir);let ready,bytes;
 try{
  ready=store.handle({action:'preparePresentation',operationId:randomUUID(),projectId,expectedRevision:1,format:'pptx',readerProfile:'libreoffice-compatible'});
  assert.equal(ready.status,'ready');assert.ok(ready.bytes>0&&ready.bytes<=256*1024);
  const read=store.handle({action:'readPresentation',exportId:ready.id,offset:0,length:ready.bytes});bytes=Buffer.from(read.data,'base64');
  assert.equal(sha(bytes),ready.sha256);assert.equal(read.sha256,ready.sha256);
 }finally{store.close();}
 const files=(await readdir(dir)).filter(n=>/^planejatech-before-v\d+-.*\.sqlite3$/.test(n));assert.equal(files.length,1);assert.match(files[0],/^planejatech-before-v27-/);
 const file=join(dir,files[0]),digest=sha(await readFile(file)),stats=await lstat(file);
 assert.ok(stats.isFile()&&!stats.isSymbolicLink());assert.equal(stats.nlink,1);
 if(process.platform!=='win32'){assert.equal(stats.mode&0o777,0o600);assert.equal(stats.uid,process.getuid());}
 const backup=new DatabaseSync(file,{readOnly:true});
 try{
  assert.equal(backup.prepare('PRAGMA user_version').get().user_version,initial);
  assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(backup.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(backup.prepare('SELECT payload_json FROM studio_revisions WHERE project_id=?').get(projectId).payload_json,payload);
  assert.equal(backup.prepare("SELECT count(*) n FROM sqlite_master WHERE name='studio_presentation_exports'").get().n,0);
 }finally{backup.close();}
 const active=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});
 try{
  assert.equal(active.prepare('PRAGMA user_version').get().user_version,27);
  assert.equal(active.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(active.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(active.prepare('SELECT payload_json FROM studio_projects WHERE id=?').get(projectId).payload_json,payload);
  const rows=active.prepare('SELECT * FROM studio_presentation_exports').all();assert.equal(rows.length,1);assert.equal(rows[0].id,ready.id);assert.equal(rows[0].sha256,ready.sha256);assert.deepEqual(Buffer.from(rows[0].data),bytes);
 }finally{active.close();}
 assert.equal(sha(await readFile(file)),digest);
});
