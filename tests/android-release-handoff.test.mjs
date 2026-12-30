import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import * as runtime from '../android/runtime.mjs';
const source='5'.repeat(40);
function parse(...args){assert.equal(typeof runtime.parseNativeReleaseArguments,'function','native identity parser missing');return runtime.parseNativeReleaseArguments(...args)}
test('native args bind actual installed APK code/name/source and mode rather than compiled UI version',()=>{
 assert.deepEqual(parse('live','100042','6.5.100042',source),{schema:1,kind:'packaged',versionCode:100042,versionName:'6.5.100042',source});
 assert.equal(parse('fixture','66','6.5.66','0'.repeat(40)).kind,'fixture');
 for(const a of [['live','100042','6.5.100042','0'.repeat(40)],['unknown','100042','6.5.100042',source],['live','0100042','6.5.100042',source],['live','100042','6.5.100042','x'],['live','100042',undefined,source],['live','100042','6.5.100042-fixture',source]])assert.throws(()=>parse(...a),/invalid_android_release|invalid_release_identity/);
});
test('actual Android composition in fixture-only local QA reaccepts on native version change',async t=>{
 const base=await mkdtemp(join(tmpdir(),'planeja-android-release-'));let app;t.after(async()=>{await app?.close();await rm(base,{recursive:true,force:true})});
 async function start(code){
  await app?.close();
  const nativeRelease=parse('fixture',String(code),'6.5.'+code,source);
  app=await runtime.startAndroidSession({dataDirectory:join(base,'data'),handoff:join(base,'launch.json'),fixture:true,requireAssets:false,nativeRelease});
  const h={Origin:app.address,'Content-Type':'application/json'};const r=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  const {sessionToken,csrfToken}=await r.json();
  const request=(path,body)=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {request,legal:async()=>{const s=await request('/api/privacy');assert.equal(s.status,200);return s.json()}};
 }
 let s=await start(100041),l=await s.legal();assert.equal(l.release?.versionCode,100041);
 const a={accepted:true,version:l.terms.version,sha256:l.terms.sha256,scopeSha256:l.release.scopeSha256};
 assert.equal((await s.request('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício Android',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:a})).status,200);
 s=await start(100042);l=await s.legal();assert.equal(l.release.versionCode,100042);assert.equal(l.status,'acceptance_required');
 assert.equal((await s.request('/api/classes')).status,428);assert.equal((await s.request('/api/privacy/accept',a)).status,422);
 assert.equal((await s.request('/api/privacy/accept',{...a,scopeSha256:l.release.scopeSha256})).status,200);
 s=await start(100042);assert.equal((await s.legal()).status,'accepted');
});
