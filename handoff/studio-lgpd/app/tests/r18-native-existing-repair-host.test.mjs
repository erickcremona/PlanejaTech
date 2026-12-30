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
test('same-doc existing-profile upgrade needs exact private grant, no legacy row overwrite; v2 marker and GET readback',async t=>{
 const f=await fixture(t);await f.legacy();const original=f.snapshot();const s=await f.start();
 assert.equal((await s.post('/api/privacy/accept',s.existing)).status,403);assert.deepEqual(f.snapshot(),original);
 const id=await s.prepare(s.existing);authorize(s,id);
 assert.equal((await s.post('/api/privacy/accept',s.existing)).status,200);
 const saved=f.snapshot();assert.deepEqual(saved.teacher_profile,original.teacher_profile);assert.deepEqual(saved.terms_acceptances,original.terms_acceptances);
 assert.equal(saved.release_terms_acceptances.length,1);
 const mark=marker(saved,s.existing.operationId);assert.equal(mark.schema,2);assert.equal(mark.mode,'existing');assert.equal(mark.expectedRevision,1);assert.equal(mark.committedRevision,1);
 assert.equal(mark.document.origin,'existing');assert.equal(mark.document.acceptedAt,original.terms_acceptances[0].accepted_at);
 assert.equal(mark.release.origin,'created');assert.equal(mark.release.sequence,saved.release_terms_acceptances[0].seq);assert.equal(mark.release.acceptedAt,saved.release_terms_acceptances[0].accepted_at);
 const next=await f.start(100043);assert.equal((await next.get('/api/profile')).status,428);const nextId=await next.prepare(next.existing);authorize(next,nextId);
 assert.equal((await next.post('/api/privacy/accept',next.existing)).status,200);const updated=f.snapshot();
 assert.deepEqual(updated.terms_acceptances,original.terms_acceptances);assert.deepEqual(updated.release_terms_acceptances[0],saved.release_terms_acceptances[0]);assert.equal(updated.release_terms_acceptances.length,2);
 const restart=await f.start(100043);assert.deepEqual(await(await restart.get('/api/privacy/native-recovery/'+next.existing.operationId)).json(),{state:'committed',acceptedAt:updated.release_terms_acceptances[1].accepted_at});
 assert.equal((await restart.get('/api/profile')).status,200);assert.deepEqual(f.snapshot(),updated);
});
test('repair on newer release preserves historic document and release, adds current receipt and increments profile revision with private grant',async t=>{
 const f=await fixture(t);const init=await f.start();const p=init.profile(),id=await init.prepare(p);authorize(init,id);
 assert.equal((await init.post('/api/profile',p)).status,200);const original=f.snapshot();
 f.mutate("UPDATE teacher_profile SET full_name='' WHERE singleton=1");
 const s=await f.start(100043),before=f.snapshot(),repair=s.profile(1,{...data,fullName:'Docente Reparada Fictícia'});
 assert.equal((await s.post('/api/profile',repair)).status,403);assert.deepEqual(f.snapshot(),before);
 const rid=await s.prepare(repair);authorize(s,rid);assert.equal((await s.post('/api/profile',repair)).status,200);
 const saved=f.snapshot(),m=marker(saved,repair.operationId);assert.equal(m.schema,2);assert.equal(m.mode,'repair');assert.equal(m.committedRevision,2);
 assert.equal(m.document.origin,'existing');assert.equal(m.release.origin,'created');
 assert.deepEqual(saved.terms_acceptances,original.terms_acceptances);assert.deepEqual(saved.release_terms_acceptances[0],original.release_terms_acceptances[0]);assert.equal(saved.release_terms_acceptances.length,2);
 const restart=await f.start(100043);assert.deepEqual(await(await restart.get('/api/privacy/native-recovery/'+repair.operationId)).json(),{state:'committed',acceptedAt:saved.release_terms_acceptances[1].accepted_at});assert.equal((await restart.get('/api/profile')).status,200);
});
test('existing-profile rights correction revokes pending prior native challenge, fresh explicit challenge works',async t=>{
 const f=await fixture(t);await f.legacy();const s=await f.start();
 const old=await s.prepare(s.existing);
 const correction={action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:randomUUID(),expectedRevision:1,...data,fullName:'Docente Corrigida Antes Fictícia'};
 assert.equal((await s.post('/api/privacy/rights',correction)).status,200);
 const after=f.snapshot();
 assert.equal(s.ui.mark(old,true),false);assert.equal(s.ui.confirm(old),false);
 assert.equal((await s.post('/api/privacy/accept',s.existing)).status,403);
 assert.deepEqual(f.snapshot(),after);
 const fresh={...s.existing,operationId:randomUUID(),expectedRevision:2};
 const id=await s.prepare(fresh);authorize(s,id);assert.equal((await s.post('/api/privacy/accept',fresh)).status,200);
 assert.equal(f.snapshot().release_terms_acceptances.length,1);
});
test('repair with already-current release cannot infer a receipt-reuse operation not formally approved',async t=>{
 const f=await fixture(t);const init=await f.start();const p=init.profile(),id=await init.prepare(p);authorize(init,id);assert.equal((await init.post('/api/profile',p)).status,200);
 f.mutate("UPDATE teacher_profile SET full_name='' WHERE singleton=1");
 const s=await f.start(),before=f.snapshot(),repair=s.profile(1,{...data,fullName:'Docente Fictícia'});
 assert.equal((await s.post('/api/privacy/native-prepare',repair)).status,403);
 assert.equal((await s.post('/api/profile',repair)).status,403);
 assert.deepEqual(f.snapshot(),before);
});
for(const mode of ['existing','repair'])for(const order of ['before','after'])test(mode+' recognized cancel '+order+' final guard verifies atomic actual receipt result',async t=>{
 let id,cancelResult;
 const f=await fixture(t,host=>({...host.node,guard:b=>{if(order==='before'){cancelResult=host.ui.cancelResult(id);return host.node.guard(b)}const ok=host.node.guard(b);cancelResult=host.ui.cancelResult(id);return ok}}));
 await f.legacy();if(mode==='repair')f.mutate("UPDATE teacher_profile SET full_name='' WHERE singleton=1");
 const s=await f.start(),before=f.snapshot(),payload=mode==='existing'?s.existing:s.profile(1,{...data,fullName:'Docente Reparada QA'});
 id=await s.prepare(payload);authorize(s,id);const result=await s.post(mode==='existing'?'/api/privacy/accept':'/api/profile',payload);
 assert.equal(cancelResult,'pending');
 if(order==='before'){assert.equal(result.status,403);assert.deepEqual(f.snapshot(),before);}
 else{assert.equal(result.status,200);const saved=f.snapshot();assert.deepEqual(saved.terms_acceptances,before.terms_acceptances);assert.equal(saved.release_terms_acceptances.length,1);
  const m=marker(saved,payload.operationId);assert.equal(m.mode,mode);
  const r=await f.start();assert.deepEqual(await(await r.get('/api/privacy/native-recovery/'+payload.operationId)).json(),{state:'committed',acceptedAt:saved.release_terms_acceptances[0].accepted_at});assert.deepEqual(f.snapshot(),saved);}
});
test('actual trigger failure after receipt write rolls back all four tables; fresh explicit operation only',async t=>{
 const f=await fixture(t);await f.legacy();const s=await f.start(),before=f.snapshot();
 f.mutate("CREATE TRIGGER fixture_reject_marker BEFORE INSERT ON operations WHEN NEW.action='nativeLegalAcceptance' BEGIN SELECT RAISE(ABORT,'fixture'); END");
 const id=await s.prepare(s.existing);authorize(s,id);assert.equal((await s.post('/api/privacy/accept',s.existing)).status,403);assert.deepEqual(f.snapshot(),before);
 f.mutate("DROP TRIGGER fixture_reject_marker");
 assert.equal((await s.post('/api/privacy/accept',s.existing)).status,403);
 const next={...s.existing,operationId:randomUUID()},nid=await s.prepare(next);authorize(s,nid);
 assert.equal((await s.post('/api/privacy/accept',next)).status,200);assert.equal(f.snapshot().release_terms_acceptances.length,1);
});
test('existing profile without historical document receipt creates both new receipt tuples in one transaction and timestamp',async t=>{
 const f=await fixture(t),old=await f.start(100041,false);
 assert.equal((await old.post('/api/profile',old.profile())).status,200);
 const before=f.snapshot();assert.equal(before.terms_acceptances.length,0);assert.equal(before.release_terms_acceptances.length,1);
 const s=await f.start(),id=await s.prepare(s.existing);authorize(s,id);assert.equal((await s.post('/api/privacy/accept',s.existing)).status,200);
 const saved=f.snapshot(),m=marker(saved,s.existing.operationId);
 assert.equal(m.document.origin,'created');assert.equal(m.release.origin,'created');assert.equal(m.document.acceptedAt,m.release.acceptedAt);
 assert.deepEqual(saved.release_terms_acceptances[0],before.release_terms_acceptances[0]);
});
const mutations={
 'marker identity':m=>{m.identity='teacher_profile:2'},
 'marker operation':m=>{m.operationId=randomUUID()},
 'marker payload hash':m=>{m.payloadSha256='9'.repeat(64)},
 'marker expected revision':m=>{m.expectedRevision=2},
 'marker extra key':m=>{m.evil=true},
 'document version':m=>{m.document.version='bad-v1'},
 'document SHA':m=>{m.document.sha256='9'.repeat(64)},
 'document acceptedAt':m=>{m.document.acceptedAt='2020-01-01T00:00:00.000Z'},
 'document origin':m=>{m.document.origin='created'},
 'release sequence':m=>{m.release.sequence+=100},
 'release scope':m=>{m.release.scopeSha256='9'.repeat(64)},
 'release kind':m=>{m.release.kind='packaged'},
 'release name':m=>{m.release.versionName='6.5.999999'},
 'release source':m=>{m.release.source='9'.repeat(40)},
 'release terms SHA':m=>{m.release.termsSha256='9'.repeat(64)},
 'release notice SHA':m=>{m.release.noticeSha256='9'.repeat(64)},
 'release acceptedAt':m=>{m.release.acceptedAt='2020-01-01T00:00:00.000Z'},
 'release origin not approved':m=>{m.release.origin='existing'}
};
for(const [name,mutation] of Object.entries(mutations))test('readback rejects '+name+' even with coherently recomputed marker hash',async t=>{
 const f=await fixture(t);await f.legacy();const s=await f.start(),id=await s.prepare(s.existing);authorize(s,id);
 assert.equal((await s.post('/api/privacy/accept',s.existing)).status,200);
 const original=f.snapshot(),m=marker(original,s.existing.operationId);mutation(m);
 const serialized=JSON.stringify(m),hash=createHash('sha256').update(serialized,'utf8').digest('hex');
 f.mutate("UPDATE operations SET payload_hash=?,result_json=? WHERE action='nativeLegalAcceptance' AND operation_id=?",hash,serialized,s.existing.operationId);
 const tampered=f.snapshot(),reopened=await f.start();
 assert.deepEqual(await(await reopened.get('/api/privacy/native-recovery/'+s.existing.operationId)).json(),{state:'unknown'});
 assert.equal((await reopened.get('/api/profile')).status,428);
 assert.equal((await reopened.post('/api/privacy/accept',s.existing)).status,403);
 assert.equal((await reopened.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.deepEqual(f.snapshot(),tampered);
});
for(const [name,sql] of Object.entries({
 'missing marker':"DELETE FROM operations WHERE action='nativeLegalAcceptance'",
 'missing historical document':"DELETE FROM terms_acceptances",
 'changed historical document timestamp':"UPDATE terms_acceptances SET accepted_at='2020-01-01T00:00:00.000Z'",
 'missing release':"DELETE FROM release_terms_acceptances",
 'changed release timestamp':"UPDATE release_terms_acceptances SET accepted_at='2020-01-01T00:00:00.000Z'",
 'changed profile fields without revision bump':"UPDATE teacher_profile SET full_name='Fictícia Mudança QA'",
 'marker digest mismatch':"UPDATE operations SET payload_hash='bad' WHERE action='nativeLegalAcceptance'"
}))test('readback rejects '+name+', no automatic POST',async t=>{
 const f=await fixture(t);await f.legacy();const s=await f.start(),id=await s.prepare(s.existing);authorize(s,id);
 assert.equal((await s.post('/api/privacy/accept',s.existing)).status,200);f.mutate(sql);
 const tampered=f.snapshot(),reopened=await f.start();
 assert.deepEqual(await(await reopened.get('/api/privacy/native-recovery/'+s.existing.operationId)).json(),{state:'unknown'});
 assert.equal((await reopened.get('/api/profile')).status,428);
 assert.equal((await reopened.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.deepEqual(f.snapshot(),tampered);
});
test('same document version but different fictional historical SHA preserves old tuple and creates distinct current tuple',async t=>{
 const f=await fixture(t);await f.legacy();
 // Explicit synthetic historical fixture: same version text, different digest.
 const oldHash=createHash('sha256').update('Fictitious historical document bytes QA only').digest('hex');
 f.mutate('UPDATE terms_acceptances SET document_sha256=?',oldHash);
 const before=f.snapshot(),s=await f.start();assert.notEqual(s.acceptance.sha256,oldHash);
 const id=await s.prepare(s.existing);authorize(s,id);assert.equal((await s.post('/api/privacy/accept',s.existing)).status,200);
 const saved=f.snapshot(),m=marker(saved,s.existing.operationId);
 assert.equal(saved.terms_acceptances.length,2);assert.deepEqual(saved.terms_acceptances.find(r=>r.document_sha256===oldHash),before.terms_acceptances[0]);
 assert.equal(m.document.version,before.terms_acceptances[0].document_version);assert.equal(m.document.sha256,s.acceptance.sha256);assert.equal(m.document.origin,'created');assert.equal(m.document.acceptedAt,m.release.acceptedAt);
});
test('existing-profile correction also revokes a granted prior intent, no stale confirmation or automatic POST',async t=>{
 const f=await fixture(t);await f.legacy();const s=await f.start(),id=await s.prepare(s.existing);authorize(s,id);
 const correction={action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:randomUUID(),expectedRevision:1,...data,fullName:'Docente Fictícia Após Grant'};
 assert.equal((await s.post('/api/privacy/rights',correction)).status,200);
 const after=f.snapshot();assert.equal((await s.post('/api/privacy/accept',s.existing)).status,403);assert.equal(s.ui.confirm(id),false);assert.deepEqual(f.snapshot(),after);
 const next={...s.existing,operationId:randomUUID(),expectedRevision:2};
 const nid=await s.prepare(next);authorize(s,nid);assert.equal((await s.post('/api/privacy/accept',next)).status,200);
});
for(const mode of ['existing','repair'])test(mode+' recovery is actual new Node process and private C++ process, GET only',async t=>{
 const {fork}=await import('node:child_process'),{once}=await import('node:events');
 const f=await fixture(t);await f.legacy();
 if(mode==='repair')f.mutate("UPDATE teacher_profile SET full_name='' WHERE singleton=1");
 await f.stop();
 let proc;t.after(()=>{if(proc&&!proc.killed)proc.kill()});
 async function launch(){
  proc=fork(new URL('../../host/host-process.mjs',import.meta.url),[f.dir],{stdio:['ignore','ignore','ignore','ipc']});
  const [ready]=await once(proc,'message');assert.equal(ready.ready,true);
  const h={Origin:ready.address,'Content-Type':'application/json'};
  const {sessionToken,csrfToken}=await(await fetch(ready.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(ready.launchUrl).hash.slice(1)})})).json();
  const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};
  const get=path=>fetch(ready.address+path,{headers}),post=(path,body)=>fetch(ready.address+path,{method:'POST',headers,body:JSON.stringify(body)});
  const message=async m=>{const wait=once(proc,'message');proc.send(m);return (await wait)[0]};
  const stop=async()=>{const done=once(proc,'exit');assert.deepEqual(await message({action:'stop'}),{closed:true});assert.deepEqual(await done,[0,null]);proc=null};
  return {pid:ready.pid,get,post,message,stop};
 }
 const a=await launch(),legal=await(await a.get('/api/privacy')).json(),payload={operationId:randomUUID(),expectedRevision:1,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256},...(mode==='repair'?{...data,fullName:'Docente Reparada QA'}:{})};
 const prep=await a.post('/api/privacy/native-prepare',payload);assert.equal(prep.status,200);const id=(await prep.json()).challenge;
 assert.deepEqual(await a.message({action:'mark',id}),{ok:true});assert.deepEqual(await a.message({action:'confirm',id}),{ok:true});
 assert.equal((await a.post(mode==='existing'?'/api/privacy/accept':'/api/profile',payload)).status,200);
 const before=f.snapshot(),m=marker(before,payload.operationId);await a.stop();
 const b=await launch();assert.notEqual(b.pid,a.pid);assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+payload.operationId)).json(),{state:'committed',acceptedAt:m.release.acceptedAt});
 assert.equal((await b.get('/api/profile')).status,200);await b.stop();assert.deepEqual(f.snapshot(),before);
});
