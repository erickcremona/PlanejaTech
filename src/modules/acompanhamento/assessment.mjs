import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,integer,yearDate,scoped,roster,readTx,mutate,assertRevision} from './common.mjs';
const taskValues=['delivered','not_delivered','in_progress'];
const statuses=['pending','recorded','absent','exempt'];
const selectOption=(db,id,group,field)=>{if(typeof id!=='string'||id.length>170)invalid(field);const row=db.prepare('SELECT id,label FROM essential_options WHERE id=? AND group_id=? AND active=1').get(id,group);if(!row)invalid(field);return row};
export const activeOption=selectOption;
export function assessmentRow(db,scope,id){const row=db.prepare('SELECT id,class_id AS classId,subject_id AS subjectId,date,title,instrument_id AS instrumentId,instrument_label AS instrumentLabel,kind,max_score_units AS maxScoreUnits,revision FROM assessments WHERE id=? AND class_id=? AND subject_id=?').get(id,scope.classId,scope.subjectId);if(!row)invalid('assessmentId');return row}
export const assessmentResults=(db,id)=>db.prepare('SELECT enrollment_id AS enrollmentId,name_snapshot AS name,roll_no AS rollNo,status,value_json,label FROM assessment_results WHERE assessment_id=? ORDER BY COALESCE(roll_no,99999),name,enrollment_id').all(id).map(({value_json,...r})=>({...r,value:JSON.parse(value_json)}));
const detail=(db,s,id)=>({...assessmentRow(db,s,id),results:assessmentResults(db,id)});
export function openAssessmentStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 function record(s,id){const value=detail(db,s,id);return {value,receipt:{classId:s.classId,subjectId:s.subjectId,id,revision:value.revision}}}
 function replay(r){const value=detail(db,r,r.id);if(value.revision!==r.revision)conflict();return value}
 return {handle(input){
  if(input?.action==='list'||input?.action==='detail'){
   shape(input,['action','classId','subjectId',...(input.action==='detail'?['assessmentId']:['from','to'])]);
   return readTx(db,()=>{const s=scoped(db,input);if(input.action==='detail')return detail(db,s,uuid(input.assessmentId,'assessmentId'));
    const from=yearDate(input.from,s,'from'),to=yearDate(input.to,s,'to');if(to<from)invalid('to');return db.prepare('SELECT id FROM assessments WHERE class_id=? AND subject_id=? AND date BETWEEN ? AND ? ORDER BY date DESC,id').all(s.classId,s.subjectId,from,to).map(x=>detail(db,s,x.id));})
  }
  if(input?.action!=='save')invalid('action');
  shape(input,['action','classId','subjectId','operationId','assessmentId','expectedRevision','title','date','instrumentId','kind','maxScoreUnits','results']);
  const title=text(input.title,'title',{required:true,max:160}),kind=input.kind;
  if(!['numeric','concept','task'].includes(kind))invalid('kind');
  const max=kind==='numeric'?integer(input.maxScoreUnits,'maxScoreUnits',1,1000000):null;if(kind!=='numeric'&&input.maxScoreUnits!==null)invalid('maxScoreUnits');
  if(!Array.isArray(input.results)||input.results.length>500)invalid('results');
  const results=input.results.map(x=>{shape(x,['enrollmentId','status','value']);if(!statuses.includes(x.status))invalid('status');if(x.status!=='recorded'&&x.value!==null)invalid('value');return {...x,enrollmentId:uuid(x.enrollmentId,'enrollmentId')}});
  if(new Set(results.map(x=>x.enrollmentId)).size!==results.length)invalid('results');
  return mutate(db,'assessment.save',input,()=>{
   const scope=scoped(db,input);if(scope.segment==='infantil')invalid('kind');
   const id=uuid(input.assessmentId,'assessmentId'),d=yearDate(input.date,scope,'date'),found=db.prepare('SELECT id FROM assessments WHERE id=?').get(id),old=found?assessmentRow(db,scope,id):null;assertRevision(old,input.expectedRevision);
   if(old&&(old.date!==d||old.instrumentId!==input.instrumentId||old.kind!==kind||old.maxScoreUnits!==max))conflict();
   const instrument=old?{id:old.instrumentId,label:old.instrumentLabel}:selectOption(db,input.instrumentId,'instruments','instrumentId');
   const original=old?assessmentResults(db,id):roster(db,scope,d);
   if(results.length!==original.length||results.some(r=>!original.some(o=>o.enrollmentId===r.enrollmentId)))invalid('results');
   const normalized=results.map(r=>{const historic=original.find(o=>o.enrollmentId===r.enrollmentId);let label=null,value=r.value;
    if(r.status==='recorded'){
     if(kind==='numeric')value=integer(value,'value',0,max);
     if(kind==='concept'){if(historic.status==='recorded'&&historic.value===value)label=historic.label;else label=selectOption(db,value,'concepts','value').label;}
     if(kind==='task'&&!taskValues.includes(value))invalid('value');
    }
    return {...r,value,label,name:historic.name,rollNo:historic.rollNo};
   });
   if(old)db.prepare('UPDATE assessments SET title=?,revision=revision+1 WHERE id=?').run(title,id);
   else db.prepare('INSERT INTO assessments VALUES(?,?,?,?,?,?,?,?,?,1)').run(id,scope.classId,scope.subjectId,d,title,instrument.id,instrument.label,kind,max);
   const upsert=db.prepare('INSERT INTO assessment_results VALUES(?,?,?,?,?,?,?) ON CONFLICT(assessment_id,enrollment_id) DO UPDATE SET status=excluded.status,value_json=excluded.value_json,label=excluded.label');
   for(const r of normalized)upsert.run(id,r.enrollmentId,r.name,r.rollNo,r.status,JSON.stringify(r.value),r.label);
   db.prepare('INSERT INTO assessment_history VALUES(?,?,?,?)').run(id,input.expectedRevision+1,title,JSON.stringify(normalized.map(({enrollmentId,status,value,label})=>({enrollmentId,status,value,label}))));
   return record(scope,id);
  },replay);
 },close(){db.close()}};
}
