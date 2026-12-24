import { createHash, randomUUID } from 'node:crypto';
import { openDatabase, runTransaction, storageProblem as problem } from '../../runtime/database.mjs';
import {selectedOption} from './essential-store.mjs';
import { validSegment, validGrade, validReference, canonicalReference } from './segmentos.mjs';
function normalizeText(value, field) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) throw problem('validation_error', field);
  const text = value.trim().normalize('NFC');
  if (!text || [...text].length > 120) throw problem('validation_error', field);
  return text;
}
const key = text => text.toLocaleLowerCase('pt-BR').normalize('NFC');
const classKey=(name,schoolId,shiftId)=>schoolId||shiftId?'\u001f'+JSON.stringify([key(name),schoolId,shiftId]):key(name);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validate(input, enforceCatalog=false) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw problem('validation_error');
  if (typeof input.operationId !== 'string' || !uuid.test(input.operationId)) throw problem('validation_error','operationId');
  if (!Number.isSafeInteger(input.schoolYear) || input.schoolYear < 1900 || input.schoolYear > 2200) throw problem('validation_error','schoolYear');
  if (!validSegment(input.segment)) throw problem('validation_error','segment');
  if (!validGrade(input.segment,input.grade)) throw problem('validation_error','grade');
  const subjectName=normalizeText(input.subjectName,'subjectName');
  if (!enforceCatalog&&!validReference(input.segment,subjectName)) throw problem('validation_error','subjectName');
  if(!enforceCatalog&&(input.schoolId!=null||input.shiftId!=null))throw problem('validation_error','schoolId');
  const details=enforceCatalog?Object.fromEntries(['schoolId','shiftId'].filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]])):{};
  return { operationId:input.operationId.toLowerCase(), schoolYear:input.schoolYear, segment:input.segment, grade:input.grade,
    className:normalizeText(input.className,'className'), subjectName,...details,...(enforceCatalog&&input.catalogId!==undefined?{catalogId:input.catalogId}:{}) };
}

function detailOption(db,id,group,field,previousId=null,previousName=null){
 if(id===null||id===undefined||id==='')return {id:null,name:null};
 if(typeof id!=='string'||!id.trim())throw problem('validation_error',field);
 if(id===previousId)return {id,name:previousName};
 const item=db.prepare('SELECT id,label FROM essential_options WHERE id=? AND group_id=? AND active=1').get(id,group);
 if(!item)throw problem('validation_error',field);
 return {id:item.id,name:item.label};
}
export function openCurriculumStore(dataDirectory,options={}) {
  const db=openDatabase(dataDirectory,options);
  return {
    saveClassAndSubject(input) {
      const {operationId,...data}=validate(input,options.enforceCatalog);
      const digest=createHash('sha256').update(JSON.stringify(data)).digest('hex');
      return runTransaction(db,()=>{
        const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('saveClassAndSubject',operationId);
        if(previous){if(previous.payload_hash!==digest)throw problem('operation_conflict');return JSON.parse(previous.result_json);}
        const option=options.enforceCatalog?selectedOption(db,{group:data.segment,label:data.subjectName,id:data.catalogId}):null;
        const school=options.enforceCatalog?detailOption(db,data.schoolId,'schools','schoolId'):{id:null,name:null};
        const shift=options.enforceCatalog?detailOption(db,data.shiftId,'shifts','shiftId'):{id:null,name:null};
        const identity=classKey(data.className,school.id,shift.id);
        let cls=db.prepare('SELECT id FROM classes WHERE school_year=? AND segment=? AND grade=? AND name_key=?').get(data.schoolYear,data.segment,data.grade,identity);
        if(!cls){cls={id:randomUUID()};if(options.enforceCatalog)db.prepare('INSERT INTO classes(id,school_year,segment,grade,name,name_key,school_id,shift_id,school_name,shift_name,details_revision) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(cls.id,data.schoolYear,data.segment,data.grade,data.className,identity,school.id,shift.id,school.name,shift.name,school.id||shift.id?1:0);else db.prepare('INSERT INTO classes(id,school_year,segment,grade,name,name_key) VALUES(?,?,?,?,?,?)').run(cls.id,data.schoolYear,data.segment,data.grade,data.className,identity);}

        const plainKey=key(option?.label??data.subjectName),subjectKey=option?plainKey+'#'+option.id:plainKey;
        const existing=option?db.prepare(`SELECT cs.subject_id FROM class_subjects cs JOIN subjects s ON s.id=cs.subject_id
          WHERE cs.class_id=? AND ((cs.catalog_id=? AND s.name_key IN (?,?)) OR (cs.catalog_id IS NULL AND s.name_key=?)) ORDER BY cs.catalog_id IS NULL LIMIT 1`).get(cls.id,option.id,plainKey,subjectKey,plainKey):null;
        let subject=existing?{id:existing.subject_id}:db.prepare('SELECT id FROM subjects WHERE name_key=?').get(subjectKey);
        if(!subject){subject={id:randomUUID()};db.prepare('INSERT INTO subjects(id,name,name_key) VALUES(?,?,?)').run(subject.id,option?.label??data.subjectName,subjectKey);}
        if(option)db.prepare('INSERT INTO class_subjects(class_id,subject_id,catalog_id) VALUES(?,?,?) ON CONFLICT(class_id,subject_id) DO UPDATE SET catalog_id=COALESCE(class_subjects.catalog_id,excluded.catalog_id)').run(cls.id,subject.id,option.id);
        else db.prepare('INSERT INTO class_subjects(class_id,subject_id) VALUES(?,?) ON CONFLICT(class_id,subject_id) DO NOTHING').run(cls.id,subject.id);
        const result={classId:cls.id,subjectId:subject.id};
        db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('saveClassAndSubject',operationId,digest,JSON.stringify(result));
        return result;
      });
    },
    saveClassDetails(input){
      if(!options.enforceCatalog||!input||typeof input!=='object'||Object.keys(input).some(k=>!['operationId','classId','expectedRevision','schoolId','shiftId'].includes(k))||!uuid.test(input.operationId??'')||!uuid.test(input.classId??'')||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!Object.hasOwn(input,'schoolId')||!Object.hasOwn(input,'shiftId'))throw problem('validation_error','input');
      const {operationId:op,classId,expectedRevision,schoolId,shiftId}=input,operationId=op.toLowerCase(),digest=createHash('sha256').update(JSON.stringify({classId,expectedRevision,schoolId,shiftId})).digest('hex');
      return runTransaction(db,()=>{
       const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('saveClassDetails',operationId);
       if(previous){if(previous.payload_hash!==digest)throw problem('operation_conflict');return JSON.parse(previous.result_json);}
       const row=db.prepare('SELECT * FROM classes WHERE id=?').get(classId);if(!row||row.details_revision!==expectedRevision)throw problem('operation_conflict');
       const school=detailOption(db,schoolId,'schools','schoolId',row.school_id,row.school_name),shift=detailOption(db,shiftId,'shifts','shiftId',row.shift_id,row.shift_name),identity=classKey(row.name,school.id,shift.id);
       if(db.prepare('SELECT id FROM classes WHERE school_year=? AND segment=? AND grade=? AND name_key=? AND id<>?').get(row.school_year,row.segment,row.grade,identity,classId))throw problem('operation_conflict');
       db.prepare('UPDATE classes SET school_id=?,shift_id=?,school_name=?,shift_name=?,name_key=?,details_revision=details_revision+1 WHERE id=?').run(school.id,shift.id,school.name,shift.name,identity,classId);
       const result={classId,schoolId:school.id,schoolName:school.name,shiftId:shift.id,shiftName:shift.name,detailsRevision:expectedRevision+1};
       db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('saveClassDetails',operationId,digest,JSON.stringify(result));return result;
      });
    },
    preferences(){const row=db.prepare('SELECT reduce_motion,comfort FROM ui_preferences WHERE singleton=1').get();return {reduceMotion:!!row.reduce_motion,comfort:!!row.comfort};},
    savePreferences(input){
      if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length||Object.entries(input).some(([k,v])=>!['reduceMotion','comfort'].includes(k)||typeof v!=='boolean'))throw problem('validation_error','preferences');
      return runTransaction(db,()=>{const current=db.prepare('SELECT reduce_motion,comfort FROM ui_preferences WHERE singleton=1').get();const result={reduceMotion:input.reduceMotion??!!current.reduce_motion,comfort:input.comfort??!!current.comfort};db.prepare('UPDATE ui_preferences SET reduce_motion=?,comfort=? WHERE singleton=1').run(Number(result.reduceMotion),Number(result.comfort));return result;});
    },
    listClassesAndSubjects() {
      try{return db.prepare(`SELECT c.id AS classId,s.id AS subjectId,c.school_year AS schoolYear,c.segment,c.grade,c.name AS className,s.name AS subjectName ${options.enforceCatalog?',c.school_id AS schoolId,c.school_name AS schoolName,c.shift_id AS shiftId,c.shift_name AS shiftName,c.details_revision AS detailsRevision,cs.catalog_id AS catalogId,o.area AS catalogArea,o.kind AS catalogKind,o.active AS catalogActive,o.label AS catalogLabel':''}
        FROM class_subjects cs JOIN classes c ON cs.class_id=c.id JOIN subjects s ON cs.subject_id=s.id ${options.enforceCatalog?'LEFT JOIN essential_options o ON o.id=cs.catalog_id':''} ORDER BY c.school_year DESC,c.name_key,s.name_key,c.id,s.id`).all().map(row=>({...row,subjectName:options.enforceCatalog?row.subjectName:canonicalReference(row.segment,row.subjectName)}));}catch{throw problem('storage_error');}
    },
    close(){db.close();}
  };
}
