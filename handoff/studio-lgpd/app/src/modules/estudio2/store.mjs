import {openDatabase,studioMigrations,registerStudioCharacter} from '../../runtime/database.mjs';
import {assertRevision,conflict,integer,invalid,readTx,shape,uuid} from '../acompanhamento/common.mjs';
import {limits,validateDraft,verifyAssetReferences} from './validate.mjs';
import {studioMutation} from './operations.mjs';
export function openStudioStore(dir,{libraryHistoryLimitBytes=limits.libraryHistoryBytes,operationLimitCount,operationLimitBytes}={}){
 if(!Number.isSafeInteger(libraryHistoryLimitBytes)||libraryHistoryLimitBytes<1||libraryHistoryLimitBytes>limits.libraryHistoryBytes)invalid('historyQuota');
 const db=openDatabase(dir,{migrations:studioMigrations});
 let mutateStudio;try{mutateStudio=studioMutation(db,{operationLimitCount,operationLimitBytes});}catch(e){db.close();throw e;}
 const row=id=>db.prepare('SELECT id,revision,checked_revision,payload_json FROM studio_projects WHERE id=?').get(uuid(id,'projectId'));
 const map=r=>({id:r.id,revision:r.revision,reviewed:r.checked_revision===r.revision,draft:JSON.parse(r.payload_json)});
 const get=id=>{const r=row(id);if(!r)invalid('projectId');return map(r);};
 function historical(id,rev){
  id=uuid(id,'projectId');integer(rev,'revision',1,Number.MAX_SAFE_INTEGER);
  const r=db.prepare('SELECT project_id,revision,reviewed,payload_json FROM studio_revisions WHERE project_id=? AND revision=?').get(id,rev);if(!r)invalid('revision');
  return {id:r.project_id,revision:r.revision,reviewed:!!r.reviewed,draft:JSON.parse(r.payload_json)};
 }
 function result(id){const value=get(id);return {value,receipt:{id,revision:value.revision,reviewed:value.reviewed}};}
 function replay(r){const current=get(r.id);if(current.revision!==r.revision||current.reviewed!==r.reviewed)conflict();return current;}
 function save(id,rev,draft){saveStudioDraft(db,id,rev,draft,libraryHistoryLimitBytes);return result(id);}
 return {handle(input){
  switch(input?.action){
   case 'list':{
    shape(input,['action','limit','before']);const limit=integer(input.limit??50,'limit',1,50),before=integer(input.before??Number.MAX_SAFE_INTEGER,'before',1,Number.MAX_SAFE_INTEGER);
    return readTx(db,()=>db.prepare("SELECT id,revision,checked_revision,rowid AS cursor,json_extract(payload_json,'$.title') AS title,json_extract(payload_json,'$.age') AS age,json_extract(payload_json,'$.kind') AS kind FROM studio_projects WHERE rowid<? ORDER BY rowid DESC LIMIT ?").all(before,limit).map(r=>({id:r.id,revision:r.revision,reviewed:r.checked_revision===r.revision,title:r.title,age:r.age,kind:r.kind,cursor:r.cursor})));
   }
   case 'get':shape(input,['action','projectId']);return readTx(db,()=>get(input.projectId));
   case 'getRevision':shape(input,['action','projectId','revision']);return readTx(db,()=>historical(input.projectId,input.revision));
   case 'save':{
    shape(input,['action','operationId','projectId','expectedRevision','draft']);
    const draft=validateDraft(input.draft),id=uuid(input.projectId,'projectId');integer(input.expectedRevision,'expectedRevision',0,Number.MAX_SAFE_INTEGER-1);
    return mutateStudio('studio2.save',input,()=>{assertRevision(row(id),input.expectedRevision);return save(id,input.expectedRevision+1,draft);},replay);
   }
   case 'approve':{
    shape(input,['action','operationId','projectId','expectedRevision']);const id=uuid(input.projectId,'projectId');integer(input.expectedRevision,'expectedRevision',0,Number.MAX_SAFE_INTEGER-1);
    return mutateStudio('studio2.approve',input,()=>{const old=get(id);assertRevision(old,input.expectedRevision);verifyAssetReferences(db,old.draft,id);db.prepare('UPDATE studio_projects SET checked_revision=revision WHERE id=?').run(id);db.prepare('UPDATE studio_revisions SET reviewed=1 WHERE project_id=? AND revision=?').run(id,old.revision);return result(id);},replay);
   }
   case 'duplicate':{
    shape(input,['action','operationId','projectId','sourceId','sourceRevision']);const id=uuid(input.projectId,'projectId'),sourceId=uuid(input.sourceId,'sourceId');integer(input.sourceRevision,'revision',1,Number.MAX_SAFE_INTEGER);
    return mutateStudio('studio2.duplicate',input,()=>{if(row(id))conflict();const source=historical(sourceId,input.sourceRevision);const title=[...source.draft.title].slice(0,112).join('')+' — cópia';// Historical media is immutable and may contain both audio modes from
     // earlier supported drafts. Preserve the stored revision when copying;
     // ordinary save remains strict and playback/export must resolve it.
     return save(id,1,validateDraft({...source.draft,title},{preserveHistoricalSlideAudio:true}));},replay);
   }
   default:invalid('action');
  }
 },close(){db.close();}};
}

export function saveStudioDraft(db,id,rev,draft,libraryHistoryLimitBytes=limits.libraryHistoryBytes){
  verifyAssetReferences(db,draft,id);
  for(const c of draft.characters)registerStudioCharacter(db,c);
  if(rev===1&&db.prepare('SELECT count(*) n FROM studio_projects').get().n>=limits.projects)invalid('quota');
  const payload=JSON.stringify(draft);
  const history=db.prepare('SELECT count(*) n,coalesce(sum(length(CAST(payload_json AS BLOB))),0) bytes FROM studio_revisions WHERE project_id=?').get(id);
  if(history.n>=limits.historyRevisions||history.bytes+Buffer.byteLength(payload)>limits.historyBytes)invalid('historyQuota');
  const total=db.prepare('SELECT coalesce(sum(length(CAST(payload_json AS BLOB))),0) bytes FROM studio_revisions').get().bytes;if(total+Buffer.byteLength(payload)>libraryHistoryLimitBytes)invalid('historyQuota');
  db.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,?,NULL,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,checked_revision=NULL,payload_json=excluded.payload_json').run(id,rev,payload);
  db.prepare('INSERT INTO studio_revisions(project_id,revision,reviewed,payload_json) VALUES(?,?,0,?)').run(id,rev,payload);
  return {id,revision:rev,reviewed:false,draft};
 }
