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
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const profile=extra=>({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,...extra});
const consent=l=>({accepted:true,version:l.terms.version,sha256:l.terms.sha256,scopeSha256:l.release.scopeSha256});
async function setup(t,{base=0}={}){
 const dir=await mkdtemp(join(tmpdir(),'planeja-version-oracle-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 if(base===2){const s=openCurriculumStore(dir,{migrations:appMigrations.slice(0,2)});try{s.saveClassAndSubject({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia legada',subjectName:'Matemática'})}finally{s.close()}}
 if(base===25){const db=openDatabase(dir,{migrations:studioMigrations.filter(m=>m.version<=25)});try{db.exec("INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,1,'Docente Fictício QA','QA','Docente','',0)") }finally{db.close()}}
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
test('version-bound initial acceptance and receipt insertion failure roll back profile and operation; exact retry and re-open preserve all data',async t=>{
 const f=await setup(t,{base:2});let s=await f.start();const l=await s.legal(),a=consent(l),p=profile({acceptance:a});
 assert.equal((await s.r('/api/profile',{...p,fullName:''})).status,422);
 f.inspect(d=>{for(const x of ['teacher_profile','release_terms_acceptances','terms_acceptances'])assert.equal(f.count(d,x),0);d.exec("CREATE TRIGGER qa_reject_accept BEFORE INSERT ON release_terms_acceptances BEGIN SELECT RAISE(ABORT,'fixture receipt write'); END")});
 assert.equal((await s.r('/api/profile',p)).status,503);
 f.inspect(d=>{for(const x of ['teacher_profile','release_terms_acceptances','terms_acceptances'])assert.equal(f.count(d,x),0);assert.equal(d.prepare("SELECT count(*) n FROM operations WHERE action='saveTeacherProfile'").get().n,0);d.exec('DROP TRIGGER qa_reject_accept')});
 const response=await s.r('/api/profile',p);assert.equal(response.status,200);const saved=await response.json();
 assert.deepEqual(await (await s.r('/api/profile',p)).json(),saved);
 assert.equal((await s.r('/api/profile',{...p,fullName:'Outro fictício'})).status,409);
 assert.equal((await s.r('/api/profile',profile())).status,409);
 f.inspect(d=>{const row=d.prepare('SELECT * FROM release_terms_acceptances').get();assert.equal(f.count(d,'release_terms_acceptances'),1);assert.equal(row.profile_singleton,1);assert.equal(row.terms_sha256,l.terms.sha256);assert.equal(row.notice_sha256,l.notice.sha256);assert.equal(row.scope_sha256,a.scopeSha256);assert.equal(new Date(row.accepted_at).toISOString(),row.accepted_at)});
 s=await f.start();assert.equal((await s.legal()).status,'accepted');assert.deepEqual((await (await s.r('/api/profile')).json()).profile,saved);
 const classes=await (await s.r('/api/classes')).json();assert.equal(classes.length,1);assert.equal(classes[0].className,'Turma fictícia legada');
 const edit=profile({expectedRevision:1,fullName:'Docente fictício atualizado',displayName:'QA atualizado'});assert.equal((await s.r('/api/profile',edit)).status,200);assert.equal((await s.r('/api/profile',p)).status,409);
 f.inspect(d=>{assert.equal(f.count(d,'release_terms_acceptances'),1);const rows=d.prepare("SELECT result_json FROM operations WHERE action='saveTeacherProfile'").all();assert.equal(rows.length,2);assert.ok(rows.every(x=>!x.result_json.includes('Docente')))});
});
test('version-bound gate preserves session and individual field validation, invalid profile recovery, lock isolation',async t=>{
 const f=await setup(t);const s=await f.start(),a=consent(await s.legal());
 assert.equal((await fetch(s.address+'/api/profile')).status,401);
 for(const path of ['/api/profile','/api/classes','/api/plans','/api/catalog']){const r=await s.r(path);assert.equal(r.status,428);assert.equal((await r.json()).error,'terms_required')}
 for(const path of ['/api/classes','/api/periods','/api/lessons'])assert.equal((await s.r(path,{})).status,428);
 for(const extra of [{fullName:' '},{role:'inválido'},{displayName:'<'.repeat(121)},{includeRegistration:true},{expectedRevision:-1},{unexpected:'field'},{registration:'a\u0000b'}])assert.equal((await s.r('/api/profile',profile({acceptance:a,...extra}))).status,422);
 assert.equal((await s.r('/api/profile',profile({acceptance:a}),{'X-CSRF-Token':'wrong'})).status,403);
 f.inspect(d=>{assert.equal(f.count(d,'teacher_profile'),0);assert.equal(f.count(d,'release_terms_acceptances'),0)});
 assert.equal((await s.r('/api/profile',profile({acceptance:a}))).status,200);
 f.inspect(d=>d.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run());
 const invalid=await (await s.r('/api/profile')).json();assert.deepEqual(invalid,{status:'invalid',profile:null,revision:1});assert.equal((await s.r('/api/plans')).status,428);
 assert.equal((await s.r('/api/profile',profile({expectedRevision:1}))).status,200);
 const db=openDatabase(f.dir,{migrations:studioMigrations});try{db.exec('BEGIN EXCLUSIVE');try{for(const path of ['/api/profile','/api/plans']){const x=await s.r(path);assert.equal(x.status,503);assert.deepEqual(await x.json(),{error:'storage_unavailable'})}}finally{db.exec('ROLLBACK')}}finally{db.close()}
 assert.equal((await (await s.r('/api/profile')).json()).status,'ready');f.inspect(d=>assert.equal(f.count(d,'release_terms_acceptances'),1));
});
test('version-bound catalog requires valid accepted teacher and keeps exclusive no-generation policy',async t=>{
 const f=await setup(t);let s=await f.start(100042,{catalogOnly:true}),a=consent(await s.legal());
 assert.equal(s.session.catalogOnly,true);assert.equal((await fetch(s.address+'/api/modelcatalog',{method:'POST',headers:{'Content-Type':'application/json',Origin:s.address},body:'{"action":"inspect","provider":"openai"}'})).status,401);
 assert.equal((await s.r('/api/privacy/accept',a)).status,403);assert.equal((await s.r('/api/profile',profile({acceptance:a}))).status,403);
 assert.equal((await s.r('/api/chatgptplan',{action:'inspect'})).status,428);
 s=await f.start();assert.equal((await s.r('/api/profile',profile({acceptance:consent(await s.legal())}))).status,200);
 s=await f.start(100042,{catalogOnly:true});
 for(const path of ['/api/profile','/api/classes','/api/plans','/api/assistant','/api/assistant-external','/api/students','/api/reports','/api/privacy/rights'])assert.equal((await s.r(path,{action:'generate'})).status,403);
 const op={action:'inspect',provider:'openai'};assert.equal((await s.r('/api/modelcatalog',op,{'X-CSRF-Token':'wrong'})).status,403);assert.equal((await s.r('/api/modelcatalog',op,{Origin:'http://127.0.0.1:9'})).status,403);
 assert.equal((await (await s.r('/api/modelcatalog',op)).json()).mode,'fixture');assert.equal((await s.r('/api/modelcatalog',{action:'configure',provider:'openai',key:'fixture-catalog-key',consent:true})).status,200);assert.equal((await (await s.r('/api/modelcatalog',{action:'refresh',provider:'openai'})).json()).models.length,3);
 const plan=await (await s.r('/api/chatgptplan',{action:'inspect'})).json();assert.equal(plan.mode,'fixture');assert.equal((await s.r('/api/chatgptplan',{action:'generate'})).status,422);assert.equal((await s.r('/api/chatgptplan',{action:'start',newProfile:true,key:'not-allowed'})).status,422);
 const started=await (await s.r('/api/chatgptplan',{action:'start',newProfile:true})).json();assert.equal(started.sharing,true);assert.doesNotMatch(JSON.stringify(started),/fixture-access-token/);assert.equal((await (await s.r('/api/chatgptplan',{action:'models'})).json()).models.length,2);
 f.inspect(d=>d.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run());assert.equal((await s.r('/api/chatgptplan',{action:'inspect'})).status,428);assert.equal((await s.r('/api/modelcatalog',op)).status,428);
});
test('v25 profile migrates directly to the active schema with unchanged backup; refusal and failed receipt preserve original; same version restarts without new receipt',async t=>{
 const f=await setup(t,{base:25});let s=await f.start(),l=await s.legal(),a=consent(l);
 assert.equal(l.status,'acceptance_required');assert.equal(l.existingProfile,true);assert.equal(JSON.stringify(l).includes('Docente Fictício QA'),false);
 for(const path of ['/api/profile','/api/plans'])assert.equal((await s.r(path)).status,428);
 const before=f.inspect(d=>d.prepare('SELECT * FROM teacher_profile').get());
 const latestVersion=studioMigrations.at(-1).version,backups=(await readdir(f.dir)).filter(n=>n.startsWith(`planejatech-before-v${latestVersion}-`));assert.equal(backups.length,1);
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
