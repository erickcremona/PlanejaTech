import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,uuid,date,readTx} from './common.mjs';
export function openDashboardStore(dir){const db=openDatabase(dir,{migrations:appMigrations});return {handle(input){
 shape(input,['classId','from','to']);const classId=input.classId===null?null:uuid(input.classId,'classId'),from=date(input.from,'from'),to=date(input.to,'to');if(to<from||(Date.parse(to)-Date.parse(from))/86400000>31)invalid('to');
 return readTx(db,()=>{if(classId&&!db.prepare('SELECT id FROM classes WHERE id=?').get(classId))invalid('classId');
  const activeStudents=db.prepare('SELECT COUNT(DISTINCT e.student_id) AS n FROM class_enrollment e JOIN classes c ON c.id=e.class_id WHERE (? IS NULL OR e.class_id=?) AND c.school_year=? AND e.valid_from<=? AND (e.valid_to IS NULL OR e.valid_to>=?)').get(classId,classId,Number(to.slice(0,4)),to,to).n;
  const attendance={present:0,absent:0,justified:0,pending:0};for(const r of db.prepare("SELECT a.status,COUNT(*) AS n FROM attendance_marks a JOIN lesson_occurrences o ON o.id=a.occurrence_id WHERE o.status='closed' AND o.date BETWEEN ? AND ? AND (? IS NULL OR o.class_id=?) GROUP BY a.status").all(from,to,classId,classId))attendance[r.status]=r.n;
  const pending=[
   ...db.prepare("SELECT t.id,t.title,t.date,t.class_id AS classId,'task' AS kind,c.name AS className FROM teacher_tasks t JOIN classes c ON c.id=t.class_id WHERE t.status='pending' AND t.date<=? AND (? IS NULL OR t.class_id=?) ORDER BY t.date,t.id").all(to,classId,classId),
   ...db.prepare("SELECT a.id,a.title,a.date,a.class_id AS classId,'assessment' AS kind,c.name AS className FROM assessments a JOIN classes c ON c.id=a.class_id WHERE a.date<=? AND (? IS NULL OR a.class_id=?) AND EXISTS(SELECT 1 FROM assessment_results r WHERE r.assessment_id=a.id AND r.status='pending') ORDER BY a.date,a.id").all(to,classId,classId),
   ...db.prepare("SELECT o.id,'Chamada em preenchimento' AS title,o.date,o.class_id AS classId,'diary' AS kind,c.name AS className FROM lesson_occurrences o JOIN classes c ON c.id=o.class_id WHERE o.status='draft' AND o.date<=? AND (? IS NULL OR o.class_id=?) ORDER BY o.date,o.id").all(to,classId,classId),
   ...db.prepare("SELECT o.id,o.focus AS title,o.due AS date,o.class_id AS classId,'followup' AS kind,c.name AS className FROM student_observations o JOIN classes c ON c.id=o.class_id WHERE o.status='open' AND o.due<=? AND (? IS NULL OR o.class_id=?) ORDER BY o.due,o.id").all(to,classId,classId)
  ].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  return {activeStudents,attendance,pending:pending.slice(0,50),pendingCount:pending.length};
 })
 },close(){db.close()}}}
