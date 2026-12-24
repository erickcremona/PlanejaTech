import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,yearDate,scoped,enrolled,readTx,mutate,assertRevision} from './common.mjs';
import {activeOption} from './assessment.mjs';
export function observationRows(db,s,from,to,enrollmentId=null){return db.prepare(`SELECT o.id,o.class_id AS classId,o.subject_id AS subjectId,o.enrollment_id AS enrollmentId,o.date,o.kind,o.category_id AS categoryId,o.category_label AS categoryLabel,o.focus,o.content,o.due,o.status,o.result,o.revision FROM student_observations o WHERE o.class_id=? AND o.subject_id=? AND o.date BETWEEN ? AND ? AND (? IS NULL OR o.enrollment_id=?) ORDER BY o.date DESC,o.id`).all(s.classId,s.subjectId,from,to,enrollmentId,enrollmentId).map(x=>({...x}))}
export function openFollowupStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 function get(s,id){const r=db.prepare('SELECT id,class_id AS classId,subject_id AS subjectId,enrollment_id AS enrollmentId,date,kind,category_id AS categoryId,category_label AS categoryLabel,focus,content,due,status,result,revision FROM student_observations WHERE id=? AND class_id=? AND subject_id=?').get(id,s.classId,s.subjectId);if(!r)invalid('recordId');return {...r}}
 function record(s,id){const value=get(s,id);db.prepare('INSERT INTO observation_history VALUES(?,?,?)').run(id,value.revision,JSON.stringify(value));return {value,receipt:{classId:s.classId,subjectId:s.subjectId,id,revision:value.revision}}}
 function replay(r){const v=get(r,r.id);if(v.revision!==r.revision)conflict();return v}
 return {handle(input){
  if(input?.action==='list'){
   shape(input,['action','classId','subjectId','from','to','enrollmentId']);
   return readTx(db,()=>{const s=scoped(db,input),from=yearDate(input.from,s,'from'),to=yearDate(input.to,s,'to');if(to<from)invalid('to');const e=input.enrollmentId===null?null:enrolled(db,s.classId,uuid(input.enrollmentId,'enrollmentId')).enrollmentId;return observationRows(db,s,from,to,e);})
  }
  if(input?.action==='completeAction'){
   shape(input,['action','classId','subjectId','operationId','recordId','expectedRevision','enrollmentId','result']);const result=text(input.result,'result',{required:true,max:3000});
   return mutate(db,'followup.complete',input,()=>{const s=scoped(db,input),id=uuid(input.recordId,'recordId'),old=get(s,id);if(old.enrollmentId!==uuid(input.enrollmentId,'enrollmentId'))invalid('enrollmentId');assertRevision(old,input.expectedRevision);if(old.kind!=='action'||old.status!=='open')conflict();db.prepare("UPDATE student_observations SET status='completed',result=?,revision=revision+1 WHERE id=?").run(result,id);return record(s,id)},replay)
  }
  const obs=input?.action==='saveObservation',act=input?.action==='saveAction';if(!obs&&!act)invalid('action');
  shape(input,['action','classId','subjectId','operationId','recordId','expectedRevision','enrollmentId','date','content',...(obs?['categoryId']:['focus','due'])]);
  const content=text(input.content,'content',{required:true,max:3000});
  return mutate(db,obs?'followup.observation':'followup.action',input,()=>{
   const s=scoped(db,input),id=uuid(input.recordId,'recordId'),e=enrolled(db,s.classId,uuid(input.enrollmentId,'enrollmentId')),date=yearDate(input.date,s,'date');
   if(date<e.validFrom||e.validTo&&date>e.validTo)invalid('date');
   const exists=db.prepare('SELECT id FROM student_observations WHERE id=?').get(id),old=exists?get(s,id):null;assertRevision(old,input.expectedRevision);
   if(old&&(old.enrollmentId!==e.enrollmentId||old.kind!==(obs?'observation':'action')||old.date!==date||old.status==='completed'))conflict();
   const category=obs?(old?.categoryId===input.categoryId?{id:old.categoryId,label:old.categoryLabel}:activeOption(db,input.categoryId,'observationKinds','categoryId')):null;
   const focus=act?text(input.focus,'focus',{required:true,max:160}):'',due=act?yearDate(input.due,s,'due'):null;if(due&&due<date)invalid('due');
   const kind=obs?'observation':'action',status=obs?'recorded':'open';
   db.prepare('INSERT INTO student_observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,category_label=excluded.category_label,focus=excluded.focus,content=excluded.content,due=excluded.due,revision=excluded.revision').run(id,s.classId,s.subjectId,e.enrollmentId,date,kind,category?.id??null,category?.label??null,focus,content,due,status,'',input.expectedRevision+1);
   return record(s,id);
  },replay);
 },close(){db.close()}};
}
