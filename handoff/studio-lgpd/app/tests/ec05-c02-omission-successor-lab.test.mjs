// Separate C02 successor lab: actual durable intent route and unchanged writer controls.
// No native reader/audio qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {openPresentationStore} from '../src/modules/estudio2/presentation.mjs';
import {pptx} from '../src/modules/documentos/pptx.mjs';
const id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
const g=readFileSync(new URL('./fixtures/ec05-profile-r3/global-asset2.wav',import.meta.url));
assert.equal(sha(g),'7ba468cdd9caeed94a33df79cab15d5a11ccc058ca9bc78b3045e1935d89d09d');
const compat='libreoffice-compatible';
const local=readFileSync(new URL('./fixtures/ec05-profile-r3/perSlide-asset2.wav',import.meta.url));
assert.equal(sha(local),'67c37607213190aff085652616cac965a3a9256e29884e356f01284c3e47e3da');
function fixture(t,withTrack,withLocal=false){
 const dir=mkdtempSync(join(tmpdir(),'ec05-guard-'));let store;t.after(()=>{store?.close();rmSync(dir,{recursive:true,force:true});});
 const project=id(),asset=id(),durationMs=(g.length-44)/2/48000*1000;
 assert.equal(durationMs,4000);
 const slides=[1,2].map(i=>({id:id(),title:'Quadro QA '+i,text:'Fictício',imageAssetId:null,characterVersionId:null,videoAssetId:null,audioAssetId:withLocal&&i===1?asset:null,transition:'none',duration:2,question:''}));
 const draft={title:'QA controle de capacidade',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides,tracks:withTrack?[{id:id(),assetId:asset,kind:'music',startMs:0,durationMs,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false}]:[],characters:[],materials:[]};
 const db=openDatabase(dir,{migrations:studioMigrations});
 try{const payload=JSON.stringify(draft);db.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(project,payload);db.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(project,payload);
  if(withTrack||withLocal){const b=withTrack?g:local;const ms=withTrack?durationMs:2000;db.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received,duration_ms) VALUES(?,?,'audio','audio/wav',?,?,'own','Mídia técnica não musical QA','ready',?,?)").run(asset,project,b.length,sha(b),b.length,ms);db.prepare('INSERT INTO studio_asset_chunks VALUES(?,?,?)').run(asset,0,b);}
 }finally{db.close();}
 store=openPresentationStore(dir);
 const snapshot=()=>{const r=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{return Object.fromEntries(['studio_projects','studio_revisions','studio_assets','studio_asset_chunks','studio_presentation_exports','operations','studio_presentation_intents','studio_presentation_slot'].map(k=>[k,r.prepare('SELECT * FROM '+k+' ORDER BY rowid').all()]));}finally{r.close();}};
 return {request:fields=>({action:'reservePresentationIntent',intentId:id(),expectedGeneration:store.handle({action:'presentationIntentStatus'}).generation,projectId:project,expectedRevision:1,format:'pptx',...fields}),prepare:req=>store.handle({action:'prepareReservedPresentation',intentId:req.intentId,expectedGeneration:req.expectedGeneration}),handle:input=>store.handle(input),snapshot};
}
for(const [label,withTrack,fields] of [['global compatible',true,{readerProfile:compat}],['global not rescued by omission',true,{readerProfile:compat,omitPerSlideAudioConfirmed:true}],['standard silent',false,{readerProfile:'standard'}]]){
 test('direct store denies '+label+' before receipt',t=>{const f=fixture(t,withTrack),before=f.snapshot();assert.throws(()=>f.handle(f.request(fields)),{code:'validation_error'});assert.deepEqual(f.snapshot(),before);});
}
const slides=[{title:'QA',text:'Fictício',transition:'none',duration:2,audioAssetId:null}];
for(const [label,s,o] of [['missing',slides,{}],['standard',slides,{readerProfile:'standard'}],['unqualified global',slides,{readerProfile:compat,globalAudio:'global'}],['individual no consent',[{...slides[0],audioAssetId:'local'}],{readerProfile:compat}]]){
 test('writer denies '+label+' before asset copying',()=>{let reads=0;assert.throws(()=>pptx(s,()=>{reads++;return g;},o));assert.equal(reads,0);});
}

test('existing successful operation conflicts if known profile changes, not new export',t=>{
 const f=fixture(t,false),r=f.request({readerProfile:compat});assert.equal(f.handle(r).status,'reserved');const out=f.prepare(r),before=f.snapshot();
 assert.deepEqual(f.handle(r),out);assert.deepEqual(f.prepare(r),out);
 assert.throws(()=>f.handle({...r,readerProfile:'standard'}),{code:'operation_conflict'});assert.deepEqual(f.snapshot(),before);
});
test('existing successful operation conflicts if explicit omission consent changes, not new export',t=>{
 const f=fixture(t,false,true),r=f.request({readerProfile:compat,omitPerSlideAudioConfirmed:true});assert.equal(f.handle(r).status,'reserved');const out=f.prepare(r),before=f.snapshot();
 assert.deepEqual(f.handle(r),out);assert.deepEqual(f.prepare(r),out);
 assert.throws(()=>f.handle({...r,omitPerSlideAudioConfirmed:false}),{code:'operation_conflict'});assert.deepEqual(f.snapshot(),before);
});
