// OFF prospective fictional BAP10/11. Not a production policy, migration,
// student account, recording, AI, external transfer or lawful deletion claim.
import {createHash} from 'node:crypto';
import {runTransaction} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,integer,yearDate,scoped,readTx,text} from './common.mjs';
import {currentInterventionForMemoryLab} from './bussola-intervention-lab.mjs';
const cap=32768,canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const wire=x=>JSON.stringify(canonical(x)),hash=x=>createHash('sha256').update(wire(x)).digest('hex'),equal=(a,b)=>wire(a)===wire(b);
const uid=(v,f)=>{if(uuid(v,f)!==v)invalid(f);return v};
const keys=['action','classId','subjectId','schoolYear','enrollmentId','cycleId'];
const auth=['authority','confirmed'],writeKeys=['recordId','expectedRevision','expectedCycleRevision','operationId',...auth];
const strategyFields=['strategy','strategyVersion','conditions','confounders','result','limitations'],voiceFields=['mode','voluntary','consent','content','context','date'];
const options=['modelagem','pratica_guiada','reconto','outro'],confounds=['presence','instrument_change','interval','context_change','concurrent_support','missing_data'];
const str=(v,f,n=500)=>text(v,f,{required:true,max:n});
const authorized=q=>{if(q.authority!=='local_teacher'||q.confirmed!==true)invalid('authority')};
const projected=r=>({record:r,causalAttribution:false,identityVerified:false,externalTransfer:false,automaticAcademicDecision:false,deletionPolicy:'pending'});
const btext=c=>`CASE WHEN typeof(${c})='text' AND length(CAST(${c} AS BLOB))<=${cap} THEN ${c} END AS ${c}`;
function parse(raw){if(typeof raw!=='string'||Buffer.byteLength(raw)>cap)invalid('integrity');try{const v=JSON.parse(raw);if(wire(v)!==raw)invalid('integrity');return v}catch{invalid('integrity')}}
function source(db,q){
 const {cycle,scope,authorityContextSha256}=currentInterventionForMemoryLab(db,q);
 if(!Array.isArray(cycle.sessions)||cycle.sessions.length!==1||!['done','adapted'].includes(cycle.sessions[0].checkin))invalid('actualSession');
 // Internal transaction binding only; persisted closed record and DTO remain unchanged.
 return {scope,cycle,authorityContextSha256,reference:{cycleId:cycle.id,cycleRevision:cycle.revision,cycleSha256:hash(cycle),actualDate:cycle.sessions[0].actualDate,objective:cycle.objectiveText,criterion:cycle.criterion,comparable:cycle.reassessment?.comparable===true&&scope.segment!=='infantil',reassessment:cycle.reassessment?{kind:cycle.reassessment.evidenceRef.kind,date:cycle.reassessment.evidenceRef.date,revision:cycle.reassessment.evidenceRef.revision,sourceSha256:cycle.reassessment.evidenceRef.sourceSha256}:null}};
}
function strategy(q){
 if(!options.includes(q.strategy)||!Array.isArray(q.confounders)||q.confounders.length>confounds.length||new Set(q.confounders).size!==q.confounders.length||q.confounders.some(x=>!confounds.includes(x)))invalid('strategy');shape(q.conditions,['ageBand','durationMinutes','material','context']);
 return {strategy:q.strategy,strategyVersion:integer(q.strategyVersion,'strategyVersion',1,1000),conditions:{ageBand:str(q.conditions.ageBand,'ageBand',40),durationMinutes:integer(q.conditions.durationMinutes,'durationMinutes',1,480),material:str(q.conditions.material,'material'),context:str(q.conditions.context,'context')},confounders:q.confounders,result:str(q.result,'result'),limitations:str(q.limitations,'limitations')};
}
function voice(q,s){
 if(!['dictated','written','teacher_noted'].includes(q.mode)||q.voluntary!==true||q.consent!=='declared_applicable_and_confirmed_by_teacher')invalid('voluntaryConsent');
 yearDate(q.date,s.scope,'date');if(q.date!==s.reference.actualDate)invalid('date');
 return {mode:q.mode,voluntary:true,consent:q.consent,content:str(q.content,'content',500),context:str(q.context,'context',200),date:q.date,reviewed:false,omitted:true};
}
const fields={recordStrategy:strategyFields,editStrategy:strategyFields,recordVoice:voiceFields,editVoice:voiceFields,reviewVoice:['include'],omitVoice:[]};
function normalizedWrite(q,s){
 if(!Object.hasOwn(fields,q?.action))invalid('action');shape(q,[...keys,...writeKeys,...fields[q.action]]);authorized(q);uid(q.operationId,'operationId');uid(q.recordId,'recordId');integer(q.expectedRevision,'expectedRevision',0,127);integer(q.expectedCycleRevision,'expectedCycleRevision',1,128);
 if(q.classId!==s.scope.classId||q.subjectId!==s.scope.subjectId||q.schoolYear!==s.scope.schoolYear||q.enrollmentId!==s.scope.enrollmentId||q.cycleId!==s.cycle.id||q.expectedCycleRevision!==s.cycle.revision)conflict();
 const normalized={action:q.action,classId:q.classId,subjectId:q.subjectId,schoolYear:q.schoolYear,enrollmentId:q.enrollmentId,cycleId:q.cycleId,recordId:q.recordId,expectedRevision:q.expectedRevision,expectedCycleRevision:q.expectedCycleRevision,authority:q.authority,confirmed:q.confirmed,operationId:q.operationId};
 if(['recordStrategy','editStrategy'].includes(q.action))Object.assign(normalized,strategy(q));
 else if(['recordVoice','editVoice'].includes(q.action)){const {reviewed,omitted,...authored}=voice(q,s);Object.assign(normalized,authored)}
 else if(q.action==='reviewVoice'){if(typeof q.include!=='boolean')invalid('include');normalized.include=q.include}
 return normalized;
}
function transition(s,q,previous){
 let r;if(previous===null){if(q.expectedRevision!==0||!['recordStrategy','recordVoice'].includes(q.action))invalid('integrity');const kind=q.action==='recordStrategy'?'strategy':'voice';r={id:q.recordId,revision:1,kind,scope:s.scope,source:s.reference,data:kind==='strategy'?strategy(q):voice(q,s)}}
 else{if(q.expectedRevision!==previous.revision||q.recordId!==previous.id||['recordStrategy','recordVoice'].includes(q.action))invalid('integrity');r=structuredClone(previous);if(q.action==='editStrategy'){if(r.kind!=='strategy')invalid('kind');r.data=strategy(q)}
 else{if(r.kind!=='voice')invalid('kind');if(q.action==='editVoice')r.data=voice(q,s);else if(q.action==='reviewVoice'){r.data.reviewed=true;r.data.omitted=!q.include}else if(q.action==='omitVoice')r.data.omitted=true;else invalid('action')}r.revision++}
 return r;
}
function history(db,id,rev){const row=db.prepare(`SELECT id,revision,${btext('payload_json')},payload_sha256 FROM lab_bussola_memory_voice_history WHERE id=? AND revision=?`).get(id,rev);if(!row)invalid('integrity');const r=parse(row.payload_json);if(r.id!==id||r.revision!==rev||hash(r)!==row.payload_sha256)invalid('integrity');return r}
const receiptCols=`operation_id,${btext('request_json')},request_sha256,id,revision,result_sha256`;
function receipt(db,id){return db.prepare(`SELECT ${receiptCols} FROM lab_bussola_memory_voice_receipt WHERE operation_id=?`).get(id)}
function expectedReceipt(q,r){return {operation_id:q.operationId,request_json:wire(q),request_sha256:hash(q),id:r.id,revision:r.revision,result_sha256:hash(r)}}
function recordChain(db,s,id){
 const row=db.prepare(`SELECT id,class_id,subject_id,enrollment_id,cycle_id,kind,revision,${btext('payload_json')},payload_sha256 FROM lab_bussola_memory_voice WHERE id=?`).get(id);
 if(!row||row.class_id!==s.scope.classId||row.subject_id!==s.scope.subjectId||row.enrollment_id!==s.scope.enrollmentId||row.cycle_id!==s.cycle.id)invalid('recordId');
 const r=parse(row.payload_json);if(r.id!==id||r.revision!==row.revision||r.kind!==row.kind||!['strategy','voice'].includes(r.kind)||hash(r)!==row.payload_sha256)invalid('integrity');integer(r.revision,'integrity',1,128);
 if(!equal(r.scope,s.scope))invalid('scope');if(!equal(r.source,s.reference))conflict();
 const versions=db.prepare('SELECT revision FROM lab_bussola_memory_voice_history WHERE id=? ORDER BY revision LIMIT 129').all(id);
 const count=db.prepare('SELECT count(*) n FROM lab_bussola_memory_voice_receipt WHERE id=?').get(id).n;
 if(versions.length!==r.revision||count!==r.revision)invalid('integrity');
 const chain=[];let previous=null;
 for(let i=0;i<versions.length;i++){
  const rev=i+1;if(versions[i].revision!==rev)invalid('integrity');
  const stored=history(db,id,rev),receipts=db.prepare(`SELECT ${receiptCols} FROM lab_bussola_memory_voice_receipt WHERE id=? AND revision=? LIMIT 2`).all(id,rev);
  if(receipts.length!==1)invalid('integrity');const rr=receipts[0],q=normalizedWrite(parse(rr.request_json),s);
  if(q.recordId!==id||q.expectedRevision!==i||!equal({...rr},expectedReceipt(q,stored)))invalid('integrity');
  const intended=transition(s,q,previous);if(!equal(intended,stored))invalid('integrity');chain.push({record:stored,receiptSha:hash({...rr}),recordSha:hash(stored)});previous=stored;
 }
 if(!equal(previous,r))invalid('integrity');return {record:r,chain};
}
const rawRecord=(db,s,id)=>recordChain(db,s,id).record;
function preserve(chain){return chain.map(x=>[x.recordSha,x.receiptSha])}
function save(db,s,q,r,isNew,oldChain){const payload=wire(r),digest=hash(r);if(Buffer.byteLength(payload)>cap||r.revision>128)invalid('quota');
 if(isNew)db.prepare('INSERT INTO lab_bussola_memory_voice VALUES(?,?,?,?,?,?,?,?,?)').run(r.id,s.scope.classId,s.scope.subjectId,s.scope.enrollmentId,s.cycle.id,r.kind,r.revision,payload,digest);
 else if(db.prepare('UPDATE lab_bussola_memory_voice SET revision=?,payload_json=?,payload_sha256=? WHERE id=? AND revision=?').run(r.revision,payload,digest,r.id,q.expectedRevision).changes!==1)conflict();
 db.prepare('INSERT INTO lab_bussola_memory_voice_history VALUES(?,?,?,?)').run(r.id,r.revision,payload,digest);
 const expected=expectedReceipt(q,r);db.prepare('INSERT INTO lab_bussola_memory_voice_receipt VALUES(?,?,?,?,?,?)').run(...Object.values(expected));
 const after=source(db,q);if(!equal(after,s))invalid('integrity');const observed=recordChain(db,after,r.id);
 if(!equal(observed.record,r)||!equal(preserve(observed.chain),[...oldChain,[digest,hash(expected)]])||!equal({...receipt(db,q.operationId)},expected))invalid('integrity');
}
export function memoryVoiceLab(db,q){
 if(q?.action==='read'){shape(q,[...keys,'recordId']);return readTx(db,()=>projected(rawRecord(db,source(db,q),uid(q.recordId,'recordId'))))}
 if(q?.action==='list'){shape(q,[...keys,'kind']);if(q.kind!=='strategy')invalid('kind');return readTx(db,()=>{const s=source(db,q),rows=db.prepare("SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id FROM lab_bussola_memory_voice WHERE class_id=? AND subject_id=? AND enrollment_id=? AND cycle_id=? AND kind='strategy' ORDER BY id LIMIT 51").all(s.scope.classId,s.scope.subjectId,s.scope.enrollmentId,s.cycle.id);if(rows.length>50)invalid('quota');return {records:rows.map(x=>rawRecord(db,s,uid(x.id,'recordId'))),causalAttribution:false}})}
 // Explicit local recorte only; list metadata, not the reflection body/context.
 if(q?.action==='listVoiceMetadata'){shape(q,keys);return readTx(db,()=>{const s=source(db,q),rows=db.prepare("SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id FROM lab_bussola_memory_voice WHERE class_id=? AND subject_id=? AND enrollment_id=? AND cycle_id=? AND kind='voice' ORDER BY id LIMIT 51").all(s.scope.classId,s.scope.subjectId,s.scope.enrollmentId,s.cycle.id);if(rows.length>50)invalid('quota');return {records:rows.map(x=>{const r=rawRecord(db,s,uid(x.id,'recordId'));if(r.kind!=='voice')invalid('kind');return {id:r.id,revision:r.revision,mode:r.data.mode,date:r.data.date,reviewed:r.data.reviewed,omitted:r.data.omitted}}),contentIncluded:false,externalTransfer:false}})}
 // OFF receipt reconciliation is strictly read-only. Missing receipt is
 // unconfirmed, never permission to send another write.
 if(q?.action==='reconcileWrite'){shape(q,[...keys,'operationId','recordId','expectedRevision']);const op=uid(q.operationId,'operationId'),target=uid(q.recordId,'recordId'),expected=integer(q.expectedRevision,'expectedRevision',0,127);return readTx(db,()=>{const s=source(db,q),old=receipt(db,op);if(!old)return {status:'unconfirmed',operationId:op,recordId:target};const original=normalizedWrite(parse(old.request_json),s);if(original.operationId!==op||original.recordId!==target||original.expectedRevision!==expected)conflict();const reviewed=recordChain(db,s,target),r=reviewed.chain[expected]?.record;if(!r||!equal({...old},expectedReceipt(original,r)))invalid('integrity');return {status:'confirmed',operationId:op,recordId:target,revision:r.revision,currentRevision:reviewed.record.revision}})}
 if(q?.action==='reuseDraft'){shape(q,[...keys,'recordId','targetClassId','targetSubjectId','targetSchoolYear',...auth]);authorized(q);return readTx(db,()=>{const r=rawRecord(db,source(db,q),uid(q.recordId,'recordId'));if(r.kind!=='strategy'||!options.includes(r.data.strategy))invalid('strategy');const target=scoped(db,{classId:uid(q.targetClassId,'targetClassId'),subjectId:uid(q.targetSubjectId,'targetSubjectId')});if(target.schoolYear!==q.targetSchoolYear)invalid('scope');return {saved:false,draft:{strategy:r.data.strategy,strategyVersion:r.data.strategyVersion,targetClassId:target.classId,targetSubjectId:target.subjectId,targetSchoolYear:target.schoolYear,objective:'',conditions:null}}})}
 if(q?.action==='reportPreview'){shape(q,[...keys,'recordId','expectedRevision','selected',...auth]);authorized(q);if(typeof q.selected!=='boolean')invalid('selected');return readTx(db,()=>{const r=rawRecord(db,source(db,q),uid(q.recordId,'recordId'));if(r.kind!=='voice'||r.revision!==q.expectedRevision)conflict();if(q.selected&&(!r.data.reviewed||r.data.omitted))invalid('reflectionSelection');return {selectedReflection:q.selected?{mode:r.data.mode,date:r.data.date,content:r.data.content,context:r.data.context}:null,exported:false,externalTransfer:false}})}
 if(!Object.hasOwn(fields,q?.action))invalid('action');shape(q,[...keys,...writeKeys,...fields[q.action]]);authorized(q);uid(q.operationId,'operationId');const id=uid(q.recordId,'recordId');integer(q.expectedRevision,'expectedRevision',0,127);integer(q.expectedCycleRevision,'expectedCycleRevision',1,128);
 return runTransaction(db,()=>{const s=source(db,q);q=normalizedWrite(q,s);const prior=receipt(db,q.operationId);
  if(prior){if(prior.request_sha256!==hash(q)||prior.request_json!==wire(q))conflict();const observed=recordChain(db,s,id),r=observed.chain[q.expectedRevision]?.record;if(!r||!equal({...prior},expectedReceipt(q,r)))invalid('integrity');return projected(r)}
  if(db.prepare('SELECT count(*) n FROM lab_bussola_memory_voice_receipt').get().n>=5000)invalid('quota');
  const isNew=['recordStrategy','recordVoice'].includes(q.action);let old=null;
  if(isNew){if(q.expectedRevision!==0||db.prepare('SELECT 1 FROM lab_bussola_memory_voice WHERE id=?').get(id))conflict()}
  else{old=recordChain(db,s,id);if(old.record.revision!==q.expectedRevision)conflict()}
  const r=transition(s,q,old?.record??null);save(db,s,q,r,isNew,preserve(old?.chain??[]));return projected(r);
 });
}
