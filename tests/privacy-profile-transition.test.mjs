import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
import {openDatabase,appMigrations,studioMigrations} from '../src/runtime/database.mjs';
const profile=extra=>({operationId:randomUUID(),expectedRevision:0,fullName:'Professor Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,...extra});
async function fixture(t,{legacy=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'planeja-transition-profile-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 if(legacy){const s=openCurriculumStore(dir,{migrations:appMigrations.slice(0,2)});try{s.saveClassAndSubject({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia legada',subjectName:'Matemática'})}finally{s.close()}}
 const start=async options=>{await app?.close();app=await startLocalApplication({dataDirectory:dir,...options});const h={Origin:app.address,'Content-Type':'application/json'};const response=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(response.status,200);const {sessionToken,csrfToken}=await response.json();return (path,body,extra={})=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})})};
 const r=await start();return {dir,r,start,get address(){return app.address},db:()=>openDatabase(dir,{migrations:studioMigrations})};
}
async function acceptance(r){const d=await (await r('/api/privacy')).json();assert.equal(d.status,'acceptance_required');return {accepted:true,version:d.terms.version,sha256:d.terms.sha256}}
async function save(r,extra={}){const payload=profile({acceptance:await acceptance(r),...extra});const res=await r('/api/profile',payload);assert.equal(res.status,200);return {payload,value:await res.json()}}
test('successor: legacy class preserved and profile replay uses exact explicit terms receipt',async t=>{
 const {r,db,start,address}=await fixture(t,{legacy:true});assert.equal((await fetch(address+'/api/profile')).status,401);for(const path of ['/api/profile','/api/classes','/api/plans','/api/catalog']){const response=await r(path);assert.equal(response.status,428);assert.equal((await response.json()).error,'terms_required')}for(const path of ['/api/classes','/api/periods','/api/lessons']){const response=await r(path,{});assert.equal(response.status,428);assert.equal((await response.json()).error,'terms_required')}
 const {payload,value}=await save(r);
 assert.equal(value.revision,1);assert.equal(value.displayName,'QA');assert.deepEqual(await (await r('/api/profile',payload)).json(),value);
 assert.equal((await r('/api/profile',{...payload,fullName:'Outro fictício'})).status,409);
 const reopened=await start(),classes=await (await reopened('/api/classes')).json();assert.equal(classes.length,1);assert.equal(classes[0].className,'Turma fictícia legada');assert.equal((await (await reopened('/api/profile')).json()).status,'ready');const edit=profile({expectedRevision:1,displayName:'Docente fictício atualizado',registration:'FICTICIO-123',includeRegistration:true});assert.equal((await reopened('/api/profile',edit)).status,200);assert.equal((await reopened('/api/profile',profile({expectedRevision:1}))).status,409);assert.equal((await (await reopened('/api/profile')).json()).profile.displayName,'Docente fictício atualizado');
 const d=db();try{assert.equal(d.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,1)}finally{d.close()}
});
test('successor: valid terms identity never hides individual invalid profile fields or writes receipts',async t=>{
 const {r,db}=await fixture(t),a=await acceptance(r);
 for(const extra of [{fullName:' '},{role:'inválido'},{displayName:'<'.repeat(121)},{includeRegistration:true},{expectedRevision:-1},{unexpected:'field'},{registration:'a\u0000b'}]){
  assert.equal((await r('/api/profile',profile({acceptance:a,...extra}))).status,422,JSON.stringify(extra));
 }
 assert.equal((await r('/api/profile',profile({acceptance:a}),{'X-CSRF-Token':'invalid'})).status,403);
 assert.equal((await r('/api/classes')).status,428);const legal=await (await r('/api/privacy')).json();assert.equal(legal.existingProfile,false);assert.equal(legal.status,'acceptance_required');
 const d=db();try{assert.equal(d.prepare('SELECT count(*) AS n FROM teacher_profile').get().n,0);assert.equal(d.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,0)}finally{d.close()}
});
test('successor: corrupt accepted profile stays blocked, explicit repair preserves terms receipt',async t=>{
 const {r,db}=await fixture(t);await save(r);
 let d=db();try{d.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run()}finally{d.close()}
 const state=await (await r('/api/profile')).json();assert.equal(state.status,'invalid');assert.equal(state.profile,null);assert.equal(state.revision,1);
 assert.equal((await r('/api/plans')).status,428);
 assert.equal((await r('/api/profile',profile({expectedRevision:1}))).status,200);
 d=db();try{assert.equal(d.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,1)}finally{d.close()}
});
test('successor: ordinary profile receipts minimize PII and a locked DB does not expose plans',async t=>{
 const {r,db}=await fixture(t);const {payload}=await save(r,{fullName:'Docente anterior fictício'});
 assert.equal((await r('/api/profile',profile({fullName:'Docente atual fictício',expectedRevision:1}))).status,200);
 assert.equal((await r('/api/profile',payload)).status,409);
 const d=db();try{
  const receipts=d.prepare("SELECT result_json FROM operations WHERE action='saveTeacherProfile'").all();assert.equal(receipts.length,2);assert.ok(receipts.every(row=>!row.result_json.includes('Docente')));
  d.exec('BEGIN EXCLUSIVE');
  try{for(const path of ['/api/profile','/api/plans']){const res=await r(path);assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'storage_unavailable'})}}finally{d.exec('ROLLBACK')}
 }finally{d.close()}
 assert.equal((await (await r('/api/profile')).json()).status,'ready');
});
test('successor: catalog-only fresh mode denies profile, AI and terms acceptance; accepted fixture enables catalog only',async t=>{
 const {start,db}=await fixture(t);let r=await start({catalogOnly:true});
 const a=await acceptance(r);
 assert.equal((await r('/api/profile',profile({acceptance:a}))).status,403);
 assert.equal((await r('/api/privacy/accept',a)).status,403);
 assert.equal((await r('/api/modelcatalog',{action:'inspect',provider:'openai'})).status,428);
 assert.equal((await r('/api/chatgptplan',{action:'inspect'})).status,428);
 r=await start();await save(r);r=await start({catalogOnly:true});
 const inspect=await r('/api/modelcatalog',{action:'inspect',provider:'openai'});assert.equal(inspect.status,200);assert.equal((await inspect.json()).mode,'fixture');
 const plan=await r('/api/chatgptplan',{action:'inspect'});assert.equal(plan.status,200);assert.equal((await plan.json()).mode,'fixture');
 for(const path of ['/api/profile','/api/classes','/api/plans','/api/students','/api/reports','/api/assistant','/api/assistant-external','/api/privacy/rights'])assert.equal((await r(path,{action:'inspect'})).status,403);
 assert.equal((await r('/api/modelcatalog',{action:'inspect',provider:'openai'},{'X-CSRF-Token':'wrong'})).status,403);assert.equal((await r('/api/modelcatalog',{action:'inspect',provider:'openai'},{Origin:'http://127.0.0.1:9'})).status,403);const configured=await r('/api/modelcatalog',{action:'configure',provider:'openai',key:'fixture-catalog-key',consent:true});assert.equal(configured.status,200);const refreshed=await r('/api/modelcatalog',{action:'refresh',provider:'openai'});assert.equal(refreshed.status,200);assert.equal((await refreshed.json()).models.length,3);
 const d=db();try{assert.equal(d.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,1)}finally{d.close()}
});
test('successor: accepted fictional profile enables isolated sample only after explicit preview and confirmation',async t=>{
 const f=await fixture(t);await save(f.r);
 const r=await f.start({catalogOnly:true,planSampleAuthorization:()=>true});
 const get=async body=>{const res=await r('/api/chatgptplan',body);assert.equal(res.status,200);return res.json()};
 assert.equal((await get({action:'inspect'})).sampleEnabled,true);
 assert.equal((await r('/api/chatgptplan',{action:'start',newProfile:true,key:'not-allowed'})).status,422);
 const started=await get({action:'start',newProfile:true});assert.equal(started.sharing,true);assert.doesNotMatch(JSON.stringify(started),/fixture-access-token/);
 const models=await get({action:'models'});assert.equal(models.models.length,2);
 await get({action:'selectModel',model:'fixture-plan-a'});
 const prep={action:'prepareSample',segment:'fundamental',kind:'activities',topic:'math'};
 assert.equal((await r('/api/chatgptplan',{...prep,student:'Estudante fictício'})).status,422);
 const q=await get(prep),call={action:'generateSample',quoteToken:q.quoteToken,confirmed:true,creditsConfirmed:true};
 assert.equal((await r('/api/chatgptplan',call,{'X-CSRF-Token':'wrong'})).status,403);
 assert.equal((await r('/api/chatgptplan',{...call,creditsConfirmed:false})).status,422);
 const result=await get(call);assert.equal(result.status,'completed');assert.match(result.text,/Demonstração/);
 assert.equal((await r('/api/chatgptplan',call)).status,422);
 assert.equal((await r('/api/students',{})).status,403);
});
