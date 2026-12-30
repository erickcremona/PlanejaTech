// OFF actual HTTP/SQLite intervention exercise. Tables only in disposable
// fixture; no migration, automatic pedagogical result, AI, agenda or publication.
import {createHash} from 'node:crypto';
import {runTransaction} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,integer,yearDate,scoped,readTx,text} from './common.mjs';
import {interventionLinkedEvidenceLab} from './bussola-linkage-lab.mjs';
const cap=128*1024,terminal=new Set(['closed','replanned','cancelled']);
const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;
const wire=x=>JSON.stringify(canon(x)),sha=x=>createHash('sha256').update(wire(x)).digest('hex'),equal=(a,b)=>wire(a)===wire(b);
const uid=(v,k)=>{if(uuid(v,k)!==v)invalid(k);return v},nonempty=(v,k)=>text(v,k,{required:true,max:500});
const keys=['action','classId','subjectId','schoolYear','enrollmentId','cycleId'];
const fields={create:['baselineRefs','objectiveText','goal','plan'],plan:['scheduled'],mission:['missionId','due','durationMinutes','steps','material'],start:[],session:['missionId','actualDate','checkin','observation'],reassess:['evidenceRef'],review:['decision','result','reason','nextStep'],cancel:['reason'],reopen:['newCycleId','reason','baselineRefs','objectiveText','goal','plan']};
function parse(raw){if(typeof raw!=='string'||Buffer.byteLength(raw)>cap)invalid('cycleIntegrity');try{const v=JSON.parse(raw);if(wire(v)!==raw)invalid('cycleIntegrity');return v}catch{invalid('cycleIntegrity')}}
function today(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
// Stable pupil identity is read only from exact class enrollment + existing
// students join, never teacher/profile identity inference or a raw DTO field.
// A duplicate active enrollment of one pupil makes the exact roster ambiguous.
function assertRosterIdentity(db,s,asOf){
 const rows=db.prepare('SELECT CASE WHEN length(e.id)=36 THEN e.id END AS enrollmentId,CASE WHEN length(st.id)=36 THEN st.id END AS studentId,e.valid_from AS validFrom,e.valid_to AS validTo,e.revision FROM class_enrollment e LEFT JOIN students st ON st.id=e.student_id WHERE e.class_id=? AND e.valid_from<=? AND (e.valid_to IS NULL OR e.valid_to>=?) ORDER BY e.id LIMIT 501').all(s.classId,asOf,asOf);
 if(rows.length>500)invalid('sourceEvidence');const pupils=new Set(),enrollments=new Set();
 for(const row of rows){
  uid(row.enrollmentId,'sourceEvidence');uid(row.studentId,'sourceEvidence');
  if(pupils.has(row.studentId)||enrollments.has(row.enrollmentId)||!Number.isSafeInteger(row.revision)||row.revision<1)invalid('sourceEvidence');pupils.add(row.studentId);enrollments.add(row.enrollmentId);
  const from=yearDate(row.validFrom,s,'sourceEvidence'),to=row.validTo===null?null:yearDate(row.validTo,s,'sourceEvidence');
  if(from>asOf||to!==null&&to<asOf)invalid('sourceEvidence');
 }
}
function context(db,q){
 const s=scoped(db,q);if(s.schoolYear!==q.schoolYear||!['fundamental','medio','infantil'].includes(s.segment))invalid('scope');
 uid(q.classId,'classId');uid(q.subjectId,'subjectId');const eid=uid(q.enrollmentId,'enrollmentId'),e=db.prepare('SELECT e.class_id,e.valid_from AS validFrom,e.valid_to AS validTo,e.revision AS enrollmentRevision,CASE WHEN length(st.id)=36 THEN st.id END AS studentId FROM class_enrollment e LEFT JOIN students st ON st.id=e.student_id WHERE e.id=?').get(eid),teacher=db.prepare('SELECT revision FROM teacher_profile WHERE singleton=1').get();
 if(!e||e.class_id!==s.classId||!Number.isSafeInteger(e.enrollmentRevision)||e.enrollmentRevision<1||!teacher||!Number.isSafeInteger(teacher.revision)||teacher.revision<1)invalid('scope');
 const studentId=uid(e.studentId,'sourceEvidence');yearDate(e.validFrom,s,'scope');if(e.validTo!==null)yearDate(e.validTo,s,'scope');
 const scope={classId:s.classId,subjectId:s.subjectId,schoolYear:s.schoolYear,segment:s.segment,enrollmentId:eid,teacherRevision:teacher.revision,validFrom:e.validFrom,validTo:e.validTo,enrollmentRevision:e.enrollmentRevision,studentId,studentBindingSha256:sha({identityBinding:'stable_student_v1',classId:s.classId,subjectId:s.subjectId,schoolYear:s.schoolYear,enrollmentId:eid,studentId})};
 assertRosterIdentity(db,scope,today());return scope;
}
const member=(s,d)=>{if(d<s.validFrom||s.validTo!==null&&d>s.validTo)invalid('enrollmentDate')};
const active=s=>{const d=today();yearDate(d,s,'activeScope');member(s,d)};
const boundedDate=(s,d,actual=false)=>{yearDate(d,s,'date');member(s,d);if(actual&&d>today())invalid('date');return d};
const scopeProjection=s=>({classId:s.classId,subjectId:s.subjectId,schoolYear:s.schoolYear,segment:s.segment,enrollmentId:s.enrollmentId,teacherRevision:s.teacherRevision,identityBinding:'stable_student_v1',studentBindingSha256:s.studentBindingSha256});
function evidence(db,s,ref){
 shape(ref,['kind','id','revision']);if(Object.keys(ref).length!==3||!Number.isSafeInteger(ref.revision)||ref.revision<1)invalid('evidenceRef');uid(ref.id,'evidenceRef');
 if(s.segment!=='infantil'){if(ref.kind!=='assessment')invalid('evidenceRef');const v=interventionLinkedEvidenceLab(db,s,ref,s.enrollmentId,s.studentId);boundedDate(s,v.date,true);assertRosterIdentity(db,s,v.date);return v}
 if(ref.kind!=='observation')invalid('evidenceRef');
 const row=db.prepare(`SELECT id,class_id AS classId,subject_id AS subjectId,enrollment_id AS enrollmentId,date,kind,status,revision,CASE WHEN length(CAST(content AS BLOB))<=12000 THEN content END AS content FROM student_observations WHERE id=? AND class_id=? AND subject_id=? AND enrollment_id=?`).get(ref.id,s.classId,s.subjectId,s.enrollmentId);
 if(!row||row.kind!=='observation'||row.status!=='recorded'||row.revision!==ref.revision||typeof row.content!=='string')invalid('evidenceRef');
 const h=db.prepare('SELECT CASE WHEN length(CAST(record_json AS BLOB))<=131072 THEN record_json END AS payload FROM observation_history WHERE record_id=? AND revision=?').get(row.id,row.revision);let v;try{v=JSON.parse(h?.payload)}catch{invalid('evidenceRef')}
 if(!v||['id','classId','subjectId','enrollmentId','date','kind','status','revision','content'].some(k=>v[k]!==row[k]))invalid('evidenceRef');boundedDate(s,row.date,true);assertRosterIdentity(db,s,row.date);
 return {kind:'observation',id:row.id,revision:row.revision,date:row.date,criterion:null,sourceSha256:sha({identityBinding:'stable_student_v1',studentBindingSha256:s.studentBindingSha256,row:{...row},history:v})};
}
function baseline(db,s,list){if(!Array.isArray(list)||!list.length||list.length>32)invalid('baselineRefs');const seen=new Set(),refs=list.map(x=>{const r=evidence(db,s,x);if(seen.has(r.id))invalid('baselineRefs');seen.add(r.id);return r});const criterion=refs[0].criterion;if(refs.some(r=>!equal(r.criterion,criterion)))invalid('criterion');return {refs,criterion}}
function verifyRefs(db,s,r){for(const old of r.baselineRefs){const now=evidence(db,s,{kind:old.kind,id:old.id,revision:old.revision});if(!equal(old,now))invalid('evidenceRef')}}
// Historical bytes remain immutable. This endpoint has no separately approved
// historical/stale projection: do not return a saved result when its exact
// authoritative source is no longer current, including receipt replay.
function verifyCurrentEvidence(db,s,r){
 if(!Array.isArray(r.baselineRefs)||!r.baselineRefs.length||r.baselineRefs.length>32)invalid('cycleIntegrity');
 verifyRefs(db,s,r);
 if(r.reassessment!==null){const old=r.reassessment?.evidenceRef;if(!old)invalid('cycleIntegrity');const now=evidence(db,s,{kind:old.kind,id:old.id,revision:old.revision});if(!equal(old,now))invalid('evidenceRef')}
}

function init(db,s,q,id,previous=null){active(s);const b=baseline(db,s,q.baselineRefs);return {id,scope:scopeProjection(s),revision:1,state:'draft',criterion:b.criterion,baselineRefs:b.refs,objectiveText:nonempty(q.objectiveText,'objectiveText'),goal:nonempty(q.goal,'goal'),plan:nonempty(q.plan,'plan'),previousCycleId:previous,scheduled:null,mission:null,checkins:[],sessions:[],reassessment:null,teacherReview:null,history:[],authority:'declared_local_teacher',identityVerified:false,academicDecisionAutomatic:false,agendaDelivery:false}}
function historyRow(db,id,rev){const h=db.prepare('SELECT CASE WHEN length(CAST(snapshot_json AS BLOB))<=? THEN snapshot_json END AS snapshot_json,snapshot_sha256 FROM lab_bussola_cycle_history WHERE cycle_id=? AND revision=?').get(cap,id,rev);if(!h)invalid('cycleIntegrity');const result=parse(h.snapshot_json);if(h.snapshot_sha256!==sha(result)||result.id!==id||result.revision!==rev)invalid('cycleIntegrity');return result}
function loadCurrentCycle(db,s,id){const row=db.prepare('SELECT id,class_id,subject_id,enrollment_id,teacher_revision,revision,CASE WHEN length(CAST(snapshot_json AS BLOB))<=? THEN snapshot_json END AS snapshot_json,snapshot_sha256,previous_id FROM lab_bussola_cycle WHERE id=?').get(cap,id);
 if(!row||row.class_id!==s.classId||row.subject_id!==s.subjectId||row.enrollment_id!==s.enrollmentId)invalid('cycleId');
 // Singleton/revision does not independently identify the same teacher after
 // an ordinary edit. Preserve prior author revision and fail distinctly until
 // a separately approved stable identity and read/reauthorization policy exists.
 if(row.teacher_revision!==s.teacherRevision)invalid('profileRevisionChanged');
 const v=parse(row.snapshot_json);
 if(v?.scope?.identityBinding!=='stable_student_v1'||v.scope.studentBindingSha256!==s.studentBindingSha256)invalid('enrollmentIdentityChanged');
 if(!equal(v.scope,scopeProjection(s))||v.id!==id||v.revision!==row.revision||v.previousCycleId!==row.previous_id||row.snapshot_sha256!==sha(v)||!equal(historyRow(db,id,row.revision),v))invalid('cycleIntegrity');
 // The preserved historical Oficina view can mark source staleness, but
 // never bypass stable pupil/roster checks including the actual reference dates.
 if(!Array.isArray(v.baselineRefs)||!v.baselineRefs.length||v.baselineRefs.length>32)invalid('cycleIntegrity');
 for(const ref of v.baselineRefs){const d=boundedDate(s,ref?.date,true);assertRosterIdentity(db,s,d)}
 if(v.reassessment!==null){const d=boundedDate(s,v.reassessment?.evidenceRef?.date,true);assertRosterIdentity(db,s,d)}
 return v}
function current(db,s,id){const v=loadCurrentCycle(db,s,id);verifyCurrentEvidence(db,s,v);return v}
function save(db,s,r,isNew){const raw=wire(r),hash=sha(r);if(Buffer.byteLength(raw)>cap||r.revision>128)invalid('cycleQuota');if(isNew)db.prepare('INSERT INTO lab_bussola_cycle VALUES(?,?,?,?,?,?,?,?,?)').run(r.id,s.classId,s.subjectId,s.enrollmentId,s.teacherRevision,r.revision,raw,hash,r.previousCycleId);else db.prepare('UPDATE lab_bussola_cycle SET revision=?,snapshot_json=?,snapshot_sha256=? WHERE id=?').run(r.revision,raw,hash,r.id);db.prepare('INSERT INTO lab_bussola_cycle_history VALUES(?,?,?,?)').run(r.id,r.revision,raw,hash)}
function receiptRow(db,op){return db.prepare('SELECT operation_id,payload_sha256,cycle_id,revision,result_sha256,action,target_cycle_id,CASE WHEN length(CAST(payload_json AS BLOB))<=? THEN payload_json END AS payload_json,CASE WHEN length(CAST(scope_json AS BLOB))<=8192 THEN scope_json END AS scope_json FROM lab_bussola_cycle_receipt WHERE operation_id=?').get(cap,op)}
function expectedReceipt(s,q,r){return {operation_id:q.operationId,payload_sha256:sha(q),cycle_id:r.id,revision:r.revision,result_sha256:sha(r),action:q.action,target_cycle_id:q.cycleId,payload_json:wire(q),scope_json:wire(scopeProjection(s))}}
function expectedResult(q){return {id:q.action==='reopen'?uid(q.newCycleId,'newCycleId'):q.cycleId,revision:q.action==='create'||q.action==='reopen'?1:q.expectedRevision+1}}
function verifyReceipt(row,s,q,r){if(!row||!equal({...row},expectedReceipt(s,q,r)))invalid('cycleIntegrity');const expected=expectedResult(q);if(r.id!==expected.id||r.revision!==expected.revision||!equal(r.scope,scopeProjection(s)))invalid('cycleIntegrity')}
function predecessorDigest(db,s,id){const r=current(db,s,id),rows=db.prepare('SELECT revision FROM lab_bussola_cycle_history WHERE cycle_id=? ORDER BY revision LIMIT 129').all(id);if(rows.length!==r.revision||rows.length>128)invalid('cycleIntegrity');const all=rows.map((x,i)=>{if(x.revision!==i+1)invalid('cycleIntegrity');const h=historyRow(db,id,x.revision);if(!equal(h.scope,r.scope)||h.previousCycleId!==r.previousCycleId)invalid('cycleIntegrity');return sha(h)});return sha({current:r,history:all})}
// OFF UI picker: bounded current evidence/cycles scoped to one enrollment.
// No values, names, or inferred association; unusable rows are counted only.
function interventionChoicesLab(db,q){shape(q,['action','classId','subjectId','schoolYear','enrollmentId']);return readTx(db,()=>{
 const s=context(db,q);active(s);const end=today(),inf=s.segment==='infantil';
 const rows=inf?db.prepare("SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id,revision,date FROM student_observations WHERE class_id=? AND subject_id=? AND enrollment_id=? AND kind='observation' AND status='recorded' AND date BETWEEN ? AND ? ORDER BY date,id LIMIT 201").all(s.classId,s.subjectId,s.enrollmentId,s.validFrom,end):
 db.prepare("SELECT CASE WHEN typeof(a.id)='text' AND length(CAST(a.id AS BLOB))=36 THEN a.id END AS id,a.revision,a.date,CASE WHEN typeof(a.title)='text' AND length(CAST(a.title AS BLOB))<=640 THEN a.title END AS label FROM assessments a JOIN assessment_results r ON r.assessment_id=a.id WHERE a.class_id=? AND a.subject_id=? AND r.enrollment_id=? AND r.status='recorded' AND a.date BETWEEN ? AND ? ORDER BY a.date,a.id LIMIT 201").all(s.classId,s.subjectId,s.enrollmentId,s.validFrom,end);
 if(rows.length>200)invalid('sourceEvidence');const evidenceChoices=[];let excludedEvidence=0;
 for(const row of rows){try{const v=evidence(db,s,{kind:inf?'observation':'assessment',id:uid(row.id,'sourceEvidence'),revision:row.revision});if(v.date!==row.date)invalid('sourceEvidence');evidenceChoices.push({kind:v.kind,id:v.id,revision:v.revision,date:v.date,label:inf?'Observação narrativa':text(row.label,'sourceEvidence',{required:true,max:160})});}catch(e){if(!['validation_error','operation_conflict'].includes(e.code))throw e;excludedEvidence++}}
 const cycles=db.prepare("SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id FROM lab_bussola_cycle WHERE class_id=? AND subject_id=? AND enrollment_id=? ORDER BY id LIMIT 51").all(s.classId,s.subjectId,s.enrollmentId);
 if(cycles.length>50)invalid('cycleQuota');const cycleChoices=[];let excludedCycles=0;
 for(const row of cycles){try{const {cycle:c}=currentInterventionForReportLab(db,{...q,cycleId:uid(row.id,'cycleIntegrity')});cycleChoices.push({id:c.id,revision:c.revision,state:c.state,objectiveText:c.objectiveText});}catch(e){if(!['validation_error','operation_conflict'].includes(e.code))throw e;excludedCycles++}}
 cycleChoices.sort((a,b)=>a.objectiveText.localeCompare(b.objectiveText,'pt-BR')||a.id.localeCompare(b.id));return {evidenceChoices,cycleChoices,excludedEvidence,excludedCycles,authority:'declared_local_teacher',automaticAcademicDecision:false};
 });}
export function interventionLab(db,q){
 if(q?.action==='choices')return interventionChoicesLab(db,q);
 if(q?.action==='uiRead'){shape(q,keys);return readTx(db,()=>currentInterventionForReportLab(db,q).cycle)}
 if(q?.action==='read'){shape(q,keys);return readTx(db,()=>current(db,context(db,q),uid(q.cycleId,'cycleId')))}
 if(!Object.hasOwn(fields,q?.action))invalid('action');
 shape(q,[...keys,'authority','confirmed','operationId','expectedRevision',...fields[q.action]]);if(q.authority!=='local_teacher'||q.confirmed!==true)invalid('authority');const op=uid(q.operationId,'operationId'),id=uid(q.cycleId,'cycleId');integer(q.expectedRevision,'expectedRevision',0,127);
 return runTransaction(db,()=>{
  const s=context(db,q),payloadHash=sha(q),old=receiptRow(db,op);
  if(old){if(old.payload_sha256!==payloadHash||old.payload_json!==wire(q))conflict();const ex=expectedResult(q);if(old.cycle_id!==ex.id||old.revision!==ex.revision||old.action!==q.action||old.target_cycle_id!==q.cycleId)invalid('cycleIntegrity');if(old.scope_json!==wire(scopeProjection(s))){current(db,s,ex.id);invalid('cycleIntegrity')}current(db,s,ex.id);const r=historyRow(db,ex.id,ex.revision);verifyReceipt(old,s,q,r);verifyCurrentEvidence(db,s,r);return r}
  if(db.prepare('SELECT count(*) n FROM lab_bussola_cycle_receipt').get().n>=10000)invalid('cycleQuota');
  let r,isNew=false,predecessor=null;
  if(q.action==='create'){if(q.expectedRevision!==0||db.prepare('SELECT 1 FROM lab_bussola_cycle WHERE id=?').get(id))conflict();r=init(db,s,q,id);isNew=true}
  else{r=current(db,s,id);if(r.revision!==q.expectedRevision)conflict();
   if(q.action==='reopen'){if(!terminal.has(r.state)||db.prepare('SELECT 1 FROM lab_bussola_cycle WHERE previous_id=?').get(id))conflict();predecessor=predecessorDigest(db,s,id);const next=uid(q.newCycleId,'newCycleId');if(db.prepare('SELECT 1 FROM lab_bussola_cycle WHERE id=?').get(next))conflict();r=init(db,s,q,next,id);r.history.push({action:'reopen',fromRevision:q.expectedRevision,reason:nonempty(q.reason,'reason'),recordedAt:today()});isNew=true}
   else{if(terminal.has(r.state))conflict();active(s);
    switch(q.action){
     case'plan':if(r.state!=='draft')conflict();verifyRefs(db,s,r);r.scheduled=boundedDate(s,q.scheduled);if(r.baselineRefs.some(b=>b.date>r.scheduled))invalid('date');r.state='planned';break;
     case'mission':if(r.state!=='planned'||r.mission)conflict();r.mission={id:uid(q.missionId,'missionId'),due:boundedDate(s,q.due),durationMinutes:integer(q.durationMinutes,'durationMinutes',1,480),steps:nonempty(q.steps,'steps'),material:nonempty(q.material,'material'),status:'scheduled'};if(r.mission.due<r.scheduled)invalid('date');break;
     case'start':if(r.state!=='planned')conflict();verifyRefs(db,s,r);r.state='in_progress';break;
     case'session':{
      if(r.mission?q.missionId!==r.mission.id:Object.hasOwn(q,'missionId'))invalid('missionId');verifyRefs(db,s,r);const o=nonempty(q.observation,'observation'),missionId=r.mission?.id??null;
      if(q.checkin==='not_happened'){if(r.state!=='planned'||Object.hasOwn(q,'actualDate'))invalid('checkin');r.checkins.push({missionId,checkin:q.checkin,observation:o,recordedAt:today()});break}
      if(r.state!=='in_progress'||!['done','adapted'].includes(q.checkin))invalid('checkin');const d=boundedDate(s,q.actualDate,true);if(r.baselineRefs.some(b=>b.date>d))invalid('date');
      r.sessions.push({missionId,actualDate:d,checkin:q.checkin,observation:o,recordedAt:today()});if(r.mission)r.mission.status='completed';r.state='awaiting_reassessment';break}
     case'reassess':if(r.state!=='awaiting_reassessment'||!r.sessions.length)conflict();verifyRefs(db,s,r);{const e=evidence(db,s,q.evidenceRef);if(e.date<=r.sessions.at(-1).actualDate)invalid('date');r.reassessment={evidenceRef:e,comparable:s.segment!=='infantil'&&equal(e.criterion,r.criterion)};r.state='teacher_review'}break;
     case'review':if(r.state!=='teacher_review'||!['closed','replanned'].includes(q.decision))conflict();verifyRefs(db,s,r);{const old=r.reassessment.evidenceRef,e=evidence(db,s,{kind:old.kind,id:old.id,revision:old.revision});if(!equal(e,old))invalid('evidenceRef');r.teacherReview={decision:q.decision,result:nonempty(q.result,'result'),reason:nonempty(q.reason,'reason'),nextStep:nonempty(q.nextStep,'nextStep'),recordedAt:today()};r.state=q.decision}break;
     case'cancel':r.cancellation={reason:nonempty(q.reason,'reason'),recordedAt:today()};r.state='cancelled';break;
     default:invalid('action');
    }
    if(terminal.has(r.state)&&r.mission)r.mission.status='inactive';
    r.revision++;r.history.push({action:q.action,fromRevision:q.expectedRevision,recordedAt:today()});
   }
  }
  save(db,s,r,isNew);const receipt=expectedReceipt(s,q,r);db.prepare('INSERT INTO lab_bussola_cycle_receipt VALUES(?,?,?,?,?,?,?,?,?)').run(...Object.values(receipt));
  // Re-read all authoritative writes after the final SQL statement, in the
  // very same transaction. AFTER-trigger changes cannot become successful.
  const fresh=context(db,q);if(!equal(fresh,s))invalid('sourceEvidence');
  const persisted=current(db,fresh,r.id),history=historyRow(db,r.id,r.revision);if(!equal(persisted,r)||!equal(history,r))invalid('cycleIntegrity');verifyReceipt(receiptRow(db,op),fresh,q,r);if(predecessor!==null&&predecessorDigest(db,fresh,id)!==predecessor)invalid('cycleIntegrity');return r;
 });
}

// OFF Oficina shares the exact local cycle authority/source context, no
// semantic projection, no mutation, no student fields sent to catalog.
export function workshopSourceLab(db,q,{requireCurrent=false}={}){
 const s=context(db,q),r=loadCurrentCycle(db,s,uid(q.cycleId,'cycleId'));let valid=false;
 // Historical choices under exactly the same pupil binding are returned only
 // as requires_review if source references no longer match. Intervention
 // itself still uses current() and fails closed, without historical projection.
 try{active(s);verifyCurrentEvidence(db,s,r);valid=['draft','planned'].includes(r.state)}catch(e){if(e.code!=='validation_error'&&e.code!=='operation_conflict')throw e}
 if(requireCurrent&&(!valid||q.cycleRevision!==r.revision))invalid('sourceEvidence');
 // Hash full authoritative cycle and context (including enrollment revision,
 // dates and stable private student identity), never expose private raw fields.
 return {scope:scopeProjection(s),cycleId:r.id,cycleRevision:r.revision,criterion:r.criterion,goal:r.goal,sourceSha256:sha({binding:'workshop_source_stable_v1',context:s,cycle:r}),valid};
}

// OFF read-only in caller transaction: same authoritative scope/source validation.
export function currentInterventionForMemoryLab(db,q){const s=context(db,q);const cycle=current(db,s,uid(q.cycleId,'cycleId'));return {cycle,scope:scopeProjection(s),authorityContextSha256:sha(s)}}

// OFF read-only report lab adapters; caller owns the transaction.
export function interventionScopeForReportLab(db,q){const s=context(db,q);active(s);return scopeProjection(s)}
export function currentInterventionForReportLab(db,q){
 const s=context(db,q);active(s);const cycle=current(db,s,uid(q.cycleId,'cycleId'));
 // The report aggregates authored narrative. Do not promote a current row
 // verified only by its snapshot hash if the exact local teacher receipts are
 // missing. Validate the complete bounded existing chain without mutating it.
 integer(cycle.revision,'cycleIntegrity',1,128);
 const versions=db.prepare('SELECT revision FROM lab_bussola_cycle_history WHERE cycle_id=? ORDER BY revision LIMIT 129').all(cycle.id);
 const receipts=db.prepare('SELECT count(*) n FROM lab_bussola_cycle_receipt WHERE cycle_id=?').get(cycle.id).n;
 if(versions.length!==cycle.revision||receipts!==cycle.revision)invalid('cycleIntegrity');
 const chain=[];let last=null;
 for(let i=0;i<versions.length;i++){
  const rev=i+1;if(versions[i].revision!==rev)invalid('cycleIntegrity');
  const h=historyRow(db,cycle.id,rev);
  if(!equal(h.scope,scopeProjection(s))||h.previousCycleId!==cycle.previousCycleId)invalid('cycleIntegrity');
  const matches=db.prepare("SELECT CASE WHEN typeof(operation_id)='text' AND length(CAST(operation_id AS BLOB))=36 THEN operation_id END AS operation_id FROM lab_bussola_cycle_receipt WHERE cycle_id=? AND revision=? LIMIT 2").all(cycle.id,rev);
  if(matches.length!==1)invalid('cycleIntegrity');const rr=receiptRow(db,uid(matches[0].operation_id,'cycleIntegrity'));
  if(!rr)invalid('cycleIntegrity');const command=parse(rr.payload_json);
  if(!Object.hasOwn(fields,command?.action))invalid('cycleIntegrity');
  shape(command,[...keys,'authority','confirmed','operationId','expectedRevision',...fields[command.action]]);
  if(command.authority!=='local_teacher'||command.confirmed!==true||command.classId!==s.classId||command.subjectId!==s.subjectId||command.schoolYear!==s.schoolYear||command.enrollmentId!==s.enrollmentId)invalid('cycleIntegrity');
  uid(command.operationId,'cycleIntegrity');uid(command.cycleId,'cycleIntegrity');
  if(i===0){if(cycle.previousCycleId===null){if(command.action!=='create'||command.expectedRevision!==0||command.cycleId!==cycle.id)invalid('cycleIntegrity')}else if(command.action!=='reopen'||command.cycleId!==cycle.previousCycleId||command.newCycleId!==cycle.id||!Number.isSafeInteger(command.expectedRevision)||command.expectedRevision<1)invalid('cycleIntegrity')}
  else if(['create','reopen'].includes(command.action)||command.cycleId!==cycle.id||command.expectedRevision!==i)invalid('cycleIntegrity');
  verifyReceipt(rr,s,command,h);chain.push({snapshotSha256:sha(h),receiptSha256:sha({...rr})});last=h;
 }
 if(!equal(last,cycle))invalid('cycleIntegrity');
 return {cycle,authorityContextSha256:sha({context:s,chain})};
}
