// Exploratory counts-only inventory. It is not a verified data subject identity,
// verified institution authority, disclosure report, retention policy or LGPD claim.
// Never returns row IDs, names, values, narratives, free text, or file paths.
import {invalid,readTx,scoped,uuid} from '../acompanhamento/common.mjs';
const MAX_ROWS=5000,MAX_JSON=512*1024,MAX_TOTAL=16*1024*1024;
const requireHistory=ok=>{if(!ok)invalid('inventoryHistory')};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const revision=x=>Number.isSafeInteger(x)&&x>0;
const ownId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const safeSqlJson=column=>`CASE WHEN length(CAST(${column} AS BLOB))<=${MAX_JSON} THEN ${column} END AS payload`;
export function studentInventoryV2(db,input){return readTx(db,()=>{
 const s=scoped(db,input),eid=uuid(input.enrollmentId,'enrollmentId'),args=[s.classId,s.subjectId,eid];
 if(!db.prepare('SELECT 1 FROM class_enrollment WHERE class_id=? AND id=?').get(s.classId,eid))invalid('enrollmentId');
 const counts={enrollments:1,attendance:0,assessments:0,observations:0,targetedReports:0},historicalReferenceCounts={attendanceRevisions:0,assessmentRevisions:0,observationRevisions:0,targetedReportVersions:0};
 let seen=0,bytes=0;
 const bump=()=>requireHistory(++seen<=MAX_ROWS);
 const parse=raw=>{requireHistory(typeof raw==='string'&&Buffer.byteLength(raw)<=MAX_JSON);bytes+=Buffer.byteLength(raw);requireHistory(bytes<=MAX_TOTAL);try{return JSON.parse(raw)}catch{invalid('inventoryHistory')}};
 const scopedMember=db.prepare('SELECT 1 FROM class_enrollment WHERE class_id=? AND id=?');
 function member(v){requireHistory(ownId(v)&&!!scopedMember.get(s.classId,v))}
 function parentRevision(parent,rows,check){bump();requireHistory(ownId(parent.id)&&revision(parent.revision)&&parent.revision<=MAX_ROWS);let expected=1,latest;
  for(const h of rows){bump();requireHistory(h.revision===expected&&h.revision<=parent.revision);latest=check(parse(h.payload),h);expected++}
  requireHistory(expected===parent.revision+1);return latest;
 }
 function membershipRows(data,kind){requireHistory(Array.isArray(data)&&data.length<=500);const ids=new Map();
  for(const item of data){const assessment=kind==='assessment';requireHistory(exact(item,assessment?['enrollmentId','status','value','label']:['enrollmentId','status']));member(item.enrollmentId);requireHistory(!ids.has(item.enrollmentId));
   requireHistory((assessment?['pending','recorded','absent','exempt']:['pending','present','absent','justified']).includes(item.status));
   if(assessment)requireHistory(item.status==='recorded'?(typeof item.value==='string'||Number.isSafeInteger(item.value))&&(item.label===null||typeof item.label==='string'):item.value===null&&item.label===null);
   ids.set(item.enrollmentId,item);
  }return ids;
 }
 // Compare the entire current parent membership with its verified latest
 // snapshot, not just a count for the requested enrollment. Never select
 // name_snapshot, roll_no, free text, or any fields unnecessary for this.
 const boundedIdentity="CASE WHEN length(CAST(enrollment_id AS BLOB))=36 THEN enrollment_id END AS enrollmentId, CASE WHEN length(CAST(status AS BLOB))<=16 THEN status END AS status";
 const currentAttendance=db.prepare("SELECT "+boundedIdentity+" FROM attendance_marks WHERE occurrence_id=? ORDER BY enrollment_id LIMIT 501");
 const currentAssessment=db.prepare("SELECT "+boundedIdentity+", "+safeSqlJson('value_json')+", CASE WHEN length(CAST(label AS BLOB))<="+MAX_JSON+" THEN label END AS label, length(CAST(label AS BLOB)) AS labelBytes FROM assessment_results WHERE assessment_id=? ORDER BY enrollment_id LIMIT 501");
 function reconcile(parent,latest,kind){
  const assessment=kind==='assessment',found=new Set();
  for(const row of (assessment?currentAssessment:currentAttendance).iterate(parent.id)){
   bump();requireHistory(found.size<500);member(row.enrollmentId);requireHistory(!found.has(row.enrollmentId));
   found.add(row.enrollmentId);
   const expected=latest.get(row.enrollmentId);
   requireHistory(!!expected&&row.status===expected.status);
   if(assessment){
    requireHistory(row.labelBytes===null||Number.isSafeInteger(row.labelBytes)&&row.labelBytes>=0&&row.labelBytes<=MAX_JSON&&typeof row.label==='string'&&Buffer.byteLength(row.label)===row.labelBytes);
    if(row.labelBytes!==null){bytes+=row.labelBytes;requireHistory(bytes<=MAX_TOTAL);}
    const value=parse(row.payload);requireHistory(value===expected.value&&row.label===expected.label);
   }
  }
  requireHistory(found.size===latest.size);
  return found.has(eid);
 }
 const attendance=db.prepare('SELECT id,revision FROM lesson_occurrences WHERE class_id=? AND subject_id=? ORDER BY id LIMIT ?'),ah=db.prepare(`SELECT revision,${safeSqlJson('marks_json')} FROM occurrence_history WHERE occurrence_id=? ORDER BY revision LIMIT ?`);
 for(const p of attendance.iterate(s.classId,s.subjectId,MAX_ROWS+1)){
  const latest=parentRevision(p,ah.iterate(p.id,MAX_ROWS+1),data=>{const members=membershipRows(data,'attendance');if(members.has(eid))historicalReferenceCounts.attendanceRevisions++;return members});
  if(reconcile(p,latest,'attendance'))counts.attendance++;
 }
 const assessments=db.prepare('SELECT id,revision FROM assessments WHERE class_id=? AND subject_id=? ORDER BY id LIMIT ?'),assh=db.prepare(`SELECT revision,${safeSqlJson('results_json')} FROM assessment_history WHERE assessment_id=? ORDER BY revision LIMIT ?`);
 for(const p of assessments.iterate(s.classId,s.subjectId,MAX_ROWS+1)){
  const latest=parentRevision(p,assh.iterate(p.id,MAX_ROWS+1),data=>{const members=membershipRows(data,'assessment');if(members.has(eid))historicalReferenceCounts.assessmentRevisions++;return members});
  if(reconcile(p,latest,'assessment'))counts.assessments++;
 }
 const observations=db.prepare('SELECT id,revision,enrollment_id AS enrollmentId FROM student_observations WHERE class_id=? AND subject_id=? ORDER BY id LIMIT ?'),oh=db.prepare(`SELECT revision,${safeSqlJson('record_json')} FROM observation_history WHERE record_id=? ORDER BY revision LIMIT ?`);
 for(const p of observations.iterate(s.classId,s.subjectId,MAX_ROWS+1)){member(p.enrollmentId);parentRevision(p,oh.iterate(p.id,MAX_ROWS+1),(data,h)=>{
  requireHistory(exact(data,['id','classId','subjectId','enrollmentId','date','kind','categoryId','categoryLabel','focus','content','due','status','result','revision'])&&data.id===p.id&&data.classId===s.classId&&data.subjectId===s.subjectId&&data.enrollmentId===p.enrollmentId&&data.revision===h.revision&&['observation','action'].includes(data.kind)&&typeof data.content==='string'&&typeof data.focus==='string'&&typeof data.result==='string');if(p.enrollmentId===eid)historicalReferenceCounts.observationRevisions++;
 })}
 const reports=db.prepare('SELECT id,revision FROM support_reports WHERE class_id=? AND subject_id=? AND enrollment_id=? ORDER BY id LIMIT ?'),rh=db.prepare(`SELECT revision,${safeSqlJson('blocks_json')} FROM report_versions WHERE report_id=? ORDER BY revision LIMIT ?`);
 for(const p of reports.iterate(...args,MAX_ROWS+1))parentRevision(p,rh.iterate(p.id,MAX_ROWS+1),(data)=>{
  requireHistory(Array.isArray(data)&&data.length>0&&data.length<=501&&data.every(b=>exact(b,['id','title','text'])&&typeof b.id==='string'&&typeof b.title==='string'&&typeof b.text==='string')&&new Set(data.map(b=>b.id)).size===data.length);historicalReferenceCounts.targetedReportVersions++;
 });
 // Current structured references. Counter SQL returns scalar count only.
 const count=sql=>db.prepare(sql).get(...args).n;
 counts.observations=count('SELECT count(*) n FROM student_observations WHERE class_id=? AND subject_id=? AND enrollment_id=?');
 counts.targetedReports=count('SELECT count(*) n FROM support_reports WHERE class_id=? AND subject_id=? AND enrollment_id=?');
 return {scopeVerified:true,identityVerified:false,authorityVerified:false,counts,historicalReferenceCounts,retention:{status:'institution_decision_pending',automaticDeletion:false},complete:false,unverifiedCoverage:['aggregate_reports','derived_exports','backups','free_text','external_files','other_enrollments'],limits:'Contagem local de referências estruturadas de uma matrícula e disciplina, não identificação ou titularidade verificadas. Relatórios agregados, textos livres, documentos derivados, cópias, vínculos adicionais e arquivos externos exigem revisão pelo controlador.'};
})}
