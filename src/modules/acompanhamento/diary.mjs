import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,integer,yearDate,scoped,roster,readTx,mutate,assertRevision} from './common.mjs';
export const attendanceStatuses=['present','absent','justified','pending'];
export const countsOf=marks=>Object.fromEntries(attendanceStatuses.map(s=>[s,marks.filter(m=>m.status===s).length]));
export function openDiaryStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 function row(scope,id){const r=db.prepare('SELECT id,class_id AS classId,subject_id AS subjectId,date,sequence,lesson_id AS lessonId,planned_content AS plannedContent,content,status,revision FROM lesson_occurrences WHERE id=? AND class_id=? AND subject_id=?').get(id,scope.classId,scope.subjectId);if(!r)invalid('occurrenceId');return r;}
 const marks=id=>db.prepare('SELECT enrollment_id AS enrollmentId,name_snapshot AS name,roll_no AS rollNo,status FROM attendance_marks WHERE occurrence_id=? ORDER BY COALESCE(roll_no,99999),name,enrollment_id').all(id).map(x=>({...x}));
 function get(scope,id){const r=row(scope,id),m=marks(id),history=db.prepare('SELECT revision,status,reason FROM occurrence_history WHERE occurrence_id=? ORDER BY revision').all(id).map(x=>({...x}));return {...r,marks:m,counts:countsOf(m),history};}
 function record(scope,id){const value=get(scope,id);return {value,receipt:{classId:scope.classId,subjectId:scope.subjectId,id,revision:value.revision}}}
 function replay(rc){const value=get(rc,rc.id);if(value.revision!==rc.revision)conflict();return value}
 function history(scope,id,reason){const r=row(scope,id),m=marks(id);db.prepare('INSERT INTO occurrence_history VALUES(?,?,?,?,?,?)').run(id,r.revision,r.status,reason,r.content,JSON.stringify(m.map(({enrollmentId,status})=>({enrollmentId,status}))))}
 return {handle(input){
  if(input?.action==='list'||input?.action==='detail'){
   shape(input,['action','classId','subjectId',input.action==='list'?'date':'occurrenceId']);
   return readTx(db,()=>{const scope=scoped(db,input);if(input.action==='detail')return get(scope,uuid(input.occurrenceId,'occurrenceId'));
    const d=yearDate(input.date,scope,'date');return {roster:roster(db,scope,d).map(x=>({...x})),occurrences:db.prepare('SELECT id FROM lesson_occurrences WHERE class_id=? AND subject_id=? AND date=? ORDER BY sequence,id').all(scope.classId,scope.subjectId,d).map(x=>get(scope,x.id))};})
  }
  if(input?.action==='open'){
   shape(input,['action','classId','subjectId','operationId','occurrenceId','date','sequence','lessonId']);
   return mutate(db,'diary.open',input,()=>{
    const s=scoped(db,input),id=uuid(input.occurrenceId,'occurrenceId'),d=yearDate(input.date,s,'date'),seq=integer(input.sequence,'sequence',1,20),lessonId=input.lessonId===null?null:uuid(input.lessonId,'lessonId');let planned='';
    if(lessonId){const l=db.prepare("SELECT l.payload_json FROM lessons l JOIN periods p ON p.id=l.period_id WHERE l.id=? AND p.class_id=? AND p.subject_id=? AND l.status='saved'").get(lessonId,s.classId,s.subjectId);if(!l)invalid('lessonId');const content=JSON.parse(l.payload_json);if(content.date!==d)invalid('lessonId');planned=content.content;}
    if(db.prepare('SELECT id FROM lesson_occurrences WHERE id=? OR (class_id=? AND subject_id=? AND date=? AND sequence=?)').get(id,s.classId,s.subjectId,d,seq))conflict();
    const eligible=roster(db,s,d);if(eligible.length>500)invalid('roster');
    db.prepare("INSERT INTO lesson_occurrences VALUES(?,?,?,?,?,?,?,'','draft',1)").run(id,s.classId,s.subjectId,d,seq,lessonId,planned);
    const insert=db.prepare("INSERT INTO attendance_marks VALUES(?,?,?,?,'pending')");for(const e of eligible)insert.run(id,e.enrollmentId,e.name,e.rollNo);
    history(s,id,'Abertura');return record(s,id);
   },replay);
  }
  if(input?.action==='save'){
   shape(input,['action','classId','subjectId','operationId','occurrenceId','expectedRevision','content','status','marks']);
   const content=text(input.content,'content',{max:3000}),status=input.status;
   if(!['draft','closed'].includes(status)||!Array.isArray(input.marks)||input.marks.length>500)invalid('marks');
   const changes=input.marks.map(item=>{shape(item,['enrollmentId','status']);if(!attendanceStatuses.includes(item.status))invalid('status');return {enrollmentId:uuid(item.enrollmentId,'enrollmentId'),status:item.status}});
   if(new Set(changes.map(x=>x.enrollmentId)).size!==changes.length)invalid('marks');
   return mutate(db,'diary.save',input,()=>{
    const s=scoped(db,input),id=uuid(input.occurrenceId,'occurrenceId'),current=row(s,id);assertRevision(current,input.expectedRevision);if(current.status!=='draft')conflict();
    const original=marks(id);if(changes.length!==original.length||changes.some(x=>!original.some(o=>o.enrollmentId===x.enrollmentId)))invalid('marks');
    if(status==='closed'&&changes.some(x=>x.status==='pending'))invalid('pending');
    const update=db.prepare('UPDATE attendance_marks SET status=? WHERE occurrence_id=? AND enrollment_id=?');for(const mark of changes)update.run(mark.status,id,mark.enrollmentId);
    db.prepare('UPDATE lesson_occurrences SET status=?,content=?,revision=revision+1 WHERE id=?').run(status,content,id);
    history(s,id,status==='closed'?'Fechamento':'Rascunho guardado');return record(s,id);
   },replay);
  }
  if(input?.action==='transition'){
   shape(input,['action','classId','subjectId','operationId','occurrenceId','expectedRevision','status','reason']);
   const reason=text(input.reason,'reason',{required:true,max:300}),status=input.status;if(!['draft','cancelled'].includes(status))invalid('status');
   return mutate(db,'diary.transition',input,()=>{
    const s=scoped(db,input),id=uuid(input.occurrenceId,'occurrenceId'),current=row(s,id);assertRevision(current,input.expectedRevision);if(current.status==='cancelled'||status==='draft'&&current.status!=='closed')conflict();
    db.prepare('UPDATE lesson_occurrences SET status=?,revision=revision+1 WHERE id=?').run(status,id);history(s,id,reason);return record(s,id);
   },replay);
  }
  invalid('action');
 },close(){db.close()}};
}
