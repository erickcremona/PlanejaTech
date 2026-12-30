// PROSPECTIVE TEST-ONLY RED: C01 recovery contract. Not approved, not frozen.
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
  const tables=['studio_projects','studio_revisions','studio_assets','studio_asset_chunks'];
  const original=Object.fromEntries(tables.map(table=>[table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()]));
  const exports=db.prepare('SELECT id,project_id,revision,format,sha256,byte_count,data FROM studio_presentation_exports ORDER BY id').all().map(({data,...m})=>({...m,observedBytes:data.length,observedSha:sha(data)}));
  const receipts=db.prepare("SELECT * FROM operations WHERE action >= 'studio2.' AND action < 'studio2/' ORDER BY action,operation_id").all();
  return {original,exports,receipts};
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
test('C01-R01 exact reserve replay, changed consent conflict, original/exports unchanged',async t=>{
 const {h,p}=await context(t),before=snapshot(h),s=await status(h.r);assert.equal(s.status,'empty');
 const q=reserve(p,s.generation),a=await call(h.r,q);assertReserved(a,q);const first=snapshot(h);
 assert.deepEqual(await call(h.r,q),a);await call(h.r,{...q,videoOmission:true},409);
 assertReserved(await status(h.r),q);assert.deepEqual(snapshot(h),first);
 assert.deepEqual(first.original,before.original);assert.deepEqual(first.exports,before.exports);
});
test('C01-R02 competing projects/IDs cannot occupy two slots',async t=>{
 const {h,p}=await context(t),other=await seed(h,'Outro projeto fictício'),before=snapshot(h),s=await status(h.r);assert.equal(s.status,'empty');
 const qs=[reserve(p,s.generation),reserve(other,s.generation)];
 const rs=await Promise.all(qs.map(q=>h.r(endpoint,q)));assert.deepEqual(rs.map(r=>r.status).sort((a,b)=>a-b),[200,409]);
 const k=rs.findIndex(r=>r.status===200),winner=await rs[k].json(),loser=await rs[1-k].json();assert.equal(loser.error,'operation_conflict');assertReserved(winner,qs[k]);assertReserved(await status(h.r),qs[k]);
 assert.deepEqual(snapshot(h).original,before.original);assert.deepEqual(snapshot(h).exports,before.exports);
});
test('C01-R04a empty status fence wins before delayed reserve',async t=>{
 const {h,p}=await context(t),before=snapshot(h),s=await status(h.r);assert.equal(s.status,'empty');
 const delayed=reserve(p,s.generation);await call(h.r,fence(s.generation));const next=await status(h.r);assert.equal(next.status,'empty');assert.equal(next.generation,s.generation+1);
 await call(h.r,delayed,409);assert.deepEqual(await status(h.r),next);assert.deepEqual(snapshot(h).original,before.original);assert.deepEqual(snapshot(h).exports,before.exports);
 const fresh=reserve(p,next.generation);assertReserved(await call(h.r,fresh),fresh);
});
test('C01-R04b reservation wins before fence, fence cannot erase owner',async t=>{
 const {h,p}=await context(t),s=await status(h.r);assert.equal(s.status,'empty');const q=reserve(p,s.generation);assertReserved(await call(h.r,q),q);
 const before=snapshot(h);await call(h.r,fence(s.generation),409);assertReserved(await status(h.r),q);assert.deepEqual(snapshot(h),before);
});
test('C01-R05a simultaneous exact prepare creates one immutable BLOB with readback, legacy read blocked',async t=>{
 const {h,p}=await context(t),s=await status(h.r),before=snapshot(h);assert.equal(s.status,'empty');const q=reserve(p,s.generation);assertReserved(await call(h.r,q),q);
 const req=prepare(q),[a,b]=await Promise.all([call(h.r,req),call(h.r,req)]),m=assertReady(a,q);assert.deepEqual(assertReady(b,q),m);assert.deepEqual(assertReady(await status(h.r),q),m);
 const after=snapshot(h);assert.deepEqual(after.original,before.original);assert.equal(after.exports.length,before.exports.length+1);const row=after.exports.find(x=>x.id===m.id);assert.ok(row);assert.equal(row.project_id,p.id);assert.equal(row.revision,p.revision);assert.equal(row.byte_count,m.bytes);assert.equal(row.sha256,m.sha256);assert.equal(row.observedBytes,m.bytes);assert.equal(row.observedSha,m.sha256);
 await readBound(h.r,q,m);await rejected(h.r,{action:'readPresentation',exportId:m.id,offset:0,length:1});await rejected(h.r,{action:'cancelPresentation',operationId:id(),exportId:m.id});
 assert.deepEqual(assertReady(await call(h.r,req),q),m);assert.deepEqual(snapshot(h),after);
});
test('C01-R05b stale source invalidates reserved preparation without new BLOB',async t=>{
 const {h,p}=await context(t),s=await status(h.r);const q=reserve(p,s.generation);assertReserved(await call(h.r,q),q);
 const changed=await good(h.r,endpoint,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,title:'Revisão fictícia atualizada'}});
 assert.equal(changed.reviewed,false);const before=snapshot(h);
 await call(h.r,prepare(q),409);const stale=await status(h.r);assert.equal(stale.intentId,q.intentId);assert.equal(stale.current,false);assert.equal(stale.manifest??null,null);
 assert.deepEqual(snapshot(h),before);await call(h.r,close(q));assert.equal((await status(h.r)).status,'empty');
 assert.deepEqual(await good(h.r,endpoint,{action:'get',projectId:p.id}),changed);
});
test('C01-R09 close fences delayed prepare, preserves ready BLOB, closed replay cannot affect next slot',async t=>{
 const {h,p}=await context(t),s=await status(h.r),q=reserve(p,s.generation);assertReserved(await call(h.r,q),q);
 const before=snapshot(h);await call(h.r,close(q));let empty=await status(h.r);assert.equal(empty.status,'empty');assert.equal(empty.generation,s.generation+1);
 await call(h.r,prepare(q),409);assert.deepEqual(snapshot(h).exports,before.exports);
 const q2=reserve(p,empty.generation);assertReserved(await call(h.r,q2),q2);const m=assertReady(await call(h.r,prepare(q2)),q2);const committed=snapshot(h);
 await call(h.r,close(q2));empty=await status(h.r);assert.equal(empty.generation,q2.expectedGeneration+1);assert.equal(empty.status,'empty');assert.deepEqual(snapshot(h).exports,committed.exports);
 const q3=reserve(p,empty.generation);assertReserved(await call(h.r,q3),q3);const third=snapshot(h);
 await call(h.r,close(q2));assertReserved(await status(h.r),q3);await call(h.r,prepare(q2),409);assert.deepEqual(snapshot(h),third);
 await rejected(h.r,{action:'readReservedPresentation',intentId:q2.intentId,expectedGeneration:q2.expectedGeneration,exportId:m.id,offset:0,length:1});
 assert.deepEqual(snapshot(h).original,before.original);assert.deepEqual(snapshot(h).exports,committed.exports);
});
test('C01-R10a auth/Origin/CSRF/profile and forged intent deny without writes',async t=>{
 const h=await setup(t),pre=snapshot(h);const input={action:'presentationIntentStatus'};
 assert.equal((await h.r(endpoint,input)).status,428);assert.deepEqual(snapshot(h),pre);
 await h.profile();const p=await seed(h),before=snapshot(h),q=reserve(p,0);
 for(const [headers,expected] of [[{Authorization:'Bearer invalid'},401],[{Origin:'https://example.invalid'},403],[{'X-CSRF-Token':'invalid'},403]]){
  assert.equal((await h.r(endpoint,q,headers)).status,expected);assert.deepEqual(snapshot(h),before);
 }
 await rejected(h.r,prepare(q));assert.deepEqual(snapshot(h),before);
});
test('C01-R10b legacy direct prepare is not a bypass (actual pre-fix route)',async t=>{
 const {h,p}=await context(t),before=snapshot(h);
 await rejected(h.r,{action:'preparePresentation',operationId:id(),projectId:p.id,expectedRevision:p.revision,format:'pptx',readerProfile:'libreoffice-compatible'});
 assert.deepEqual(snapshot(h),before);
});
