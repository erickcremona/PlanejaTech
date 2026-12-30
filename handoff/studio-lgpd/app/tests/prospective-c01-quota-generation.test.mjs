// Prospective test-only C01-R11; disposable real backend/SQLite, not official.
// No quota override, no runtime/schema/product changes, no real user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {setup,good,id} from './acomp-fixture.mjs';
const endpoint='/api/studio2', CAP=50000, MAX=Number.MAX_SAFE_INTEGER;
const sha=b=>createHash('sha256').update(b).digest('hex');
async function context(t){
 const h=await setup(t);await h.profile();
 let p=await good(h.r,endpoint,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Limite fictício C01',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 p=await good(h.r,endpoint,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides:[{id:id(),title:'Quadro QA',text:'Conteúdo fictício',duration:2,transition:'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}]}});
 p=await good(h.r,endpoint,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});assert.equal(p.reviewed,true);
 return {h,p};
}
const call=(r,input)=>good(r,endpoint,input);
const status=r=>call(r,{action:'presentationIntentStatus'});
const reserve=(p,g)=>({action:'reservePresentationIntent',intentId:id(),expectedGeneration:g,projectId:p.id,expectedRevision:p.revision,format:'pptx',readerProfile:'libreoffice-compatible'});
const prepare=q=>({action:'prepareReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration});
const close=q=>({action:'closePresentationIntent',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});
const fence=g=>({action:'fenceEmptyPresentationIntent',expectedGeneration:g,confirmed:true});
function reserved(s,q){assert.equal(s.status,'reserved');assert.equal(s.intentId,q.intentId);assert.equal(s.generation,q.expectedGeneration);assert.equal(s.projectId,q.projectId);assert.equal(s.revision,q.expectedRevision);}
function empty(s,g){assert.equal(s.status,'empty');assert.equal(s.generation,g);}
async function denied(r,input,kind){
 const res=await r(endpoint,input),body=await res.json();
 if(kind==='conflict'){assert.equal(res.status,409,input.action);assert.deepEqual(body,{error:'operation_conflict'});}
 else {assert.ok(['presentationIntentQuota','presentationGeneration'].includes(kind));assert.equal(res.status,422,input.action);assert.deepEqual(body,{error:'validation_error',field:kind});}
}
function db(h,fn,readOnly=true){const con=new DatabaseSync(join(h.dir,'planejatech.sqlite3'),{readOnly});try{return fn(con);}finally{con.close();}}
function snapshot(h){return db(h,d=>{
 const tables=['studio_projects','studio_revisions','studio_assets','studio_asset_chunks','studio_character_versions','studio_asset_derivations','studio_clip_metadata','operations'];
 const original=Object.fromEntries(tables.map(n=>[n,d.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]));
 const exports=d.prepare('SELECT * FROM studio_presentation_exports ORDER BY id').all().map(({data,...m})=>({...m,observedBytes:data.length,observedSha:sha(data)}));
 const intents=d.prepare('SELECT * FROM studio_presentation_intents ORDER BY generation').all();
 const slots=d.prepare('SELECT * FROM studio_presentation_slot ORDER BY singleton').all();
 return {original,exports,intents,slots};
});}
function sameOrigin(a,b){assert.deepEqual(a.original,b.original);assert.deepEqual(a.exports,b.exports);}
function slot(s,g,active){assert.equal(s.slots.length,1);assert.equal(s.slots[0].generation,g);assert.equal(s.slots[0].active_intent_id,active);}
function setEmptyGeneration(h,g){db(h,d=>{assert.equal(d.prepare('UPDATE studio_presentation_slot SET generation=? WHERE singleton=1 AND active_intent_id IS NULL').run(g).changes,1);},false);}
test('C01-R11 exact intent quota permits already-admitted replay, close and fence without more rows',async t=>{
 const {h,p}=await context(t),s=await status(h.r);empty(s,0);
 // A real reserve/close creates the template with authentic source/choice digests.
 const historic=reserve(p,s.generation);reserved(await call(h.r,historic),historic);await call(h.r,close(historic));empty(await status(h.r),1);
 const history=snapshot(h);assert.equal(history.intents.length,1);assert.equal(history.intents[0].status,'closed');assert.equal(history.intents[0].export_id,null);
 // Efficient fixture preparation ONLY: clone genuine historical closed rows,
 // new UUID/generation for each. No claim those were 49,998 real UI requests.
 db(h,d=>{
  const row=d.prepare('SELECT * FROM studio_presentation_intents WHERE id=?').get(historic.intentId);
  const keys=Object.keys(row);assert.ok(keys.includes('id')&&keys.includes('generation'));
  const insert=d.prepare('INSERT INTO studio_presentation_intents ('+keys.join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')');
  d.exec('BEGIN IMMEDIATE');
  try{
   for(let g=1;g<CAP-1;g++){const values={...row,id:id(),generation:g};insert.run(...keys.map(k=>values[k]));}
   assert.equal(d.prepare('UPDATE studio_presentation_slot SET generation=? WHERE singleton=1 AND active_intent_id IS NULL').run(CAP-1).changes,1);
   d.exec('COMMIT');
  }catch(e){d.exec('ROLLBACK');throw e;}
 },false);
 const {r}=await h.restart(),atLimitMinusOne=snapshot(h);assert.equal(atLimitMinusOne.intents.length,CAP-1);slot(atLimitMinusOne,CAP-1,null);sameOrigin(atLimitMinusOne,history);
 empty(await status(r),CAP-1);
 const last=reserve(p,CAP-1);reserved(await call(r,last),last);
 const full=snapshot(h);assert.equal(full.intents.length,CAP);slot(full,CAP-1,last.intentId);sameOrigin(full,history);
 reserved(await call(r,last),last);await denied(r,reserve(p,CAP-1),'conflict');assert.deepEqual(snapshot(h),full);
 // At-cap already-admitted preparation is permitted, then exact replay.
 const m=(await call(r,prepare(last))).manifest;assert.ok(m&&m.status==='ready'&&m.bytes>0);
 const ready=snapshot(h);assert.equal(ready.intents.length,CAP);assert.equal(ready.exports.length,full.exports.length+1);
 assert.deepEqual(ready.original,full.original);assert.equal(ready.exports[0].sha256,m.sha256);assert.equal(ready.exports[0].observedSha,m.sha256);assert.equal(ready.exports[0].observedBytes,m.bytes);assert.equal(ready.exports[0].byte_count,m.bytes);
 assert.deepEqual((await call(r,prepare(last))).manifest,m);assert.deepEqual(snapshot(h),ready);
 await call(r,close(last));empty(await status(r),CAP);
 const closed=snapshot(h);assert.equal(closed.intents.length,CAP);assert.equal(closed.intents.at(-1).status,'closed');assert.equal(closed.intents.at(-1).export_id,m.id);slot(closed,CAP,null);sameOrigin(closed,ready);
 await denied(r,reserve(p,CAP),'presentationIntentQuota');assert.deepEqual(snapshot(h),closed);
 await call(r,fence(CAP));empty(await status(r),CAP+1);
 const fenced=snapshot(h);assert.deepEqual(fenced.intents,closed.intents);slot(fenced,CAP+1,null);sameOrigin(fenced,closed);
 const {r:r2}=await h.restart();empty(await status(r2),CAP+1);await denied(r2,reserve(p,CAP+1),'presentationIntentQuota');assert.deepEqual(snapshot(h),fenced);
});
for(const via of ['reserve-close','fence'])test('C01-R11 generation boundary '+via+' reaches MAX once and never wraps or reuses',async t=>{
 const {h,p}=await context(t),s=await status(h.r);empty(s,0);
 const baseline=snapshot(h);setEmptyGeneration(h,MAX-1);
 const {r}=await h.restart();empty(await status(r),MAX-1);
 if(via==='reserve-close'){const q=reserve(p,MAX-1);reserved(await call(r,q),q);await call(r,close(q));}
 else await call(r,fence(MAX-1));
 empty(await status(r),MAX);const terminal=snapshot(h);slot(terminal,MAX,null);sameOrigin(terminal,baseline);
 assert.equal(terminal.intents.length,via==='reserve-close'?1:0);if(via==='reserve-close')assert.equal(terminal.intents[0].status,'closed');
 await denied(r,reserve(p,MAX),'presentationGeneration');await denied(r,fence(MAX),'presentationGeneration');await denied(r,fence(MAX-1),'conflict');assert.deepEqual(snapshot(h),terminal);
 const {r:r2}=await h.restart();empty(await status(r2),MAX);await denied(r2,reserve(p,MAX),'presentationGeneration');await denied(r2,fence(MAX),'presentationGeneration');assert.deepEqual(snapshot(h),terminal);
});
