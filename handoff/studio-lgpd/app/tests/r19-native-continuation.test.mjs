import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {createHostBoundary} from '../../host/host-boundary.mjs';
const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const data={fullName:'Docente Fictícia QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false};
async function fixture(t,wrap=null){
 const dir=await mkdtemp(join(tmpdir(),'lgpd-r18-'));let app,host;
 t.after(async()=>{await app?.close();await host?.close();await rm(dir,{recursive:true,force:true})});
 const mutate=(sql,...args)=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare(sql).run(...args)}finally{db.close()}};
 const snapshot=()=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return Object.fromEntries(['teacher_profile','terms_acceptances','release_terms_acceptances','operations'].map(s=>[s,db.prepare('SELECT * FROM '+s+' ORDER BY 1,2').all()]))}finally{db.close()}};
 async function start(code=100042,native=true){
  await app?.close();await host?.close();host=native?await createHostBoundary():null;
  app=await startLocalApplication({dataDirectory:dir,...(code?{versionedTermsFixture:release(code)}:{}),...(host?{nativeLegalHost:wrap?wrap(host):host.node}:{})});
  const h={Origin:app.address,'Content-Type':'application/json'};
  const {sessionToken,csrfToken}=await(await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})})).json();
  const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};
  const get=path=>fetch(app.address+path,{headers}),post=(path,body)=>fetch(app.address+path,{method:'POST',headers,body:JSON.stringify(body)});
  const legal=await(await get('/api/privacy')).json();
  const acceptance={accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,...(legal.release?{scopeSha256:legal.release.scopeSha256}:{})};
  const existing={operationId:randomUUID(),expectedRevision:1,acceptance};
  const profile=(revision=0,fields=data)=>({operationId:randomUUID(),expectedRevision:revision,...fields,acceptance});
  const prepare=async p=>{const response=await post('/api/privacy/native-prepare',p);assert.equal(response.status,200);return (await response.json()).challenge;};
  return {get,post,acceptance,existing,profile,prepare,ui:host?.ui};
 }
 async function legacy(){const s=await start(0,false);assert.equal((await s.post('/api/profile',s.profile())).status,200)}
 return {start,legacy,mutate,snapshot,dir,stop:async()=>{await app?.close();await host?.close();app=null;host=null}};
}
function authorize(s,id){assert.equal(s.ui.mark(id,true),true);assert.equal(s.ui.confirm(id),true)}
const marker=(snapshot,op)=>JSON.parse(snapshot.operations.find(r=>r.action==='nativeLegalAcceptance'&&r.operation_id===op).result_json);
test('ordinary accepted-profile edit preserves existing legal receipts and opens after restart',async t=>{
 const f=await fixture(t),s=await f.start();const p=s.profile(),id=await s.prepare(p);authorize(s,id);assert.equal((await s.post('/api/profile',p)).status,200);
 const before=f.snapshot();
 const edit={operationId:randomUUID(),expectedRevision:1,...data,fullName:'Docente Editada QA'};
 assert.equal((await s.post('/api/profile',edit)).status,200);
 const after=f.snapshot();assert.equal(after.teacher_profile[0].revision,2);
 assert.deepEqual(after.terms_acceptances,before.terms_acceptances);assert.deepEqual(after.release_terms_acceptances,before.release_terms_acceptances);
 assert.equal((await s.get('/api/profile')).status,200);
 const r=await f.start();assert.equal((await r.get('/api/profile')).status,200);assert.deepEqual(f.snapshot(),after);
});
test('known accepted rights correction opens after restart without reacceptance or receipt rewrite',async t=>{
 const f=await fixture(t),s=await f.start();const p=s.profile(),id=await s.prepare(p);authorize(s,id);assert.equal((await s.post('/api/profile',p)).status,200);
 const before=f.snapshot();
 const correction={action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:randomUUID(),expectedRevision:1,...data,fullName:'Docente Corrigida QA'};
 assert.equal((await s.post('/api/privacy/rights',correction)).status,200);
 const after=f.snapshot();assert.equal(after.teacher_profile[0].revision,2);
 assert.deepEqual(after.terms_acceptances,before.terms_acceptances);assert.deepEqual(after.release_terms_acceptances,before.release_terms_acceptances);
 assert.equal((await s.get('/api/profile')).status,200);
 const r=await f.start();assert.equal((await r.get('/api/profile')).status,200);assert.deepEqual(f.snapshot(),after);
});
test('actual AFTER marker trigger substituting prior coherent marker rolls back new receipt and all four tables before guard',async t=>{
 const f=await fixture(t),s=await f.start();const p=s.profile(),id=await s.prepare(p);authorize(s,id);assert.equal((await s.post('/api/profile',p)).status,200);
 const next=await f.start(100043),before=f.snapshot();
 f.mutate("CREATE TRIGGER fixture_swap_marker AFTER INSERT ON operations WHEN NEW.action='nativeLegalAcceptance' BEGIN UPDATE operations SET payload_hash=(SELECT payload_hash FROM operations WHERE action='nativeLegalAcceptance' AND operation_id<>NEW.operation_id LIMIT 1),result_json=(SELECT result_json FROM operations WHERE action='nativeLegalAcceptance' AND operation_id<>NEW.operation_id LIMIT 1) WHERE action=NEW.action AND operation_id=NEW.operation_id; END");
 const nid=await next.prepare(next.existing);authorize(next,nid);assert.equal((await next.post('/api/privacy/accept',next.existing)).status,403);
 assert.deepEqual(f.snapshot(),before);
});
test('known accepted chained edits survive restart; unknown inquiry cannot manufacture an outstanding attempt',async t=>{
 const f=await fixture(t),s=await f.start(),p=s.profile(),id=await s.prepare(p);authorize(s,id);assert.equal((await s.post('/api/profile',p)).status,200);
 const before=f.snapshot();
 const edit={operationId:randomUUID(),expectedRevision:1,...data,fullName:'Docente Editada QA'};
 assert.equal((await s.post('/api/profile',edit)).status,200);
 const correction={action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:randomUUID(),expectedRevision:2,...data,fullName:'Docente Corrigida QA'};
 assert.equal((await s.post('/api/privacy/rights',correction)).status,200);
 const after=f.snapshot();assert.equal(after.teacher_profile[0].revision,3);assert.equal(after.operations.filter(r=>r.action==='nativeLegalContinuation').length,2);
 assert.deepEqual(after.terms_acceptances,before.terms_acceptances);assert.deepEqual(after.release_terms_acceptances,before.release_terms_acceptances);
 const r=await f.start();assert.equal((await r.get('/api/profile')).status,200);
 assert.deepEqual(await(await r.get('/api/privacy/native-recovery/'+randomUUID())).json(),{state:'unknown'});
 assert.equal((await r.get('/api/profile')).status,200);assert.deepEqual(f.snapshot(),after);
});
for(const [label,sql] of Object.entries({
 'continuation marker missing':"DELETE FROM operations WHERE action='nativeLegalContinuation'",
 'anchor marker digest changed':"UPDATE operations SET payload_hash='bad' WHERE action='nativeLegalAcceptance'",
 'edit operation digest changed':"UPDATE operations SET payload_hash='bad' WHERE action='saveTeacherProfile'",
 'current fields changed without revision':"UPDATE teacher_profile SET full_name='Fictícia Alteração QA' WHERE singleton=1"
}))test('known-edit restart rejects '+label+', rights remain independent',async t=>{
 const f=await fixture(t),s=await f.start(),p=s.profile(),id=await s.prepare(p);authorize(s,id);assert.equal((await s.post('/api/profile',p)).status,200);
 assert.equal((await s.post('/api/profile',{operationId:randomUUID(),expectedRevision:1,...data,fullName:'Docente Editada QA'})).status,200);
 f.mutate(sql);const tampered=f.snapshot(),r=await f.start();
 assert.equal((await r.get('/api/profile')).status,428);assert.equal((await r.post('/api/privacy/rights',{action:'inspect'})).status,200);assert.deepEqual(f.snapshot(),tampered);
});
test('actual AFTER marker trigger changes stored profile before guard; no guard or commit allowed',async t=>{
 let guardCalls=0;
 const f=await fixture(t,host=>({...host.node,guard:b=>{guardCalls++;return host.node.guard(b)}}));
 const s=await f.start(),before=f.snapshot();
 f.mutate("CREATE TRIGGER fixture_profile_change AFTER INSERT ON operations WHEN NEW.action='nativeLegalAcceptance' BEGIN UPDATE teacher_profile SET full_name='Fictícia Troca QA' WHERE singleton=1; END");
 const p=s.profile(),id=await s.prepare(p);authorize(s,id);assert.equal((await s.post('/api/profile',p)).status,403);
 assert.equal(guardCalls,0);assert.deepEqual(f.snapshot(),before);
});
