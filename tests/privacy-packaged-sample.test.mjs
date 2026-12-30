import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,cp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {writeInstalledRelease} from '../packaging/releases/installed-release.mjs';
import {readVerifiedPackageRelease,catalogOnlineDirectory} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {homologationDirectory} from '../packaging/homologacao/launcher.mjs';

const source='4'.repeat(40),id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
const originalFetch=globalThis.fetch,blocked=[];
test.before(()=>{globalThis.fetch=(input,...args)=>{const u=new URL(input instanceof Request?input.url:input);if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)){blocked.push(u.origin);throw Error('external request prohibited in packaged fixture')}return originalFetch(input,...args)}});
test.after(()=>{globalThis.fetch=originalFetch;assert.deepEqual(blocked,[])});
async function stage(parent,run){
 // Genuine current runtime and built UI bytes, with synthetic release identity.
 // This is a sealed source fixture on Linux, NOT a Windows installer/APK.
 const root=join(parent,'package-'+run);await mkdir(root);await cp(fileURLToPath(new URL('../src',import.meta.url)),join(root,'src'),{recursive:true});
 await mkdir(join(root,'frontend'));await cp(fileURLToPath(new URL('../frontend/dist',import.meta.url)),join(root,'frontend/dist'),{recursive:true});
 const written=writeInstalledRelease(root,{run,source}),manifest={};
 async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isDirectory())await walk(p);else{assert.ok(e.isFile());manifest[relative(root,p).replaceAll('\\','/')]=sha(await readFile(p))}}}
 await walk(root);await writeFile(join(root,'SHA256SUMS.json'),JSON.stringify(manifest,null,2)+'\n');
 const verify=()=>readVerifiedPackageRelease(root,['src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json'],{expectedVersionName:written.versionName});
 assert.deepEqual(verify(),written);
 return {root,verify,runtime:await import(pathToFileURL(join(root,'src/runtime/local-app.mjs')).href)};
}
const profile=acceptance=>({operationId:id(),expectedRevision:0,fullName:'CANARIO_DOCENTE_FICTICIO_NAO_ENVIAR',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance});
const consent=l=>({accepted:true,version:l.terms.version,sha256:l.terms.sha256,scopeSha256:l.release.scopeSha256});
const sample={action:'prepareSample',segment:'infantil',kind:'activities',topic:'arts'};
function rows(dir,sql){const d=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{return d.prepare(sql).all()}finally{d.close()}}
test('actual sealed release runtime permits one explicitly confirmed fictitious sample only after accepted version, valid profile and host authorization',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-sealed-sample-'));let app;t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 const a=await stage(dir,'42'),b=await stage(dir,'43'),data=join(dir,'data');let hostAuthorized=false;
 async function launch(st,{catalogOnly=false,allowSample=false,dataDirectory=data}={}){
  await app?.close();const version=st.verify();app=await st.runtime.startLocalApplication({dataDirectory,requireAssets:true,applicationRelease:version,catalogOnly,...(allowSample?{planSampleAuthorization:()=>hostAuthorized}:{})});
  const h={Origin:app.address,'Content-Type':'application/json'},resp=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(resp.status,200);const {sessionToken,csrfToken}=await resp.json();
  const request=(path,body,extra={})=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{...h,'X-CSRF-Token':csrfToken}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const legal=async()=>{const x=await request('/api/privacy');assert.equal(x.status,200);return x.json()};
  return {request,legal,address:app.address};
 }
 const api='/api/chatgptplan';
 await assert.rejects(()=>a.runtime.startLocalApplication({dataDirectory:join(dir,'forbidden'),applicationRelease:a.verify(),planSampleAuthorization:()=>true}),/invalid_runtime/);
 let s=await launch(a,{catalogOnly:true,allowSample:true}),l=await s.legal();assert.equal(l.release.versionName,'6.5.100042');assert.equal(l.status,'acceptance_required');
 assert.equal((await s.request(api,{action:'inspect'})).status,428);assert.equal((await s.request('/api/privacy/accept',consent(l))).status,403);assert.equal((await s.request('/api/profile',profile(consent(l)))).status,403);
 s=await launch(a);l=await s.legal();assert.equal((await s.request('/api/profile',profile(consent(l)))).status,200);
 const originalProfile=rows(data,'SELECT * FROM teacher_profile');const receipts=rows(data,'SELECT * FROM release_terms_acceptances');assert.equal(receipts.length,1);
 s=await launch(a,{catalogOnly:true,allowSample:true});
 const post=async body=>{const x=await s.request(api,body);assert.equal(x.status,200);return x.json()};
 let state=await post({action:'inspect'});assert.equal(state.mode,'fixture');assert.equal(state.sampleEnabled,false);assert.equal((await s.request(api,sample)).status,422);
 assert.equal((await s.request(api,{action:'start',newProfile:true,key:'fixture-key'})).status,422);
 const entered=await post({action:'start',newProfile:true});assert.equal(entered.sharing,true);assert.doesNotMatch(JSON.stringify(entered),/fixture-access-token/);
 assert.equal((await post({action:'models'})).models.length,2);await post({action:'selectModel',model:'fixture-plan-a'});
 hostAuthorized=true;
 assert.equal((await s.request(api,{...sample,student:'FICTICIO_BLOQUEAR'})).status,422);assert.equal((await s.request(api,{...sample,kind:'test'})).status,422);
 const q=await post(sample);assert.match(q.prompt,/observação descritiva/);assert.doesNotMatch(q.prompt,/CANARIO_DOCENTE|fixture-access-token|FICTICIO_BLOQUEAR/);
 const ask={action:'generateSample',quoteToken:q.quoteToken,confirmed:true,creditsConfirmed:true};
 assert.equal((await s.request(api,ask,{'X-CSRF-Token':'wrong'})).status,403);
 assert.equal((await s.request(api,{...ask,confirmed:false})).status,422);assert.equal((await s.request(api,{...ask,creditsConfirmed:false})).status,422);
 hostAuthorized=false;assert.equal((await s.request(api,ask)).status,422);assert.equal((await post({action:'inspect'})).sampleAttempted,false);
 hostAuthorized=true;const q2=await post(sample);assert.equal((await s.request(api,ask)).status,422);
 const result=await post({...ask,quoteToken:q2.quoteToken});assert.equal(result.status,'completed');assert.match(result.text,/Demonstração/);
 assert.equal((await post({action:'inspect'})).sampleAttempted,true);assert.equal((await s.request(api,{...ask,quoteToken:q2.quoteToken})).status,422);assert.equal((await s.request(api,sample)).status,422);
 assert.deepEqual(rows(data,'SELECT * FROM teacher_profile'),originalProfile);assert.deepEqual(rows(data,'SELECT * FROM release_terms_acceptances'),receipts);assert.deepEqual(rows(data,'SELECT * FROM external_ledger'),[]);
 for(const path of ['/api/profile','/api/classes','/api/students','/api/reports','/api/privacy/rights'])assert.equal((await s.request(path,{action:'inspect'})).status,403);
 hostAuthorized=false;s=await launch(b,{catalogOnly:true,allowSample:true});l=await s.legal();assert.equal(l.status,'acceptance_required');assert.equal(l.release.versionName,'6.5.100043');assert.equal((await s.request(api,{action:'inspect'})).status,428);assert.equal((await s.request('/api/privacy/accept',consent(l))).status,403);
 s=await launch(b);l=await s.legal();assert.equal((await s.request('/api/privacy/accept',consent(l))).status,200);
 s=await launch(b,{catalogOnly:true,allowSample:true});l=await s.legal();assert.equal(l.status,'accepted');state=await post({action:'inspect'});assert.equal(state.sampleEnabled,false);assert.equal(state.sampleAttempted,false);assert.equal((await s.request(api,sample)).status,422);
 assert.equal(rows(data,'SELECT * FROM release_terms_acceptances').length,2);assert.deepEqual(rows(data,'SELECT * FROM teacher_profile'),originalProfile);
 // The separate exclusive directory is not the normal teacher data path. It
 // cannot silently create/accept a teacher; never route around this boundary.
 const unattached=join(dir,'catalog-private-fixture');s=await launch(b,{catalogOnly:true,allowSample:true,dataDirectory:unattached});l=await s.legal();assert.equal(l.existingProfile,false);assert.equal((await s.request('/api/profile',profile(consent(l)))).status,403);assert.equal((await s.request(api,{action:'inspect'})).status,428);
});

test('standalone old catalog launcher uses separate private data root rather than teacher storage',()=>{
 // These are fictional path strings; the test never reads the host folders.
 const normal=homologationDirectory('C:\\Users\\DocenteQA\\AppData\\Local');
 const catalog=catalogOnlineDirectory('C:\\Users\\DocenteQA\\AppData\\Local\\PlanejaTech-Catalogo-Online-Privado-v6');
 assert.notEqual(normal.toLowerCase(),catalog.toLowerCase());
 assert.match(normal,/PlanejaTech-Catalogo-v6\\data$/);
 assert.match(catalog,/PlanejaTech-Catalogo-Online-Privado-v6\\catalogo-real\\data$/);
});
