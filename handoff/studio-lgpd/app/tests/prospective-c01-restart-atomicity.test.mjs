// PROSPECTIVE TEST-ONLY RED: backend restart and atomic SQLite failure. Not approved, not frozen.
// Actual loopback HTTP + SQLite fixture; no native/reader/audio qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {setup,good,id} from './acomp-fixture.mjs';
const endpoint='/api/studio2';
const sha=b=>createHash('sha256').update(b).digest('hex');
const isUuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
async function seed(h,title='Apresentação fictícia C01'){
 const p=await good(h.r,endpoint,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title,kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const draft={...p.draft,slides:[{id:id(),title:'Quadro fictício',text:'Texto QA',duration:2,transition:'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}]};
 const saved=await good(h.r,endpoint,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft});
 const approved=await good(h.r,endpoint,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:saved.revision});
 assert.equal(approved.reviewed,true);
 assert.deepEqual(await good(h.r,endpoint,{action:'get',projectId:approved.id}),approved);
 return approved;
}
async function context(t){const h=await setup(t);await h.profile();const p=await seed(h);return {h,p};}
async function call(r,input,status=200){
 const res=await r(endpoint,input),body=await res.json();
 assert.equal(res.status,status,input.action+' '+JSON.stringify(body));
 if(status===409)assert.equal(body.error,'operation_conflict',input.action);
 return body;
}
async function rejected(r,input){
 const res=await r(endpoint,input),body=await res.json();
 assert.ok([400,409,422].includes(res.status),input.action+' unexpected success '+JSON.stringify(body));
 return body;
}
function snapshot(h){
 const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'),{readOnly:true});
 try{
  const tables=['studio_projects','studio_revisions','studio_assets','studio_asset_chunks','studio_character_versions','studio_asset_derivations','studio_clip_metadata'];
  const original=Object.fromEntries(tables.map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
  const exports=db.prepare('SELECT id,project_id,revision,format,sha256,byte_count,data FROM studio_presentation_exports ORDER BY id').all().map(({data,...m})=>({...m,observedBytes:data.length,observedSha:sha(data)}));
  const receipts=db.prepare("SELECT * FROM operations WHERE action >= 'studio2.' AND action < 'studio2/' ORDER BY action,operation_id").all();
  const typedTables=['studio_presentation_intents','studio_presentation_slot'];
  const intents=Object.fromEntries(typedTables.map(name=>[name,db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name)?db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all():null]));
  return {original,exports,receipts,intents};
 }finally{db.close();}
}
async function status(r){
 const s=await call(r,{action:'presentationIntentStatus'});
 assert.ok(Number.isSafeInteger(s.generation)&&s.generation>=0);
 assert.ok(['empty','reserved','ready'].includes(s.status));
 return s;
}
const reserve=(p,g,op=id(),more={})=>({action:'reservePresentationIntent',intentId:op,expectedGeneration:g,projectId:p.id,expectedRevision:p.revision,format:'pptx',readerProfile:'libreoffice-compatible',...more});
const prepare=q=>({action:'prepareReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration});
const close=q=>({action:'closePresentationIntent',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});
const fence=g=>({action:'fenceEmptyPresentationIntent',expectedGeneration:g,confirmed:true});
function assertReserved(s,q){assert.equal(s.status,'reserved');assert.equal(s.generation,q.expectedGeneration);assert.equal(s.intentId,q.intentId);assert.equal(s.projectId,q.projectId);assert.equal(s.revision,q.expectedRevision);}
function assertReady(s,q){assert.equal(s.status,'ready');assert.equal(s.generation,q.expectedGeneration);assert.equal(s.intentId,q.intentId);assert.equal(s.projectId,q.projectId);assert.equal(s.revision,q.expectedRevision);assert.equal(s.current,true);const m=s.manifest;assert.ok(m&&isUuid(m.id)&&m.format==='pptx'&&m.status==='ready'&&Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes<=64*1024*1024&&/^[a-f0-9]{64}$/.test(m.sha256));return m;}
async function readBound(r,q,m){
 const pieces=[];for(let offset=0;offset<m.bytes;offset+=256*1024){const length=Math.min(256*1024,m.bytes-offset),part=await call(r,{action:'readReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration,exportId:m.id,offset,length});assert.equal(part.offset,offset);assert.equal(part.sha256,m.sha256);const bytes=Buffer.from(part.data,'base64');assert.equal(bytes.length,length);pieces.push(bytes);}
 const bytes=Buffer.concat(pieces);assert.equal(bytes.length,m.bytes);assert.equal(sha(bytes),m.sha256);return bytes;
}

test('C01-R03/R06 backend: lost reserve and prepare response across two fresh application sessions preserves one exact intent and BLOB',async t=>{
 const {h,p}=await context(t),before=snapshot(h),s=await status(h.r),q=reserve(p,s.generation);assert.equal(s.status,'empty');
 // Simulate caller not using the response: the HTTP request actually completes.
 // Native UI/network fault injection remains a separate required proof.
 const first=await h.r(endpoint,q);assert.equal(first.status,200);await first.body.cancel();
 const {r:r2}=await h.restart();const pending=await status(r2);assertReserved(pending,q);
 assert.deepEqual(snapshot(h).exports,before.exports);
 const second=await r2(endpoint,prepare(q));assert.equal(second.status,200);await second.body.cancel();
 const observed=snapshot(h);assert.equal(observed.exports.length,before.exports.length+1);assert.deepEqual(observed.original,before.original);
 const {r:r3}=await h.restart(),m=assertReady(await status(r3),q);
 const row=observed.exports.find(x=>x.id===m.id);assert.ok(row);assert.equal(m.sha256,row.observedSha);assert.equal(m.sha256,row.sha256);assert.equal(m.bytes,row.observedBytes);assert.equal(m.bytes,row.byte_count);
 assert.equal(observed.intents.studio_presentation_slot.length,1);assert.equal(observed.intents.studio_presentation_slot[0].active_intent_id,q.intentId);
 assert.equal(observed.intents.studio_presentation_intents.length,1);assert.equal(observed.intents.studio_presentation_intents[0].export_id,m.id);assert.equal(observed.intents.studio_presentation_intents[0].status,'ready');
 assert.deepEqual(await readBound(r3,q,m),await readBound(r3,q,m));assert.deepEqual(assertReady(await call(r3,prepare(q)),q),m);
 assert.deepEqual(snapshot(h),observed);assert.deepEqual(await good(r3,endpoint,{action:'get',projectId:p.id}),p);
 await call(r3,close(q));const {r:r4}=await h.restart(),empty=await status(r4);assert.equal(empty.status,'empty');assert.equal(empty.generation,q.expectedGeneration+1);
 const closed=snapshot(h);assert.deepEqual(closed.exports,observed.exports);assert.deepEqual(closed.original,before.original);
 assert.deepEqual(closed.receipts,observed.receipts);assert.equal(closed.intents.studio_presentation_intents.length,1);assert.equal(closed.intents.studio_presentation_intents[0].status,'closed');assert.deepEqual({...closed.intents.studio_presentation_intents[0],status:'ready'},{...observed.intents.studio_presentation_intents[0]});
 assert.equal(closed.intents.studio_presentation_slot[0].active_intent_id,null);assert.equal(closed.intents.studio_presentation_slot[0].generation,q.expectedGeneration+1);
});

for(const fault of ['blob','intent'])test('C01-R07 backend atomicity: SQLite AFTER '+fault+' write abort rolls back BLOB and leaves reserved intent retryable after restart',async t=>{
 const {h,p}=await context(t),s=await status(h.r),q=reserve(p,s.generation);assertReserved(await call(h.r,q),q);const before=snapshot(h);assert.equal(before.intents.studio_presentation_intents.length,1);assert.equal(before.intents.studio_presentation_slot[0].active_intent_id,q.intentId);
 // Only this disposable fixture is changed; error is raised AFTER the actual
 // BLOB SQL insert. This is transaction rollback, not process-kill proof.
 const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));
 try{db.exec(fault==='blob'?"CREATE TRIGGER qa_c01_abort AFTER INSERT ON studio_presentation_exports BEGIN SELECT RAISE(ABORT,'qa_c01_after_blob'); END":"CREATE TRIGGER qa_c01_abort AFTER UPDATE OF status ON studio_presentation_intents WHEN NEW.status='ready' BEGIN SELECT RAISE(ABORT,'qa_c01_after_intent'); END");}finally{db.close();}
 const res=await h.r(endpoint,prepare(q));assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'storage_unavailable'});
 assertReserved(await status(h.r),q);assert.deepEqual(snapshot(h),before);
 const {r:r2}=await h.restart();assertReserved(await status(r2),q);assert.deepEqual(snapshot(h),before);
 const clean=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{clean.exec('DROP TRIGGER qa_c01_abort');}finally{clean.close();}
 const m=assertReady(await call(r2,prepare(q)),q),after=snapshot(h);assert.equal(after.exports.length,before.exports.length+1);assert.deepEqual(after.original,before.original);
 assert.equal(sha(await readBound(r2,q,m)),m.sha256);assert.deepEqual(assertReady(await call(r2,prepare(q)),q),m);assert.deepEqual(snapshot(h),after);
});

async function approvedImageFixture(t){
 const {readFile}=await import('node:fs/promises'),h=await setup(t);await h.profile();
 const p=await seed(h),png=await readFile(new URL('./fixtures/arte-ficticia-qa.png',import.meta.url)),assets=endpoint+'/assets';
 let a=await good(h.r,assets,{action:'begin',operationId:id(),projectId:p.id,kind:'image',mime:'image/png',bytes:png.length,sha256:sha(png),authorization:'own',provenance:'Arte própria fictícia QA'});
 for(let offset=0;offset<png.length;offset+=256*1024)a=await good(h.r,assets,{action:'append',assetId:a.id,offset,data:png.subarray(offset,offset+256*1024).toString('base64')});
 a=await good(h.r,assets,{action:'complete',assetId:a.id});
 const draft={...p.draft,slides:p.draft.slides.map(s=>({...s,imageAssetId:a.id}))};
 const updated=await good(h.r,endpoint,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft});
 return {h,p:await good(h.r,endpoint,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:updated.revision}),asset:a};
}
for(const stage of ['reserved','ready'])for(const drift of ['rights','bytes'])test('C01-R08 backend: '+drift+' drift while '+stage+' denies prepare/read until explicit close',async t=>{
 const {h,p,asset}=await approvedImageFixture(t),s=await status(h.r),q=reserve(p,s.generation);
 assertReserved(await call(h.r,q),q);const manifest=stage==='ready'?assertReady(await call(h.r,prepare(q)),q):null;if(manifest)await readBound(h.r,q,manifest);
 // Only a disposable fictional SQLite specimen is mutated, representing a
 // change from another allowed owner or storage corruption, not a real UX.
 const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));
 try{
  if(drift==='rights')assert.equal(db.prepare("UPDATE studio_assets SET authorization='authorized',provenance='Autorização fictícia alterada QA' WHERE id=?").run(asset.id).changes,1);
  else{
   const row=db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset LIMIT 1').get(asset.id),changed=Buffer.from(row.bytes);changed[changed.length-1]^=1;
   assert.equal(db.prepare('UPDATE studio_asset_chunks SET bytes=? WHERE asset_id=? AND offset=?').run(changed,asset.id,row.offset).changes,1);
  }
 }finally{db.close();}
 const current=snapshot(h);await call(h.r,prepare(q),409);const stale=await status(h.r);
 assert.equal(stale.status,stage);assert.equal(stale.intentId,q.intentId);assert.equal(stale.generation,q.expectedGeneration);assert.equal(stale.projectId,q.projectId);assert.equal(stale.revision,q.expectedRevision);assert.equal(stale.current,false);assert.equal(stale.manifest??null,null);
 if(manifest)await call(h.r,{action:'readReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration,exportId:manifest.id,offset:0,length:1},409);
 assert.deepEqual(snapshot(h),current);await call(h.r,close(q));const empty=await status(h.r);assert.equal(empty.status,'empty');assert.equal(empty.generation,q.expectedGeneration+1);
 const closed=snapshot(h);assert.deepEqual(closed.original,current.original);assert.deepEqual(closed.exports,current.exports);assert.deepEqual(closed.receipts,current.receipts);
 assert.equal(closed.intents.studio_presentation_intents.length,1);assert.equal(closed.intents.studio_presentation_intents[0].status,'closed');
 assert.deepEqual({...closed.intents.studio_presentation_intents[0],status:stage},{...current.intents.studio_presentation_intents[0]});
 assert.deepEqual(closed.intents.studio_presentation_slot.map(x=>({...x})),[{...current.intents.studio_presentation_slot[0],generation:q.expectedGeneration+1,active_intent_id:null}]);
});

test('C01-R11 backend: malformed slot generation is blocked after restart; no automatic clearing or BLOB',async t=>{
 const {h,p}=await context(t),s=await status(h.r),q=reserve(p,s.generation);assertReserved(await call(h.r,q),q);
 const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));
 try{assert.equal(db.prepare('UPDATE studio_presentation_slot SET generation=generation+1 WHERE singleton=1').run().changes,1);}finally{db.close();}
 const corrupt=snapshot(h);
 // A corrupt internal invariant is not an ordinarily stale client request:
 // either storage-unavailable or explicit conflict is safe, not ready/empty.
 const res=await h.r(endpoint,{action:'presentationIntentStatus'});assert.ok([409,503].includes(res.status));
 await res.body.cancel();const prep=await h.r(endpoint,prepare(q));assert.ok([409,503].includes(prep.status));await prep.body.cancel();assert.deepEqual(snapshot(h),corrupt);
 // Genuine startup validation may refuse open entirely; it must not repair
 // or silently clear the damaged state. The fresh read-only specimen remains.
 let reopened;try{reopened=await h.restart();}catch(e){
  assert.ok(['storage_error','operation_conflict'].includes(e?.code),'startup refusal must be typed, not arbitrary failure');
 }
 if(reopened){const after=await reopened.r(endpoint,{action:'presentationIntentStatus'});assert.ok([409,503].includes(after.status));await after.body.cancel();}
 assert.deepEqual(snapshot(h),corrupt);
});
