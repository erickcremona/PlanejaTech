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
test('repeat durable canceled GET is not_committed, read-only across restart, fresh explicit attempt still possible',async t=>{
 const f=await fixture(t),a=await f.launch(),id=await a.prepare(a.payload);
 assert.deepEqual(await a.message({action:'cancel',id}),{ok:'ack'});
 const url='/api/privacy/native-recovery/'+a.payload.operationId;
 assert.deepEqual(await(await a.get(url)).json(),{state:'not_committed'});
 const rows=await f.journal(),before=f.snapshot();
 assert.deepEqual(await(await a.get(url)).json(),{state:'not_committed'});
 assert.deepEqual(await f.journal(),rows);assert.deepEqual(f.snapshot(),before);await a.stop();
 const b=await f.launch();assert.deepEqual(await(await b.get(url)).json(),{state:'not_committed'});
 const newid=await b.prepare(b.payload);assert.deepEqual(await(await b.get(url)).json(),{state:'not_committed'});
 await b.authorize(newid);assert.equal((await b.post('/api/profile',b.payload)).status,200);await b.stop();
});
test('repeat durable rollback GET read-only across restart, exact unrelated pending remains pending',async t=>{
 const f=await fixture(t),a=await f.launch();f.mutate("CREATE TRIGGER fixture_abort BEFORE INSERT ON operations WHEN NEW.action='nativeLegalAcceptance' BEGIN SELECT RAISE(ABORT,'fixture'); END");
 const id=await a.prepare(a.payload);await a.authorize(id);assert.equal((await a.post('/api/profile',a.payload)).status,403);
 const url='/api/privacy/native-recovery/'+a.payload.operationId;const rows=await f.journal(),before=f.snapshot();
 assert.deepEqual(await(await a.get(url)).json(),{state:'not_committed'});assert.deepEqual(await f.journal(),rows);assert.deepEqual(f.snapshot(),before);
 f.mutate('DROP TRIGGER fixture_abort');await a.stop();const b=await f.launch();
 assert.deepEqual(await(await b.get(url)).json(),{state:'not_committed'});
 const nid=await b.prepare(b.payload),pending=await f.journal();assert.deepEqual(await(await b.get(url)).json(),{state:'not_committed'});assert.deepEqual(await f.journal(),pending);
 await b.authorize(nid);assert.equal((await b.post('/api/profile',b.payload)).status,200);await b.stop();
});
async function boundFixture(t){
 const {copyFile,cp,rename}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'lgpd-bound-journal-')),dir=join(root,'data'),other=join(root,'other');
 const {mkdir}=await import('node:fs/promises');await mkdir(dir,{mode:0o700});await mkdir(other,{mode:0o700});
 const procs=new Set();
 t.after(async()=>{for(const p of procs){const done=once(p,'exit');p.kill('SIGKILL');await done.catch(()=>{})}await rm(root,{recursive:true,force:true})});
 async function launch(path=dir,binding='required'){
  const proc=fork(new URL('../../host/bound-journal-process.mjs',import.meta.url),[path,'none',binding],{stdio:['ignore','ignore','ignore','ipc']});procs.add(proc);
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
  return {get,post,payload,stop,kill,prepare,authorize,message};
 }
 const anchor=(path=dir)=>{const d=openDatabase(path,{migrations:studioMigrations});try{return d.prepare("SELECT * FROM operations WHERE action='nativeLegalJournalInstance'").all()}finally{d.close()}};
 const journalPath=path=>join(path,'native-legal-attempts');
 return {dir,other,root,launch,anchor,journalPath,copyFile,cp,rename};
}
test('required mode without a bound instance does not create journal or admit attempt; explicit pristine provision binds DB and FS',async t=>{
 const f=await boundFixture(t),a=await f.launch();assert.equal((await a.prepare()).status,403);assert.deepEqual(f.anchor(),[]);await assert.rejects(readdir(f.journalPath(f.dir)),e=>e.code==='ENOENT');await a.stop();
 const b=await f.launch(f.dir,'provision');assert.equal(f.anchor().length,1);const inv=(await b.message({action:'inventory'})).inventory;assert.equal(inv.valid,true);assert.equal(inv.attempts,0);assert.match(inv.instanceId,/^[a-f0-9-]{36}$/);
 const original=JSON.parse(await readFile(join(f.journalPath(f.dir),'instance.json'),'utf8'));assert.equal(original.instanceId,inv.instanceId);assert.equal((await b.prepare()).status,200);await b.stop();
});
test('DB-only backup or missing manifest is not fresh: required/provision modes both fail closed without recreation',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision');const p=await a.prepare();assert.equal(p.status,200);const id=(await p.json()).challenge;await a.authorize(id);assert.equal((await a.post('/api/profile',a.payload)).status,200);await a.stop();
 await f.copyFile(join(f.dir,'planejatech.sqlite3'),join(f.other,'planejatech.sqlite3'));
 const b=await f.launch(f.other,'provision');assert.equal((await b.get('/api/profile')).status,428);assert.equal((await b.prepare()).status,403);assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);await assert.rejects(readdir(f.journalPath(f.other)),e=>e.code==='ENOENT');await b.stop();
 await f.rename(f.journalPath(f.dir),join(f.root,'preserved-original-journal'));
 const c=await f.launch(f.dir,'provision');assert.equal((await c.get('/api/profile')).status,428);assert.equal((await c.prepare()).status,403);await assert.rejects(readdir(f.journalPath(f.dir)),e=>e.code==='ENOENT');await c.stop();
});
test('foreign journal manifest from second bound instance cannot be substituted',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision');await a.stop();const b=await f.launch(f.other,'provision');await b.stop();
 assert.notEqual(f.anchor()[0].operation_id,f.anchor(f.other)[0].operation_id);
 await f.rename(f.journalPath(f.dir),join(f.root,'preserved-original-journal'));await f.cp(f.journalPath(f.other),f.journalPath(f.dir),{recursive:true});
 const c=await f.launch(f.dir,'provision');assert.equal((await c.prepare()).status,403);assert.equal((await c.post('/api/privacy/rights',{action:'inspect'})).status,200);assert.equal((await c.message({action:'inventory'})).inventory.valid,false);await c.stop();
});
test('two independent Node/native processes same directory contend one durable lock; lock inode retained; pending stays unknown after owner death',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision'),b=await f.launch(f.dir,'required');
 const [x,y]=await Promise.all([a.prepare(),b.prepare()]);assert.deepEqual([x.status,y.status],[200,403]);
 const lock=join(f.dir,'.native-legal-instance.lock'),inode=(await lstat(lock)).ino;
 assert.equal((await b.post('/api/privacy/rights',{action:'inspect'})).status,200);assert.equal((await b.message({action:'inventory'})).inventory.valid,false);
 await a.kill();await b.stop();const c=await f.launch(f.dir,'required');
 assert.equal((await lstat(lock)).ino,inode);assert.equal((await c.prepare()).status,403);
 const inv=(await c.message({action:'inventory'})).inventory;assert.equal(inv.valid,true);assert.equal(inv.pending,1);await c.stop();
});
for(const mode of ['legacy_without_native_host','native_without_journal_option'])test('bound data cannot silently fall back through '+mode+', rights independent',async t=>{
 const f=await boundFixture(t),a=await f.launch(f.dir,'provision'),prep=await a.prepare();assert.equal(prep.status,200);await a.authorize((await prep.json()).challenge);assert.equal((await a.post('/api/profile',a.payload)).status,200);await a.stop();
 const {startLocalApplication}=await import('../src/runtime/local-app.mjs'),{createHostBoundary}=await import('../../host/host-boundary.mjs');
 const host=mode==='native_without_journal_option'?await createHostBoundary():null;
 const release={schema:1,kind:'fixture',versionCode:100042,versionName:'6.5.100042-fixture',source:'1'.repeat(40)};
 const app=await startLocalApplication({dataDirectory:f.dir,versionedTermsFixture:release,...(host?{nativeLegalHost:host.node}:{})});t.after(async()=>{await app.close();await host?.close()});
 const h={Origin:app.address,'Content-Type':'application/json'};
 const {sessionToken,csrfToken}=await(await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})})).json();
 const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};
 assert.equal((await fetch(app.address+'/api/profile',{headers})).status,428);
 assert.equal((await fetch(app.address+'/api/profile',{method:'POST',headers,body:JSON.stringify({...a.payload,expectedRevision:1,operationId:randomUUID()})})).status,403);
 assert.equal((await fetch(app.address+'/api/privacy/rights',{method:'POST',headers,body:JSON.stringify({action:'inspect'})})).status,200);
});
