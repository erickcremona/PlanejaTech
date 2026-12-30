import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openProfileStore} from '../src/modules/perfil/store.mjs';
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
import {appMigrations,openDatabase} from '../src/runtime/database.mjs';
const profile=(extra={})=>({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício',displayName:'Docente QA',role:'Docente',registration:'',includeRegistration:false,...extra});
async function session(app){
 const base=app.address;
 const resp=await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
 assert.equal(resp.status,200);const {sessionToken,csrfToken}=await resp.json();
 const request=(path,data,extra={})=>fetch(base+path,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(data===undefined?{}:{Origin:base,'X-CSRF-Token':csrfToken,'Content-Type':'application/json'}),...extra},...(data===undefined?{}:{body:JSON.stringify(data)})});
 return request;
}
async function acceptance(r){const response=await r('/api/privacy');assert.equal(response.status,200);const privacy=await response.json();assert.equal(privacy.status,'acceptance_required');assert.equal(privacy.existingProfile,false);return {accepted:true,version:privacy.terms.version,sha256:privacy.terms.sha256};}
function assertMissing(dir){const store=openProfileStore(dir);try{assert.deepEqual(store.inspect(),{status:'missing',profile:null});assert.equal(store.accepted(),false);}finally{store.close();}}
async function setup(t,{legacy=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'planeja-perfil-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
 if(legacy){const store=openCurriculumStore(dir,{migrations:appMigrations.slice(0,2)});store.saveClassAndSubject({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma legada fictícia',subjectName:'Matemática'});store.close();}
 app=await startLocalApplication({dataDirectory:dir});return {dir,get app(){return app},async restart(){await app.close();app=await startLocalApplication({dataDirectory:dir});return session(app)}};
}
test('sem perfil, sessão é válida mas cada API de negócio fica bloqueada',async t=>{
 const {app,dir}=await setup(t);const r=await session(app);
 await acceptance(r);assertMissing(dir);const initial=await r('/api/profile');assert.equal(initial.status,428);assert.deepEqual(await initial.json(),{error:'terms_required'});
 for(const route of ['/api/classes','/api/plans','/api/catalog']){const res=await r(route);assert.equal(res.status,428);assert.equal((await res.json()).error,'terms_required');}
 for(const path of ['/api/classes','/api/periods','/api/lessons'])assert.equal((await r(path,{})).status,428);
 assert.equal((await fetch(app.address+'/api/profile')).status,401);
 assert.equal((await r('/api/profile',profile(),{'X-CSRF-Token':'invalid'})).status,403);
});
test('migrar v2 preserva turma legada; salvar perfil, retomar e repetir operação sem duplicação',async t=>{
 const harness=await setup(t,{legacy:true}),r=await session(harness.app);
 assert.equal((await r('/api/classes')).status,428);
 const data=profile({acceptance:await acceptance(r)});const saved=await r('/api/profile',data);assert.equal(saved.status,200);const value=await saved.json();
 assert.equal(value.revision,1);assert.equal(value.displayName,'Docente QA');
 assert.deepEqual(await (await r('/api/profile',data)).json(),value);
 assert.equal((await r('/api/profile',{...data,fullName:'Outra pessoa'})).status,409);
 assert.equal((await r('/api/profile',profile())).status,409);
 const resumed=await harness.restart(),result=await (await resumed('/api/profile')).json();assert.equal(result.status,'ready');assert.deepEqual(result.profile,value);
 const classes=await (await resumed('/api/classes')).json();assert.equal(classes.length,1);assert.equal(classes[0].className,'Turma legada fictícia');
 const edit=profile({expectedRevision:1,displayName:'Docente atualizado',registration:'QA-123',includeRegistration:true});assert.equal((await resumed('/api/profile',edit)).status,200);
 assert.equal((await resumed('/api/profile',profile({expectedRevision:1}))).status,409);
 assert.equal((await (await resumed('/api/profile')).json()).profile.displayName,'Docente atualizado');
});
test('perfil inválido não é salvo nem desbloqueia funções',async t=>{
 const {app,dir}=await setup(t);const r=await session(app),accepted=await acceptance(r);
 for(const extra of [{fullName:' '},{role:'inválido'},{displayName:'<'.repeat(121)},{includeRegistration:true},{expectedRevision:-1},{unexpected:'field'},{registration:'a\u0000b'}]){const res=await r('/api/profile',profile({acceptance:accepted,...extra}));assert.equal(res.status,422,JSON.stringify(extra));}
 assert.equal((await r('/api/classes')).status,428);
 assertMissing(dir);assert.equal((await r('/api/profile')).status,428);await acceptance(r);
});
test('perfil já gravado inválido bloqueia dados e exige recadastro',async t=>{
 const h=await setup(t),r=await session(h.app);
 assert.equal((await r('/api/profile',profile({acceptance:await acceptance(r)}))).status,200);
 const db=openDatabase(h.dir,{migrations:appMigrations});try{db.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run();}finally{db.close();}
 const result=await (await r('/api/profile')).json();assert.equal(result.status,'invalid');assert.equal(result.profile,null);assert.equal(result.revision,1);
 assert.equal((await r('/api/plans')).status,428);assert.equal((await r('/api/profile',profile({expectedRevision:1}))).status,200);
});
test('recibos operacionais do perfil não retêm dados pessoais antigos',async t=>{
 const h=await setup(t),r=await session(h.app);
 const first=profile({fullName:'Docente anterior fictício',acceptance:await acceptance(r)});
 assert.equal((await r('/api/profile',first)).status,200);
 assert.equal((await r('/api/profile',profile({fullName:'Docente atual fictício',expectedRevision:1}))).status,200);
 assert.equal((await r('/api/profile',first)).status,409);
 const db=openDatabase(h.dir,{migrations:appMigrations});
 try{
  const receipts=db.prepare("SELECT result_json FROM operations WHERE action='saveTeacherProfile'").all();
  assert.equal(receipts.length,2);assert.ok(receipts.every(row=>!row.result_json.includes('Docente')));
 }finally{db.close()}
});
test('base bloqueada não é confundida com perfil ausente nem revela planos',async t=>{
 const h=await setup(t),r=await session(h.app);
 assert.equal((await r('/api/profile',profile({acceptance:await acceptance(r)}))).status,200);
 const db=openDatabase(h.dir,{migrations:appMigrations});
 db.exec('BEGIN EXCLUSIVE');
 try{
  for(const path of ['/api/profile','/api/plans']){const response=await r(path);assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'storage_unavailable'});}
 }finally{db.exec('ROLLBACK');db.close();}
 assert.equal((await (await r('/api/profile')).json()).status,'ready');
});
