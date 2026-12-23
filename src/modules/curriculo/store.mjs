import { createHash, randomUUID } from 'node:crypto';
import { openDatabase, runTransaction, storageProblem as problem } from '../../runtime/database.mjs';
import { validSegment, validGrade, validReference, canonicalReference } from './segmentos.mjs';
function normalizeText(value, field) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) throw problem('validation_error', field);
  const text = value.trim().normalize('NFC');
  if (!text || [...text].length > 120) throw problem('validation_error', field);
  return text;
}
const key = text => text.toLocaleLowerCase('pt-BR').normalize('NFC');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw problem('validation_error');
  if (typeof input.operationId !== 'string' || !uuid.test(input.operationId)) throw problem('validation_error','operationId');
  if (!Number.isSafeInteger(input.schoolYear) || input.schoolYear < 1900 || input.schoolYear > 2200) throw problem('validation_error','schoolYear');
  if (!validSegment(input.segment)) throw problem('validation_error','segment');
  if (!validGrade(input.segment,input.grade)) throw problem('validation_error','grade');
  const subjectName=normalizeText(input.subjectName,'subjectName');
  if (!validReference(input.segment,subjectName)) throw problem('validation_error','subjectName');
  return { operationId:input.operationId.toLowerCase(), schoolYear:input.schoolYear, segment:input.segment, grade:input.grade,
    className:normalizeText(input.className,'className'), subjectName };
}

export function openCurriculumStore(dataDirectory,options={}) {
  const db=openDatabase(dataDirectory,options);
  return {
    saveClassAndSubject(input) {
      const {operationId,...data}=validate(input);
      const digest=createHash('sha256').update(JSON.stringify(data)).digest('hex');
      return runTransaction(db,()=>{
        const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('saveClassAndSubject',operationId);
        if(previous){if(previous.payload_hash!==digest)throw problem('operation_conflict');return JSON.parse(previous.result_json);}
        let cls=db.prepare('SELECT id FROM classes WHERE school_year=? AND segment=? AND grade=? AND name_key=?').get(data.schoolYear,data.segment,data.grade,key(data.className));
        if(!cls){cls={id:randomUUID()};db.prepare('INSERT INTO classes(id,school_year,segment,grade,name,name_key) VALUES(?,?,?,?,?,?)').run(cls.id,data.schoolYear,data.segment,data.grade,data.className,key(data.className));}
        let subject=db.prepare('SELECT id FROM subjects WHERE name_key=?').get(key(data.subjectName));
        if(!subject){subject={id:randomUUID()};db.prepare('INSERT INTO subjects(id,name,name_key) VALUES(?,?,?)').run(subject.id,data.subjectName,key(data.subjectName));}
        db.prepare('INSERT INTO class_subjects(class_id,subject_id) VALUES(?,?) ON CONFLICT(class_id,subject_id) DO NOTHING').run(cls.id,subject.id);
        const result={classId:cls.id,subjectId:subject.id};
        db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('saveClassAndSubject',operationId,digest,JSON.stringify(result));
        return result;
      });
    },
    listClassesAndSubjects() {
      try{return db.prepare(`SELECT c.id AS classId,s.id AS subjectId,c.school_year AS schoolYear,c.segment,c.grade,c.name AS className,s.name AS subjectName
        FROM class_subjects cs JOIN classes c ON cs.class_id=c.id JOIN subjects s ON cs.subject_id=s.id ORDER BY c.school_year DESC,c.name_key,s.name_key,c.id,s.id`).all().map(row=>({...row,subjectName:canonicalReference(row.segment,row.subjectName)}));}catch{throw problem('storage_error');}
    },
    close(){db.close();}
  };
}
