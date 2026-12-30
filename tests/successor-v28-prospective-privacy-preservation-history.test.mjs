// PROSPECTIVE v28 successor; historical source prospective-privacy-preservation-history.test.mjs remains byte-identical.
// Prospective local-only rights correction oracle. No legal or release gate.
// Real hypothetical v28 app/API, disposable SQLite fixtures, no external data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,mkdir,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),id=()=>randomUUID();
const release={schema:1,kind:'fixture',versionCode:100042,versionName:'6.5.100042-fixture',source:'1'.repeat(40)},endpoint='/api/privacy/rights',authority={authority:'institution_authorized',confirmed:true};
async function context(t){
 const dir=await mkdtemp(join(tmpdir(),'planeja-preservation-history-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release});
 const base=app.address,h={Origin:base,'Content-Type':'application/json'};
 const s=await fetch(base+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(s.status,200);
 const {sessionToken,csrfToken}=await s.json();
 async function request(path,body){return fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
 async function ok(path,body){const r=await request(path,body),result=await r.json();assert.equal(r.status,200,JSON.stringify(result));return result;}
 const l=await ok('/api/privacy');await ok('/api/profile',{operationId:id(),expectedRevision:0,fullName:'Docente fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:l.terms.version,sha256:l.terms.sha256,scopeSha256:l.release.scopeSha256}});
 const record=await ok(endpoint,{action:'createPreservation',...authority,operationId:id()});assert.equal(record.schema,28);
 const active=join(dir,'planejatech.sqlite3'),backup=join(dir,'planejatech-preservacao-'+record.backupId+'.sqlite3');
 return {dir,active,backup,record,request,ok};
}
function db(file,fn,readOnly=true){const con=new DatabaseSync(file,{readOnly});try{return fn(con);}finally{con.close();}}
const receipt=(f)=>db(f.active,d=>d.prepare('SELECT * FROM operations WHERE action=? AND operation_id=?').get('privacyPreservationCreate',f.record.backupId));
function changeReceipt(f,patch){db(f.active,d=>{const row=d.prepare('SELECT result_json FROM operations WHERE action=? AND operation_id=?').get('privacyPreservationCreate',f.record.backupId);assert.equal(d.prepare('UPDATE operations SET result_json=? WHERE action=? AND operation_id=?').run(JSON.stringify({...JSON.parse(row.result_json),...patch}),'privacyPreservationCreate',f.record.backupId).changes,1);},false);}
const verify=(r,hash=r.sha256)=>({action:'verifyPreservation',...authority,backupId:r.backupId,sha256:hash});
const restore=(r,op=id(),hash=r.sha256)=>({action:'restorePreservationCopy',...authority,backupId:r.backupId,sha256:hash,operationId:op});
async function denied(f,input,allowed=[422,503]){const r=await f.request(endpoint,input),body=await r.json();assert.ok(allowed.includes(r.status),JSON.stringify(body));}
async function unchanged(f,before,hash){assert.deepEqual(receipt(f),before);assert.equal(sha(await readFile(f.backup)),hash);}
test('hypothetical v28 verified preservation, exact duplicate restore and current-only new quota retain original receipt and bytes',async t=>{
 const f=await context(t),r=f.record,before=receipt(f);assert.equal(sha(await readFile(f.backup)),r.sha256);
 const op=id(),q=restore(r,op),a=await f.ok(endpoint,q),b=await f.ok(endpoint,q);assert.deepEqual(a,b);assert.equal(a.schema,28);assert.equal(a.activeReplaced,false);
 const out=join(f.dir,'planejatech-restauracao-'+op,'planejatech.sqlite3');assert.equal(sha(await readFile(out)),r.sha256);assert.equal(db(out,d=>d.prepare('PRAGMA user_version').get().user_version),28);
 const second=await f.ok(endpoint,{action:'createPreservation',...authority,operationId:id()});assert.equal(second.schema,28);await denied(f,{action:'createPreservation',...authority,operationId:id()},[422]);
 assert.deepEqual(await f.ok(endpoint,{action:'createPreservation',...authority,operationId:r.backupId}),r);assert.deepEqual(await f.ok(endpoint,verify(r)),r);assert.equal((await f.ok(endpoint,{action:'listPreservation',...authority})).length,2);await unchanged(f,before,r.sha256);
});
for(const schema of [25,29,26,27])test('tampered receipt schema '+schema+' and unchanged DB digest cannot verify or restore',async t=>{
 const f=await context(t),r=f.record;changeReceipt(f,{schema});const before=receipt(f);
 await denied(f,verify(r));await denied(f,restore(r));await unchanged(f,before,r.sha256);
 if(![26,27].includes(schema))await denied(f,{action:'listPreservation',...authority}); // known historical listing is not proof of integrity.
});
for(const schema of [25,29])test('unsupported '+schema+' remains denied even matching forged DB user_version and receipt digest',async t=>{
 const f=await context(t),r=f.record;db(f.backup,d=>d.exec('PRAGMA user_version='+schema),false);
 const bytes=await readFile(f.backup),hash=sha(bytes);changeReceipt(f,{schema,sha256:hash,bytes:bytes.length});const before=receipt(f);
 await denied(f,verify(r,hash));await denied(f,restore(r,id(),hash));await denied(f,{action:'listPreservation',...authority});await unchanged(f,before,hash);
});
test('known user_version with forged matching receipt hash but unexpected DDL cannot verify or restore',async t=>{
 const f=await context(t),r=f.record;db(f.backup,d=>{d.exec('CREATE TABLE unexpected_ddl(value TEXT)');assert.equal(d.prepare('PRAGMA user_version').get().user_version,28);assert.equal(d.prepare('PRAGMA quick_check').get().quick_check,'ok');},false);
 const bytes=await readFile(f.backup),hash=sha(bytes);changeReceipt(f,{sha256:hash,bytes:bytes.length});const before=receipt(f);
 await denied(f,verify(r,hash));await denied(f,restore(r,id(),hash));await unchanged(f,before,hash);
});
test('known version + matching forged digest + foreign-key corruption remains denied without rewrite',async t=>{
 const f=await context(t),r=f.record;db(f.backup,d=>{d.exec('PRAGMA foreign_keys=OFF');d.prepare('INSERT INTO terms_acceptances VALUES(1,?,?,?)').run('fixture-other','f'.repeat(64),'2026-01-02T03:04:05.000Z');d.exec('DELETE FROM teacher_profile');assert.ok(d.prepare('PRAGMA foreign_key_check').get());},false);
 const bytes=await readFile(f.backup),hash=sha(bytes);changeReceipt(f,{sha256:hash,bytes:bytes.length});const before=receipt(f);
 await denied(f,verify(r,hash));await denied(f,restore(r,id(),hash));await unchanged(f,before,hash);
});
test('unsafe preexisting restore folder/file and SQLite sidecars fail closed without deleting foreign files',async t=>{
 const f=await context(t),r=f.record,before=receipt(f);
 const op=id(),folder=join(f.dir,'planejatech-restauracao-'+op);await mkdir(folder,{mode:0o700});
 const foreign=join(folder,'not-ours.txt');await writeFile(foreign,'fictitious', {mode:0o600});
 await denied(f,restore(r,op));assert.equal(await readFile(foreign,'utf8'),'fictitious');
 if(process.platform!=='win32'){
  const op2=id(),folder2=join(f.dir,'planejatech-restauracao-'+op2);await symlink(f.dir,folder2);await denied(f,restore(r,op2));
 }
 const sidecar=f.backup+'-wal';await writeFile(sidecar,'fictitious sidecar',{mode:0o600});await denied(f,verify(r));await denied(f,restore(r));assert.equal(await readFile(sidecar,'utf8'),'fictitious sidecar');
 await unchanged(f,before,r.sha256);
});
test('valid restored bytes plus unrelated foreign file are not a clean isolated replay; preserve both files',async t=>{
 const f=await context(t),r=f.record,op=id(),q=restore(r,op),a=await f.ok(endpoint,q),before=receipt(f);assert.equal(a.schema,28);
 const folder=join(f.dir,'planejatech-restauracao-'+op),out=join(folder,'planejatech.sqlite3'),foreign=join(folder,'not-ours.txt');
 await writeFile(foreign,'fictitious unrelated',{mode:0o600});await denied(f,q);assert.equal(await readFile(foreign,'utf8'),'fictitious unrelated');assert.equal(sha(await readFile(out)),r.sha256);await unchanged(f,before,r.sha256);
});
test('unexpected fields in otherwise valid historical receipt never become public verification metadata',async t=>{
 const f=await context(t),r=f.record;changeReceipt(f,{unexpected:'fictitious confidential field'});const before=receipt(f);
 await denied(f,verify(r));await denied(f,restore(r));await denied(f,{action:'listPreservation',...authority});await unchanged(f,before,r.sha256);
});

test('forged known28 receipt and user_version cannot authenticate actual v27 DDL; genuine old bytes retained separately',async t=>{
 const {openDatabase:oldOpen,studioMigrations:oldMigrations}=await import('../../common-qa-candidate-0356/src/runtime/database.mjs');
 const {preservationStore:oldStore}=await import('../../common-qa-candidate-0356/src/modules/privacidade/backup.mjs');
 const {openDatabase,studioMigrations}=await import('../src/runtime/database.mjs');
 const {preservationStore}=await import('../src/modules/privacidade/backup.mjs');
 const dir=await mkdtemp(join(tmpdir(),'planeja-forged28-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const active=join(dir,'planejatech.sqlite3'),old=oldOpen(dir,{migrations:oldMigrations});let genuine;
 try{genuine=oldStore(dir,old).create(id());assert.equal(genuine.schema,27)}finally{old.close()}
 const originalPath=join(dir,'planejatech-preservacao-'+genuine.backupId+'.sqlite3'),original=await readFile(originalPath);assert.equal(sha(original),genuine.sha256);
 const current=openDatabase(dir,{migrations:studioMigrations});t.after(()=>current.close());
 const store=preservationStore(dir,current);assert.deepEqual(store.verify(genuine.backupId,genuine.sha256),genuine);
 const isolated=store.restoreCopy(genuine.backupId,genuine.sha256,id()),preserved=join(dir,'planejatech-restauracao-'+isolated.copyId,'planejatech.sqlite3');
 assert.deepEqual(await readFile(preserved),original);
 db(originalPath,d=>{d.exec('PRAGMA user_version=28');assert.equal(d.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='studio_presentation_slot'").get().n,0)},false);
 const altered=await readFile(originalPath),forged={...genuine,schema:28,sha256:sha(altered),bytes:altered.length};
 current.prepare('UPDATE operations SET result_json=? WHERE action=? AND operation_id=?').run(JSON.stringify(forged),'privacyPreservationCreate',genuine.backupId);
 const before=current.prepare('SELECT * FROM operations WHERE action=? AND operation_id=?').get('privacyPreservationCreate',genuine.backupId);
 assert.equal(store.list()[0].status,'registered_not_reverified');
 assert.throws(()=>store.verify(genuine.backupId,forged.sha256),{code:'storage_error'});
 assert.throws(()=>store.create(genuine.backupId),{code:'storage_error'});
 assert.throws(()=>store.restoreCopy(genuine.backupId,forged.sha256,id()),{code:'storage_error'});
 assert.deepEqual(current.prepare('SELECT * FROM operations WHERE action=? AND operation_id=?').get('privacyPreservationCreate',genuine.backupId),before);
 assert.deepEqual(await readFile(originalPath),altered);assert.deepEqual(await readFile(preserved),original);
});
