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
 // Isolated R18 host lab: three distinct authoritative flows and closed receipts.
 const nativeHash=value=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
 const shape=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 const utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
 const currentDocument=()=>db.prepare('SELECT * FROM terms_acceptances WHERE profile_singleton=1 AND document_version=? AND document_sha256=?').get(terms.version,terms.sha256)??null;
 function nativeSnapshot(input){
  if(!releaseStore||!nativeCapacity()||!input||typeof input!=='object'||Array.isArray(input))invalid('native_profile');
  const state=inspect(),priorRelease=receipt(),doc=currentDocument();
  let mode,value;
  if(state.status==='ready'){
   mode='existing';
   if(priorRelease||!shape(input,['operationId','expectedRevision','acceptance'])||input.expectedRevision!==state.profile.revision)invalid('native_profile');
   const {revision,...profileFields}=state.profile;
   value=normalize({...input,...profileFields},normalizeCurrentAcceptance);
  }else{
   mode=state.status==='missing'?'new':'repair';
   if(mode==='new'&&(priorRelease||doc||db.prepare('SELECT 1 FROM terms_acceptances LIMIT 1').get()||db.prepare('SELECT 1 FROM release_terms_acceptances LIMIT 1').get()))invalid('native_profile');
   if(mode==='repair'&&priorRelease)invalid('native_profile'); // no separately approved reuse operation in this lab
   value=normalize(input,normalizeCurrentAcceptance);
   if(value.expectedRevision!==(mode==='new'?0:state.revision))invalid('native_profile');
  }
  if(!value.acceptance||doc&&!utc(doc.accepted_at))invalid('acceptance');
  return Object.freeze({mode,identity:'teacher_profile:1',...value,acceptance:Object.freeze(value.acceptance)});
 }
 // Validate the unmodified legal receipt marker and both actual receipt rows.
 // Old profile fields are not persisted; continuation records bind their verified
 // prior marker and revision before authorizing an ordinary later edit.
 function nativeMarkerRecord(op){
   const record=db.prepare("SELECT payload_hash,result_json FROM operations WHERE action='nativeLegalAcceptance' AND operation_id=?").get(op);
   if(!record)return null;
   const marker=JSON.parse(record.result_json),actualRelease=receipt(),actualDoc=currentDocument();
   if(!shape(marker,['schema','mode','identity','operationId','expectedRevision','committedRevision','payloadSha256','document','release'])||marker.schema!==2||!['new','existing','repair'].includes(marker.mode)||marker.identity!=='teacher_profile:1'||marker.operationId!==op||record.payload_hash!==nativeHash(marker)||!(/^[a-f0-9]{64}$/).test(marker.payloadSha256)||!Number.isSafeInteger(marker.expectedRevision)||!Number.isSafeInteger(marker.committedRevision)||marker.expectedRevision<0||marker.committedRevision<1||marker.committedRevision!==marker.expectedRevision+(marker.mode==='existing'?0:1)||((marker.mode==='new')!==(marker.expectedRevision===0))||!actualRelease||!actualDoc)return null;
   const d=marker.document,r=marker.release,binding=actualRelease.binding;
   if(!shape(d,['singleton','version','sha256','acceptedAt','origin'])||d.singleton!==1||d.version!==actualDoc.document_version||d.sha256!==actualDoc.document_sha256||d.acceptedAt!==actualDoc.accepted_at||!utc(d.acceptedAt)||!['existing','created'].includes(d.origin))return null;
   if(!shape(r,['sequence','scopeSha256','kind','versionCode','versionName','source','termsVersion','termsSha256','noticeVersion','noticeSha256','acceptedAt','origin'])||r.sequence!==actualRelease.sequence||r.scopeSha256!==actualRelease.scopeSha256||r.kind!==binding.release.kind||r.versionCode!==binding.release.versionCode||r.versionName!==binding.release.versionName||r.source!==binding.release.source||r.termsVersion!==binding.terms.version||r.termsSha256!==binding.terms.sha256||r.noticeVersion!==binding.notice.version||r.noticeSha256!==binding.notice.sha256||r.acceptedAt!==actualRelease.acceptedAt||!utc(r.acceptedAt)||r.origin!=='created'||d.version!==r.termsVersion||d.sha256!==r.termsSha256)return null;
   if(marker.mode==='new'&&(d.origin!=='created'||r.origin!=='created')||marker.mode==='existing'&&r.origin!=='created'||d.origin==='created'&&(r.origin!=='created'||d.acceptedAt!==r.acceptedAt)||r.origin==='existing'&&(marker.mode!=='repair'||d.origin!=='existing'))return null;
   return {action:'nativeLegalAcceptance',operationId:op,marker,sha256:record.payload_hash,committedRevision:marker.committedRevision,scopeSha256:r.scopeSha256};
 }
 function nativeReadbackTx(op,expectedMarker=null){
   const found=nativeMarkerRecord(op),current=inspect();
   if(!found||expectedMarker&&JSON.stringify(found.marker)!==JSON.stringify(expectedMarker)||current.status!=='ready'||current.profile.revision!==found.committedRevision)return {state:'unknown'};
   const {revision,...fields}=current.profile,{marker}=found,acceptance={accepted:true,version:terms.version,sha256:terms.sha256,scopeSha256:found.scopeSha256};
   const expected={mode:marker.mode,identity:marker.identity,operationId:op,expectedRevision:marker.expectedRevision,...fields,acceptance};
   if(marker.payloadSha256!==nativeHash(expected))return {state:'unknown'};
   return {state:'committed',acceptedAt:marker.release.acceptedAt};
 }
 function nativeReadback(op,expected=null){
  try{return runTransaction(db,()=>{
   if(expected){const found=nativeMarkerRecord(op);if(!found||expected.operationId!==op||found.scopeSha256!==expected.scopeSha256||found.marker.payloadSha256!==expected.payloadSha256)return {state:'unknown'};}
   return nativeReadbackTx(op);
  })}catch{return {state:'unknown'}}
 }
 function continuationRecord(op){
  const record=db.prepare("SELECT payload_hash,result_json FROM operations WHERE action='nativeLegalContinuation' AND operation_id=?").get(op);
  if(!record)return null;
  const marker=JSON.parse(record.result_json);
  if(!shape(marker,['schema','operationId','editAction','expectedRevision','committedRevision','scopeSha256','anchorAction','anchorOperationId','anchorSha256','profileSha256','editPayloadSha256'])||marker.schema!==1||marker.operationId!==op||!['saveTeacherProfile','privacyCorrectProfile'].includes(marker.editAction)||!['nativeLegalAcceptance','nativeLegalContinuation'].includes(marker.anchorAction)||!uuid.test(marker.anchorOperationId)||!Number.isSafeInteger(marker.expectedRevision)||marker.expectedRevision<1||marker.committedRevision!==marker.expectedRevision+1||!['scopeSha256','anchorSha256','profileSha256','editPayloadSha256'].every(k=>(/^[a-f0-9]{64}$/).test(marker[k]))||record.payload_hash!==nativeHash(marker))return null;
  const edit=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get(marker.editAction,op);
  if(!edit||edit.payload_hash!==marker.editPayloadSha256||edit.result_json!==JSON.stringify({revision:marker.committedRevision}))return null;
  return {action:'nativeLegalContinuation',operationId:op,marker,sha256:record.payload_hash,committedRevision:marker.committedRevision,scopeSha256:marker.scopeSha256};
 }
 function validChain(last){
  const seen=new Set();let current=last;
  while(current.action==='nativeLegalContinuation'){
   if(seen.size>=1000||seen.has(current.operationId))return false;
   seen.add(current.operationId);
   const m=current.marker,prior=m.anchorAction==='nativeLegalAcceptance'?nativeMarkerRecord(m.anchorOperationId):continuationRecord(m.anchorOperationId);
   if(!prior||prior.sha256!==m.anchorSha256||prior.committedRevision!==m.expectedRevision||prior.scopeSha256!==m.scopeSha256)return false;
   current=prior;
  }
  return current.action==='nativeLegalAcceptance';
 }
 function nativeCurrentTx(){
  if(!releaseStore||!receipt())return null;
  const current=inspect();if(current.status!=='ready')return null;
  const rows=db.prepare("SELECT action,operation_id FROM operations WHERE action IN ('nativeLegalAcceptance','nativeLegalContinuation') ORDER BY action,operation_id LIMIT 1001").all();
  if(rows.length>1000)return null;
  const candidates=[];
  for(const r of rows){
   if(r.action==='nativeLegalAcceptance'){
    const found=nativeMarkerRecord(r.operation_id);
    if(found&&nativeReadbackTx(r.operation_id).state==='committed')candidates.push(found);
   }else{
    const found=continuationRecord(r.operation_id);
    if(!found||found.committedRevision!==current.profile.revision||found.scopeSha256!==releaseStore.scope.sha256||found.marker.profileSha256!==nativeHash(current.profile))continue;
    const {revision,...fields}=current.profile;
    if(found.marker.editPayloadSha256===nativeHash({expectedRevision:found.marker.expectedRevision,...fields})&&validChain(found))candidates.push(found);
   }
  }
  return candidates.length===1?candidates[0]:null;
 }
 function saveContinuation(anchor,editAction,op,revision,hash){
  const current=inspect();
  if(!anchor||current.status!=='ready'||revision!==anchor.committedRevision+1||current.profile.revision!==revision)throw problem();
  const marker={schema:1,operationId:op,editAction,expectedRevision:anchor.committedRevision,committedRevision:revision,scopeSha256:anchor.scopeSha256,anchorAction:anchor.action,anchorOperationId:anchor.operationId,anchorSha256:anchor.sha256,profileSha256:nativeHash(current.profile),editPayloadSha256:hash};
  db.prepare("INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES('nativeLegalContinuation',?,?,?)").run(op,nativeHash(marker),JSON.stringify(marker));
  const after=nativeCurrentTx();
  if(!after||after.action!=='nativeLegalContinuation'||after.operationId!==op||after.sha256!==nativeHash(marker))throw problem();
 }
 function nativeSave(snapshot,binding,port){
  if(!port.reserve(binding))return {state:'denied'};
  let begun=false,commitAttempted=false,committed=false;
  try{
   db.exec('BEGIN IMMEDIATE');begun=true;
   const {mode,identity,operationId,expectedRevision,acceptance,...fields}=snapshot;
   const fresh=nativeSnapshot(mode==='existing'?{operationId,expectedRevision,acceptance}:{operationId,expectedRevision,...fields,acceptance});
   if(nativeHash(fresh)!==binding.payload||mode!==binding.mode)throw Error('snapshot_mismatch');
   if(db.prepare("SELECT 1 FROM operations WHERE action='nativeLegalAcceptance' AND operation_id=?").get(operationId))throw Error('replay');
   const beforeDoc=currentDocument(),beforeRelease=receipt(),committedRevision=expectedRevision+(mode==='existing'?0:1);
   if(mode!=='existing')db.prepare('INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,full_name=excluded.full_name,display_name=excluded.display_name,role=excluded.role,registration=excluded.registration,include_registration=excluded.include_registration').run(committedRevision,fields.fullName,fields.displayName,fields.role,fields.registration,Number(fields.includeRegistration));
   if(beforeRelease)throw Error('release_reuse_not_authorized');
   const release=releaseStore.accept({accepted:true,scopeSha256:acceptance.scopeSha256});
   if(!beforeDoc){if(beforeRelease)throw Error('document_receipt_missing');db.prepare('INSERT INTO terms_acceptances(profile_singleton,document_version,document_sha256,accepted_at) VALUES(1,?,?,?)').run(terms.version,terms.sha256,release.acceptedAt);}
   const document=currentDocument(),releaseBinding=release.binding;
   if(!document||!utc(document.accepted_at)||beforeDoc&&JSON.stringify(beforeDoc)!==JSON.stringify(document)||!beforeDoc&&document.accepted_at!==release.acceptedAt)throw Error('receipt_mismatch');
   const marker={schema:2,mode,identity,operationId,expectedRevision,committedRevision,payloadSha256:binding.payload,
    document:{singleton:1,version:document.document_version,sha256:document.document_sha256,acceptedAt:document.accepted_at,origin:beforeDoc?'existing':'created'},
    release:{sequence:release.sequence,scopeSha256:release.scopeSha256,kind:releaseBinding.release.kind,versionCode:releaseBinding.release.versionCode,versionName:releaseBinding.release.versionName,source:releaseBinding.release.source,termsVersion:releaseBinding.terms.version,termsSha256:releaseBinding.terms.sha256,noticeVersion:releaseBinding.notice.version,noticeSha256:releaseBinding.notice.sha256,acceptedAt:release.acceptedAt,origin:beforeRelease?'existing':'created'}};
   db.prepare("INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES('nativeLegalAcceptance',?,?,?)").run(operationId,nativeHash(marker),JSON.stringify(marker));
   if(nativeReadbackTx(operationId,marker).state!=='committed')throw Error('same_transaction_postcondition');
   if(!port.guard(binding))throw Error('guard_denied');
   commitAttempted=true;db.exec('COMMIT');committed=true;begun=false;
  }catch{
   let rolledBack=false;if(begun&&db.isTransaction)try{db.exec('ROLLBACK');rolledBack=!db.isTransaction}catch{}
   if(!commitAttempted&&(!begun||rolledBack)||commitAttempted&&rolledBack){if(!port.finish(binding.operation,'rollback'))return {state:'unknown'};return {state:'not_committed'};}
   port.finish(binding.operation,'unknown');return {state:'unknown'};
  }
  if(!committed||!port.finish(binding.operation,'commit'))return {state:'unknown'};
  const observed=nativeReadback(binding.operation);
  if(!port.readback(binding.operation,observed.state==='committed'))return {state:'unknown'};
  return observed;
 }
 // Cross-check durable journal closures even when their release is historical.
 // No former profile reconstruction or inference of a negative outcome.
 function nativeJournalClosed(attempt,terminal){
  try{return runTransaction(db,()=>{
   const op=attempt.operationId,record=db.prepare("SELECT payload_hash,result_json FROM operations WHERE action='nativeLegalAcceptance' AND operation_id=?").get(op);
   if(terminal.state!=='committed')return !record&&['not_started','rolled_back'].includes(terminal.state);
   if(!record)return false;
   const m=JSON.parse(record.result_json),d=m.document,r=m.release;
   if(!shape(m,['schema','mode','identity','operationId','expectedRevision','committedRevision','payloadSha256','document','release'])||m.schema!==2||m.identity!=='teacher_profile:1'||m.operationId!==op||record.payload_hash!==nativeHash(m)||m.payloadSha256!==attempt.payloadSha256||!shape(d,['singleton','version','sha256','acceptedAt','origin'])||d.singleton!==1||!['created','existing'].includes(d.origin)||!utc(d.acceptedAt)||!shape(r,['sequence','scopeSha256','kind','versionCode','versionName','source','termsVersion','termsSha256','noticeVersion','noticeSha256','acceptedAt','origin'])||r.scopeSha256!==attempt.scopeSha256||r.acceptedAt!==terminal.acceptedAt||r.origin!=='created'||!utc(r.acceptedAt)||d.version!==r.termsVersion||d.sha256!==r.termsSha256||d.origin==='created'&&d.acceptedAt!==r.acceptedAt)return false;
   const document=db.prepare('SELECT * FROM terms_acceptances WHERE profile_singleton=1 AND document_version=? AND document_sha256=?').get(d.version,d.sha256);
   const release=db.prepare('SELECT * FROM release_terms_acceptances WHERE seq=? AND profile_singleton=1').get(r.sequence);
   return !!document&&document.accepted_at===d.acceptedAt&&!!release&&release.release_kind===r.kind&&release.version_code===r.versionCode&&release.version_name===r.versionName&&release.release_source===r.source&&release.scope_sha256===r.scopeSha256&&release.terms_version===r.termsVersion&&release.terms_sha256===r.termsSha256&&release.notice_version===r.noticeVersion&&release.notice_sha256===r.noticeSha256&&release.accepted_at===r.acceptedAt;
  })}catch{return false}
 }
 function nativeJournalInstanceTx(){
  const rows=db.prepare("SELECT operation_id,payload_hash,result_json FROM operations WHERE action='nativeLegalJournalInstance' LIMIT 2").all();
  if(rows.length===0)return db.prepare("SELECT 1 FROM operations WHERE action='nativeLegalJournalHead' LIMIT 1").get()?{state:'invalid'}:{state:'missing'};
  if(rows.length!==1)return {state:'invalid'};
  const record=rows[0],m=JSON.parse(record.result_json);
  if(!shape(m,['schema','kind','instanceId'])||m.schema!==1||m.kind!=='nativeLegalJournalInstance'||!uuid.test(m.instanceId)||m.instanceId!==record.operation_id||record.payload_hash!==nativeHash(m)||record.result_json!==JSON.stringify(m))return {state:'invalid'};
  return {state:'valid',instanceId:m.instanceId,anchorSha256:record.payload_hash};
 }
 function nativeJournalInstance(){
  try{return runTransaction(db,nativeJournalInstanceTx)}catch{return {state:'invalid'}}
 }
 function nativeJournalProvision(instanceId){
  try{return runTransaction(db,()=>{
   if(!uuid.test(instanceId)||nativeJournalInstanceTx().state!=='missing'||inspect().status!=='missing'||db.prepare('SELECT 1 FROM operations LIMIT 1').get()||db.prepare('SELECT 1 FROM terms_acceptances LIMIT 1').get()||db.prepare('SELECT 1 FROM release_terms_acceptances LIMIT 1').get())throw problem();
   const m={schema:1,kind:'nativeLegalJournalInstance',instanceId};
   db.prepare("INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES('nativeLegalJournalInstance',?,?,?)").run(instanceId,nativeHash(m),JSON.stringify(m));
   return nativeJournalInstanceTx();
  })}catch{return {state:'invalid'}}
 }
 // Durable same-instance corpus head. This prospective metadata lives in
 // the existing operations table; no schema change, no persistent grant.
 const validHeadCount=(a,c,p)=>Number.isSafeInteger(a)&&Number.isSafeInteger(c)&&Number.isSafeInteger(p)&&a>=0&&a<=128&&c>=0&&c<=a&&p===a-c&&p<=1;
 const shaHex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 function nativeJournalHeadTx(){
  const instance=nativeJournalInstanceTx();if(instance.state!=='valid')return {state:'invalid'};
  const rows=db.prepare("SELECT operation_id,payload_hash,result_json FROM operations WHERE action='nativeLegalJournalHead' LIMIT 2").all();
  if(!rows.length)return {state:'missing'};
  if(rows.length!==1)return {state:'invalid'};
  const record=rows[0],m=JSON.parse(record.result_json);
  if(!shape(m,['schema','kind','instanceId','anchorSha256','manifestSha256','sequence','inventorySha256','attempts','closed','pending'])||m.schema!==1||m.kind!=='nativeLegalJournalHead'||m.instanceId!==instance.instanceId||m.anchorSha256!==instance.anchorSha256||record.operation_id!==instance.instanceId||!shaHex(m.manifestSha256)||!shaHex(m.inventorySha256)||!validHeadCount(m.attempts,m.closed,m.pending)||m.sequence!==m.attempts+m.closed||record.payload_hash!==nativeHash(m)||record.result_json!==JSON.stringify(m))return {state:'invalid'};
  return {state:'valid',headSha256:record.payload_hash,...m};
 }
 function nativeJournalHead(){try{return runTransaction(db,nativeJournalHeadTx)}catch{return {state:'invalid'}}}
 function headFromInventory(i){
  const anchor=nativeJournalInstanceTx();
  if(anchor.state!=='valid'||i?.valid!==true||i.instanceId!==anchor.instanceId||i.anchorSha256!==anchor.anchorSha256||!shaHex(i.manifestSha256)||!shaHex(i.inventorySha256)||!validHeadCount(i.attempts,i.closed,i.pending))throw problem();
  // The immutable manifest identity is deterministically bound to the DB anchor.
  const manifest={schema:1,kind:'native-legal-journal-instance',instanceId:anchor.instanceId,anchorSha256:anchor.anchorSha256};
  if(nativeHash(manifest)!==i.manifestSha256)throw problem();
  return {schema:1,kind:'nativeLegalJournalHead',instanceId:anchor.instanceId,anchorSha256:anchor.anchorSha256,manifestSha256:i.manifestSha256,sequence:i.attempts+i.closed,inventorySha256:i.inventorySha256,attempts:i.attempts,closed:i.closed,pending:i.pending};
 }
 function nativeJournalHeadInitialize(i){
  try{return runTransaction(db,()=>{
   if(nativeJournalHeadTx().state!=='missing'||i.attempts!==0||i.closed!==0||i.pending!==0||i.inventorySha256!==nativeHash([]))throw problem();
   const m=headFromInventory(i);db.prepare("INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES('nativeLegalJournalHead',?,?,?)").run(m.instanceId,nativeHash(m),JSON.stringify(m));
   return nativeJournalHeadTx();
  })}catch{return {state:'invalid'}}
 }
 function nativeJournalHeadAdvance(expectedSha256,i){
  try{return runTransaction(db,()=>{
   const old=nativeJournalHeadTx(),m=headFromInventory(i);
   if(old.state!=='valid'||old.headSha256!==expectedSha256||old.manifestSha256!==m.manifestSha256||old.sequence+1!==m.sequence||m.inventorySha256===old.inventorySha256)throw problem();
   const admission=old.pending===0&&m.attempts===old.attempts+1&&m.closed===old.closed&&m.pending===1;
   const terminal=old.pending===1&&m.attempts===old.attempts&&m.closed===old.closed+1&&m.pending===0;
   if(!admission&&!terminal)throw problem();
   const result=db.prepare("UPDATE operations SET payload_hash=?,result_json=? WHERE action='nativeLegalJournalHead' AND operation_id=? AND payload_hash=?").run(nativeHash(m),JSON.stringify(m),m.instanceId,expectedSha256);
   if(result.changes!==1)throw problem();
   const observed=nativeJournalHeadTx();if(observed.state!=='valid'||observed.headSha256!==nativeHash(m))throw problem();
   return observed;
  })}catch{return {state:'invalid'}}
 }
 function nativeCapacity(){return db.prepare("SELECT count(*) n FROM operations WHERE action IN ('nativeLegalAcceptance','nativeLegalContinuation')").get().n<1000;}
 function nativeMayOpen(){
  try{return runTransaction(db,()=>nativeCurrentTx()!==null)}catch{return false}
 }
 return {
  inspect,nativeSnapshot,nativeSave,nativeReadback,nativeMayOpen,nativeJournalClosed,nativeJournalInstance,nativeJournalProvision,nativeJournalHead,nativeJournalHeadInitialize,nativeJournalHeadAdvance,nativeCapacity,nativeOperationAbsent(op){try{return runTransaction(db,()=>!db.prepare("SELECT 1 FROM operations WHERE action='nativeLegalAcceptance' AND operation_id=?").get(op))}catch{return false}},
  readOwnRights(){return runTransaction(db,()=>{
   const current=inspect();if(current.status!=='ready')invalid('profile');
   const rows=db.prepare('SELECT document_version AS version,document_sha256 AS sha256,accepted_at AS acceptedAt FROM terms_acceptances WHERE profile_singleton=1 ORDER BY accepted_at,document_version,document_sha256 LIMIT 1001').all();
   if(rows.length>1000||rows.some(r=>typeof r.version!=='string'||!(/^[a-f0-9]{64}$/).test(r.sha256)||!Number.isFinite(Date.parse(r.acceptedAt))||new Date(r.acceptedAt).toISOString()!==r.acceptedAt))throw problem();
   return {profile:current.profile,acceptances:rows,...(releaseStore?{releaseAcceptances:releaseStore.history()}:{}),identityVerified:false};
  });},
  correctOwnRights(input,{nativeContinue=false}={}){
   const {operationId,expectedRevision,acceptance,...payload}=normalize(input);if(acceptance)invalid('acceptance');
   const hash=createHash('sha256').update(JSON.stringify({expectedRevision,...payload})).digest('hex');
   return runTransaction(db,()=>{
    const current=row();if(!current)invalid('profile');
    const anchor=nativeContinue?nativeCurrentTx():null;if(nativeContinue&&(!anchor||!nativeCapacity()))throw problem();
    const prior=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('privacyCorrectProfile',operationId);
    if(prior){const r=JSON.parse(prior.result_json);if(prior.payload_hash!==hash||r.revision!==current.revision)throw problem('operation_conflict');return {profile:inspect().profile,identityVerified:false};}
    if(current.revision!==expectedRevision)throw problem('operation_conflict');
    const revision=current.revision+1;
    db.prepare('UPDATE teacher_profile SET revision=?,full_name=?,display_name=?,role=?,registration=?,include_registration=? WHERE singleton=1').run(revision,payload.fullName,payload.displayName,payload.role,payload.registration,Number(payload.includeRegistration));
    db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('privacyCorrectProfile',operationId,hash,JSON.stringify({revision}));
    if(nativeContinue)saveContinuation(anchor,'privacyCorrectProfile',operationId,revision,hash);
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
  save(input,{nativeContinue=false}={}){
   const {operationId,expectedRevision,acceptance,...payload}=normalize(input,normalizeCurrentAcceptance);
   // Preserve historical ordinary edit hashes, including their replay behavior.
   const hash=createHash('sha256').update(JSON.stringify({expectedRevision,...payload,...(acceptance?{acceptance}:{})})).digest('hex');
   return runTransaction(db,()=>{
    const currentStatus=inspect().status;
    const anchor=nativeContinue?nativeCurrentTx():null;if(nativeContinue&&(!anchor||acceptance||!nativeCapacity()))throw problem();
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
    if(nativeContinue)saveContinuation(anchor,'saveTeacherProfile',operationId,revision,hash);
    return result;
   });
  },
  close(){db.close();}
 };
}
