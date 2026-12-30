import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const own={authority:'local_profile_owner',confirmed:true};
test('authenticated local rights view and CSV show version-bound receipt history even when current update is refused',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-release-rights-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 async function start(code,catalogOnly=false){
  await app?.close();app=await startLocalApplication({dataDirectory:dir,catalogOnly,versionedTermsFixture:release(code)});
  const h={Origin:app.address,'Content-Type':'application/json'};
  const response=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  const {sessionToken,csrfToken}=await response.json();
  const request=(path,body)=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const legal=async()=>{const r=await request('/api/privacy');assert.equal(r.status,200);return r.json()};
  return {request,legal};
 }
 const cons=d=>({accepted:true,version:d.terms.version,sha256:d.terms.sha256,scopeSha256:d.release.scopeSha256});
 let s=await start(100042),l=await s.legal();
 assert.equal((await s.request('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:cons(l)})).status,200);
 s=await start(100043);l=await s.legal();assert.equal(l.status,'acceptance_required');
 assert.equal((await s.request('/api/privacy/rights',{action:'readOwnProfile',...own,confirmed:false})).status,422);
 let read=await s.request('/api/privacy/rights',{action:'readOwnProfile',...own});assert.equal(read.status,200);let data=await read.json();
 assert.equal(data.identityVerified,false);assert.equal(data.profile.fullName,'Docente Fictício QA');
 assert.deepEqual(data.releaseAcceptances?.map(x=>x.versionCode),[100042]);
 assert.equal(data.releaseAcceptances[0].termsSha256,l.terms.sha256);assert.equal(data.releaseAcceptances[0].noticeSha256,l.notice.sha256);
 assert.equal((await s.request('/api/privacy/accept',cons(l))).status,200);
 read=await s.request('/api/privacy/rights',{action:'readOwnProfile',...own});data=await read.json();
 assert.deepEqual(data.releaseAcceptances.map(x=>x.versionCode),[100042,100043]);
 assert.ok(data.releaseAcceptances.every(x=>Object.keys(x).sort().join(',')==='acceptedAt,noticeSha256,noticeVersion,termsSha256,termsVersion,versionCode,versionName'));
 const csvRes=await s.request('/api/privacy/rights',{action:'exportOwnProfile',...own});assert.equal(csvRes.status,200);const csv=await csvRes.json();const bytes=Buffer.from(csv.base64,'base64');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),csv.sha256);
 assert.match(bytes.toString('utf8'),/6\.5\.100042-fixture/);assert.match(bytes.toString('utf8'),/6\.5\.100043-fixture/);
 assert.doesNotMatch(bytes.toString('utf8'),/scope_sha256|release_source|student_id/);
 s=await start(100043,true);assert.equal((await s.request('/api/privacy/rights',{action:'readOwnProfile',...own})).status,403);
 s=await start(100043);
 const db=openDatabase(dir,{migrations:studioMigrations});
 try{db.prepare('UPDATE release_terms_acceptances SET scope_sha256=? WHERE seq=(SELECT min(seq) FROM release_terms_acceptances)').run('f'.repeat(64))}finally{db.close()}
 assert.equal((await s.request('/api/privacy/rights',{action:'readOwnProfile',...own})).status,503);
 assert.equal((await s.request('/api/privacy/rights',{action:'exportOwnProfile',...own})).status,503);
});
