import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import * as verifier from '../packaging/homologacao/catalog-online-launcher.mjs';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
const generator=await import('../packaging/releases/installed-release.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e});
const source='4'.repeat(40),relative='src/runtime/installed-release.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
async function stage(t,run){
 const root=await mkdtemp(join(tmpdir(),'planeja-package-release-'));t.after(()=>rm(root,{recursive:true,force:true}));
 await mkdir(join(root,'src/runtime'),{recursive:true});
 await writeFile(join(root,'src/runtime/local-app.mjs'),'fixture module');
 assert.equal(typeof generator.writeInstalledRelease,'function','installed release writer missing');
 const identity=generator.writeInstalledRelease(root,{run,source});
 async function seal(){const names=['src/runtime/local-app.mjs',relative],manifest={};for(const name of names)manifest[name]=sha(await readFile(join(root,name)));await writeFile(join(root,'SHA256SUMS.json'),JSON.stringify(manifest))}
 await seal();
 const read=options=>{assert.equal(typeof verifier.readVerifiedPackageRelease,'function','mandatory release verifier missing');return verifier.readVerifiedPackageRelease(root,['src/runtime/local-app.mjs'],options)};
 return {root,identity,read,seal};
}
test('web and desktop candidate metadata is generated and checked against the SAME package bytes; missing/tampered/mismatched identity blocks',async t=>{
 const web=await stage(t,'42'),desktop=await stage(t,'42');
 assert.deepEqual(web.identity,desktop.identity);
 assert.deepEqual(web.read(),web.identity);
 assert.deepEqual(desktop.read({expectedVersionName:'6.5.100042'}),web.identity);
 assert.throws(()=>desktop.read({expectedVersionName:'6.5.100041'}),/release_identity_mismatch/);
 await assert.rejects(()=>Promise.resolve().then(()=>generator.writeInstalledRelease(web.root,{run:'43',source})));
 await writeFile(join(web.root,relative),JSON.stringify({...web.identity,versionCode:100044}));
 assert.throws(()=>web.read(),/invalid_package_release/);
 const missing=await stage(t,'43');await rm(join(missing.root,relative));assert.throws(()=>missing.read(),/invalid_package_release/);
});
test('actual runtime accepts version identity from verified package snapshot and rejects stale receipt after package update',async t=>{
 const before=await stage(t,'42'),after=await stage(t,'43');
 const dir=await mkdtemp(join(tmpdir(),'planeja-packaged-update-'));let app;t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 async function start(identity){
  await app?.close();app=await startLocalApplication({dataDirectory:dir,applicationRelease:identity});
  const h={Origin:app.address,'Content-Type':'application/json'};
  const r=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  assert.equal(r.status,200);const {sessionToken,csrfToken}=await r.json();
  const request=(path,body)=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken}),},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const legal=async()=>{const p=await request('/api/privacy');assert.equal(p.status,200);return p.json()};
  return {request,legal};
 }
 let s=await start(before.read({expectedVersionName:'6.5.100042'})),legal=await s.legal();
 assert.equal(legal.release?.versionName,'6.5.100042');
 const a={accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256};
 assert.equal((await s.request('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:a})).status,200);
 s=await start(after.read({expectedVersionName:'6.5.100043'}));legal=await s.legal();assert.equal(legal.status,'acceptance_required');assert.equal(legal.release.versionName,'6.5.100043');assert.equal(legal.terms.sha256,a.sha256);
 assert.equal((await s.request('/api/classes')).status,428);
 assert.equal((await s.request('/api/privacy/accept',a)).status,422);
 assert.equal((await s.request('/api/privacy/accept',{...a,scopeSha256:legal.release.scopeSha256})).status,200);
 s=await start(after.read());assert.equal((await s.legal()).status,'accepted');
});

test('packaged local runtime cannot open data when release identity is omitted, fixture-only or inconsistent with its sealed metadata',async t=>{
 const {cp,existsSync}=await import('node:fs').then(async fs=>({...fs,cp:(await import('node:fs/promises')).cp}));
 const {pathToFileURL,fileURLToPath}=await import('node:url');
 const stageRoot=await mkdtemp(join(tmpdir(),'planeja-installed-runtime-src-'));t.after(()=>rm(stageRoot,{recursive:true,force:true}));
 await mkdir(join(stageRoot,'src'),{recursive:true});
 await cp(fileURLToPath(new URL('../src',import.meta.url)),join(stageRoot,'src'),{recursive:true});
 const identity=generator.writeInstalledRelease(stageRoot,{run:'42',source});
 const runtime=await import(pathToFileURL(join(stageRoot,'src/runtime/local-app.mjs')).href);
 const data=join(stageRoot,'fixture-data');let unexpected;
 try{
  for(const options of [{},{versionedTermsFixture:{...identity,kind:'fixture'}},{applicationRelease:{...identity,versionCode:100043,versionName:'6.5.100043'}}]){
   await assert.rejects(async()=>{unexpected=await runtime.startLocalApplication({dataDirectory:data,...options})},/invalid_installed_release/);
  }
 }finally{await unexpected?.close()}
 assert.equal(existsSync(data),false,'missing or mismatched installed identity must fail before creating data');
 const app=await runtime.startLocalApplication({dataDirectory:data,applicationRelease:identity});
 try{assert.ok(app.launchUrl.startsWith('http://127.0.0.1:'))}finally{await app.close()}
});
