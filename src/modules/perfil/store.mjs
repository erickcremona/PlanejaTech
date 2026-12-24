import {createHash} from 'node:crypto';
import {appMigrations,openDatabase,runTransaction,storageProblem as problem} from '../../runtime/database.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const roles=['Professor','Professora','Docente'];
const invalid=field=>{throw problem('validation_error',field)};
function text(value,field,{required=false,max=120}={}){
 if(typeof value!=='string'||/[\u0000-\u001f\u007f-\u009f]/u.test(value)||!value.isWellFormed())invalid(field);
 const normalized=value.trim().normalize('NFC');
 if(required&&!normalized||[...normalized].length>max)invalid(field);
 return normalized;
}
function fields(input){
 const fullName=text(input.fullName,'fullName',{required:true});
 const displayName=text(input.displayName,'displayName')||fullName.split(/\s+/u)[0];
 if(!roles.includes(input.role))invalid('role');
 const registration=text(input.registration,'registration',{max:60});
 if(typeof input.includeRegistration!=='boolean'||input.includeRegistration&&!registration)invalid('includeRegistration');
 return {fullName,displayName,role:input.role,registration,includeRegistration:input.includeRegistration};
}
function normalize(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['operationId','expectedRevision','fullName','displayName','role','registration','includeRegistration'].includes(key)))invalid('input');
 if(typeof input.operationId!=='string'||!uuid.test(input.operationId))invalid('operationId');
 if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=Number.MAX_SAFE_INTEGER)invalid('expectedRevision');
 return {operationId:input.operationId.toLowerCase(),expectedRevision:input.expectedRevision,...fields(input)};
}
export function openProfileStore(dataDirectory){
 const db=openDatabase(dataDirectory,{migrations:appMigrations});
 const row=()=>db.prepare('SELECT * FROM teacher_profile WHERE singleton=1').get();
 function inspect(){
  const value=row();
  if(!value)return {status:'missing',profile:null};
  if(!Number.isSafeInteger(value.revision)||value.revision<1||![0,1].includes(value.include_registration))throw problem();
  try{
   const input={fullName:value.full_name,displayName:value.display_name,role:value.role,registration:value.registration,includeRegistration:!!value.include_registration};
   const normalized=fields(input);
   if(JSON.stringify(normalized)!==JSON.stringify(input))invalid('profile');
   return {status:'ready',profile:{...normalized,revision:value.revision}};
  }catch(error){if(error.code!=='validation_error')throw error;return {status:'invalid',profile:null,revision:value.revision};}
 }
 return {
  inspect,
  save(input){
   const {operationId,expectedRevision,...payload}=normalize(input);
   const hash=createHash('sha256').update(JSON.stringify({expectedRevision,...payload})).digest('hex');
   return runTransaction(db,()=>{
    const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('saveTeacherProfile',operationId);
    if(previous){const current=inspect(),receipt=JSON.parse(previous.result_json);if(previous.payload_hash!==hash||current.status!=='ready'||current.profile.revision!==receipt.revision)throw problem('operation_conflict');return current.profile;}
    const current=row();if((current?.revision??0)!==expectedRevision)throw problem('operation_conflict');
    const revision=expectedRevision+1;
    db.prepare('INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,full_name=excluded.full_name,display_name=excluded.display_name,role=excluded.role,registration=excluded.registration,include_registration=excluded.include_registration')
      .run(revision,payload.fullName,payload.displayName,payload.role,payload.registration,Number(payload.includeRegistration));
    const result={...payload,revision};
    db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('saveTeacherProfile',operationId,hash,JSON.stringify({revision}));
    return result;
   });
  },
  close(){db.close();}
 };
}
