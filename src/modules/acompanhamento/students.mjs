import {appMigrations,openDatabase} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,integer,yearDate,scoped,enrolled,readTx,mutate,assertRevision} from './common.mjs';
const overlap=(db,c,exclude,from,to,studentId,rollNo)=>{
 const taken=db.prepare(`SELECT id FROM class_enrollment WHERE class_id=? AND id<>? AND valid_from<=COALESCE(?,'9999-12-31') AND COALESCE(valid_to,'9999-12-31')>=? AND (student_id=? OR (? IS NOT NULL AND roll_no=?))`).get(c,exclude,to,from,studentId,rollNo,rollNo);
 if(taken)invalid('overlap');
 const overlappingStudent=db.prepare(`SELECT e.id FROM class_enrollment e JOIN classes c ON c.id=e.class_id WHERE e.student_id=? AND e.id<>? AND c.school_year=(SELECT school_year FROM classes WHERE id=?) AND e.valid_from<=COALESCE(?,'9999-12-31') AND COALESCE(e.valid_to,'9999-12-31')>=?`).get(studentId,exclude,c,to,from);
 if(overlappingStudent)invalid('overlap');
};
const roll=v=>v===null?null:integer(v,'rollNo',1,9999);
const previousDay=v=>new Date(Date.parse(v+'T00:00:00Z')-86400000).toISOString().slice(0,10);
function validateHistorical(db,enrollmentId,from,to){
 // Later migrations add snapshots; enforce historical range through those stores once present.
 const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('attendance_marks','assessment_results','student_observations')").all().map(r=>r.name);
 const ranges=[];
 if(names.includes('attendance_marks'))ranges.push(...db.prepare('SELECT o.date AS date FROM attendance_marks a JOIN lesson_occurrences o ON o.id=a.occurrence_id WHERE a.enrollment_id=?').all(enrollmentId));
 if(names.includes('assessment_results'))ranges.push(...db.prepare('SELECT a.date AS date FROM assessment_results r JOIN assessments a ON a.id=r.assessment_id WHERE r.enrollment_id=?').all(enrollmentId));
 if(names.includes('student_observations'))ranges.push(...db.prepare('SELECT date FROM student_observations WHERE enrollment_id=?').all(enrollmentId));
 if(ranges.some(x=>x.date<from||to&&x.date>to))invalid('history');
}
function safeName(value){return text(value,'name',{required:true,max:120,multiline:false});}
export function openStudentStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 function result(c,e){return {...enrolled(db,c,e)}}
 function receipt(c,e){const value=result(c,e);return {value,receipt:{classId:c,enrollmentId:e,revision:value.revision}}}
 function replay(r){const value=result(r.classId,r.enrollmentId);if(value.revision!==r.revision)conflict();return value}
 return {handle(input){
  if(input?.action==='list'||input?.action==='detail'){
   shape(input,['action','classId','subjectId',...(input.action==='detail'?['enrollmentId']:[])]);
   return readTx(db,()=>{const scope=scoped(db,input);if(input.action==='detail')return result(scope.classId,uuid(input.enrollmentId,'enrollmentId'));
    return db.prepare(`SELECT e.id AS enrollmentId,e.student_id AS studentId,e.class_id AS classId,e.roll_no AS rollNo,e.valid_from AS validFrom,e.valid_to AS validTo,e.revision,s.name FROM class_enrollment e JOIN students s ON s.id=e.student_id WHERE e.class_id=? ORDER BY COALESCE(e.roll_no,99999),s.name,e.id`).all(scope.classId).map(x=>{const stats={present:0,absent:0,justified:0};const available=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='attendance_marks'").get();if(available)for(const r of db.prepare("SELECT a.status,COUNT(*) AS n FROM attendance_marks a JOIN lesson_occurrences o ON o.id=a.occurrence_id WHERE o.class_id=? AND o.subject_id=? AND a.enrollment_id=? AND o.status='closed' GROUP BY a.status").all(scope.classId,scope.subjectId,x.enrollmentId))stats[r.status]=r.n;
      const assessment=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='assessment_results'").get();const pendingAssessments=assessment?db.prepare("SELECT COUNT(*) AS n FROM assessment_results r JOIN assessments a ON a.id=r.assessment_id WHERE a.class_id=? AND a.subject_id=? AND r.enrollment_id=? AND r.status='pending'").get(scope.classId,scope.subjectId,x.enrollmentId).n:0;
      const actions=assessment?db.prepare("SELECT COUNT(*) AS n FROM student_observations WHERE class_id=? AND subject_id=? AND enrollment_id=? AND status='open'").get(scope.classId,scope.subjectId,x.enrollmentId).n:0;return {...x,stats:{...stats,pendingAssessments,actions}};});})
  }
  if(input?.action==='import'){
   shape(input,['action','classId','subjectId','operationId','validFrom','confirmed','items']);if(input.confirmed!==true||!Array.isArray(input.items)||input.items.length<1||input.items.length>100)invalid('items');
   const entries=input.items.map(x=>{shape(x,['studentId','enrollmentId','name']);return {studentId:uuid(x.studentId,'studentId'),id:uuid(x.enrollmentId,'enrollmentId'),name:safeName(x.name)}});
   if(new Set(entries.map(x=>x.studentId)).size!==entries.length||new Set(entries.map(x=>x.id)).size!==entries.length)invalid('items');
   return mutate(db,'student.import',input,()=>{const s=scoped(db,input),from=yearDate(input.validFrom,s,'validFrom');
    for(const x of entries){if(db.prepare('SELECT id FROM students WHERE id=?').get(x.studentId)||db.prepare('SELECT id FROM class_enrollment WHERE id=?').get(x.id))conflict();db.prepare('INSERT INTO students VALUES(?,?)').run(x.studentId,x.name);db.prepare('INSERT INTO class_enrollment VALUES(?,?,?,NULL,?,NULL,1)').run(x.id,x.studentId,s.classId,from);}
    const value={count:entries.length,enrollmentIds:entries.map(x=>x.id)};return {value,receipt:value};
   },receipt=>receipt);
  }
  if(input?.action==='save'){
   shape(input,['action','classId','subjectId','operationId','enrollmentId','studentId','expectedRevision','name','rollNo','validFrom','validTo']);
   const e=uuid(input.enrollmentId,'enrollmentId'),studentId=uuid(input.studentId,'studentId'),name=safeName(input.name),r=roll(input.rollNo);
   return mutate(db,'student.save',input,()=>{
    const scope=scoped(db,input),from=yearDate(input.validFrom,scope,'validFrom'),to=input.validTo===null?null:yearDate(input.validTo,scope,'validTo');if(to&&to<from)invalid('validTo');
    const exists=db.prepare('SELECT * FROM class_enrollment WHERE id=?').get(e);
    if(exists&&(exists.class_id!==scope.classId||exists.student_id!==studentId))invalid('enrollmentId');assertRevision(exists,input.expectedRevision);
    overlap(db,scope.classId,e,from,to,studentId,r);
    if(!exists){if(db.prepare('SELECT id FROM students WHERE id=?').get(studentId))invalid('studentId');db.prepare('INSERT INTO students VALUES(?,?)').run(studentId,name);}
    else{validateHistorical(db,e,from,to);const old=db.prepare('SELECT name FROM students WHERE id=?').get(studentId);if(old.name!==name){db.prepare('UPDATE students SET name=? WHERE id=?').run(name,studentId);db.prepare('UPDATE class_enrollment SET revision=revision+1 WHERE student_id=? AND id<>?').run(studentId,e);}}
    db.prepare('INSERT INTO class_enrollment(id,student_id,class_id,roll_no,valid_from,valid_to,revision) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET roll_no=excluded.roll_no,valid_from=excluded.valid_from,valid_to=excluded.valid_to,revision=excluded.revision').run(e,studentId,scope.classId,r,from,to,input.expectedRevision+1);
    return receipt(scope.classId,e);
   },replay);
  }
  if(input?.action==='transfer'){
   shape(input,['action','classId','subjectId','operationId','enrollmentId','expectedRevision','targetClassId','targetSubjectId','targetEnrollmentId','validFrom','rollNo']);
   return mutate(db,'student.transfer',input,()=>{
    const source=scoped(db,input),target=scoped(db,{classId:input.targetClassId,subjectId:input.targetSubjectId});if(source.classId===target.classId||source.schoolYear!==target.schoolYear)invalid('targetClassId');
    const item=result(source.classId,uuid(input.enrollmentId,'enrollmentId'));assertRevision(item,input.expectedRevision);
    const from=yearDate(input.validFrom,target,'validFrom'),to=previousDay(from),id=uuid(input.targetEnrollmentId,'targetEnrollmentId'),r=roll(input.rollNo);
    if(from<=item.validFrom||item.validTo||db.prepare('SELECT id FROM class_enrollment WHERE id=?').get(id))invalid('validFrom');
    validateHistorical(db,item.enrollmentId,item.validFrom,to);
    db.prepare('UPDATE class_enrollment SET valid_to=?,revision=revision+1 WHERE id=?').run(to,item.enrollmentId);overlap(db,target.classId,id,from,null,item.studentId,r);
    db.prepare('INSERT INTO class_enrollment VALUES(?,?,?,?,?,?,1)').run(id,item.studentId,target.classId,r,from,null);
    return receipt(target.classId,id);
   },replay);
  }
  invalid('action');
 },close(){db.close()}};
}
