import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import * as helper from '../frontend/src/privacidade/legal-continuation.mjs';
const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const fallback=legal=>({accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256});
const build=legal=>{assert.equal(typeof helper.acceptanceFromPrivacy,'function');return helper.acceptanceFromPrivacy(legal)};
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'planeja-release-legal-ui-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 async function start(code){
  await app?.close();app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release(code)});
  const h={Origin:app.address,'Content-Type':'application/json'};
  const r=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  const {sessionToken,csrfToken}=await r.json();
  let posts=0;
  const get=async path=>{const response=await fetch(app.address+path,{headers:{Authorization:'Bearer '+sessionToken}});assert.equal(response.status,200);return response.json()};
  const post=(path,body)=>fetch(app.address+path,{method:'POST',headers:{...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken},body:JSON.stringify(body)});
  const submit=async a=>{posts++;const response=await post('/api/privacy/accept',a);assert.equal(response.status,200);return response.json()};
  return {legal:()=>get('/api/privacy'),submit,post,posts:()=>posts};
 }
 async function seed(){const s=await start(100042),a=fallback(await s.legal());assert.equal((await s.post('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:a})).status,200);return a}
 const count=()=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare('SELECT count(*) n FROM release_terms_acceptances').get().n}finally{db.close()}};
 return {start,seed,count};
}
test('constructs acceptance from actual release scope, preserves legacy compatibility and rejects malformed binding',async t=>{
 const f=await fixture(t),s=await f.start(100042),legal=await s.legal();
 assert.deepEqual(build(legal),fallback(legal));
 const {release,...historic}=legal;assert.deepEqual(build(historic),{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256});
 for(const bad of [null,{}, {...release,scopeSha256:'bad'}, {...release,versionName:''}])assert.equal(build({...legal,release:bad}),null);
});
test('stale runtime scope with unchanged terms needs fresh decision; recovery is read-only and never opens the new release',async t=>{
 const f=await fixture(t),old=await f.seed();const s=await f.start(100043);let opened=0;
 const result=await helper.continueExistingLegal({acceptance:old,recover:true,submit:s.submit,inspect:s.legal,load:async()=>{opened++}});
 assert.equal(result.state,'documents_changed');assert.equal(result.privacy.release.versionCode,100043);assert.equal(s.posts(),0);assert.equal(opened,0);assert.equal(f.count(),1);
 assert.notEqual(result.privacy.release.scopeSha256,old.scopeSha256);
});
test('lost response is reconciled against matching versioned receipt only; other accepted version reloads without opening',async t=>{
 const f=await fixture(t),old=await f.seed();const s=await f.start(100043),a=fallback(await s.legal());let opened=0;
 const first=await helper.continueExistingLegal({acceptance:a,submit:async v=>{await s.submit(v);throw Error('fixture_lost_response')},inspect:s.legal,load:async()=>{opened++}});
 assert.equal(first.state,'opened');assert.equal(s.posts(),1);assert.equal(f.count(),2);assert.equal(opened,1);
 const stale=await helper.continueExistingLegal({acceptance:old,recover:true,submit:s.submit,inspect:s.legal,load:async()=>{opened++}});
 assert.equal(stale.state,'reload_required');assert.equal(opened,1);assert.equal(s.posts(),1);
 const legacy={accepted:true,version:a.version,sha256:a.sha256};
 const downgrade=await helper.continueExistingLegal({acceptance:legacy,recover:true,submit:s.submit,inspect:s.legal,load:async()=>{opened++}});
 assert.equal(downgrade.state,'reload_required');assert.equal(opened,1);assert.equal(s.posts(),1);
});
