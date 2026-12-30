// Disposable read-only CER01 exploration. Existing v27 records lack an
// objective/rubric/version linkage. No inferred trend, score or classification.
import {shape,invalid,uuid,integer,yearDate,scoped,enrolled,readTx,text} from './common.mjs';
const MAX_ENROLLMENTS=500,MAX_EVIDENCE=5000,MAX_RESPONSE=1024*1024;
const checkedResponse=value=>{if(Buffer.byteLength(JSON.stringify(value))>MAX_RESPONSE)invalid('periodTooBroad');return value;};
const parsed=s=>{if(typeof s!=='string'||Buffer.byteLength(s)>512*1024)invalid('sourceEvidence');try{return JSON.parse(s)}catch{invalid('sourceEvidence')}};

const scopedWindow=(db,input)=>{
 shape(input,['classId','subjectId','schoolYear','from','to','enrollmentId']);
 const s=scoped(db,input),year=integer(input.schoolYear,'schoolYear',1900,2300);
 if(year!==s.schoolYear)invalid('schoolYear');
 const from=yearDate(input.from,s,'from'),to=yearDate(input.to,s,'to');if(to<from)invalid('to');
 let requested=null;if(Object.hasOwn(input,'enrollmentId')){requested=enrolled(db,s.classId,uuid(input.enrollmentId,'enrollmentId'));if(requested.validFrom>to||requested.validTo!==null&&requested.validTo<from)invalid('enrollmentId')}
 return {s,from,to,requested};
};
export function evidenceAuditLab(db,input){return readTx(db,()=>{
 const {s,from,to,requested}=scopedWindow(db,input),eid=requested?.enrollmentId??null,scope={classId:s.classId,subjectId:s.subjectId,schoolYear:s.schoolYear,from,to,...(eid?{enrollmentId:eid}:{})};
 if(s.segment==='infantil'){
  // No querying assessments, categories, grades, attendance or performance.
  const rows=db.prepare(`SELECT o.id,o.enrollment_id AS enrollmentId,o.date,o.revision,CASE WHEN length(CAST(o.content AS BLOB))<=12000 THEN o.content END AS content FROM student_observations o JOIN class_enrollment e ON e.id=o.enrollment_id AND e.class_id=o.class_id WHERE o.class_id=? AND o.subject_id=? AND o.date BETWEEN ? AND ? AND o.kind='observation' AND o.status='recorded' AND e.valid_from<=o.date AND (e.valid_to IS NULL OR e.valid_to>=o.date) AND (? IS NULL OR e.id=?) ORDER BY o.date,o.id LIMIT ?`).iterate(s.classId,s.subjectId,from,to,eid,eid,MAX_EVIDENCE+1);
  const narratives=[];let used=0;for(const row of rows){
   if(narratives.length>=MAX_EVIDENCE)invalid('periodTooBroad');
   if(typeof row.content!=='string'||text(row.content,'sourceEvidence',{required:true,max:3000})!==row.content||!Number.isSafeInteger(row.revision)||row.revision<1)invalid('sourceEvidence');
   const h=db.prepare('SELECT CASE WHEN length(CAST(record_json AS BLOB))<=524288 THEN record_json END AS record_json FROM observation_history WHERE record_id=? AND revision=?').get(row.id,row.revision),prior=parsed(h?.record_json);
   if(!prior||typeof prior!=='object'||Array.isArray(prior)||prior.id!==row.id||prior.classId!==s.classId||prior.subjectId!==s.subjectId||prior.enrollmentId!==row.enrollmentId||prior.date!==row.date||prior.revision!==row.revision||prior.kind!=='observation'||prior.status!=='recorded'||prior.content!==row.content)invalid('sourceEvidence');
   used+=Buffer.byteLength(JSON.stringify(row))+1;if(used>MAX_RESPONSE)invalid('periodTooBroad');narratives.push({...row});
  }
  return checkedResponse({mode:'discovery-narrative-audit',scope,narratives,guidance:'Observações existentes; nenhuma conclusão sobre aprendizagem. Registre vivências e exploração.'});
 }
 const enrollments=db.prepare(`SELECT id AS enrollmentId,valid_from AS validFrom,valid_to AS validTo,revision FROM class_enrollment WHERE class_id=? AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?) AND (? IS NULL OR id=?) ORDER BY valid_from,id LIMIT ?`).all(s.classId,to,from,eid,eid,MAX_ENROLLMENTS+1);if(enrollments.length>MAX_ENROLLMENTS)invalid('periodTooBroad');
 // Start from assessments rather than joined results: a missing entire set
 // must not become indistinguishable from a legitimate empty period.
 const assessments=db.prepare(`SELECT id AS assessmentId,revision,date,kind,max_score_units AS maxScoreUnits FROM assessments WHERE class_id=? AND subject_id=? AND date BETWEEN ? AND ? ORDER BY date,id LIMIT ?`).iterate(s.classId,s.subjectId,from,to,MAX_EVIDENCE+1);
 const counts=new Map(),evidence=[];let assessmentCount=0,totalResults=0,responseBytes=0;
 for(const a of assessments){
  if(++assessmentCount>MAX_EVIDENCE)invalid('periodTooBroad');
  if(!['numeric','concept','task'].includes(a.kind)||!Number.isSafeInteger(a.revision)||a.revision<1)invalid('sourceEvidence');
  if(a.kind==='numeric'&&(!Number.isSafeInteger(a.maxScoreUnits)||a.maxScoreUnits<1||a.maxScoreUnits>1000000)||a.kind!=='numeric'&&a.maxScoreUnits!==null)invalid('sourceEvidence');
  const h=db.prepare('SELECT CASE WHEN length(CAST(results_json AS BLOB))<=524288 THEN results_json END AS results_json FROM assessment_history WHERE assessment_id=? AND revision=?').get(a.assessmentId,a.revision),entries=parsed(h?.results_json);
  if(!Array.isArray(entries)||entries.length>500||entries.some(x=>!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==4||typeof x.enrollmentId!=='string'||!['status','value','label'].every(k=>Object.hasOwn(x,k)))||new Set(entries.map(x=>x.enrollmentId)).size!==entries.length)invalid('sourceEvidence');
  const history=new Map(entries.map(x=>[x.enrollmentId,x]));
  // SQLite bounds each payload before materialization. No unbounded .all()
  // on values/history; validate current set against exact frozen membership.
  const results=db.prepare(`SELECT r.enrollment_id AS enrollmentId,r.status,CASE WHEN length(CAST(r.value_json AS BLOB))<=524288 THEN r.value_json END AS value_json,CASE WHEN r.label IS NULL OR length(CAST(r.label AS BLOB))<=1000 THEN r.label END AS label,CASE WHEN r.label IS NULL OR length(CAST(r.label AS BLOB))<=1000 THEN 1 ELSE 0 END AS labelOK,e.class_id AS classId,e.valid_from AS validFrom,e.valid_to AS validTo FROM assessment_results r LEFT JOIN class_enrollment e ON e.id=r.enrollment_id WHERE r.assessment_id=? ORDER BY r.enrollment_id LIMIT 501`).iterate(a.assessmentId);
  let seen=0;
  for(const r of results){
   if(++seen>500||++totalResults>MAX_EVIDENCE)invalid('periodTooBroad');
   if(r.classId!==s.classId||r.labelOK!==1||!['recorded','pending','absent','exempt'].includes(r.status))invalid('sourceEvidence');
   const value=parsed(r.value_json),historic=history.get(r.enrollmentId);
   if(!historic||historic.status!==r.status||historic.value!==value||historic.label!==r.label)invalid('sourceEvidence');
   history.delete(r.enrollmentId);
   if(r.status!=='recorded'&&(value!==null||r.label!==null))invalid('sourceEvidence');
   if(a.kind==='numeric'){
    if(r.status==='recorded'&&(!Number.isSafeInteger(value)||value<0||value>a.maxScoreUnits)||r.label!==null)invalid('sourceEvidence');
   }else if(r.status==='recorded'){
    if(a.kind==='task'){if(!['delivered','not_delivered','in_progress'].includes(value)||r.label!==null)invalid('sourceEvidence');}
    else if(typeof value!=='string'||!value||value.length>170||!db.prepare("SELECT 1 FROM essential_options WHERE id=? AND group_id='concepts'").get(value)||typeof r.label!=='string'||!r.label||r.label.length>250)invalid('sourceEvidence');
   }
   if(r.validFrom>a.date||(r.validTo!==null&&r.validTo<a.date)||(eid&&r.enrollmentId!==eid))continue;
   counts.set(r.enrollmentId,(counts.get(r.enrollmentId)??0)+1);
   const item={assessmentId:a.assessmentId,revision:a.revision,date:a.date,enrollmentId:r.enrollmentId,sourceKind:a.kind,sourceStatus:r.status,observedValue:r.status==='recorded'?value:null,...(a.kind==='numeric'?{sourceMaxScoreUnits:a.maxScoreUnits}:{}),linkStatus:'unlinked',comparability:'insufficient',reason:'missing_objective_rubric_version'};
   responseBytes+=Buffer.byteLength(JSON.stringify(item))+1;if(responseBytes>MAX_RESPONSE)invalid('periodTooBroad');evidence.push(item);
  }
  if(history.size!==0)invalid('sourceEvidence');
 }
 return checkedResponse({mode:'legacy-evidence-audit',scope,objectiveLinkAvailable:false,comparability:'insufficient',eligibleEnrollments:enrollments.map(e=>({...e,evidenceCount:counts.get(e.enrollmentId)??0})),evidence,guidance:'Registros anteriores não contêm objetivo, rubrica e versão comparável. Ausência de evidência não é uma dificuldade de aprendizagem; nenhuma tendência foi calculada.'});
})}
