import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,text,scoped,readTx,mutate,assertRevision} from './common.mjs';
const selectMaterial='SELECT id,class_id AS classId,subject_id AS subjectId,title,kind,content,active,source_id AS sourceId,revision FROM teaching_materials';
const kinds=['Atividade','Modelo de plano','Material de apoio'];
export function openMaterialsStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 const mapped=r=>({...r,active:!!r.active});
 function get(s,id){const row=db.prepare(selectMaterial+' WHERE id=? AND class_id=? AND subject_id=?').get(id,s.classId,s.subjectId);if(!row)invalid('materialId');return mapped(row)}
 function record(s,id){const value=get(s,id);return {value,receipt:{classId:s.classId,subjectId:s.subjectId,id,revision:value.revision}}}
 function replay(r){const v=get(r,r.id);if(v.revision!==r.revision)conflict();return v}
 return {handle(input){
  if(input?.action==='list'){shape(input,['action','classId','subjectId']);return readTx(db,()=>{const s=scoped(db,input);return db.prepare(selectMaterial+' WHERE class_id=? AND subject_id=? ORDER BY active DESC,title,id').all(s.classId,s.subjectId).map(mapped)})}
  if(input?.action==='copy'){
   shape(input,['action','classId','subjectId','sourceClassId','sourceSubjectId','sourceId','sourceRevision','materialId','operationId','title']);
   const title=text(input.title,'title',{required:true,max:160});
   return mutate(db,'material.copy',input,()=>{const destination=scoped(db,input),source=scoped(db,{classId:input.sourceClassId,subjectId:input.sourceSubjectId}),id=uuid(input.materialId,'materialId'),old=get(source,uuid(input.sourceId,'sourceId'));assertRevision(old,input.sourceRevision);if(!old.active)invalid('sourceId');if(db.prepare('SELECT id FROM teaching_materials WHERE id=?').get(id))conflict();
    db.prepare('INSERT INTO teaching_materials VALUES(?,?,?,?,?,?,1,?,1)').run(id,destination.classId,destination.subjectId,title,old.kind,old.content,old.id);return record(destination,id);
   },replay)
  }
  if(input?.action!=='save')invalid('action');shape(input,['action','classId','subjectId','operationId','materialId','expectedRevision','title','kind','content','active']);
  const title=text(input.title,'title',{required:true,max:160}),content=text(input.content,'content',{required:true,max:10000});if(!kinds.includes(input.kind)||typeof input.active!=='boolean')invalid('kind');
  return mutate(db,'material.save',input,()=>{const s=scoped(db,input),id=uuid(input.materialId,'materialId'),old=db.prepare('SELECT id FROM teaching_materials WHERE id=?').get(id)?get(s,id):null;assertRevision(old,input.expectedRevision);
   db.prepare('INSERT INTO teaching_materials VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,content=excluded.content,active=excluded.active,revision=excluded.revision').run(id,s.classId,s.subjectId,title,input.kind,content,Number(input.active),old?.sourceId??null,input.expectedRevision+1);return record(s,id)
  },replay)
 },close(){db.close()}};
}
