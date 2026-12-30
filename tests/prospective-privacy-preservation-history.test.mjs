// Prospective local-only rights correction oracle. No legal or release gate.
// Real active-schema app/API, disposable SQLite fixtures, no external data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,mkdir,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {studioMigrations} from '../src/runtime/database.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),id=()=>randomUUID();
const schema=studioMigrations.at(-1).version;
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
 const record=await ok(endpoint,{action:'createPreservation',...authority,operationId:id()});assert.equal(record.schema,schema);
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
test('current-schema verified preservation, exact duplicate restore and current-only new quota retain original receipt and bytes',async t=>{
 const f=await context(t),r=f.record,before=receipt(f);assert.equal(sha(await readFile(f.backup)),r.sha256);
 const op=id(),q=restore(r,op),a=await f.ok(endpoint,q),b=await f.ok(endpoint,q);assert.deepEqual(a,b);assert.equal(a.schema,schema);assert.equal(a.activeReplaced,false);
 const out=join(f.dir,'planejatech-restauracao-'+op,'planejatech.sqlite3');assert.equal(sha(await readFile(out)),r.sha256);assert.equal(db(out,d=>d.prepare('PRAGMA user_version').get().user_version),schema);
 const second=await f.ok(endpoint,{action:'createPreservation',...authority,operationId:id()});assert.equal(second.schema,schema);await denied(f,{action:'createPreservation',...authority,operationId:id()},[422]);
 assert.deepEqual(await f.ok(endpoint,{action:'createPreservation',...authority,operationId:r.backupId}),r);assert.deepEqual(await f.ok(endpoint,verify(r)),r);assert.equal((await f.ok(endpoint,{action:'listPreservation',...authority})).length,2);await unchanged(f,before,r.sha256);
});
for(const invalidSchema of [25,schema+1,26])test('tampered receipt schema '+invalidSchema+' and unchanged DB digest cannot verify or restore',async t=>{
 const f=await context(t),r=f.record;changeReceipt(f,{schema:invalidSchema});const before=receipt(f);
 await denied(f,verify(r));await denied(f,restore(r));await unchanged(f,before,r.sha256);
 if(invalidSchema!==26)await denied(f,{action:'listPreservation',...authority}); // known historical listing is not proof of integrity.
});
for(const invalidSchema of [25,schema+1])test('unsupported '+invalidSchema+' remains denied even matching forged DB user_version and receipt digest',async t=>{
 const f=await context(t),r=f.record;db(f.backup,d=>d.exec('PRAGMA user_version='+invalidSchema),false);
 const bytes=await readFile(f.backup),hash=sha(bytes);changeReceipt(f,{schema:invalidSchema,sha256:hash,bytes:bytes.length});const before=receipt(f);
 await denied(f,verify(r,hash));await denied(f,restore(r,id(),hash));await denied(f,{action:'listPreservation',...authority});await unchanged(f,before,hash);
});
test('known user_version with forged matching receipt hash but unexpected DDL cannot verify or restore',async t=>{
 const f=await context(t),r=f.record;db(f.backup,d=>{d.exec('CREATE TABLE unexpected_ddl(value TEXT)');assert.equal(d.prepare('PRAGMA user_version').get().user_version,schema);assert.equal(d.prepare('PRAGMA quick_check').get().quick_check,'ok');},false);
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
 const f=await context(t),r=f.record,op=id(),q=restore(r,op),a=await f.ok(endpoint,q),before=receipt(f);assert.equal(a.schema,schema);
 const folder=join(f.dir,'planejatech-restauracao-'+op),out=join(folder,'planejatech.sqlite3'),foreign=join(folder,'not-ours.txt');
 await writeFile(foreign,'fictitious unrelated',{mode:0o600});await denied(f,q);assert.equal(await readFile(foreign,'utf8'),'fictitious unrelated');assert.equal(sha(await readFile(out)),r.sha256);await unchanged(f,before,r.sha256);
});
test('unexpected fields in otherwise valid historical receipt never become public verification metadata',async t=>{
 const f=await context(t),r=f.record;changeReceipt(f,{unexpected:'fictitious confidential field'});const before=receipt(f);
 await denied(f,verify(r));await denied(f,restore(r));await denied(f,{action:'listPreservation',...authority});await unchanged(f,before,r.sha256);
});
