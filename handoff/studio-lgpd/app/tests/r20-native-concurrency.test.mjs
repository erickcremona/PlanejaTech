import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {createHostBoundary} from '../../host/host-boundary.mjs';
const release={schema:1,kind:'fixture',versionCode:100042,versionName:'6.5.100042-fixture',source:'1'.repeat(40)};
const data={fullName:'Docente Fictícia Fragmentação',displayName:'QA',role:'Docente',registration:'',includeRegistration:false};
async function fixture(t,mode){
 const dir=await mkdtemp(join(tmpdir(),'fragment-'));const host=await createHostBoundary();let begins=0,reserves=0;
 const port={...host.node,begin:(...args)=>{begins++;return host.node.begin(...args)},reserve:b=>{reserves++;if(mode==='reserve')throw Error('fixture_uncertain');return host.node.reserve(b)},readback:(...args)=>{if(mode==='readback')throw Error('fixture_uncertain');return host.node.readback(...args)}};
 const app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release,nativeLegalHost:port});
 t.after(async()=>{await app.close();await host.close();await rm(dir,{recursive:true,force:true})});
 const h={Origin:app.address,'Content-Type':'application/json'};
 const {sessionToken,csrfToken}=await(await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})})).json();
 const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};
 const legal=await(await fetch(app.address+'/api/privacy',{headers})).json(),acceptance={accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256};
 const p={operationId:randomUUID(),expectedRevision:0,...data,acceptance};
 const post=(path,body)=>fetch(app.address+path,{method:'POST',headers,body:JSON.stringify(body)});
 const id=(await(await post('/api/privacy/native-prepare',p)).json()).challenge;assert.equal(host.ui.mark(id,true),true);assert.equal(host.ui.confirm(id),true);
 async function fragmented(path,body){
  const bytes=Buffer.from(JSON.stringify(body));let settle;
  const done=new Promise((resolve,reject)=>{settle=httpRequest(app.address+path,{method:'POST',headers:{...headers,'Content-Length':bytes.length,Expect:'100-continue'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});settle.on('error',reject)});
  const ready=once(settle,'continue');settle.flushHeaders();await ready;
  await new Promise((resolve,reject)=>settle.write(bytes.subarray(0,5),e=>e?reject(e):resolve()));
  return async()=>{settle.end(bytes.subarray(5));return done;};
 }
 const snapshot=()=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return Object.fromEntries(['teacher_profile','terms_acceptances','release_terms_acceptances','operations'].map(s=>[s,db.prepare('SELECT * FROM '+s+' ORDER BY 1,2').all()]))}finally{db.close()}};
 const mutate=(sql,...args)=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare(sql).run(...args)}finally{db.close()}};
 const fillCapacity=()=>{const db=openDatabase(dir,{migrations:studioMigrations});try{db.exec('BEGIN IMMEDIATE');const stmt=db.prepare("INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES('nativeLegalContinuation',?,?,?)");for(let i=0;i<999;i++)stmt.run(randomUUID(),'bad','{}');db.exec('COMMIT')}catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}finally{db.close()}};
 return {p,post,fragmented,snapshot,mutate,fillCapacity,counts:()=>({begins,reserves}),get:path=>fetch(app.address+path,{headers})};
}
test('real fragmented ordinary profile body resumes after concurrent A commits but reports unknown; B cannot write',async t=>{
 const f=await fixture(t,'readback'),edit={operationId:randomUUID(),expectedRevision:1,...data,fullName:'B Fictícia'};
 const finish=await f.fragmented('/api/profile',edit);
 assert.equal((await f.post('/api/profile',f.p)).status,503);const saved=f.snapshot();assert.equal(saved.teacher_profile[0].revision,1);
 assert.equal(await finish(),403);assert.deepEqual(f.counts(),{begins:1,reserves:1});assert.deepEqual(f.snapshot(),saved);
 assert.equal((await f.get('/api/profile')).status,428);
});
test('real fragmented prepare body resumes after concurrent A reserve uncertainty; B cannot call begin',async t=>{
 const f=await fixture(t,'reserve'),before=f.snapshot(),other={...f.p,operationId:randomUUID()};
 const finish=await f.fragmented('/api/privacy/native-prepare',other);
 assert.equal((await f.post('/api/profile',f.p)).status,503);
 assert.equal(await finish(),403);assert.deepEqual(f.counts(),{begins:1,reserves:1});assert.deepEqual(f.snapshot(),before);
});
test('native continuation capacity prechecked before ordinary edit, independent rights correction still executes explicitly',async t=>{
 const f=await fixture(t,'none');assert.equal((await f.post('/api/profile',f.p)).status,200);
 f.fillCapacity();
 const before=f.snapshot();assert.equal((await f.get('/api/profile')).status,200);
 const edit={operationId:randomUUID(),expectedRevision:1,...data,fullName:'Edita QA'};
 const denied=await f.post('/api/profile',edit);assert.equal(denied.status,503);assert.deepEqual(await denied.json(),{error:'native_legal_capacity'});assert.deepEqual(f.snapshot(),before);
 const corrected=await f.post('/api/privacy/rights',{action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,...edit});
 assert.equal(corrected.status,200);assert.equal((await corrected.json()).nativeLegalContinuation,'capacity_exhausted');
 const after=f.snapshot();assert.equal(after.teacher_profile[0].revision,2);assert.deepEqual(after.terms_acceptances,before.terms_acceptances);assert.deepEqual(after.release_terms_acceptances,before.release_terms_acceptances);
 assert.equal((await f.get('/api/profile')).status,428);assert.equal((await f.post('/api/privacy/rights',{action:'inspect'})).status,200);
});
