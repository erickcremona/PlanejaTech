import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile,lstat,writeFile,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'lgpd-journal-'));let proc;
 t.after(async()=>{if(proc&&!proc.killed){const wait=once(proc,'exit');proc.kill('SIGKILL');await wait.catch(()=>{})}await rm(dir,{recursive:true,force:true})});
 async function launch(mode='none'){
  proc=fork(new URL('../../host/journal-process.mjs',import.meta.url),[dir,mode],{stdio:['ignore','ignore','ignore','ipc']});
  const [ready]=await once(proc,'message');assert.equal(ready.ready,true);
  const h={Origin:ready.address,'Content-Type':'application/json'};
  const {sessionToken,csrfToken}=await(await fetch(ready.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(ready.launchUrl).hash.slice(1)})})).json();
  const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};
  const get=path=>fetch(ready.address+path,{headers}),post=(path,body)=>fetch(ready.address+path,{method:'POST',headers,body:JSON.stringify(body)});
  const legal=await(await get('/api/privacy')).json();
  const payload={operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictícia Journal',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256}};
  const message=async m=>{const wait=once(proc,'message');proc.send(m);return (await wait)[0]};
  const stop=async()=>{const done=once(proc,'exit');assert.deepEqual(await message({action:'stop'}),{closed:true});assert.deepEqual(await done,[0,null]);proc=null};
  const kill=async()=>{const done=once(proc,'exit');proc.kill('SIGKILL');assert.deepEqual(await done,[null,'SIGKILL']);proc=null};
  const crashSubmit=async p=>{const done=once(proc,'exit');await assert.rejects(post('/api/profile',p));assert.deepEqual(await done,[null,'SIGKILL']);proc=null};
  const prepare=async p=>{const r=await post('/api/privacy/native-prepare',p);assert.equal(r.status,200);return (await r.json()).challenge};
  const authorize=async id=>{assert.deepEqual(await message({action:'mark',id}),{ok:true});assert.deepEqual(await message({action:'confirm',id}),{ok:true})};
  return {payload,post,get,message,stop,kill,crashSubmit,prepare,authorize};
 }
 const journalPath=join(dir,'native-legal-attempts');
 const journal=async()=>{const names=await readdir(journalPath);return Promise.all(names.sort().map(async name=>({name,mode:(await lstat(join(journalPath,name))).mode&0o777,body:JSON.parse(await readFile(join(journalPath,name),'utf8'))})))};
 const snapshot=()=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return Object.fromEntries(['teacher_profile','terms_acceptances','release_terms_acceptances','operations'].map(s=>[s,db.prepare('SELECT * FROM '+s+' ORDER BY 1,2').all()]))}finally{db.close()}};
 const mutate=(sql,...args)=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare(sql).run(...args)}finally{db.close()}};
 return {launch,journalPath,journal,snapshot,mutate};
}
test('durable admission exists before native gesture; SIGKILL after prepare/no marker remains unknown across restart',async t=>{
 const f=await fixture(t),a=await f.launch(),before=f.snapshot();await a.prepare(a.payload);
 const rows=await f.journal();assert.equal(rows.length,1);assert.equal(rows[0].mode,0o600);assert.equal(rows[0].body.operationId,a.payload.operationId);
 assert.equal(JSON.stringify(rows).includes(a.payload.fullName),false);assert.deepEqual(f.snapshot(),before);
 await a.kill();const b=await f.launch();
 assert.equal((await b.post('/api/privacy/native-prepare',b.payload)).status,403);
 assert.equal((await b.post('/api/profile',a.payload)).status,403);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'unknown'});
 assert.equal((await b.get('/api/profile')).status,428);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.deepEqual(f.snapshot(),before);assert.deepEqual(await f.journal(),rows);await b.stop();
});
test('SIGKILL after native guard but before SQLite COMMIT leaves durable unknown, even with actual rollback on reopen',async t=>{
 const f=await fixture(t),a=await f.launch('beforeCommit'),before=f.snapshot(),id=await a.prepare(a.payload);await a.authorize(id);
 await a.crashSubmit(a.payload);assert.deepEqual(f.snapshot(),before);
 const b=await f.launch();assert.equal((await b.get('/api/profile')).status,428);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'unknown'});
 assert.equal((await b.post('/api/privacy/native-prepare',b.payload)).status,403);
 assert.equal((await b.post('/api/profile',a.payload)).status,403);
 assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.equal((await f.journal()).length,1);assert.deepEqual(f.snapshot(),before);await b.stop();
});
test('SIGKILL after actual SQLite COMMIT before journal terminal; exact authenticated GET closes journal once',async t=>{
 const f=await fixture(t),a=await f.launch('afterCommit'),id=await a.prepare(a.payload);await a.authorize(id);
 await a.crashSubmit(a.payload);const saved=f.snapshot();assert.equal(saved.teacher_profile.length,1);assert.equal(saved.terms_acceptances.length,1);assert.equal(saved.release_terms_acceptances.length,1);assert.equal(saved.operations.length,1);
 assert.equal((await f.journal()).length,1);
 const b=await f.launch();assert.equal((await b.get('/api/profile')).status,428);
 assert.equal((await b.post('/api/privacy/native-prepare',b.payload)).status,403);
 assert.equal((await b.post('/api/profile',a.payload)).status,403);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+b.payload.operationId)).json(),{state:'unknown'});
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'committed',acceptedAt:saved.release_terms_acceptances[0].accepted_at});
 const rows=await f.journal();assert.equal(rows.length,2);assert.equal(rows.find(x=>x.body.kind==='terminal').body.state,'committed');
 assert.equal((await b.get('/api/profile')).status,200);assert.deepEqual(f.snapshot(),saved);await b.stop();
 const c=await f.launch();assert.equal((await c.get('/api/profile')).status,200);assert.deepEqual(f.snapshot(),saved);assert.deepEqual(await f.journal(),rows);await c.stop();
});
test('recognized native explicit cancel records authoritative non-start durably; new explicit operation only',async t=>{
 const f=await fixture(t),a=await f.launch(),before=f.snapshot(),id=await a.prepare(a.payload);
 assert.deepEqual(await a.message({action:'cancel',id}),{ok:'ack'});
 assert.deepEqual(await(await a.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'not_committed'});
 const rows=await f.journal();assert.equal(rows.length,2);assert.equal(rows.find(x=>x.body.kind==='terminal').body.state,'not_started');
 assert.deepEqual(f.snapshot(),before);await a.stop();
 const b=await f.launch();assert.equal((await b.post('/api/profile',a.payload)).status,403);const nid=await b.prepare(b.payload);await b.authorize(nid);
 assert.equal((await b.post('/api/profile',b.payload)).status,200);assert.equal((await f.journal()).length,4);await b.stop();
});
test('actual SQL trigger rollback records authoritative terminal rollback with no receipt/profile mutation',async t=>{
 const f=await fixture(t),a=await f.launch(),before=f.snapshot();
 f.mutate("CREATE TRIGGER fixture_abort BEFORE INSERT ON operations WHEN NEW.action='nativeLegalAcceptance' BEGIN SELECT RAISE(ABORT,'fixture'); END");
 const id=await a.prepare(a.payload);await a.authorize(id);
 assert.equal((await a.post('/api/profile',a.payload)).status,403);assert.deepEqual(f.snapshot(),before);
 const terminal=(await f.journal()).find(x=>x.body.kind==='terminal');assert.equal(terminal.body.state,'rolled_back');
 f.mutate('DROP TRIGGER fixture_abort');await a.stop();
 const b=await f.launch();assert.equal((await b.post('/api/profile',a.payload)).status,403);const bid=await b.prepare(b.payload);await b.authorize(bid);assert.equal((await b.post('/api/profile',b.payload)).status,200);await b.stop();
});
for(const kind of ['truncated','unexpected','symlink','oversized'])test('journal '+kind+' fails closed without deleting evidence, rights still available',async t=>{
 const f=await fixture(t),a=await f.launch();await a.prepare(a.payload);await a.kill();
 const filename=a.payload.operationId+'.attempt.json',path=join(f.journalPath,filename);
 if(kind==='truncated')await writeFile(path,'{"schema":');
 else if(kind==='unexpected')await writeFile(join(f.journalPath,'unexpected.txt'),'fictional unexpected',{mode:0o600});
 else if(kind==='oversized')await writeFile(path,'x'.repeat(1025));
 else{await rm(path);await symlink('outside-fictional-target',path);}
 const before=await readdir(f.journalPath),b=await f.launch();
 assert.equal((await b.post('/api/privacy/native-prepare',b.payload)).status,403);assert.equal((await b.post('/api/profile',a.payload)).status,403);
 assert.deepEqual(await(await b.get('/api/privacy/native-recovery/'+a.payload.operationId)).json(),{state:'unknown'});
 assert.equal((await b.get('/api/profile')).status,428);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);
 assert.deepEqual(await readdir(f.journalPath),before);await b.stop();
});
test('journal terminal contradicted by actual committed marker fails closed even if record structurally canonical',async t=>{
 const f=await fixture(t),a=await f.launch(),id=await a.prepare(a.payload);await a.authorize(id);assert.equal((await a.post('/api/profile',a.payload)).status,200);
 const saved=f.snapshot(),terminal=(await f.journal()).find(r=>r.body.kind==='terminal');
 const {acceptedAt,...rest}=terminal.body;await writeFile(join(f.journalPath,terminal.name),JSON.stringify({...rest,state:'not_started'})+'\n');
 await a.stop();const b=await f.launch();
 assert.equal((await b.get('/api/profile')).status,428);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);assert.deepEqual(f.snapshot(),saved);await b.stop();
});
test('bounded journal quota retains all 128 attempt and terminal records, refuses excess without destructive cleanup',async t=>{
 const {openNativeAttemptJournal}=await import('../src/modules/privacidade/native-attempt-journal.mjs');
 const dir=await mkdtemp(join(tmpdir(),'journal-capacity-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const j=openNativeAttemptJournal(dir);
 for(let i=0;i<128;i++){
  const b={operation:randomUUID(),releaseScope:'a'.repeat(64),payload:'b'.repeat(64)};
  const a=j.admit(b);j.terminal(a,'not_started'); // isolated journal capacity fixture, not a real grant outcome
 }
 const names=await readdir(join(dir,'native-legal-attempts'));assert.equal(names.length,256);
 assert.equal(j.status().valid,true);assert.equal(j.status().full,true);assert.equal(j.status().pending,null);
 assert.throws(()=>j.admit({operation:randomUUID(),releaseScope:'a'.repeat(64),payload:'b'.repeat(64)}),/native_journal_unavailable/);
 assert.deepEqual(await readdir(join(dir,'native-legal-attempts')),names);
});
