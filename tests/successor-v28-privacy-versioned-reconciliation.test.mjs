// PROSPECTIVE v28 successor; historical source privacy-versioned-reconciliation.test.mjs remains byte-identical.
// Additional isolated R12 oracle coverage. Original historical assertions remain untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations,appMigrations} from '../src/runtime/database.mjs';
import {openDatabase as historicalOpen,studioMigrations as historicalMigrations} from '../../common-qa-candidate-0356/src/runtime/database.mjs';
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const profile=extra=>({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,...extra});
const consent=l=>({accepted:true,version:l.terms.version,sha256:l.terms.sha256,scopeSha256:l.release.scopeSha256});
async function setup(t,{base=0}={}){
 const dir=await mkdtemp(join(tmpdir(),'planeja-version-oracle-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 if(base===2){const s=openCurriculumStore(dir,{migrations:appMigrations.slice(0,2)});try{s.saveClassAndSubject({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia legada',subjectName:'Matemática'})}finally{s.close()}}
 if(base===25){const db=historicalOpen(dir,{migrations:historicalMigrations.filter(m=>m.version<=25)});try{db.exec("INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,1,'Docente Fictício QA','QA','Docente','',0)") }finally{db.close()}}
 async function start(code=100042,options={}){
  await app?.close();app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release(code),...options});
  const h={Origin:app.address,'Content-Type':'application/json'};const auth=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(auth.status,200);const {sessionToken,csrfToken,...session}=await auth.json();
  const r=(path,body,extra={})=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {r,session,address:app.address,legal:async()=>{const x=await r('/api/privacy');assert.equal(x.status,200);return x.json()}};
 }
 const db=()=>openDatabase(dir,{migrations:studioMigrations});
 function inspect(fn){const d=db();try{return fn(d)}finally{d.close()}}
 function count(d,table){return d.prepare('SELECT count(*) n FROM '+table).get().n}
 return {dir,start,inspect,count};
}
test('v25 profile migrates directly to v28 with unchanged backup; refusal and failed receipt preserve original; same version restarts without new receipt',async t=>{
 const f=await setup(t,{base:25});let s=await f.start(),l=await s.legal(),a=consent(l);
 assert.equal(l.status,'acceptance_required');assert.equal(l.existingProfile,true);assert.equal(JSON.stringify(l).includes('Docente Fictício QA'),false);
 for(const path of ['/api/profile','/api/plans'])assert.equal((await s.r(path)).status,428);
 const before=f.inspect(d=>d.prepare('SELECT * FROM teacher_profile').get());
 const backups=(await readdir(f.dir)).filter(n=>n.startsWith('planejatech-before-v28-'));assert.equal(backups.length,1);
 const path=join(f.dir,backups[0]),sha=b=>createHash('sha256').update(b).digest('hex'),hash=sha(await readFile(path)),backup=new DatabaseSync(path,{readOnly:true});try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,25);assert.deepEqual(backup.prepare('SELECT * FROM teacher_profile').get(),before)}finally{backup.close()}
 assert.equal((await s.r('/api/privacy/accept',{...a,accepted:false})).status,422);
 f.inspect(d=>d.exec("CREATE TRIGGER qa_reject_reaccept BEFORE INSERT ON release_terms_acceptances BEGIN SELECT RAISE(ABORT,'fixture reaccept'); END"));
 assert.equal((await s.r('/api/privacy/accept',a)).status,503);
 f.inspect(d=>{assert.deepEqual(d.prepare('SELECT * FROM teacher_profile').get(),before);assert.equal(f.count(d,'release_terms_acceptances'),0);d.exec('DROP TRIGGER qa_reject_reaccept')});
 for(let i=0;i<2;i++)assert.equal((await s.r('/api/privacy/accept',a)).status,200);
 s=await f.start();assert.equal((await s.legal()).status,'accepted');assert.equal((await s.r('/api/profile')).status,200);
 f.inspect(d=>{assert.deepEqual(d.prepare('SELECT * FROM teacher_profile').get(),before);assert.equal(f.count(d,'release_terms_acceptances'),1);assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(),[])});
 assert.equal(sha(await readFile(path)),hash);
});
