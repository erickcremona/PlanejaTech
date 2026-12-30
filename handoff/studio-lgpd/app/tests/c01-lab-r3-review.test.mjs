// Disposable C01 lab supplemental regression, independent actual HTTP.
import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';import {setup,good,id} from './acomp-fixture.mjs';
const ep='/api/studio2';
async function seed(t){const h=await setup(t);await h.profile();const initial=await good(h.r,ep,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Projeto fictício C01',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});const saved=await good(h.r,ep,{action:'save',operationId:id(),projectId:initial.id,expectedRevision:initial.revision,draft:{...initial.draft,slides:[{id:id(),title:'Quadro fictício',text:'Texto QA',duration:2,transition:'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}]}});const p=await good(h.r,ep,{action:'approve',operationId:id(),projectId:initial.id,expectedRevision:saved.revision});const q={action:'reservePresentationIntent',intentId:id(),expectedGeneration:0,projectId:p.id,expectedRevision:p.revision,format:'pptx',readerProfile:'libreoffice-compatible'};await good(h.r,ep,q);return {h,p,q}}
const prep=q=>({action:'prepareReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration}),close=q=>({action:'closePresentationIntent',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});
function observed(h){const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'),{readOnly:true});try{return Object.fromEntries(['studio_presentation_intents','studio_presentation_slot','studio_presentation_exports','operations'].map(n=>[n,db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]))}finally{db.close()}}
async function denial(h,q){const r=await h.r(ep,q),body=await r.json();assert.ok([400,409,422,503].includes(r.status),q.action+' unexpectedly '+r.status);assert.equal(body.data,undefined);assert.equal(body.manifest,undefined)}

for(const state of ['reserved','ready'])for(const tamper of ['profile','falseConsent'])test('self-consistent policy-forbidden stored choice '+state+' '+tamper+' is stale, no manifest or prepare/read, explicit close available',async t=>{
 const {h,q}=await seed(t),m=state==='ready'?(await good(h.r,ep,prep(q))).manifest:null;
 const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{
 const row=db.prepare('SELECT * FROM studio_presentation_intents').get(),profile=tamper==='profile'?'standard':row.reader_profile,video=tamper==='falseConsent'?0:row.video_omission;
 const canonical={projectId:row.project_id,revision:row.revision,format:row.format,readerProfile:profile,videoOmission:video===null?null:!!video,omitPerSlideAudioConfirmed:row.omit_per_slide_audio_confirmed===null?null:!!row.omit_per_slide_audio_confirmed};
 const hash=createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
 db.prepare('UPDATE studio_presentation_intents SET reader_profile=?,video_omission=?,choice_sha256=?').run(profile,video,hash);
 }finally{db.close()}
 const before=observed(h),status=await good(h.r,ep,{action:'presentationIntentStatus'});
 assert.equal(status.status,state);assert.equal(status.current,false);assert.equal(status.manifest,undefined);
 await denial(h,prep(q));if(m)await denial(h,{action:'readReservedPresentation',intentId:q.intentId,expectedGeneration:0,exportId:m.id,offset:0,length:1});assert.deepEqual(observed(h),before);
 await good(h.r,ep,close(q));const after=await good(h.r,ep,{action:'presentationIntentStatus'});assert.equal(after.status,'empty');assert.equal(after.generation,1);assert.deepEqual(observed(h).studio_presentation_exports,before.studio_presentation_exports);
});
