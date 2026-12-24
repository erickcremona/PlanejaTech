import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,uuid,yearDate,scoped,enrolled,readTx} from './common.mjs';
import {countsOf} from './diary.mjs';
import {observationRows} from './followup.mjs';
export function studentRecord(db,input){
 shape(input,['classId','subjectId','enrollmentId','from','to']);
 const s=scoped(db,input),student=enrolled(db,s.classId,uuid(input.enrollmentId,'enrollmentId')),from=yearDate(input.from,s,'from'),to=yearDate(input.to,s,'to');if(to<from)invalid('to');
 const attendance=db.prepare(`SELECT o.id AS occurrenceId,o.date,o.sequence,a.status FROM attendance_marks a JOIN lesson_occurrences o ON o.id=a.occurrence_id WHERE o.class_id=? AND o.subject_id=? AND a.enrollment_id=? AND o.status='closed' AND o.date BETWEEN ? AND ? ORDER BY o.date,o.sequence`).all(s.classId,s.subjectId,student.enrollmentId,from,to).map(x=>({...x}));
 const assessments=db.prepare(`SELECT a.id,a.title,a.date,a.instrument_label AS instrumentLabel,a.kind,a.max_score_units AS maxScoreUnits,r.status,r.value_json,r.label FROM assessments a JOIN assessment_results r ON r.assessment_id=a.id WHERE a.class_id=? AND a.subject_id=? AND r.enrollment_id=? AND a.date BETWEEN ? AND ? ORDER BY a.date,a.id`).all(s.classId,s.subjectId,student.enrollmentId,from,to).map(({status,value_json,label,...x})=>({...x,result:{status,value:JSON.parse(value_json),label}}));
 return {scope:s,student,from,to,attendance,counts:countsOf(attendance),assessments,observations:observationRows(db,s,from,to,student.enrollmentId)};
}
export function openStudentRecordStore(dir){const db=openDatabase(dir,{migrations:appMigrations});return {handle(input){return readTx(db,()=>studentRecord(db,input))},close(){db.close()}}}
