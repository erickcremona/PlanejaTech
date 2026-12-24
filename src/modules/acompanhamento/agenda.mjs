import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,date,yearDate,scoped,readTx,mutate,assertRevision} from './common.mjs';
const selectTask='SELECT id,class_id AS classId,subject_id AS subjectId,date,title,notes,status,revision FROM teacher_tasks';
export function openAgendaStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 function get(s,id){const row=db.prepare(selectTask+' WHERE id=? AND class_id=? AND subject_id=?').get(id,s.classId,s.subjectId);if(!row)invalid('taskId');return {...row}}
 function record(s,id){const value=get(s,id);return {value,receipt:{classId:s.classId,subjectId:s.subjectId,id,revision:value.revision}}}
 function replay(r){const v=get(r,r.id);if(v.revision!==r.revision)conflict();return v}
 return {handle(input){
  if(input?.action==='week'){
   shape(input,['action','from','to','classId','subjectId']);
   return readTx(db,()=>{
    const from=date(input.from,'from'),to=date(input.to,'to');if(to<from||(Date.parse(to)-Date.parse(from))/86400000>31)invalid('to');let s=null;if(input.classId!==undefined||input.subjectId!==undefined)s=scoped(db,input);
    const tasks=db.prepare(selectTask+" WHERE date BETWEEN ? AND ? AND (? IS NULL OR class_id=?) AND (? IS NULL OR subject_id=?) AND status<>'cancelled' ORDER BY date,id").all(from,to,s?.classId??null,s?.classId??null,s?.subjectId??null,s?.subjectId??null);
    const lessons=db.prepare('SELECT l.id,l.payload_json,l.status,p.class_id AS classId,p.subject_id AS subjectId FROM lessons l JOIN periods p ON p.id=l.period_id WHERE (? IS NULL OR p.class_id=?) AND (? IS NULL OR p.subject_id=?) ORDER BY l.id').all(s?.classId??null,s?.classId??null,s?.subjectId??null,s?.subjectId??null).map(({payload_json,...r})=>({...r,...JSON.parse(payload_json)})).filter(l=>l.date>=from&&l.date<=to).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    const reminders=db.prepare(`SELECT a.id,a.class_id AS classId,a.subject_id AS subjectId,a.date,a.title,COUNT(r.enrollment_id) AS pending FROM assessments a JOIN assessment_results r ON r.assessment_id=a.id AND r.status='pending' WHERE a.date BETWEEN ? AND ? AND (? IS NULL OR a.class_id=?) AND (? IS NULL OR a.subject_id=?) GROUP BY a.id ORDER BY a.date,a.id`).all(from,to,s?.classId??null,s?.classId??null,s?.subjectId??null,s?.subjectId??null);
    const closed=new Set(db.prepare("SELECT lesson_id FROM lesson_occurrences WHERE date BETWEEN ? AND ? AND lesson_id IS NOT NULL AND status='closed'").all(from,to).map(x=>x.lesson_id));return {tasks,lessons,reminders,unrecorded:lessons.filter(l=>l.status==='saved'&&!closed.has(l.id)).map(l=>l.id)};
   })
  }
  if(input?.action!=='save')invalid('action');shape(input,['action','classId','subjectId','operationId','taskId','expectedRevision','date','title','notes','status']);
  const title=text(input.title,'title',{required:true,max:160}),notes=text(input.notes,'notes',{max:3000});if(!['pending','completed','cancelled'].includes(input.status))invalid('status');
  return mutate(db,'agenda.save',input,()=>{const s=scoped(db,input),id=uuid(input.taskId,'taskId'),d=yearDate(input.date,s,'date'),old=db.prepare('SELECT id FROM teacher_tasks WHERE id=?').get(id)?get(s,id):null;assertRevision(old,input.expectedRevision);if(old?.status==='cancelled')conflict();
   db.prepare('INSERT INTO teacher_tasks VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET date=excluded.date,title=excluded.title,notes=excluded.notes,status=excluded.status,revision=excluded.revision').run(id,s.classId,s.subjectId,d,title,notes,input.status,input.expectedRevision+1);return record(s,id);
  },replay);
 },close(){db.close()}};
}
