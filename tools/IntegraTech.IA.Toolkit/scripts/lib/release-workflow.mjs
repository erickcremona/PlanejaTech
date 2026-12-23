import {releaseArtifact,verifyDistributedArtifact,assertWindowsDestination} from './release-artifact.mjs';
import {architectureCompleted} from './architecture-workflow.mjs';
import {readFileSync,existsSync,lstatSync,mkdirSync,writeFileSync,unlinkSync,readdirSync,realpathSync} from 'node:fs';
import {dirname,resolve,isAbsolute,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {inventory,fingerprint} from './candidate.mjs';
import {sourceRoot,sourceBinding,overlaps} from './project-locations.mjs';
import {contained,assertNoLinks,assertSanitized} from './paths.mjs';
import {graphPath} from './traceability-graph.mjs';
import {atomicFileWrite} from './adoption-recovery.mjs';
import {engineeringStatus} from './engineering-loop.mjs';
import {sddStatus,actionPlan,sddDelegation} from './sdd-workflow.mjs';
export const releaseCriteria=['functional_acceptance','build_provenance','configuration','security_operations','observability','rollback','distribution'];
const toolkitRepo=fileURLToPath(new URL('../../../../',import.meta.url));
function releasePath(id){if(typeof id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/.test(id))throw new Error('ID de release inválido');return `qa-artifacts/releases/${id}/plan.json`;}
function text(repo,path){const full=graphPath(repo,path);const stat=lstatSync(full);if(!stat.isFile()||stat.size>256*1024)throw new Error('evidência inválida');const bytes=readFileSync(full);if(bytes.length>256*1024)throw new Error('evidência acima do limite');const value=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);if(value.includes('\0'))throw new Error('evidência não textual');assertSanitized(value);return value;}
const parse=value=>JSON.parse(value.replace(/^\uFEFF/,''));
function json(repo,path){return parse(text(repo,path));}
const digestFile=(repo,path)=>fingerprint(readFileSync(contained(repo,path)));
function binding(repo){return {source_sha256:fingerprint(inventory(repo)),context_sha256:digestFile(repo,'references/business-context.json'),project_sha256:digestFile(repo,'project.json'),source_binding_sha256:sourceBinding(repo)??null};}
const meaningful=value=>typeof value==='string'&&value.trim().length>=3&&!/^(?:todo|tbd|pendente|a definir|preencher|\.\.\.)$/i.test(value.trim());
function https(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password;}catch{return false;}}
function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T.*Z$/.test(value)&&Number.isFinite(Date.parse(value))&&Date.parse(value)<=Date.now();}
function pathIdentity(path){return process.platform==='win32'?resolve(path).toLowerCase():resolve(path);}
function safeDestination(repo,destination){
 if(typeof destination!=='string'||!isAbsolute(destination))throw new Error('destino local absoluto obrigatório');
 if(process.platform==='win32')assertWindowsDestination(destination);
 const lexical=resolve(destination);assertNoLinks(lexical);
 if(!lstatSync(dirname(lexical)).isDirectory())throw new Error('pasta de destino deve existir');
 const canonical=resolve(realpathSync.native(dirname(lexical)),basename(lexical));assertNoLinks(canonical);
 if([sourceRoot(repo),resolve(repo),toolkitRepo].some(root=>overlaps(pathIdentity(root),pathIdentity(canonical))||overlaps(pathIdentity(realpathSync.native(root)),pathIdentity(canonical))))throw new Error('destino sobrepõe fonte ou toolkit');
 return canonical;
}
function destinationIdentity(repo,target){
 if(target.kind==='local-artifact')return 'file:'+pathIdentity(safeDestination(repo,target.destination));
 const url=new URL(target.destination);if(!https(url.href))throw new Error('destino manual inválido');
 url.hash='';return 'url:'+url.href.replace(/%[a-f0-9]{2}/gi,code=>{const char=String.fromCharCode(parseInt(code.slice(1),16));return /[a-z0-9._~-]/i.test(char)?char:code.toUpperCase();});
}
export function initializeRelease({repo,id}){
 const identity=json(repo,'project.json');if(identity.is_model!==false)throw new Error('release exige produto real, sem converter o modelo');
 const path=releasePath(id);const full=contained(repo,path);if(existsSync(full))return {status:'exists',path};
 const plan={schema_version:1,release_id:id,...binding(repo),run_id:'',artifact:{path:'',sha256:''},target:{kind:'manual',environment:'staging',destination:'',rationale:'',research:[]},criteria:Object.fromEntries([...releaseCriteria,'staging_validation'].map(key=>[key,{status:'pending',release_binding_sha256:'',verified_by:'',verified_at:'',statement:'',evidence_path:'',evidence_sha256:''}]))};
 mkdirSync(dirname(full),{recursive:true});atomicFileWrite(full,JSON.stringify(plan,null,2)+'\n',{exclusive:true});return {status:'draft',path,next_step:'Agente de publicação: entender o produto, pesquisar alternativas, preparar destino, artefato e evidências; não publicar sem aceite específico.'};
}
export function releaseEvidenceBinding(plan){const {criteria,...version}=plan;return fingerprint(version);}
function releaseDir(id){return dirname(releasePath(id)).replace(/\\/g,'/');}
function serializedRecord(data){const raw=JSON.stringify(data)+'\n';if(Buffer.byteLength(raw)>256*1024)throw new Error('registro de release acima do limite');return raw;}
function writeRecord(repo,path,data){const raw=serializedRecord(data);atomicFileWrite(contained(repo,path),raw,{exclusive:true});return fingerprint(raw);}
function verifiedText(repo,path,sha){
 const value=text(repo,path);
 return value.trim().length>0&&fingerprint(value)===sha;
}
function proof(repo,record){
 return record?.status==='passed'&&meaningful(record.verified_by)&&validDate(record.verified_at)&&meaningful(record.statement)&&verifiedText(repo,record.evidence_path,record.evidence_sha256);
}
export const postReleaseCriteria=['smoke_tests','critical_flows','observability','rollback'];
function postReleaseChecks(repo,evidence){
 return postReleaseCriteria.every((key,index)=>{
  const record=evidence.checks?.[key];
  return (record?.status==='passed'||(index>=2&&record?.status==='not_applicable'))&&meaningful(record.statement)&&verifiedText(repo,record.evidence_path,record.evidence_sha256);
 });
}
function approved(repo,approval,stage,sha){
 return approval?.kind==='release_deploy'&&approval.decision==='approved'&&approval.stage===stage&&approval.manifest_sha256===sha&&meaningful(approval.approved_by)&&validDate(approval.approved_at)&&verifiedText(repo,approval.source_reference,approval.source_reference_sha256);
}
function sameVersion(a,b){
 return ['release_id','source_sha256','context_sha256','project_sha256','source_binding_sha256','run_id'].every(k=>a[k]===b[k])&&a.artifact?.sha256===b.artifact?.sha256&&a.artifact?.path===b.artifact?.path;
}
function receiptPlan(repo,id,stage,entry){
 if(![2,3].includes(entry.schema_version)||entry.release_id!==id||entry.stage!==stage||fingerprint(entry.manifest_text)!==entry.manifest_sha256)throw new Error('recibo de versão inválido');
 const snapshot=parse(entry.manifest_text);
 if(snapshot.schema_version!==1||snapshot.release_id!==id||snapshot.target.environment!==stage||snapshot.target.destination!==entry.destination||snapshot.artifact.sha256!==entry.artifact_sha256||typeof entry.destination_identity!=='string'||!entry.destination_identity.startsWith(snapshot.target.kind==='manual'?'url:':'file:'))throw new Error('recibo não corresponde à versão/destino');
 // Manual destinations have a reproducible URL identity. Local destinations
 // retain the identity observed at distribution, even if staging was later removed.
 if(snapshot.target.kind==='manual'&&entry.destination_identity!==destinationIdentity(repo,snapshot.target))throw new Error('identidade do destino manual divergente');
 const digest=releaseEvidenceBinding(snapshot);
 if(!releaseCriteria.every(key=>snapshot.criteria[key]?.release_binding_sha256===digest&&proof(repo,snapshot.criteria[key])))throw new Error('evidências críticas do recibo inválidas');
 return snapshot;
}
function receiptFilePath(id,path){
 if(typeof path!=='string'||!path.startsWith(releaseDir(id)+'/')||!/^distribution-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.json$/.test(path.slice(releaseDir(id).length+1)))throw new Error('caminho de recibo de distribuição inválido');
 return path;
}
const resolutionPath=path=>path.replace(/distribution-([^/]+)\.json$/,'resolution-$1.json');
function preparedReceipt(repo,id,path){
 receiptFilePath(id,path);
 const raw=text(repo,path),entry=parse(raw),stage=entry.stage;
 if(!['staging','production'].includes(stage)||!['prepared','distributed'].includes(entry.status))throw new Error('recibo inválido');
 const snapshot=receiptPlan(repo,id,stage,entry);
 if(snapshot.target.kind!=='local-artifact'||entry.scope!=='artifact_copy_only'
   ||!['source_sha256','context_sha256','project_sha256'].every(key=>/^[a-f0-9]{64}$/.test(snapshot[key]??''))
   ||!/^[a-f0-9]{64}$/.test(entry.artifact_sha256??'')||!meaningful(snapshot.run_id)
   ||typeof entry.approval_text!=='string'||fingerprint(entry.approval_text)!==entry.approval_sha256
   ||!approved(repo,parse(entry.approval_text),stage,entry.manifest_sha256))throw new Error('recibo sem versão ou aceite íntegros');
 if(typeof entry.destination!=='string'||!isAbsolute(entry.destination))throw new Error('destino histórico inválido');
 if(process.platform==='win32')assertWindowsDestination(entry.destination);
 // Historical staging may have been removed. The stored canonical identity must
 // still match the lexical absolute path, or a currently observable safe path.
 const lexicalIdentity='file:'+pathIdentity(entry.destination);
 let identityValid=entry.destination_identity===lexicalIdentity;
 if(existsSync(dirname(resolve(entry.destination))))identityValid=entry.destination_identity==='file:'+pathIdentity(safeDestination(repo,entry.destination));
 if(!identityValid)throw new Error('identidade do recibo diverge do destino histórico');
 const approvedAt=parse(entry.approval_text).approved_at;
 if(entry.schema_version===3&&(entry.status!=='prepared'||!validDate(entry.prepared_at)||Date.parse(entry.prepared_at)<Date.parse(approvedAt)))throw new Error('recibo não preserva preparação original');
 if(entry.status==='distributed'&&(!validDate(entry.distributed_at)||Date.parse(entry.distributed_at)<Date.parse(approvedAt)))throw new Error('recibo não confirma distribuição');
 return {entry,snapshot,sha256:fingerprint(raw),path,notBefore:entry.prepared_at??approvedAt};
}
function destinationObservation(repo,base){
 const destination=safeDestination(repo,base.entry.destination);
 if('file:'+pathIdentity(destination)!==base.entry.destination_identity)throw new Error('identidade do destino diverge');
 try{lstatSync(destination);}catch(error){if(error.code==='ENOENT')return 'cancelled';throw error;}
 verifyDistributedArtifact(destination,base.entry.artifact_sha256);
 return 'distributed';
}
function resolutionFields(base,status,verified_at,recorded_at=new Date().toISOString()){
 return {schema_version:1,release_id:base.entry.release_id,receipt_path:base.path,receipt_sha256:base.sha256,
 stage:base.entry.stage,manifest_sha256:base.entry.manifest_sha256,artifact_sha256:base.entry.artifact_sha256,
 destination_identity:base.entry.destination_identity,status,verified_at,recorded_at};
}
function validResolutionEvidence(repo,evidence,base,status){
 return evidence?.decision===status&&evidence.release_id===base.entry.release_id&&evidence.receipt_path===base.path&&evidence.receipt_sha256===base.sha256
 &&proof(repo,evidence)&&Date.parse(evidence.verified_at)>=Date.parse(base.notBefore);
}
function terminalReceipt(repo,id,path){
 const base=preparedReceipt(repo,id,path);
 const {entry}=base;
 const full=contained(repo,resolutionPath(path));
 if(entry.status==='distributed'){
  if(existsSync(full))throw new Error('recibo legado distribuído tem resolução conflitante');
  return {...base,status:'distributed'};
 }
 const raw=text(repo,resolutionPath(path)),resolution=parse(raw);
 const expected=resolutionFields(base,resolution.status,resolution.verified_at,resolution.recorded_at);
 if(!['distributed','cancelled'].includes(resolution.status)||!validDate(resolution.verified_at)
 ||!validDate(resolution.recorded_at)||Date.parse(resolution.recorded_at)<Date.parse(resolution.verified_at)||Date.parse(resolution.verified_at)<Date.parse(base.notBefore)||Object.entries(expected).some(([k,v])=>resolution[k]!==v)
 ||(resolution.kind==='automatic'?(entry.schema_version!==3||resolution.status!=='distributed'||resolution.evidence!==null):
 resolution.kind!=='operator'||!validResolutionEvidence(repo,resolution.evidence,base,resolution.status)||resolution.evidence.verified_at!==resolution.verified_at))throw new Error('resolução inválida');
 return {...base,status:resolution.status,resolution_sha256:fingerprint(raw),
 sha256:fingerprint({receipt_sha256:base.sha256,resolution_sha256:fingerprint(raw)}),
 entry:{...entry,status:resolution.status,distributed_at:resolution.status==='distributed'?resolution.verified_at:undefined},resolved_at:resolution.recorded_at};
}
function localReceipt(repo,id,stage,path){
 const result=terminalReceipt(repo,id,path);
 if(result.entry.stage!==stage||result.status!=='distributed')throw new Error('recibo não confirma distribuição');
 return result;
}
export function reconcileRelease({repo,id,receiptFile,evidenceFile,dryRun=false}){
 const path=receiptFilePath(id,receiptFile),lock=contained(repo,releaseDir(id)+'/deploy.lock');
 if(existsSync(lock))throw new Error('lock existente; confirmar encerramento da tentativa anterior antes de reconciliar');
 const base=preparedReceipt(repo,id,path);
 if(base.entry.status!=='prepared'||existsSync(contained(repo,resolutionPath(path))))throw new Error('recibo já encerrado; preserve o histórico');
 if(dryRun)return {status:'planned',release_id:id,receipt_path:path,receipt_sha256:base.sha256,observed_destination:destinationObservation(repo,base),scope:'local_artifact_observation_only'};
 if(typeof evidenceFile!=='string'||!evidenceFile.startsWith('qa-artifacts/')||!evidenceFile.endsWith('.json'))throw new Error('evidência sanitizada de reconciliação obrigatória');
 const token=JSON.stringify({pid:process.pid,operation_id:randomUUID(),kind:'reconciliation'});
 writeFileSync(lock,token,{flag:'wx'});
 try{
  const current=preparedReceipt(repo,id,path);
  if(current.sha256!==base.sha256||existsSync(contained(repo,resolutionPath(path))))throw new Error('recibo mudou durante reconciliação');
  const status=destinationObservation(repo,current),evidence=json(repo,evidenceFile);
  if(!validResolutionEvidence(repo,evidence,current,status))throw new Error('evidência de reconciliação ausente ou divergente');
  if(destinationObservation(repo,current)!==status||preparedReceipt(repo,id,path).sha256!==current.sha256)throw new Error('destino ou recibo mudou durante reconciliação');
  const resolution_path=resolutionPath(path);
  const resolution_sha256=writeRecord(repo,resolution_path,{...resolutionFields(current,status,evidence.verified_at),kind:'operator',evidence});
  return {status:'reconciled',decision:status,resolution_path,resolution_sha256,scope:'local_artifact_observation_only'};
 }finally{if(text(repo,releaseDir(id)+'/deploy.lock')===token)unlinkSync(lock);}
}
function validation(repo,id,stage,plan){
 const raw=text(repo,`${releaseDir(id)}/validation-${stage}.json`),record=parse(raw), snapshot=receiptPlan(repo,id,stage,record);
 if(!sameVersion(snapshot,plan)||!proof(repo,record.evidence)||!postReleaseChecks(repo,record.evidence)||record.status!=='validated'||!validDate(record.validated_at)||!matchesEvidence(record.evidence,record))throw new Error('registro de validação divergente da versão atual');
 if(record.distribution==='distributed'){
  const receipt=localReceipt(repo,id,stage,record.evidence.receipt_path);
  if(receipt.sha256!==record.receipt_sha256||receipt.entry.manifest_sha256!==record.manifest_sha256||receipt.entry.destination_identity!==record.destination_identity||Date.parse(record.evidence.verified_at)<Date.parse(receipt.entry.distributed_at))throw new Error('recibo vinculado divergente');
 }else if(record.distribution!=='manual_attestation'||snapshot.target.kind!=='manual'||!approved(repo,record.evidence.approval,stage,record.manifest_sha256)||Date.parse(record.evidence.verified_at)<Date.parse(record.evidence.approval.approved_at))throw new Error('atestado manual sem aceite específico anterior');
 return {...record,validation_sha256:fingerprint(raw)};
}
function matchesEvidence(evidence,record){return evidence?.schema_version===1&&['release_id','stage','manifest_sha256','artifact_sha256','destination'].every(k=>evidence[k]===record[k]);}
function receiptNames(repo,id){return readdirSync(contained(repo,releaseDir(id))).filter(name=>/^distribution-.*\.json$/.test(name));}
export function checkRelease(options){return assessRelease(options).readiness;}
function assessRelease({repo,id,stage='staging'},ownedLock){
 if(!['staging','production'].includes(stage))throw new Error('estágio inválido');
 const path=releasePath(id);const manifestText=text(repo,path);const manifestSha=fingerprint(manifestText);const plan=parse(manifestText);if(plan.schema_version!==1||plan.release_id!==id)throw new Error('manifesto de release inválido');
 const evidenceBinding=releaseEvidenceBinding(plan);
 const checks=[];const add=(id,passed,basis)=>checks.push({id,status:passed?'passed':'blocked',basis});
 let architecture=true;try{architecture=architectureCompleted(repo)!==false;}catch{architecture=false;}
 add('architecture',architecture,'approved_architecture_and_completed_migration');
 let bound=false;try{const current=binding(repo);bound=Object.keys(current).every(key=>plan[key]===current[key])&&json(repo,'project.json').is_model===false;}catch{}
 add('version_binding',bound,'observed_local_hashes');
 let scope=false,delivery=false;try{scope=sddStatus({repo}).status==='completed';const {action}=actionPlan(repo);const run=engineeringStatus({repo,id:plan.run_id});delivery=scope&&run.delivery_valid&&run.phase==='business'&&action.tasks.some(task=>sddDelegation({repo,id:task.id}).task_id===plan.run_id);}catch{}
 add('approved_scope',bound&&scope,'observed_sdd_checkpoints');add('delivery',bound&&delivery,'observed_engineering_loop');
 let artifact=false;try{releaseArtifact(repo,plan.artifact);artifact=true;}catch{}add('artifact',bound&&artifact,'observed_local_hash');
 const target=plan.target;let destination=false;try{destination=target.kind==='local-artifact'?!!safeDestination(repo,target.destination):target.kind==='manual'&&https(target.destination);}catch{}
 const research=Array.isArray(target?.research)&&target.research.length>0&&target.research.every(source=>https(source.url)&&/^\d{4}-\d{2}-\d{2}$/.test(source.accessed_at)&&!isNaN(Date.parse(source.accessed_at))&&source.accessed_at<=new Date().toISOString().slice(0,10)&&meaningful(source.finding));
 add('target',bound&&destination&&target.environment===stage&&meaningful(target.rationale)&&research,'operator_research_records');
 for(const key of releaseCriteria){
  const record=plan.criteria?.[key];let passed=false;
  try{passed=record?.release_binding_sha256===evidenceBinding&&proof(repo,record);}catch{}
  add(key,bound&&passed,'operator_evidence_not_authenticated');
 }
 if(stage==='production'){
  let passed=false;
  try{const prior=validation(repo,id,'staging',plan);passed=plan.staging_validation_sha256===prior.validation_sha256&&prior.destination_identity!==destinationIdentity(repo,target);}catch{}
  add('staging_validation',bound&&passed,'validate_same_version_in_staging_before_preparing_production');
 }
 let post={status:'pending',distribution:'not_confirmed'};
 if(bound&&artifact){
  try{const record=validation(repo,id,stage,plan);if(record.manifest_sha256===manifestSha)post={status:'validated',distribution:record.distribution};}catch{}
  if(post.distribution==='not_confirmed')for(const name of receiptNames(repo,id)){
   try{const {entry}=localReceipt(repo,id,stage,`${releaseDir(id)}/${name}`);if(entry.manifest_sha256===manifestSha){post.distribution='distributed';break;}}catch{}
  }
 }
 let reconciled=false;
 try{
  const lock=contained(repo,`${releaseDir(id)}/deploy.lock`);
  reconciled=(!existsSync(lock)||(ownedLock&&text(repo,`${releaseDir(id)}/deploy.lock`)===ownedLock))
   &&receiptNames(repo,id).every(name=>['distributed','cancelled'].includes(terminalReceipt(repo,id,`${releaseDir(id)}/${name}`).status))
   &&readdirSync(contained(repo,releaseDir(id))).filter(name=>/^resolution-.*\.json$/.test(name)).every(name=>receiptNames(repo,id).includes(name.replace(/^resolution-/,'distribution-')));
 }catch{}
 add('distribution_reconciliation',Boolean(reconciled),'persistent_lock_or_prepared_receipt_requires_manual_reconciliation');
 const blockers=checks.filter(check=>check.status!=='passed').map(check=>check.id);
 return {plan,manifestText,readiness:{status:blockers.length?'preparing':stage==='production'?'ready_for_production':'ready_for_staging',release_id:id,stage,manifest_sha256:manifestSha,post_deploy_validation:post,...(blockers.includes('distribution_reconciliation')?{next_step:'Existe um bloqueio ou recibo que precisa de reconciliação. Verifique se a tentativa ainda está em execução e confira o destino e o recibo antes de preparar outra distribuição.'}:blockers.includes('staging_validation')?{next_step:'Distribua e registre a validação desta mesma versão em homologação antes de preparar o manifesto de produção. Para recibos legados, use uma nova identificação de release.'}:{}),evidence_binding_sha256:evidenceBinding,metric:{satisfied:checks.length-blockers.length,required:checks.length},blockers,checks,automation:target?.kind==='local-artifact'?'local_artifact_distribution_only':'manual_guidance',assurance:'local_records_do_not_authenticate_approvers_or_certify_production'}};
}
export function recordReleaseValidation({repo,id,stage='staging',evidenceFile}){
 const {readiness,manifestText:manifest_text,plan}=assessRelease({repo,id,stage});
 if(readiness.blockers.length)throw new Error(readiness.blockers.includes('distribution_reconciliation')?'release exige reconciliação; consulte release-check':'release bloqueada; consulte release-check');

 if(typeof evidenceFile!=='string'||!/^qa-artifacts\/(?:[^/\\:]+\/)*[^/\\:]+\.json$/.test(evidenceFile)||evidenceFile.split('/').some(part=>part==='.'||part==='..'))throw new Error('arquivo de evidência deve ser JSON local sob qa-artifacts/');
 const evidence=json(repo,evidenceFile);
 const base={schema_version:2,release_id:id,stage,manifest_sha256:readiness.manifest_sha256,artifact_sha256:plan.artifact.sha256,destination:plan.target.destination,destination_identity:destinationIdentity(repo,plan.target),manifest_text};
 if(!matchesEvidence(evidence,base)||!proof(repo,evidence)||!postReleaseChecks(repo,evidence))throw new Error('evidência de validação ausente ou divergente da versão/destino');
 let receipt_sha256=null, distribution='manual_attestation';
 if(plan.target.kind==='local-artifact'){
  const receipt=localReceipt(repo,id,stage,evidence.receipt_path);
  if(receipt.entry.manifest_sha256!==base.manifest_sha256||receipt.entry.destination_identity!==base.destination_identity||Date.parse(evidence.verified_at)<Date.parse(receipt.entry.distributed_at))throw new Error('evidência deve ser posterior à distribuição da versão');
  verifyDistributedArtifact(safeDestination(repo,base.destination),base.artifact_sha256);
  receipt_sha256=receipt.sha256;distribution='distributed';
 }else if(!approved(repo,evidence.approval,stage,base.manifest_sha256)||Date.parse(evidence.verified_at)<Date.parse(evidence.approval.approved_at))throw new Error('atestado manual exige aceite específico anterior');
 const path=`${releaseDir(id)}/validation-${stage}.json`;
 const validation_sha256=writeRecord(repo,path,{...base,status:'validated',distribution,receipt_sha256,evidence,validated_at:new Date().toISOString()});
 return {status:'validated',release_id:id,stage,path,distribution,validation_sha256};
}
export function deployRelease({repo,id,stage='staging',approvalFile,dryRun=false}){
 const {readiness,plan,manifestText:manifest_text}=assessRelease({repo,id,stage});if(readiness.blockers.length)throw new Error(readiness.blockers.includes('distribution_reconciliation')?'release exige reconciliação; consulte release-check':'release bloqueada; consulte release-check');
 if(plan.target.kind!=='local-artifact')throw new Error('destino sem executor de deploy; seguir orientação manual');
 const destination=safeDestination(repo,plan.target.destination);if(existsSync(destination))throw new Error('destino existente: não sobrescrever distribuição');
 if(dryRun)return {status:'planned',release_id:id,stage,destination,scope:'artifact_copy_only',manifest_sha256:readiness.manifest_sha256,approval_required:true};
 if(typeof approvalFile!=='string')throw new Error('aceite específico de publicação obrigatório');
 // The caller supplies a local approval record, not an asserted --passed/--yes flag.
 const approvalPath=resolve(approvalFile);assertNoLinks(approvalPath);const stat=lstatSync(approvalPath);if(!stat.isFile()||stat.size>128*1024)throw new Error('aceite inválido');const approvalBytes=readFileSync(approvalPath);if(approvalBytes.length>128*1024)throw new Error('aceite acima do limite');const approvalText=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(approvalBytes);assertSanitized(approvalText);const approval=parse(approvalText);
 if(!approved(repo,approval,stage,readiness.manifest_sha256))throw new Error('aceite ausente ou divergente da versão/destino/estágio');
 const lock=contained(repo,`${releaseDir(id)}/deploy.lock`),lockToken=JSON.stringify({pid:process.pid,stage,operation_id:randomUUID()});writeFileSync(lock,lockToken,{flag:'wx'});
 try{
  const current=assessRelease({repo,id,stage},lockToken).readiness;if(current.blockers.length||current.manifest_sha256!==readiness.manifest_sha256)throw new Error('release mudou durante publicação');
  for(const name of receiptNames(repo,id)){
   const previous=terminalReceipt(repo,id,`${releaseDir(id)}/${name}`);
   if(previous.entry.stage===stage&&previous.entry.manifest_sha256===current.manifest_sha256){
    if(previous.status==='distributed')throw new Error('recibo existente: não repetir distribuição');
    if(Date.parse(approval.approved_at)<=Date.parse(previous.resolved_at))throw new Error('nova tentativa exige aceite posterior ao cancelamento');
   }
  }
  const receiptPath=`${releaseDir(id)}/distribution-${randomUUID()}.json`,receipt=contained(repo,receiptPath);
  const record={schema_version:3,prepared_at:new Date().toISOString(),release_id:id,stage,manifest_sha256:readiness.manifest_sha256,artifact_sha256:plan.artifact.sha256,manifest_text,checks:current.checks,approval_text:approvalText,approval_sha256:fingerprint(approvalText),destination:plan.target.destination,destination_identity:'file:'+pathIdentity(destination),status:'prepared',scope:'artifact_copy_only',application_health:'not_observed'};
  serializedRecord(record);
  writeRecord(repo,receiptPath,record);
  if(fingerprint(text(repo,releasePath(id)))!==readiness.manifest_sha256||pathIdentity(safeDestination(repo,plan.target.destination))!==pathIdentity(destination))throw new Error('manifesto ou destino alterado antes da publicação');
  releaseArtifact(repo,plan.artifact,destination);
  const base=preparedReceipt(repo,id,receiptPath);
  if(destinationObservation(repo,base)!=='distributed')throw new Error('distribuição não observada');
  writeRecord(repo,resolutionPath(receiptPath),{...resolutionFields(base,'distributed',new Date().toISOString()),kind:'automatic',evidence:null});
  return {status:'distributed',release_id:id,stage,receipt,resolution_path:resolutionPath(receiptPath),scope:'artifact_copy_only',application_health:'not_observed'};
 }finally{if(text(repo,releaseDir(id)+'/deploy.lock')===lockToken)unlinkSync(lock);}
}
