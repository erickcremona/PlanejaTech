import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile,lstat,writeFile,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
async function boundFixture(t){
 const {copyFile,cp,rename}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'lgpd-bound-journal-')),dir=join(root,'data'),other=join(root,'other');
 const {mkdir}=await import('node:fs/promises');await mkdir(dir,{mode:0o700});await mkdir(other,{mode:0o700});
 const procs=new Set();
 t.after(async()=>{for(const p of procs){const done=once(p,'exit');p.kill('SIGKILL');await done.catch(()=>{})}await rm(root,{recursive:true,force:true})});
 async function launch(path=dir,binding='required',mode='none'){
  const proc=fork(new URL('../../host/bound-journal-process.mjs',import.meta.url),[path,mode,binding],{stdio:['ignore','ignore','ignore','ipc']});procs.add(proc);
  const [ready]=await once(proc,'message');assert.equal(ready.ready,true);
  const h={Origin:ready.address,'Content-Type':'application/json'};
  const {sessionToken,csrfToken}=await(await fetch(ready.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(ready.launchUrl).hash.slice(1)})})).json();
  const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};
  const get=path=>fetch(ready.address+path,{headers}),post=(path,body)=>fetch(ready.address+path,{method:'POST',headers,body:JSON.stringify(body)});
  const legal=await(await get('/api/privacy')).json(),payload={operationId:randomUUID(),expectedRevision:0,fullName:'Docente Bound Journal QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256}};
  const message=async m=>{const wait=once(proc,'message');proc.send(m);return (await wait)[0]};
  const stop=async()=>{const done=once(proc,'exit');assert.deepEqual(await message({action:'stop'}),{closed:true});assert.deepEqual(await done,[0,null]);procs.delete(proc)};
  const kill=async()=>{const done=once(proc,'exit');proc.kill('SIGKILL');assert.deepEqual(await done,[null,'SIGKILL']);procs.delete(proc)};
  const prepare=()=>post('/api/privacy/native-prepare',payload);
  const authorize=async id=>{assert.deepEqual(await message({action:'mark',id}),{ok:true});assert.deepEqual(await message({action:'confirm',id}),{ok:true})};
  const crashSubmit=async()=>{const done=once(proc,'exit');await assert.rejects(post('/api/profile',payload));assert.deepEqual(await done,[null,'SIGKILL']);procs.delete(proc)};
  return {get,post,payload,stop,kill,prepare,authorize,message,crashSubmit};
 }
 const anchor=(path=dir)=>{const d=openDatabase(path,{migrations:studioMigrations});try{return d.prepare("SELECT * FROM operations WHERE action='nativeLegalJournalInstance'").all()}finally{d.close()}};
 const journalPath=path=>join(path,'native-legal-attempts');
 const mutate=(sql,...args)=>{const d=openDatabase(dir,{migrations:studioMigrations});try{return d.prepare(sql).run(...args)}finally{d.close()}};
 const head=()=>{const d=openDatabase(dir,{migrations:studioMigrations});try{const r=d.prepare("SELECT result_json,payload_hash FROM operations WHERE action='nativeLegalJournalHead'").get();return r?{...JSON.parse(r.result_json),headSha256:r.payload_hash}:null}finally{d.close()}};
 return {dir,other,root,launch,anchor,journalPath,copyFile,cp,rename,mutate,head};
}
test('same-instance manifest with admitted attempt removed after SIGKILL cannot admit replacement',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision'),r=await a.prepare();assert.equal(r.status,200);
 await a.kill();const journal=f.journalPath(f.dir),record=a.payload.operationId+'.attempt.json';
 // Keep same immutable instance manifest. Preserve removed evidence in fixture.
 await f.rename(join(journal,record),join(f.root,'preserved-admitted-attempt.json'));
 const b=await f.launch(f.dir,'required');assert.equal((await b.prepare()).status,403);
 assert.equal((await b.get('/api/profile')).status,428);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'unknown'});
 assert.equal((await b.message({action:'inventory'})).inventory.valid,false);assert.deepEqual(await readdir(journal),['instance.json']);await b.stop();
});
test('same-instance old closed corpus rollback after a new durable admission and SIGKILL fails closed',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision'),r=await a.prepare();assert.equal(r.status,200);
 const challenge=(await r.json()).challenge;assert.deepEqual(await a.message({action:'cancel',id:challenge}),{ok:'ack'});
 assert.deepEqual(await(await a.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'not_committed'});
 await a.stop();const old=join(f.root,'old-journal-exact');await f.cp(f.journalPath(f.dir),old,{recursive:true});
 const b=await f.launch(f.dir,'required');assert.equal((await b.prepare()).status,200);await b.kill();
 await f.rename(f.journalPath(f.dir),join(f.root,'preserved-latest-journal'));
 await f.cp(old,f.journalPath(f.dir),{recursive:true});
 const c=await f.launch(f.dir,'required');assert.equal((await c.prepare()).status,403);
 assert.deepEqual(await(await c.get('/api/privacy/native-recovery/'+b.payload.operationId)).json(),{state:'unknown'});
 assert.equal((await c.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.equal((await c.message({action:'inventory'})).inventory.valid,false);await c.stop();
});
test('actual head SQL failure after fsync admission leaves ahead corpus blocked before native begin, no recreate',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision'),before=f.head();assert.equal(before.sequence,0);
 f.mutate("CREATE TRIGGER fixture_head_abort BEFORE UPDATE ON operations WHEN OLD.action='nativeLegalJournalHead' BEGIN SELECT RAISE(ABORT,'fictional'); END");
 assert.equal((await a.prepare()).status,403);assert.deepEqual(f.head(),before);
 const names=await readdir(f.journalPath(f.dir));assert.equal(names.length,2);assert.ok(names.includes(a.payload.operationId+'.attempt.json'));
 assert.equal((await a.post('/api/profile',a.payload)).status,403);await a.stop();f.mutate('DROP TRIGGER fixture_head_abort');
 const b=await f.launch(f.dir,'required');assert.equal((await b.prepare()).status,403);assert.equal((await b.message({action:'inventory'})).inventory.valid,false);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'unknown'});assert.deepEqual(f.head(),before);await b.stop();
});
test('missing head with existing bound instance never auto-initializes even explicit provision',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision');assert.equal(f.head().sequence,0);await a.stop();
 f.mutate("DELETE FROM operations WHERE action='nativeLegalJournalHead'");
 const b=await f.launch(f.dir,'provision');assert.equal((await b.prepare()).status,403);assert.equal(f.head(),null);assert.deepEqual(await readdir(f.journalPath(f.dir)),['instance.json']);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);await b.stop();
});
test('committed terminal removed from same manifest with anchored closed head cannot reconstruct by ordinary GET',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision'),r=await a.prepare();assert.equal(r.status,200);await a.authorize((await r.json()).challenge);
 assert.equal((await a.post('/api/profile',a.payload)).status,200);const before=f.head();assert.equal(before.sequence,2);assert.equal(before.closed,1);await a.stop();
 await f.rename(join(f.journalPath(f.dir),a.payload.operationId+'.terminal.json'),join(f.root,'preserved-terminal.json'));
 const b=await f.launch(f.dir,'required');assert.equal((await b.get('/api/profile')).status,428);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'unknown'});
 assert.equal((await b.prepare()).status,403);assert.deepEqual(f.head(),before);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);await b.stop();
});
test('bound head actual SIGKILL after SQLite COMMIT before terminal retains anchored pending and exact GET advances once',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision','afterCommit'),r=await a.prepare();assert.equal(r.status,200);
 const pending=f.head();assert.equal(pending.sequence,1);assert.equal(pending.pending,1);
 await a.authorize((await r.json()).challenge);await a.crashSubmit();assert.deepEqual(f.head(),pending);
 const b=await f.launch(f.dir,'required');assert.equal((await b.get('/api/profile')).status,428);assert.equal((await b.prepare()).status,403);
 const recovered=await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json();assert.equal(recovered.state,'committed');
 const closed=f.head();assert.equal(closed.sequence,2);assert.equal(closed.closed,1);assert.equal(closed.pending,0);assert.notEqual(closed.headSha256,pending.headSha256);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),recovered);assert.deepEqual(f.head(),closed);
 assert.equal((await b.get('/api/profile')).status,200);await b.stop();
});
