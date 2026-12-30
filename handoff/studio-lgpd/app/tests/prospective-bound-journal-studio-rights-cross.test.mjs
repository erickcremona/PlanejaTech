// Bound-journal cross harness. Historical R19/R20 cross test bytes unchanged.
// Actual combined host fixture, not JNI/Android or outside-reader qualification.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,rename,writeFile,mkdir} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';import {randomUUID,createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {startLocalApplication} from '../src/runtime/local-app.mjs';import {createHostBoundary} from '../../host/host-boundary.mjs';
const id=()=>randomUUID(),ep='/api/studio2',sha=b=>createHash('sha256').update(b).digest('hex'),release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
async function fixture(t,wrap=null){const dir=await mkdtemp(join(tmpdir(),'planeja-native-studio-'));let app,host,firstLaunch=true;t.after(async()=>{await app?.close();await host?.close();await rm(dir,{recursive:true,force:true})});
 async function start(code){await app?.close();await host?.close();host=await createHostBoundary();app=await startLocalApplication({dataDirectory:dir,versionedTermsFixture:release(code),nativeLegalHost:wrap?wrap(host):host.node,nativeAttemptJournal:true,nativeJournalBinding:firstLaunch?'provision':'required'});firstLaunch=false;const h={Origin:app.address,'Content-Type':'application/json'};const {sessionToken,csrfToken}=await(await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})})).json();const headers={...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken};const get=path=>fetch(app.address+path,{headers}),post=(path,body)=>fetch(app.address+path,{method:'POST',headers,body:JSON.stringify(body)});const legal=await(await get('/api/privacy')).json(),acceptance={accepted:true,version:legal.terms.version,sha256:legal.terms.sha256,scopeSha256:legal.release.scopeSha256};return {get,post,acceptance,ui:host.ui,inventory:()=>app.nativeJournalInventory()};}
 const inspect=()=>{const db=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,28);return Object.fromEntries(['teacher_profile','terms_acceptances','release_terms_acceptances','operations','studio_projects','studio_revisions','studio_assets','studio_presentation_exports','studio_presentation_intents','studio_presentation_slot'].map(n=>[n,db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]))}finally{db.close()}};
  const inspectAll=()=>{const db=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]))}finally{db.close()}};
 return {start,inspect,inspectAll,dir};
}
async function good(s,path,input,status=200){const r=await s.post(path,input),body=await r.json();assert.equal(r.status,status,JSON.stringify(body));return body;}
async function accept(s,path,p){const b=await good(s,'/api/privacy/native-prepare',p);assert.equal(s.ui.mark(b.challenge,true),true);assert.equal(s.ui.confirm(b.challenge),true);await good(s,path,p);}
const profile={fullName:'Docente Fictícia QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false};
async function initial(f){const s=await f.start(100042);const p={operationId:id(),expectedRevision:0,...profile,acceptance:s.acceptance};assert.equal((await s.post(ep,{action:'list'})).status,428);assert.equal((await s.post('/api/profile',p)).status,403);await accept(s,'/api/profile',p);return s;}
async function ready(s){const p=await good(s,ep,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação fictícia',kind:'slides',age:'infantil-3',theme:'Brincar',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});const q=await good(s,ep,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides:[{id:id(),title:'Slide fictício',text:'Texto QA',duration:2,transition:'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}]}});const approved=await good(s,ep,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:q.revision});const state=await good(s,ep,{action:'presentationIntentStatus'});const fenced=await good(s,ep,{action:'fenceEmptyPresentationIntent',expectedGeneration:state.generation,confirmed:true});const rq={action:'reservePresentationIntent',intentId:id(),expectedGeneration:fenced.generation,projectId:approved.id,expectedRevision:approved.revision,format:'pptx',readerProfile:'libreoffice-compatible'};await good(s,ep,rq);const prepared=await good(s,ep,{action:'prepareReservedPresentation',intentId:rq.intentId,expectedGeneration:rq.expectedGeneration});return {approved,rq,m:prepared.manifest,read:{action:'readReservedPresentation',intentId:rq.intentId,expectedGeneration:rq.expectedGeneration,exportId:prepared.manifest.id,offset:0,length:prepared.manifest.bytes}};}
const projectTables=x=>Object.fromEntries(Object.entries(x).filter(([k])=>k.startsWith('studio_')));
const secret='PRIVATE_SENTINEL_FICTICIO';
async function seedRights(s){
 const a=await good(s,'/api/classes',{operationId:id(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia',subjectName:'Matemática'},201);
 const x=await good(s,'/api/students',{action:'save',...a,operationId:id(),enrollmentId:id(),studentId:id(),expectedRevision:0,name:secret,rollNo:1,validFrom:'2027-02-01',validTo:null});
 const opts=await(await s.get('/api/options')).json(),instrument=opts.find(o=>o.group==='instruments');
 const assessment=await good(s,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Fictício',date:'2027-03-05',instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results:[{enrollmentId:x.enrollmentId,status:'recorded',value:0}]});
 const request={action:'studentInventoryV2',authority:'institution_authorized',confirmed:true,classId:a.classId,subjectId:a.subjectId,enrollmentId:x.enrollmentId};
 return {request,x,assessment};
}
async function capture(name,first,manifest,inventory){
 const bytes=Buffer.from(first.data,'base64');assert.equal(sha(bytes),manifest.sha256);assert.equal(bytes.length,manifest.bytes);
 if(process.env.R23_CROSS_EVIDENCE_DIR){const dir=process.env.R23_CROSS_EVIDENCE_DIR;await mkdir(dir,{recursive:true,mode:0o700});await writeFile(join(dir,name+'.pptx'),bytes,{mode:0o600,flag:'wx'});await writeFile(join(dir,name+'.json'),JSON.stringify({schema:1,fictional:true,bytes:bytes.length,sha256:sha(bytes),journal:{attempts:inventory.attempts,closed:inventory.closed,pending:inventory.pending,headSequence:inventory.headSequence,inventorySha256:inventory.inventorySha256},readerQualification:false})+'\n',{mode:0o600,flag:'wx'})}
}
function assertInventory(v,e){assert.equal(v.scopeVerified,true);assert.equal(v.identityVerified,false);assert.equal(v.authorityVerified,false);assert.equal(v.complete,false);assert.equal(v.retention.automaticDeletion,false);assert.deepEqual(v.counts,{enrollments:1,attendance:0,assessments:1,observations:0,targetedReports:0});assert.equal(v.historicalReferenceCounts.assessmentRevisions,1);assert.ok(!JSON.stringify(v).includes(secret));assert.ok(!JSON.stringify(v).includes(e.enrollmentId));}
function evidence(inv,pending,closed){assert.equal(inv.valid,true);assert.equal(inv.pending,pending);assert.equal(inv.closed,closed);assert.equal(inv.restoreVerified,false);assert.equal(inv.attempts,pending+closed);assert.ok(/^[a-f0-9]{64}$/.test(inv.inventorySha256));}
test('bound journal: pending version reaccept blocks existing C01 export while scoped inventory stays exact; new explicit grant restores same PPTX bytes',async t=>{
 const f=await fixture(t),s=await initial(f);evidence(s.inventory(),0,1);
 const q=await ready(s),r=await seedRights(s),first=await good(s,ep,q.read);assert.equal(sha(Buffer.from(first.data,'base64')),q.m.sha256);
 const saved=f.inspect(),next=await f.start(100043),before=f.inspectAll(),inventory=await good(next,'/api/privacy/rights',r.request);assertInventory(inventory,r.x);
 assert.equal((await next.post(ep,q.read)).status,428);assert.equal((await next.post(ep,{action:'prepareReservedPresentation',intentId:q.rq.intentId,expectedGeneration:q.rq.expectedGeneration})).status,428);
 assert.equal((await next.post('/api/privacy/accept',{operationId:id(),expectedRevision:1,acceptance:next.acceptance})).status,403);assert.deepEqual(f.inspectAll(),before);
 const pending={operationId:id(),expectedRevision:1,acceptance:next.acceptance};const prep=await good(next,'/api/privacy/native-prepare',pending);evidence(next.inventory(),1,1);
 const afterPrep=f.inspectAll();assert.deepEqual(await good(next,'/api/privacy/rights',r.request),inventory);assert.equal((await next.post(ep,q.read)).status,428);assert.deepEqual(f.inspectAll(),afterPrep);
 assert.equal(next.ui.mark(prep.challenge,true),true);assert.equal(next.ui.confirm(prep.challenge),true);await good(next,'/api/privacy/accept',pending);evidence(next.inventory(),0,2);
 const after=f.inspect();assert.deepEqual(projectTables(after),projectTables(saved));assert.deepEqual(after.terms_acceptances,saved.terms_acceptances);assert.equal(after.release_terms_acceptances.length,2);assert.deepEqual(await good(next,ep,q.read),first);
 const valid=await f.start(100043);evidence(valid.inventory(),0,2);const restartRead=await good(valid,ep,q.read);assert.deepEqual(restartRead,first);assert.equal(f.inspect().studio_presentation_exports.length,1);await capture('reaccept-restored',restartRead,q.m,valid.inventory());
});
test('bound journal: known accepted ordinary edit and rights correction preserve C01 bytes and independent receipt histories after restart',async t=>{
 const f=await fixture(t),s=await initial(f),q=await ready(s),r=await seedRights(s),before=f.inspect(),first=await good(s,ep,q.read);
 await good(s,'/api/profile',{operationId:id(),expectedRevision:1,...profile,fullName:'Docente Editada QA'});
 await good(s,'/api/privacy/rights',{action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:id(),expectedRevision:2,...profile,fullName:'Docente Corrigida QA'});
 const next=await f.start(100042);evidence(next.inventory(),0,1);const v=await good(next,'/api/privacy/rights',r.request);assertInventory(v,r.x);
 assert.deepEqual(await good(next,ep,q.read),first);assert.equal(sha(Buffer.from(first.data,'base64')),q.m.sha256);
 const after=f.inspect();assert.deepEqual(after.terms_acceptances,before.terms_acceptances);assert.deepEqual(after.release_terms_acceptances,before.release_terms_acceptances);assert.deepEqual(projectTables(after),projectTables(before));assert.equal(after.teacher_profile[0].revision,3);await capture('accepted-edit-restored',first,q.m,next.inventory());
});
test('bound journal: rights correction revokes pending new-release intent, exact terminal repeats while fresh intent remains pending, no C01 leak',async t=>{
 const f=await fixture(t),s=await initial(f),q=await ready(s),r=await seedRights(s),saved=f.inspect(),first=await good(s,ep,q.read);
 const next=await f.start(100043),pending={operationId:id(),expectedRevision:1,acceptance:next.acceptance},old=await good(next,'/api/privacy/native-prepare',pending);evidence(next.inventory(),1,1);
 assert.equal(next.ui.mark(old.challenge,true),true);assert.equal(next.ui.confirm(old.challenge),true);
 await good(next,'/api/privacy/rights',{action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:id(),expectedRevision:1,...profile,fullName:'Docente Corrigida Enquanto Pendente QA'});
 assert.equal(next.ui.mark(old.challenge,true),false);assert.equal(next.ui.confirm(old.challenge),false);assert.equal((await next.post('/api/privacy/accept',pending)).status,403);assert.equal((await next.post('/api/privacy/accept',{...pending,expectedRevision:2})).status,403);assert.equal((await next.post(ep,q.read)).status,428);
 const revokedBefore=next.inventory(),revokedRows=f.inspectAll();
 assert.equal((await next.post('/api/privacy/native-prepare',{operationId:id(),expectedRevision:2,acceptance:next.acceptance})).status,403);
 assert.deepEqual(await(await next.get('/api/privacy/native-recovery/'+id())).json(),{state:'unknown'});
 assert.deepEqual(next.inventory(),revokedBefore);assert.deepEqual(f.inspectAll(),revokedRows);
 assert.deepEqual(await(await next.get('/api/privacy/native-recovery/'+pending.operationId)).json(),{state:'not_committed'});evidence(next.inventory(),0,2);
 const fresh={operationId:id(),expectedRevision:2,acceptance:next.acceptance},newPrep=await good(next,'/api/privacy/native-prepare',fresh);evidence(next.inventory(),1,2);
 const inv=next.inventory(),before=f.inspectAll();assert.deepEqual(await(await next.get('/api/privacy/native-recovery/'+pending.operationId)).json(),{state:'not_committed'});assert.deepEqual(next.inventory(),inv);assert.deepEqual(f.inspectAll(),before);
 assertInventory(await good(next,'/api/privacy/rights',r.request),r.x);assert.equal((await next.post(ep,q.read)).status,428);assert.equal(next.ui.mark(newPrep.challenge,true),true);assert.equal(next.ui.confirm(newPrep.challenge),true);
 await good(next,'/api/privacy/accept',fresh);evidence(next.inventory(),0,3);assert.deepEqual(await good(next,ep,q.read),first);
 const after=f.inspect();assert.deepEqual(projectTables(after),projectTables(saved));assert.deepEqual(after.terms_acceptances,saved.terms_acceptances);assert.equal(after.release_terms_acceptances.length,2);await capture('revoked-rights-restored',first,q.m,next.inventory());
});
for(const fail of [false,true])test('unchecked pending native intent rights correction '+(fail?'with actual host invalidation transport failure stays unknown':'revokes before grant and resolves durable non-start'),async t=>{
 const f=await fixture(t,host=>({...host.node,...(fail?{invalidate:()=>{throw Error('fictional_host_invalidation_channel_lost')}}:{})})),s=await initial(f),q=await ready(s),r=await seedRights(s),first=await good(s,ep,q.read);
 const next=await f.start(100043),pending={operationId:id(),expectedRevision:1,acceptance:next.acceptance},old=await good(next,'/api/privacy/native-prepare',pending);evidence(next.inventory(),1,1);
 await good(next,'/api/privacy/rights',{action:'correctOwnProfile',authority:'local_profile_owner',confirmed:true,operationId:id(),expectedRevision:1,...profile,fullName:'Docente Corrigida QA'});
 const afterRights=f.inspectAll(),journal=next.inventory();assert.equal((await next.post('/api/privacy/accept',pending)).status,403);assert.equal((await next.post('/api/privacy/accept',{...pending,expectedRevision:2})).status,403);assert.equal((await next.post(ep,q.read)).status,428);
 assert.equal((await next.post('/api/privacy/native-prepare',{operationId:id(),expectedRevision:2,acceptance:next.acceptance})).status,403);
 const original=await(await next.get('/api/privacy/native-recovery/'+pending.operationId)).json();
 if(fail){
  // Even if the private old gesture could still be delivered after channel
  // loss, revoked host correlation cannot authorize SQL or a fresh attempt.
  assert.equal(original.state,'unknown');assert.deepEqual(next.inventory(),journal);
  assert.equal(next.ui.mark(old.challenge,true),true);assert.equal(next.ui.confirm(old.challenge),true);
  assert.equal((await next.post('/api/privacy/accept',pending)).status,403);assert.equal((await next.post('/api/privacy/accept',{...pending,expectedRevision:2})).status,403);
  assert.deepEqual(await(await next.get('/api/privacy/native-recovery/'+pending.operationId)).json(),{state:'unknown'});
  assert.deepEqual(f.inspectAll(),afterRights);assertInventory(await good(next,'/api/privacy/rights',r.request),r.x);
 }else{
  assert.equal(next.ui.mark(old.challenge,true),false);assert.equal(next.ui.confirm(old.challenge),false);assert.equal(original.state,'not_committed');evidence(next.inventory(),0,2);
  const fresh={operationId:id(),expectedRevision:2,acceptance:next.acceptance};await accept(next,'/api/privacy/accept',fresh);assert.deepEqual(await good(next,ep,q.read),first);
 }
});
