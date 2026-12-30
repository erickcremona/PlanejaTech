import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
const helper=await import('../frontend/src/privacidade/legal-continuation.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
async function legacy(t){
 const dir=await mkdtemp(join(tmpdir(),'planeja-legal-continuation-'));
 let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
 const db=openDatabase(dir,{migrations:studioMigrations.slice(0,25)});
 try{db.exec("INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,1,'Docente Fictício','QA','Docente','',0)");}finally{db.close();}
 app=await startLocalApplication({dataDirectory:dir,requireAssets:true});
 const res=await fetch(app.address+'/session',{method:'POST',headers:{Origin:app.address,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
 assert.equal(res.status,200);const {sessionToken,csrfToken}=await res.json();
 const get=async path=>{const r=await fetch(app.address+path,{headers:{Authorization:'Bearer '+sessionToken}});assert.equal(r.status,200);return r.json();};
 let posts=0;
 const submit=async acceptance=>{posts++;const r=await fetch(app.address+'/api/privacy/accept',{method:'POST',headers:{Authorization:'Bearer '+sessionToken,Origin:app.address,'X-CSRF-Token':csrfToken,'Content-Type':'application/json'},body:JSON.stringify(acceptance)});assert.equal(r.status,200);return r.json();};
 const inspect=()=>get('/api/privacy');
 const initial=await inspect(),acceptance={accepted:true,version:initial.terms.version,sha256:initial.terms.sha256};
 const receipts=()=>{const d=openDatabase(dir,{migrations:studioMigrations});try{return d.prepare('SELECT document_version,document_sha256 FROM terms_acceptances').all()}finally{d.close()}};
 return {submit,inspect,acceptance,receipts,posts:()=>posts,load:()=>get('/api/profile'),initial};
}
function fn(){assert.equal(typeof helper.continueExistingLegal,'function','missing recovery orchestration for legal acceptance');return helper.continueExistingLegal;}
test('committed receipt survives failed loading; retry inspects and opens without a second POST',async t=>{
 const f=await legacy(t),run=fn();let loads=0;
 const first=await run({...f,load:async()=>{loads++;await f.load();throw Error('fixture_load_failure')}});
 assert.equal(first.state,'accepted_load_failed');assert.equal(f.receipts().length,1);assert.equal(f.posts(),1);assert.equal(loads,1);
 const retry=await run({...f,recover:true,load:async()=>{loads++;await f.load();}});
 assert.equal(retry.state,'opened');assert.equal(f.receipts().length,1);assert.equal(f.posts(),1);assert.equal(loads,2);
});
test('lost POST response is reconciled against actual saved receipt without repeating write',async t=>{
 const f=await legacy(t),run=fn();
 const result=await run({...f,submit:async a=>{await f.submit(a);throw Error('fixture_lost_response')}});
 assert.equal(result.state,'opened');assert.equal(f.receipts().length,1);assert.equal(f.posts(),1);
});
test('unverifiable acceptance never opens data; recovery reads only, before a new explicit submission',async t=>{
 const f=await legacy(t),run=fn();let loaded=0;
 const first=await run({...f,submit:async()=>{throw Error('fixture_no_request')},inspect:async()=>{throw Error('fixture_unavailable')},load:async()=>{loaded++}});
 assert.equal(first.state,'uncertain');assert.equal(f.receipts().length,0);assert.equal(loaded,0);
 const check=await run({...f,recover:true,load:async()=>{loaded++}});
 assert.equal(check.state,'not_accepted');assert.equal(f.posts(),0);assert.equal(loaded,0);
});
test('changed legal documents require a fresh decision and an unknown state cannot open the app',async t=>{
 const f=await legacy(t),run=fn();let loaded=0;
 const changed={...f.initial,terms:{...f.initial.terms,version:'different'}};
 const result=await run({...f,recover:true,inspect:async()=>changed,load:async()=>{loaded++}});
 assert.equal(result.state,'documents_changed');assert.equal(result.privacy.terms.version,'different');
 const unknown=await run({...f,recover:true,inspect:async()=>({status:'unexpected'}),load:async()=>{loaded++}});
 assert.equal(unknown.state,'uncertain');assert.equal(f.posts(),0);assert.equal(loaded,0);
});
test('missing acceptance identity is rejected before submitting or opening',async()=>{
 let called=0;const result=await fn()({acceptance:undefined,submit:async()=>{called++;return {status:'accepted'}},inspect:async()=>{called++;return {status:'accepted'}},load:async()=>{called++}});
 assert.equal(result.state,'uncertain');assert.equal(called,0);
});
test('a different currently accepted document requires reopening rather than endless uncertain retry',async t=>{
 const f=await legacy(t),run=fn();let loads=0;
 const changed={...f.initial,status:'accepted',terms:{...f.initial.terms,version:'0.2'}};
 const result=await run({...f,recover:true,inspect:async()=>changed,load:async()=>{loads++}});
 assert.equal(result.state,'reload_required');assert.equal(f.posts(),0);assert.equal(loads,0);
});
