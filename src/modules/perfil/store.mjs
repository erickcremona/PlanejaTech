import {openReleaseTermsStore} from '../privacidade/release-terms-store.mjs';
import {terms,notice} from '../privacidade/terms.mjs';
import {createHash} from 'node:crypto';
import {studioMigrations,openDatabase,runTransaction,storageProblem as problem} from '../../runtime/database.mjs';
import {currentAcceptance,saveAcceptance,privacyState} from '../privacidade/store.mjs';
import {normalizeAcceptance} from '../privacidade/validate.mjs';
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
function normalize(input,acceptanceNormalizer=normalizeAcceptance){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['operationId','expectedRevision','fullName','displayName','role','registration','includeRegistration','acceptance'].includes(key)))invalid('input');
 if(typeof input.operationId!=='string'||!uuid.test(input.operationId))invalid('operationId');
 if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=Number.MAX_SAFE_INTEGER)invalid('expectedRevision');
 return {operationId:input.operationId.toLowerCase(),expectedRevision:input.expectedRevision,...fields(input),acceptance:input.acceptance===undefined?null:acceptanceNormalizer(input.acceptance)};
}
export function openProfileStore(dataDirectory,{versionedTermsFixture=null,applicationRelease=null}={}){
 const db=openDatabase(dataDirectory,{migrations:studioMigrations});
 let releaseStore;
 try{
  if(applicationRelease!==null&&versionedTermsFixture!==null)throw problem();
  const release=applicationRelease??versionedTermsFixture;
  releaseStore=release===null?null:openReleaseTermsStore(db,{release,documents:{terms,notice},expectedKind:applicationRelease===null?'fixture':'packaged'});
  if(!releaseStore&&db.prepare('SELECT 1 FROM release_terms_acceptances LIMIT 1').get())throw problem();
 }catch(error){db.close();throw error;}
 function receipt(){return releaseStore?releaseStore.current():currentAcceptance(db);}
 function normalizeCurrentAcceptance(value){
  if(!releaseStore)return normalizeAcceptance(value);
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||!Object.hasOwn(value,'scopeSha256')||value.scopeSha256!==releaseStore.scope.sha256)invalid('acceptance');
  const {scopeSha256,...document}=value;
  return {...normalizeAcceptance(document),scopeSha256};
 }
 function saveCurrentAcceptance(value){
  if(!releaseStore){saveAcceptance(db,value);return;}
  releaseStore.accept({accepted:value.accepted,scopeSha256:value.scopeSha256});
 }
 function privacyFor(status,revision=null){
  if(!releaseStore)return privacyState(db,status,revision);
  const current=receipt(),bound=releaseStore.scope.binding.release;
  return {status:current?'accepted':'acceptance_required',existingProfile:status!=='missing',
   ...(current?{acceptedAt:current.acceptedAt}:{}),...(status==='invalid'?{invalidProfileRevision:revision}:{}),
   terms,notice,release:{versionCode:bound.versionCode,versionName:bound.versionName,scopeSha256:releaseStore.scope.sha256}};
 }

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
  readOwnRights(){return runTransaction(db,()=>{
   const current=inspect();if(current.status!=='ready')invalid('profile');
   const rows=db.prepare('SELECT document_version AS version,document_sha256 AS sha256,accepted_at AS acceptedAt FROM terms_acceptances WHERE profile_singleton=1 ORDER BY accepted_at,document_version,document_sha256 LIMIT 1001').all();
   if(rows.length>1000||rows.some(r=>typeof r.version!=='string'||!(/^[a-f0-9]{64}$/).test(r.sha256)||!Number.isFinite(Date.parse(r.acceptedAt))||new Date(r.acceptedAt).toISOString()!==r.acceptedAt))throw problem();
   return {profile:current.profile,acceptances:rows,...(releaseStore?{releaseAcceptances:releaseStore.history()}:{}),identityVerified:false};
  });},
  correctOwnRights(input){
   const {operationId,expectedRevision,acceptance,...payload}=normalize(input);if(acceptance)invalid('acceptance');
   const hash=createHash('sha256').update(JSON.stringify({expectedRevision,...payload})).digest('hex');
   return runTransaction(db,()=>{
    const current=row();if(!current)invalid('profile');
    const prior=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('privacyCorrectProfile',operationId);
    if(prior){const r=JSON.parse(prior.result_json);if(prior.payload_hash!==hash||r.revision!==current.revision)throw problem('operation_conflict');return {profile:inspect().profile,identityVerified:false};}
    if(current.revision!==expectedRevision)throw problem('operation_conflict');
    const revision=current.revision+1;
    db.prepare('UPDATE teacher_profile SET revision=?,full_name=?,display_name=?,role=?,registration=?,include_registration=? WHERE singleton=1').run(revision,payload.fullName,payload.displayName,payload.role,payload.registration,Number(payload.includeRegistration));
    db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('privacyCorrectProfile',operationId,hash,JSON.stringify({revision}));
    return {profile:{...payload,revision},identityVerified:false};
   });
  },
  privacy(){const value=inspect();return privacyFor(value.status,value.revision);},
  accepted(){return receipt()!==null;},
  acceptExisting(value){
   const acceptedValue=normalizeCurrentAcceptance(value);
   return runTransaction(db,()=>{
    if(inspect().status!=='ready')throw problem('validation_error','profile');
    saveCurrentAcceptance(acceptedValue);
    return privacyFor('ready');
   });
  },
  save(input){
   const {operationId,expectedRevision,acceptance,...payload}=normalize(input,normalizeCurrentAcceptance);
   // Preserve historical ordinary edit hashes, including their replay behavior.
   const hash=createHash('sha256').update(JSON.stringify({expectedRevision,...payload,...(acceptance?{acceptance}:{})})).digest('hex');
   return runTransaction(db,()=>{
    const currentStatus=inspect().status;
    const accepted=receipt()!==null;
    if(!accepted){if(currentStatus==='ready'||!acceptance)invalid('acceptance');}
    const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('saveTeacherProfile',operationId);
    if(previous){const current=inspect(),receipt=JSON.parse(previous.result_json);if(previous.payload_hash!==hash||current.status!=='ready'||current.profile.revision!==receipt.revision)throw problem('operation_conflict');return current.profile;}
    const current=row();if((current?.revision??0)!==expectedRevision)throw problem('operation_conflict');
    const revision=expectedRevision+1;
    db.prepare('INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,full_name=excluded.full_name,display_name=excluded.display_name,role=excluded.role,registration=excluded.registration,include_registration=excluded.include_registration')
      .run(revision,payload.fullName,payload.displayName,payload.role,payload.registration,Number(payload.includeRegistration));
    if(!accepted)saveCurrentAcceptance(acceptance);
    const result={...payload,revision};
    db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('saveTeacherProfile',operationId,hash,JSON.stringify({revision}));
    return result;
   });
  },
  close(){db.close();}
 };
}
