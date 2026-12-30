import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';

const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const profile=extra=>({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,...extra});
function consent(legal){return {accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256}}
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'planeja-versioned-runtime-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 async function start(code,{catalogOnly=false,legacy=false}={}){
  await app?.close();
  app=await startLocalApplication({dataDirectory:dir,catalogOnly,...(legacy?{}:{versionedTermsFixture:release(code)})});
  const h={Origin:app.address,'Content-Type':'application/json'};
  const response=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  assert.equal(response.status,200);const {sessionToken,csrfToken}=await response.json();
  const request=(path,body,extra={})=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {request,legal:async()=>{const res=await request('/api/privacy');assert.equal(res.status,200);return res.json()}};
 }
 function receipts(){const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare('SELECT version_code,scope_sha256 FROM release_terms_acceptances ORDER BY seq').all()}finally{db.close()}}
 return {dir,start,receipts};
}
test('real loopback runtime gates every installed fixture update even with unchanged terms and preserves teacher data',async t=>{
 const f=await fixture(t);let s=await f.start(100042),legal=await s.legal();
 assert.equal(legal.status,'acceptance_required');
 assert.equal(legal.release?.versionCode,100042,'runtime must expose its verified release binding');
 const a=consent(legal);
 assert.equal((await s.request('/api/profile',profile({acceptance:{...a,accepted:false}}))).status,422);
 assert.equal((await s.request('/api/classes')).status,428);
 assert.equal((await s.request('/api/profile',profile({acceptance:a}))).status,200);
 assert.equal((await s.request('/api/classes',{operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia',subjectName:'Matemática'})).status,201);
 const oldClass=await (await s.request('/api/classes')).json();
 const oldProfile=await (await s.request('/api/profile')).json();
 assert.equal(f.receipts().length,1);
 s=await f.start(100042);
 assert.equal((await s.legal()).status,'accepted');
 assert.deepEqual(await (await s.request('/api/classes')).json(),oldClass);assert.equal(f.receipts().length,1);
 s=await f.start(100043);legal=await s.legal();assert.equal(legal.release.versionCode,100043);assert.equal(legal.terms.sha256,a.sha256);assert.equal(legal.status,'acceptance_required');
 const b=consent(legal);assert.notEqual(b.scopeSha256,a.scopeSha256);
 for(const path of ['/api/classes','/api/profile','/api/plans'])assert.equal((await s.request(path)).status,428,path);
 for(const [path,body] of [['/api/modelcatalog',{action:'inspect',provider:'openai'}],['/api/chatgptplan',{action:'inspect'}]])assert.equal((await s.request(path,body)).status,428,path);
 for(const consent of [a,{...b,accepted:false},{...b,scopeSha256:'0'.repeat(64)},{...b,versionCode:100043}])assert.equal((await s.request('/api/privacy/accept',consent)).status,422);
 assert.equal(f.receipts().length,1);
 s=await f.start(100043);assert.equal((await s.legal()).status,'acceptance_required');
 assert.equal((await s.request('/api/privacy/accept',b,{'X-CSRF-Token':'bad'})).status,403);
 for(let i=0;i<2;i++)assert.equal((await s.request('/api/privacy/accept',b)).status,200);
 assert.equal(f.receipts().length,2);assert.deepEqual(f.receipts().map(x=>x.version_code),[100042,100043]);
 assert.deepEqual(await (await s.request('/api/profile')).json(),oldProfile);
 assert.deepEqual(await (await s.request('/api/classes')).json(),oldClass);
 s=await f.start(100043,{catalogOnly:true});assert.equal((await s.legal()).status,'accepted');
 assert.equal((await s.request('/api/modelcatalog',{action:'inspect',provider:'openai'})).status,200);
 s=await f.start(100044,{catalogOnly:true});const l=await s.legal();assert.equal(l.status,'acceptance_required');
 assert.equal((await s.request('/api/privacy/accept',consent(l))).status,403);
 assert.equal((await s.request('/api/modelcatalog',{action:'inspect',provider:'openai'})).status,428);
});
test('prior document-only acceptance never satisfies versioned runtime; explicit new receipt opens existing profile',async t=>{
 const f=await fixture(t);let s=await f.start(100042,{legacy:true});const legal=await s.legal();
 assert.equal((await s.request('/api/profile',profile({acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}}))).status,200);
 s=await f.start(100042);const v=await s.legal();assert.equal(v.status,'acceptance_required');assert.equal(v.existingProfile,true);
 assert.equal((await s.request('/api/classes')).status,428);
 assert.equal((await s.request('/api/privacy/accept',consent(v))).status,200);
 assert.equal((await s.legal()).status,'accepted');assert.equal(f.receipts().length,1);
});
test('versioned fixture cannot fall back to legacy receipt flow, enable live authorization or silently accept corrupt receipt',async t=>{
 const f=await fixture(t);let s=await f.start(100042);const legal=await s.legal();
 assert.equal((await s.request('/api/profile',profile({acceptance:consent(legal)}))).status,200);
 assert.equal(f.receipts().length,1);
 await assert.rejects(()=>f.start(100042,{legacy:true}),/storage_error/);
 let unexpected;
 try{
  await assert.rejects(async()=>{unexpected=await startLocalApplication({dataDirectory:f.dir,catalogOnly:true,versionedTermsFixture:release(100042),modelCatalogAuthorization:()=>{throw Error('should_not_run')}})},/invalid_runtime/);
 }finally{await unexpected?.close()}
 s=await f.start(100042);
 const db=openDatabase(f.dir,{migrations:studioMigrations});
 try{db.prepare('UPDATE release_terms_acceptances SET scope_sha256=?').run('f'.repeat(64))}finally{db.close()}
 assert.equal((await s.request('/api/privacy')).status,503);
 assert.equal((await s.request('/api/classes')).status,503);
 assert.equal((await s.request('/api/privacy/accept',consent(legal))).status,503);
 assert.equal(f.receipts().length,1);
});
