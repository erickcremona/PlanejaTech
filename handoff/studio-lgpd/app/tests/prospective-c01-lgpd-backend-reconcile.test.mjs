// Test-only consultation. Genuine v24 PPTX storage fixture and actual R4 v26
// application, never a formal C01 NEXT migration, no real data or media playback.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,copyFile,chmod,readFile,readdir,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const fixture=new URL('./fixtures/c01-migration/v24-generated.sqlite3',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('./fixtures/c01-migration/v24-provenance.json',import.meta.url)));
const release={schema:1,kind:'fixture',versionCode:100042,versionName:'6.5.100042-fixture',source:'1'.repeat(40)};
const own={authority:'local_profile_owner',confirmed:true},institution={authority:'institution_authorized',confirmed:true};
async function newDir(t){const dir=await mkdtemp(join(tmpdir(),'planeja-c01-lgpd-'));t.after(()=>rm(dir,{recursive:true,force:true}));assert.equal(sha(await readFile(fixture)),manifest.fixtureSha256);await copyFile(fixture,join(dir,'planejatech.sqlite3'));await chmod(join(dir,'planejatech.sqlite3'),0o600);return dir;}
function dbread(file,fn){const db=new DatabaseSync(file,{readOnly:true});try{db.exec('PRAGMA query_only=ON; PRAGMA foreign_keys=ON;');assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);return fn(db);}finally{db.close();}}
function historical(file){return dbread(file,d=>{
 const row=d.prepare('SELECT * FROM studio_presentation_exports WHERE id=?').get(manifest.manifest.id);assert.ok(row);
 assert.equal(row.sha256,manifest.manifest.sha256);assert.equal(row.byte_count,manifest.manifest.bytes);assert.equal(row.data.length,row.byte_count);assert.equal(sha(row.data),row.sha256);
 const project=d.prepare('SELECT * FROM studio_projects WHERE id=?').get(manifest.projectId),revisions=d.prepare('SELECT * FROM studio_revisions WHERE project_id=? ORDER BY revision').all(manifest.projectId),receipt=d.prepare('SELECT * FROM operations WHERE operation_id=?').get(manifest.operationId);
 assert.ok(project&&revisions.length&&receipt);return {row,project,revisions,receipt};
});}
async function migrate(dir,v){
 const before=(await readdir(dir)).filter(x=>x.startsWith('planejatech-before-v'));
 const old=dbread(join(dir,'planejatech.sqlite3'),d=>d.prepare('PRAGMA user_version').get().user_version);
 const db=openDatabase(dir,{migrations:studioMigrations.slice(0,v)});try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,v);}finally{db.close();}
 const added=(await readdir(dir)).filter(x=>x.startsWith('planejatech-before-v')&&!before.includes(x));assert.equal(added.length,1);assert.match(added[0],new RegExp('^planejatech-before-v'+v+'-'));
 const file=join(dir,added[0]),hash=sha(await readFile(file));assert.equal(dbread(file,d=>d.prepare('PRAGMA user_version').get().user_version),old);if(process.platform!=='win32')assert.equal((await stat(file)).mode&0o077,0);
 return {file,hash,old};
}
async function session(app){
 const h={Origin:app.address,'Content-Type':'application/json'};
 const response=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(response.status,200);
 const {sessionToken,csrfToken}=await response.json();
 async function request(path,body){return fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
 async function good(path,body){const r=await request(path,body);const result=await r.json();assert.equal(r.status,200,JSON.stringify(result));return result;}
 return {request,good};
}
const acceptance=l=>({accepted:true,version:l.terms.version,sha256:l.terms.sha256,...(l.release?{scopeSha256:l.release.scopeSha256}:{})});
async function openR4(dir){
 const root=process.env.HISTORICAL_R4_ROOT;assert.ok(root,'exact recovered R4 root required');
 const modules=['src/runtime/database.mjs','src/runtime/local-app.mjs','src/modules/estudio2/store.mjs'];
 const pins=['b0d644c2756d24eefa8b484d05bb3a76acf5ec91fcce93ebf3b8184911589ced','4beefe1a08777e1f3a2d166b6d0ea75df78d263a217b98ddc4131247fd6a2e1c','c17090fe6cbfb81875fa1d258b8eb59219174ca583fd11584b939ddffd2de5e7'];
 for(let i=0;i<modules.length;i++)assert.equal(sha(await readFile(join(root,modules[i]))),pins[i]);
 const mod=await import(pathToFileURL(resolve(root,modules[1])).href);return mod.startLocalApplication({dataDirectory:dir});
}
async function profileR4(h){
 const legal=await h.good('/api/privacy');
 return h.good('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:acceptance(legal)});
}
test('prospective common schema: actual historical v24 BLOB/receipt, direct24→27 and stages24→25→26→27 preserve byte-identical payload and authentic backup schemas',async t=>{
 assert.equal(studioMigrations.at(-1).version,27);
 for(const stages of [[27],[25,26,27]]){
  const dir=await newDir(t),file=join(dir,'planejatech.sqlite3'),original=historical(file),backups=[];
  for(const v of stages){const b=await migrate(dir,v);backups.push(b);assert.deepEqual(historical(b.file),original);assert.deepEqual(historical(file),original);}
  assert.deepEqual(backups.map(x=>x.old),stages.length===1?[24]:[24,25,26]);
  for(const b of backups)assert.equal(sha(await readFile(b.file)),b.hash);
  const app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release});
  try{const h=await session(app),l=await h.good('/api/privacy');
   assert.notEqual(l.status,'accepted');assert.equal((await h.request('/api/studio2',{action:'get',projectId:manifest.projectId})).status,428);
  }finally{await app.close();}
  assert.deepEqual(historical(file),original);
 }
});
test('prospective common schema: genuine R4 profile and legal receipt preserve identity across v26→27; own rights available before new terms, studio blocked',async t=>{
 const dir=await newDir(t),file=join(dir,'planejatech.sqlite3'),original=historical(file);
 let app=await openR4(dir),old;try{const h=await session(app);await profileR4(h);old=await h.good('/api/privacy/rights',{action:'readOwnProfile',...own});}finally{await app.close();}
 const priorRows=dbread(file,d=>({profile:d.prepare('SELECT * FROM teacher_profile').all(),terms:d.prepare('SELECT * FROM terms_acceptances').all()}));assert.equal(priorRows.terms.length,1);
 app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release});
 try{const h=await session(app),l=await h.good('/api/privacy');assert.equal(l.status,'acceptance_required');
  assert.equal((await h.request('/api/studio2',{action:'get',projectId:manifest.projectId})).status,428);
  const pending=await h.good('/api/privacy/rights',{action:'readOwnProfile',...own});assert.deepEqual(pending.profile,old.profile);assert.deepEqual(pending.acceptances,old.acceptances);
  await h.good('/api/privacy/accept',acceptance(l));const current=await h.good('/api/privacy/rights',{action:'readOwnProfile',...own});assert.deepEqual(current.acceptances,old.acceptances);assert.equal(current.releaseAcceptances.length,1);
  const p=await h.good('/api/studio2',{action:'get',projectId:manifest.projectId});assert.equal(p.id,manifest.projectId);assert.equal(p.revision,original.project.revision);
  assert.deepEqual(historical(file),original);
  assert.deepEqual(dbread(file,d=>({profile:d.prepare('SELECT * FROM teacher_profile').all(),terms:d.prepare('SELECT * FROM terms_acceptances').all()})),priorRows);
 }finally{await app.close();}
});
for(const operation of ['list','verify','replay','restore'])test('prospective RED historical R4 verified preservation '+operation+' after v27 acceptance without rewriting receipt or backup',async t=>{
 const dir=await newDir(t),file=join(dir,'planejatech.sqlite3');let app=await openR4(dir),record;
 try{const h=await session(app);await profileR4(h);record=await h.good('/api/privacy/rights',{action:'createPreservation',...institution,operationId:randomUUID()});assert.equal(record.schema,26);assert.deepEqual(await h.good('/api/privacy/rights',{action:'verifyPreservation',...institution,backupId:record.backupId,sha256:record.sha256}),record);}finally{await app.close();}
 const backup=join(dir,'planejatech-preservacao-'+record.backupId+'.sqlite3');assert.equal(sha(await readFile(backup)),record.sha256);
 const receipt=()=>dbread(file,d=>d.prepare('SELECT * FROM operations WHERE action=? AND operation_id=?').get('privacyPreservationCreate',record.backupId)),before=receipt();
 app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release});
 try{const h=await session(app),l=await h.good('/api/privacy');await h.good('/api/privacy/accept',acceptance(l));
  // Each independently fails: backup.mjs requires receipt schema === current schema.
  if(operation==='list'){
   const list=await h.good('/api/privacy/rights',{action:'listPreservation',...institution});assert.ok(list.some(x=>x.backupId===record.backupId&&x.schema===26&&x.sha256===record.sha256));
  }else if(operation==='verify')assert.deepEqual(await h.good('/api/privacy/rights',{action:'verifyPreservation',...institution,backupId:record.backupId,sha256:record.sha256}),record);
  else if(operation==='replay')assert.deepEqual(await h.good('/api/privacy/rights',{action:'createPreservation',...institution,operationId:record.backupId}),record);
  else{
   const operationId=randomUUID(),restored=await h.good('/api/privacy/rights',{action:'restorePreservationCopy',...institution,backupId:record.backupId,sha256:record.sha256,operationId});
   assert.equal(restored.copyId,operationId);assert.equal(restored.schema,26);assert.equal(restored.activeReplaced,false);assert.equal(restored.sha256,record.sha256);
   const copy=join(dir,'planejatech-restauracao-'+operationId,'planejatech.sqlite3');assert.equal(sha(await readFile(copy)),record.sha256);assert.equal(dbread(copy,d=>d.prepare('PRAGMA user_version').get().user_version),26);
   assert.equal(dbread(file,d=>d.prepare('PRAGMA user_version').get().user_version),27);
  }
 }finally{await app.close();assert.equal(sha(await readFile(backup)),record.sha256);assert.deepEqual(receipt(),before);}
});
