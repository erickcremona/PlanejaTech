// Exploratory CER01 durable linkage. All lab_bussola_* tables are explicitly
// created only by the disposable test fixture. No production migration or
// inferred objective, equivalence, score, trend, ranking, or IA.
import {createHash} from 'node:crypto';
import {runTransaction} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,integer,yearDate,scoped,readTx,text,date} from './common.mjs';
import {evidenceAuditLab} from './bussola-evidence-audit-lab.mjs';
import {checkedPreviewPolicy,radarPreview} from './bussola-radar-preview-lab.mjs';
const MAX_VERSION=1000000,MAX_ROWS=500,MAX_HISTORY=512*1024,MAX_RECEIPTS=50000,MAX_LINKS=50000,MAX_POLICIES=10000;
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const wire=x=>JSON.stringify(canonical(x));const sha=x=>createHash('sha256').update(wire(x)).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uid=(x,f)=>{if(uuid(x,f)!==x)invalid(f);return x};
const version=(x,f)=>integer(x,f,1,MAX_VERSION);
const expected=(x)=>integer(x,'expectedVersion',0,MAX_VERSION-1);
const scopeFields=['action','classId','subjectId','schoolYear'],policyFields=['objectiveId','objectiveVersion','rubricId','rubricVersion'];
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
function parsed(s){if(typeof s!=='string'||Buffer.byteLength(s)>MAX_HISTORY)invalid('sourceEvidence');try{return JSON.parse(s)}catch{invalid('sourceEvidence')}}
function scope(db,q){const s=scoped(db,q);if(q.schoolYear!==s.schoolYear||!['fundamental','medio'].includes(s.segment))invalid('scope');return {classId:s.classId,subjectId:s.subjectId,schoolYear:s.schoolYear}}
const matches=(r,s)=>r.class_id===s.classId&&r.subject_id===s.subjectId&&r.school_year===s.schoolYear;
const cap=(db,table,max)=>{if(db.prepare('SELECT count(*) n FROM '+table).get().n>=max)invalid('quota');};
const objective=(db,id,v)=>db.prepare('SELECT CASE WHEN length(id)=36 THEN id END AS id,version,CASE WHEN length(class_id)=36 THEN class_id END AS class_id,CASE WHEN length(subject_id)=36 THEN subject_id END AS subject_id,school_year,CASE WHEN length(CAST(description AS BLOB))<=1200 THEN description END AS description,CASE WHEN length(authority_op)=36 THEN authority_op END AS authority_op FROM lab_bussola_objective WHERE id=? AND version=?').get(id,v);
const rubric=(db,id,v)=>db.prepare('SELECT CASE WHEN length(id)=36 THEN id END AS id,version,CASE WHEN length(objective_id)=36 THEN objective_id END AS objective_id,objective_version,CASE WHEN length(CAST(instrument_id AS BLOB))<=170 THEN instrument_id END AS instrument_id,max_score_units,CASE WHEN length(CAST(criterion AS BLOB))<=1200 THEN criterion END AS criterion,CASE WHEN length(authority_op)=36 THEN authority_op END AS authority_op FROM lab_bussola_rubric WHERE id=? AND version=?').get(id,v);
const latest=(db,table,id)=>db.prepare('SELECT '+(table==='lab_bussola_objective'?'id,version,class_id,subject_id,school_year':'id,version,objective_id,objective_version')+' FROM '+table+' WHERE id=? ORDER BY version DESC LIMIT 1').get(id);
function instrument(db,x){if(typeof x!=='string'||x.length>170||!db.prepare("SELECT id FROM essential_options WHERE id=? AND group_id='instruments' AND active=1").get(x))invalid('instrumentId');return x}
function sourceRow(db,s,id){const a=db.prepare('SELECT id,class_id,subject_id,date,CASE WHEN length(CAST(instrument_id AS BLOB))<=170 THEN instrument_id END AS instrument_id,CASE WHEN length(CAST(instrument_label AS BLOB))<=1000 THEN instrument_label END AS instrument_label,kind,max_score_units,revision,CASE WHEN length(CAST(title AS BLOB))<=640 THEN title END AS title FROM assessments WHERE id=? AND class_id=? AND subject_id=?').get(id,s.classId,s.subjectId);if(!a)invalid('assessmentId');return a}
function readSource(db,s,a){
 if(a.kind!=='numeric')invalid('kind');
 yearDate(a.date,s,'sourceEvidence');if(text(a.title,'sourceEvidence',{required:true,max:160})!==a.title||typeof a.instrument_id!=='string'||!db.prepare("SELECT 1 FROM essential_options WHERE id=? AND group_id='instruments'").get(a.instrument_id)||typeof a.instrument_label!=='string'||!a.instrument_label||a.instrument_label.length>250)invalid('sourceEvidence');integer(a.revision,'sourceEvidence',1,MAX_VERSION);integer(a.max_score_units,'sourceEvidence',1,1000000);
 const h=db.prepare('SELECT CASE WHEN length(CAST(title AS BLOB))<=640 THEN title END AS title,CASE WHEN length(CAST(results_json AS BLOB))<=? THEN results_json END AS results_json FROM assessment_history WHERE assessment_id=? AND revision=?').get(MAX_HISTORY,a.id,a.revision),entries=parsed(h?.results_json);
 if(h.title!==a.title||!Array.isArray(entries)||entries.length>MAX_ROWS||entries.some(x=>!plain(x)||Object.keys(x).sort().join(',')!=='enrollmentId,label,status,value')||new Set(entries.map(x=>x.enrollmentId)).size!==entries.length)invalid('sourceEvidence');
 const history=new Map(entries.map(x=>[x.enrollmentId,x]));
 const rows=db.prepare('SELECT r.enrollment_id AS enrollmentId,r.status,CASE WHEN length(CAST(r.value_json AS BLOB))<=? THEN r.value_json END AS value_json,CASE WHEN r.label IS NULL THEN 1 ELSE 0 END AS labelNull,e.class_id AS classId,e.valid_from AS validFrom,e.valid_to AS validTo,e.revision AS enrollmentRevision,CASE WHEN length(st.id)=36 THEN st.id END AS studentId FROM assessment_results r LEFT JOIN class_enrollment e ON e.id=r.enrollment_id LEFT JOIN students st ON st.id=e.student_id WHERE assessment_id=? ORDER BY enrollmentId LIMIT ?').all(64,a.id,MAX_ROWS+1);
 if(rows.length!==entries.length||rows.length>MAX_ROWS)invalid('sourceEvidence');
 const evidence=[],membership=[],stableStudents=new Set();
 for(const r of rows){const v=parsed(r.value_json),old=history.get(r.enrollmentId);uid(r.enrollmentId,'sourceEvidence');uid(r.studentId,'sourceEvidence');if(stableStudents.has(r.studentId))invalid('sourceEvidence');stableStudents.add(r.studentId);
  if(!old||old.status!==r.status||old.value!==v||old.label!==null||r.labelNull!==1||r.classId!==s.classId||!['recorded','pending','absent','exempt'].includes(r.status)||r.status==='recorded'&&(!Number.isSafeInteger(v)||v<0||v>a.max_score_units)||r.status!=='recorded'&&v!==null)invalid('sourceEvidence');
  const from=yearDate(r.validFrom,s,'sourceEvidence'),to=r.validTo===null?null:yearDate(r.validTo,s,'sourceEvidence');if(from>a.date||to!==null&&to<a.date)invalid('sourceEvidence');integer(r.enrollmentRevision,'sourceEvidence',1,MAX_VERSION);
  history.delete(r.enrollmentId);membership.push({id:r.enrollmentId,studentId:r.studentId,from,to,revision:r.enrollmentRevision});
  evidence.push({enrollmentId:r.enrollmentId,sourceStatus:r.status,observedValue:r.status==='recorded'?v:null});
 }
 if(history.size!==0)invalid('sourceEvidence');
 return {sourceSha256:sha({identityBinding:'stable_student_v1',scope:s,assessment:a,history:entries,membership,evidence}),evidence};
}
function teacherReceipt(db,payload,result){
 const op=uid(payload.operationId,'authority');const row=db.prepare('SELECT action,CASE WHEN length(CAST(payload_sha256 AS BLOB))<=64 THEN payload_sha256 END AS payload_sha256,CASE WHEN length(CAST(result_json AS BLOB))<=8192 THEN result_json END AS result_json FROM lab_bussola_mutation WHERE id=?').get(op);
 if(!row||payload.confirmed!==true||row.action!==payload.action||!hex(row.payload_sha256)||row.payload_sha256!==sha(payload)||row.result_json!==wire({payload,result}))invalid('authorityReceipt');
}
const objectiveAuthority=(db,s,o)=>{const payload={action:'defineObjective',...s,objectiveId:o.id,expectedVersion:o.version-1,description:o.description,operationId:o.authority_op,confirmed:true},result={...s,objectiveId:o.id,objectiveVersion:o.version,description:o.description};teacherReceipt(db,payload,result);};
const rubricAuthority=(db,s,r)=>{const payload={action:'defineRubric',...s,objectiveId:r.objective_id,objectiveVersion:r.objective_version,rubricId:r.id,expectedVersion:r.version-1,instrumentId:r.instrument_id,maxScoreUnits:r.max_score_units,criterion:r.criterion,operationId:r.authority_op,confirmed:true},result={...s,objectiveId:r.objective_id,objectiveVersion:r.objective_version,rubricId:r.id,rubricVersion:r.version,instrumentId:r.instrument_id,maxScoreUnits:r.max_score_units,criterion:r.criterion};teacherReceipt(db,payload,result);};
function validLink(l){
 if(!l||!hex(l.source_sha256)||!hex(l.policy_sha256))return false;
 try{for(const x of ['assessment_id','objective_id','rubric_id','authority_op'])uid(l[x],'authority');for(const x of ['assessment_revision','objective_version','rubric_version'])version(l[x],'authority');return true;}catch{return false;}
}
function exactStoredLink(db,aid,rev){
 return db.prepare('SELECT CASE WHEN length(assessment_id)=36 THEN assessment_id END AS assessment_id,assessment_revision,CASE WHEN length(objective_id)=36 THEN objective_id END AS objective_id,objective_version,CASE WHEN length(rubric_id)=36 THEN rubric_id END AS rubric_id,rubric_version,CASE WHEN length(source_sha256)=64 THEN source_sha256 END AS source_sha256,CASE WHEN length(policy_sha256)=64 THEN policy_sha256 END AS policy_sha256,CASE WHEN length(authority_op)=36 THEN authority_op END AS authority_op FROM lab_bussola_link WHERE assessment_id=? AND assessment_revision=?').get(aid,rev);
}
function policy(db,s,q,a,{requireLatest=true}={}){
 const o=objective(db,uid(q.objectiveId,'objectiveId'),version(q.objectiveVersion,'objectiveVersion')),r=rubric(db,uid(q.rubricId,'rubricId'),version(q.rubricVersion,'rubricVersion'));
 if(!o||!r||!matches(o,s)||r.objective_id!==o.id||r.objective_version!==o.version)invalid('policy');
 if(text(o.description,'policy',{required:true,max:300})!==o.description||text(r.criterion,'policy',{required:true,max:300})!==r.criterion||typeof r.instrument_id!=='string'||r.instrument_id.length>170||!db.prepare("SELECT 1 FROM essential_options WHERE id=? AND group_id='instruments'").get(r.instrument_id)||!Number.isSafeInteger(r.max_score_units)||r.max_score_units<1||r.max_score_units>1000000)invalid('policy');
 objectiveAuthority(db,s,o);rubricAuthority(db,s,r);
 if(requireLatest&&(latest(db,'lab_bussola_objective',o.id)?.version!==o.version||latest(db,'lab_bussola_rubric',r.id)?.version!==r.version))conflict();
 if(a&&(a.kind!=='numeric'||a.instrument_id!==r.instrument_id||a.max_score_units!==r.max_score_units))invalid('scaleOrInstrument');
 return {o,r,hash:sha({objective:o,rubric:r})};
}
const receipt=(s,l)=>({...s,assessmentId:l.assessment_id,assessmentRevision:l.assessment_revision,objectiveId:l.objective_id,objectiveVersion:l.objective_version,rubricId:l.rubric_id,rubricVersion:l.rubric_version,sourceSha256:l.source_sha256,policySha256:l.policy_sha256});
function readLink(db,s,a,revision){
 if(!db.prepare('SELECT 1 FROM assessment_history WHERE assessment_id=? AND revision=?').get(a.id,revision)||revision>a.revision)invalid('assessmentRevision');
 const l=exactStoredLink(db,a.id,revision);
 const base={...s,assessmentId:a.id,assessmentRevision:revision,comparability:'insufficient',evidence:[]};
 if(!l)return {...base,linkStatus:'unlinked',reason:'missing_explicit_teacher_link'};
 if(!validLink(l))return {...base,linkStatus:'stale',reason:'link_integrity_changed'};
 const bound=receipt(s,l),payload={action:'linkAssessment',...s,assessmentId:l.assessment_id,assessmentRevision:l.assessment_revision,objectiveId:l.objective_id,objectiveVersion:l.objective_version,rubricId:l.rubric_id,rubricVersion:l.rubric_version,operationId:l.authority_op,confirmed:true};
 try{teacherReceipt(db,payload,bound);}catch(e){if(e.code==='validation_error')return {...base,linkStatus:'stale',reason:'authority_receipt_missing_or_changed'};throw e}
 const stale=reason=>({...base,linkStatus:'stale',reason,link:bound});
 if(a.revision!==revision)return stale('source_revision_changed');
 let p;try{p=policy(db,s,bound,a);}catch(e){if(e.code==='operation_conflict')return stale('policy_version_changed');if(e.code==='validation_error')return stale('policy_integrity_changed');throw e}
 if(p.hash!==l.policy_sha256)return stale('policy_integrity_changed');
 let src;try{src=readSource(db,s,a);}catch(e){if(e.code==='validation_error')return stale('source_integrity_changed');throw e}
 if(src.sourceSha256!==l.source_sha256)return stale('source_integrity_changed');
 return {...base,linkStatus:'current',reason:'explicit_teacher_link',link:bound,evidence:src.evidence,sourceMaxScoreUnits:a.max_score_units};
}
function mutation(db,q,work,replay,afterNew=()=>{}){
 const operation=uid(q.operationId,'operationId');if(q.confirmed!==true)invalid('confirmed');
 uid(q.classId,'classId');uid(q.subjectId,'subjectId');
 return runTransaction(db,()=>{
  const old=db.prepare('SELECT action,CASE WHEN length(CAST(payload_sha256 AS BLOB))<=64 THEN payload_sha256 END AS payload_sha256,CASE WHEN length(CAST(result_json AS BLOB))<=8192 THEN result_json END AS result_json FROM lab_bussola_mutation WHERE id=?').get(operation),hash=sha(q);
  if(old){if(old.action!==q.action||old.payload_sha256!==hash)conflict();const env=parsed(old.result_json);if(!plain(env)||Object.keys(env).sort().join(',')!=='payload,result'||wire(env.payload)!==wire(q)||wire(env)!==old.result_json)conflict();return replay(env.result);}
  cap(db,'lab_bussola_mutation',MAX_RECEIPTS);
  const result=work();db.prepare('INSERT INTO lab_bussola_mutation VALUES(?,?,?,?)').run(operation,q.action,hash,wire({payload:q,result}));
  // Actual readback after both INSERTs, before COMMIT, catches trigger or
  // storage substitutions. Never build result from post-write untrusted row.
  teacherReceipt(db,q,result);const found=replay(result);if(wire(found)!==wire(result))conflict();afterNew(result);return result;
 });
}
// Read-only prospective criteria discovery. No automatic selection, classification
// policy, learner data, evidence body, or new teacher authorization is returned.
function criteriaCatalogLab(db,q){
 shape(q,scopeFields);
 return readTx(db,()=>{
  const s=scope(db,q),items=[];let rows=0;
  const raw=db.prepare(`SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id,max(version) AS version FROM lab_bussola_objective WHERE class_id=? AND subject_id=? AND school_year=? GROUP BY id ORDER BY id LIMIT ?`).all(s.classId,s.subjectId,s.schoolYear,MAX_ROWS+1);
  if(raw.length>MAX_ROWS)invalid('periodTooBroad');
  for(const one of raw){
   const oid=uid(one.id,'policy'),ov=version(one.version,'policy'),o=objective(db,oid,ov),latestO=latest(db,'lab_bussola_objective',oid);
   if(!o||!matches(o,s)||!latestO||!matches(latestO,s)||latestO.version!==ov||text(o.description,'policy',{required:true,max:300})!==o.description)invalid('policy');
   objectiveAuthority(db,s,o);
   const criteria=[],rubrics=db.prepare(`SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id,max(version) AS version FROM lab_bussola_rubric WHERE objective_id=? AND objective_version=? GROUP BY id ORDER BY id LIMIT ?`).all(oid,ov,MAX_ROWS+1);
   if((rows+=rubrics.length)>MAX_ROWS)invalid('periodTooBroad');let inactiveCriteria=0;
   for(const two of rubrics){
    const rid=uid(two.id,'policy'),rv=version(two.version,'policy'),p=policy(db,s,{objectiveId:oid,objectiveVersion:ov,rubricId:rid,rubricVersion:rv},null);
    if(!db.prepare("SELECT 1 FROM essential_options WHERE id=? AND group_id='instruments' AND active=1").get(p.r.instrument_id)){inactiveCriteria++;continue}
    criteria.push({rubricId:rid,rubricVersion:rv,criterion:p.r.criterion,instrumentId:p.r.instrument_id,maxScoreUnits:p.r.max_score_units,policySha256:p.hash});
   }
   items.push({objectiveId:oid,objectiveVersion:ov,description:o.description,criteria,inactiveCriteria});
  }
  const result={kind:'criteria_catalog_preview',scope:s,policyStatus:'unapproved_hypothesis',objectives:items};
  if(Buffer.byteLength(JSON.stringify(result))>256*1024)invalid('periodTooBroad');
  return result;
 });
}
export function linkageLab(db,q){
 if(q?.action==='listCriteria')return criteriaCatalogLab(db,q);
 if(q?.action==='inspectAssessment'){shape(q,[...scopeFields,'assessmentId','assessmentRevision']);return readTx(db,()=>{const s=scope(db,q),a=sourceRow(db,s,uid(q.assessmentId,'assessmentId'));return readLink(db,s,a,version(q.assessmentRevision,'assessmentRevision'));});}
 if(q?.action==='defineObjective'){shape(q,[...scopeFields,'objectiveId','expectedVersion','description','operationId','confirmed']);
 const o=uid(q.objectiveId,'objectiveId'),v=expected(q.expectedVersion)+1,d=text(q.description,'description',{required:true,max:300});
 q={...q,description:d};return mutation(db,q,()=>{const s=scope(db,q),old=latest(db,'lab_bussola_objective',o);if(old&&!matches(old,s))invalid('objectiveId');if((old?.version??0)!==v-1)conflict();cap(db,'lab_bussola_objective',MAX_POLICIES);db.prepare('INSERT INTO lab_bussola_objective VALUES(?,?,?,?,?,?,?)').run(o,v,s.classId,s.subjectId,s.schoolYear,d,q.operationId);return {...s,objectiveId:o,objectiveVersion:v,description:d};},result=>{const s=scope(db,q),row=objective(db,o,v);if(!row||!matches(row,s)||row.description!==d||row.authority_op!==q.operationId||sha(result)!==sha({...s,objectiveId:o,objectiveVersion:v,description:d}))conflict();objectiveAuthority(db,s,row);return result;});}
 if(q?.action==='defineRubric'){shape(q,[...scopeFields,'objectiveId','objectiveVersion','rubricId','expectedVersion','instrumentId','maxScoreUnits','criterion','operationId','confirmed']);
 const oid=uid(q.objectiveId,'objectiveId'),ov=version(q.objectiveVersion,'objectiveVersion'),rid=uid(q.rubricId,'rubricId'),rv=expected(q.expectedVersion)+1,max=integer(q.maxScoreUnits,'maxScoreUnits',1,1000000),criterion=text(q.criterion,'criterion',{required:true,max:300});
 q={...q,criterion};return mutation(db,q,()=>{const s=scope(db,q),o=objective(db,oid,ov),prior=latest(db,'lab_bussola_rubric',rid);if(!o||!matches(o,s))invalid('objectiveId');objectiveAuthority(db,s,o);if(latest(db,'lab_bussola_objective',oid)?.version!==ov)conflict();if(prior&&prior.objective_id!==oid)invalid('rubricId');if((prior?.version??0)!==rv-1)conflict();const inst=instrument(db,q.instrumentId);cap(db,'lab_bussola_rubric',MAX_POLICIES);db.prepare('INSERT INTO lab_bussola_rubric VALUES(?,?,?,?,?,?,?,?)').run(rid,rv,oid,ov,inst,max,criterion,q.operationId);return {...s,objectiveId:oid,objectiveVersion:ov,rubricId:rid,rubricVersion:rv,instrumentId:inst,maxScoreUnits:max,criterion};},result=>{const s=scope(db,q),o=objective(db,oid,ov),r=rubric(db,rid,rv);if(!o||!matches(o,s)||!r||r.objective_id!==oid||r.objective_version!==ov||r.instrument_id!==q.instrumentId||r.max_score_units!==max||r.criterion!==criterion||r.authority_op!==q.operationId||sha(result)!==sha({...s,objectiveId:oid,objectiveVersion:ov,rubricId:rid,rubricVersion:rv,instrumentId:q.instrumentId,maxScoreUnits:max,criterion}))conflict();objectiveAuthority(db,s,o);rubricAuthority(db,s,r);return result;});}
 if(q?.action==='linkAssessment'){shape(q,[...scopeFields,...policyFields,'assessmentId','assessmentRevision','operationId','confirmed']);
 const aid=uid(q.assessmentId,'assessmentId'),rev=version(q.assessmentRevision,'assessmentRevision');
 return mutation(db,q,()=>{const s=scope(db,q),a=sourceRow(db,s,aid);if(a.revision!==rev)conflict();const p=policy(db,s,q,a);instrument(db,p.r.instrument_id);const src=readSource(db,s,a);if(db.prepare('SELECT 1 FROM lab_bussola_link WHERE assessment_id=? AND assessment_revision=?').get(aid,rev))conflict();cap(db,'lab_bussola_link',MAX_LINKS);const l={assessment_id:aid,assessment_revision:rev,objective_id:p.o.id,objective_version:p.o.version,rubric_id:p.r.id,rubric_version:p.r.version,source_sha256:src.sourceSha256,policy_sha256:p.hash,authority_op:q.operationId};db.prepare('INSERT INTO lab_bussola_link VALUES(?,?,?,?,?,?,?,?,?)').run(aid,rev,p.o.id,p.o.version,p.r.id,p.r.version,src.sourceSha256,p.hash,q.operationId);return receipt(s,l);},result=>{const s=scope(db,q),a=sourceRow(db,s,aid),r=readLink(db,s,a,rev);if(r.linkStatus!=='current'||exactStoredLink(db,aid,rev)?.authority_op!==q.operationId||sha(result)!==sha(r.link)||policyFields.some(k=>result[k]!==q[k]))conflict();return result;},()=>{const s=scope(db,q),p=policy(db,s,q,sourceRow(db,s,aid));instrument(db,p.r.instrument_id);});}
 invalid('action');
}

// Minimal immutable authority projection for selecting scope before inspecting
// out-of-window assessment bodies. No numeric source rows are read here.
function confirmedObjectiveOfLink(db,s,aid,rev){
 const l=exactStoredLink(db,aid,rev);if(!validLink(l))return null;
 const bound=receipt(s,l),payload={action:'linkAssessment',...s,assessmentId:l.assessment_id,assessmentRevision:l.assessment_revision,objectiveId:l.objective_id,objectiveVersion:l.objective_version,rubricId:l.rubric_id,rubricVersion:l.rubric_version,operationId:l.authority_op,confirmed:true};
 try{teacherReceipt(db,payload,bound);const p=policy(db,s,bound,null,{requireLatest:false});return p.hash===l.policy_sha256?p.o.id:null;}catch(e){if(['validation_error','operation_conflict'].includes(e.code))return null;throw e;}
}
// Read-only exploratory endpoint. Never persists a policy, category, action
// or freshness digest. Reuses exact R2 authority/source checks in one snapshot.
export function radarPreviewLab(db,q){
 if(q?.mode==='narrative'){
  shape(q,['mode','classId','subjectId','schoolYear','from','to']);
  const s=scoped(db,q);if(s.segment!=='infantil')invalid('scope');
  return evidenceAuditLab(db,{classId:q.classId,subjectId:q.subjectId,schoolYear:q.schoolYear,from:q.from,to:q.to});
 }
 shape(q,['classId','subjectId','schoolYear','asOf',...policyFields,'policy','confirmed']);if(q.confirmed!==true)invalid('confirmed');
 const p=checkedPreviewPolicy(q.policy);
 return readTx(db,()=>{
  const s=scope(db,q),asOf=yearDate(q.asOf,s,'asOf'),chosen=policy(db,s,q,null);instrument(db,chosen.r.instrument_id);
  const from=new Date(Date.parse(asOf+'T00:00:00Z')-p.window_days*86400000).toISOString().slice(0,10);
  const members=db.prepare('SELECT e.id AS enrollmentId,e.revision,e.valid_from AS validFrom,e.valid_to AS validTo,e.roll_no AS rollNo,CASE WHEN length(st.id)=36 THEN st.id END AS studentId FROM class_enrollment e LEFT JOIN students st ON st.id=e.student_id WHERE e.class_id=? AND e.valid_from<=? AND (e.valid_to IS NULL OR e.valid_to>=?) ORDER BY COALESCE(e.roll_no,99999),e.id LIMIT 501').all(s.classId,asOf,asOf);if(members.length>500)invalid('periodTooBroad');
  // Stable internal pupil identity: active duplicate enrollment is an
  // ambiguity, never an additional pedagogical person. No name/id projection.
  const pupils=new Set();
  for(const m of members){uid(m.enrollmentId,'sourceEvidence');uid(m.studentId,'sourceEvidence');if(pupils.has(m.studentId))invalid('sourceEvidence');pupils.add(m.studentId);version(m.revision,'sourceEvidence');const start=yearDate(m.validFrom,s,'sourceEvidence'),end=m.validTo===null?null:yearDate(m.validTo,s,'sourceEvidence');if(start>asOf||end!==null&&end<asOf)invalid('sourceEvidence');if(m.rollNo!==null)integer(m.rollNo,'sourceEvidence',1,9999);}
  const sources=[],excludedSources=[],rows=db.prepare('SELECT id,revision,date,kind FROM assessments WHERE class_id=? AND subject_id=? ORDER BY date,id LIMIT 5001').iterate(s.classId,s.subjectId);let total=0;
  const exclude=(_a,reason)=>excludedSources.push({reason});
  for(const a of rows){
   if(++total>5000)invalid('periodTooBroad');uid(a.id,'sourceEvidence');version(a.revision,'sourceEvidence');yearDate(a.date,s,'sourceEvidence');
   if(a.date<from||a.date>asOf){
    const last=db.prepare('SELECT assessment_revision FROM lab_bussola_link WHERE assessment_id=? AND assessment_revision<=? ORDER BY assessment_revision DESC LIMIT 1').get(a.id,a.revision);
    const objectiveId=last&&confirmedObjectiveOfLink(db,s,a.id,last.assessment_revision);
    if(objectiveId&&objectiveId!==chosen.o.id)continue;
    exclude(a,'outside_window');continue;
   }
   if(a.kind!=='numeric'){exclude(a,'incomparable');continue;}
   const exact=sourceRow(db,s,a.id),r=readLink(db,s,exact,a.revision);
   if(r.linkStatus==='unlinked'){
    const prior=db.prepare('SELECT assessment_revision FROM lab_bussola_link WHERE assessment_id=? AND assessment_revision<? ORDER BY assessment_revision DESC LIMIT 1').get(a.id,a.revision);
    if(prior){const old=readLink(db,s,exact,prior.assessment_revision);if(old.link&&old.link.objectiveId!==chosen.o.id)continue;}
    exclude(a,prior?'source_revision_changed':'unlinked');continue;
   }
   // Exact objective is the selected scope. A different confirmed objective
   // is omitted entirely, not exposed through evidence IDs, counts or digest.
   if(r.link&&r.link.objectiveId!==chosen.o.id)continue;
   if(r.linkStatus!=='current'){exclude(a,'stale_'+r.reason);continue;}
   if(r.link.objectiveVersion!==chosen.o.version||r.link.rubricId!==chosen.r.id||r.link.rubricVersion!==chosen.r.version||r.sourceMaxScoreUnits!==chosen.r.max_score_units||r.link.policySha256!==chosen.hash){exclude(a,'incomparable');continue;}
   for(const v of r.evidence){if(sources.length>=5000)invalid('periodTooBroad');sources.push({assessmentId:a.id,revision:a.revision,date:a.date,enrollmentId:v.enrollmentId,sourceStatus:v.sourceStatus,observedValue:v.observedValue,sourceSha256:r.link.sourceSha256});}
  }
  const criterion={objectiveId:chosen.o.id,objectiveVersion:chosen.o.version,rubricId:chosen.r.id,rubricVersion:chosen.r.version,instrumentId:chosen.r.instrument_id,maxScoreUnits:chosen.r.max_score_units,policySha256:chosen.hash};
  return radarPreview({scope:s,criterion,policy:p,asOf,members,sources,excludedSources});
 });
}
// OFF intervention lab adapter. Caller owns surrounding transaction; only
// exact current teacher linkage and student's recorded source accepted.
export function interventionLinkedEvidenceLab(db,s,ref,enrollmentId,expectedStudentId){
 const scope={classId:s.classId,subjectId:s.subjectId,schoolYear:s.schoolYear};
 const current=db.prepare('SELECT CASE WHEN length(st.id)=36 THEN st.id END AS studentId FROM class_enrollment e LEFT JOIN students st ON st.id=e.student_id WHERE e.id=? AND e.class_id=?').get(uid(enrollmentId,'evidenceRef'),scope.classId);
 if(!current||uid(current.studentId,'evidenceRef')!==uid(expectedStudentId,'evidenceRef'))invalid('evidenceRef');
 const a=sourceRow(db,scope,uid(ref.id,'evidenceRef')),r=readLink(db,scope,a,version(ref.revision,'evidenceRef'));
 if(r.linkStatus!=='current'||!r.evidence.some(x=>x.enrollmentId===enrollmentId&&x.sourceStatus==='recorded'))invalid('evidenceRef');
 return {kind:'assessment',id:a.id,revision:a.revision,date:a.date,criterion:{objectiveId:r.link.objectiveId,objectiveVersion:r.link.objectiveVersion,rubricId:r.link.rubricId,rubricVersion:r.link.rubricVersion,policySha256:r.link.policySha256},sourceSha256:r.link.sourceSha256};
}
