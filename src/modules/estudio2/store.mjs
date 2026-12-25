import {openDatabase,studioMigrations} from '../../runtime/database.mjs';
import {assertRevision,conflict,integer,invalid,mutate,readTx,shape,uuid} from '../acompanhamento/common.mjs';
import {limits,validateDraft,verifyAssetReferences} from './validate.mjs';
export function openStudioStore(dir){
 const db=openDatabase(dir,{migrations:studioMigrations});
 const row=id=>db.prepare('SELECT id,revision,checked_revision,payload_json FROM studio_projects WHERE id=?').get(uuid(id,'projectId'));
 const map=r=>({id:r.id,revision:r.revision,reviewed:r.checked_revision===r.revision,draft:JSON.parse(r.payload_json)});
 const get=id=>{const r=row(id);if(!r)invalid('projectId');return map(r);};
 function historical(id,rev){
  uuid(id,'projectId');integer(rev,'revision',1,Number.MAX_SAFE_INTEGER);
  const r=db.prepare('SELECT project_id,revision,reviewed,payload_json FROM studio_revisions WHERE project_id=? AND revision=?').get(id,rev);if(!r)invalid('revision');
  return {id:r.project_id,revision:r.revision,reviewed:!!r.reviewed,draft:JSON.parse(r.payload_json)};
 }
 function result(id){const value=get(id);return {value,receipt:{id,revision:value.revision,reviewed:value.reviewed}};}
 function replay(r){const current=get(r.id);if(current.revision!==r.revision||current.reviewed!==r.reviewed)conflict();return current;}
 function save(id,rev,draft){
  verifyAssetReferences(db,draft);
  if(rev===1&&db.prepare('SELECT count(*) n FROM studio_projects').get().n>=limits.projects)invalid('quota');
  const payload=JSON.stringify(draft);
  db.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,?,NULL,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,checked_revision=NULL,payload_json=excluded.payload_json').run(id,rev,payload);
  db.prepare('INSERT INTO studio_revisions(project_id,revision,reviewed,payload_json) VALUES(?,?,0,?)').run(id,rev,payload);
  return result(id);
 }
 return {handle(input){
  switch(input?.action){
   case 'list':shape(input,['action']);return readTx(db,()=>db.prepare('SELECT id,revision,checked_revision,payload_json FROM studio_projects ORDER BY rowid DESC').all().map(map));
   case 'get':shape(input,['action','projectId']);return readTx(db,()=>get(input.projectId));
   case 'getRevision':shape(input,['action','projectId','revision']);return readTx(db,()=>historical(input.projectId,input.revision));
   case 'save':{
    shape(input,['action','operationId','projectId','expectedRevision','draft']);
    const draft=validateDraft(input.draft),id=uuid(input.projectId,'projectId');
    return mutate(db,'studio2.save',input,()=>{assertRevision(row(id),input.expectedRevision);return save(id,input.expectedRevision+1,draft);},replay);
   }
   case 'approve':{
    shape(input,['action','operationId','projectId','expectedRevision']);const id=uuid(input.projectId,'projectId');
    return mutate(db,'studio2.approve',input,()=>{const old=get(id);assertRevision(old,input.expectedRevision);verifyAssetReferences(db,old.draft);db.prepare('UPDATE studio_projects SET checked_revision=revision WHERE id=?').run(id);db.prepare('UPDATE studio_revisions SET reviewed=1 WHERE project_id=? AND revision=?').run(id,old.revision);return result(id);},replay);
   }
   case 'duplicate':{
    shape(input,['action','operationId','projectId','sourceId','sourceRevision']);const id=uuid(input.projectId,'projectId');
    return mutate(db,'studio2.duplicate',input,()=>{if(row(id))conflict();const source=historical(uuid(input.sourceId,'sourceId'),input.sourceRevision);const title=[...source.draft.title].slice(0,112).join('')+' — cópia';return save(id,1,{...source.draft,title});},replay);
   }
   default:invalid('action');
  }
 },close(){db.close();}};
}
