import {verifyNativeReviewRecord} from './native-review.mjs';
import {architectureCurrent,architectureSourceSnapshot,architectureEstablished} from './architecture-inspection.mjs';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync,lstatSync,existsSync,mkdirSync,unlinkSync,realpathSync,readdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {sourceRoot,sourceBinding} from './project-locations.mjs';
import {inspectSDDPlan} from './sdd-plan.mjs';
import {precheck} from './governance.mjs';
import {contained,assertSanitized} from './paths.mjs';
import {atomicFileWrite} from './adoption-recovery.mjs';
import {capabilityRecommendationsStatus} from './capability-recommendations.mjs';
import {fingerprint,inventory,changes,owns,inventoryChangeSummary} from './candidate.mjs';
import {uiExecutionMatchesState,verifyUiAuthorizationArchive,pendingUiDockerJournal} from './ui-isolated-linux.mjs';
import {verifyOracleAppend} from './oracle-append.mjs';
export function sddRead(repo,path){const full=contained(repo,path);const stat=lstatSync(full);if(!stat.isFile()||stat.size>1024*1024)throw new Error('documento SDD inválido');const text=readFileSync(full,'utf8');assertSanitized(text);return {text,value:JSON.parse(text)};}
export function sddRequired(repo){const state=sddRead(repo,'references/project-state.json').value;return state.execution_workflow==='sdd-v2'||state.plan_path&&sddRead(repo,state.plan_path).value.schema_version===2;}
export function approvedSDD(repo){
 const state=sddRead(repo,'references/project-state.json').value;
 if(precheck(repo,'business').status!=='ready')throw new Error('SDD exige plano/contexto/aceite aprovados e consistentes');
 const plan=sddRead(repo,state.plan_path);if(plan.value.schema_version!==2)throw new Error('plano legado: migração SDD e novo aceite necessários');
 const checked=inspectSDDPlan({repo,plan:plan.value,contextHash:fingerprint(readFileSync(contained(repo,state.context_path)))});
 const action={schema_version:1,context_sha256:plan.value.context_sha256,plan_sha256:fingerprint(plan.text),approval_sha256:fingerprint(sddRead(repo,state.approval_path).text),specification_sha256:plan.value.specification_sha256,design_sha256:plan.value.design_sha256,tasks:checked.tasks};
 action.epoch=fingerprint({plan:action.plan_sha256,approval:action.approval_sha256});
 return {state,plan:plan.value,checked,action,path:`references/action-plans/${action.epoch}.json`};
}
export function prepareActionPlan({repo,dryRun=false}){
 const current=approvedSDD(repo);const architecture=architectureCurrent(repo);if(architecture?.decision.mode==='evolution'&&!architectureEstablished(repo,architecture.decision)&&!existsSync(contained(repo,current.path))&&architecture.decision.migration.baseline_sha256!==architectureSourceSnapshot(repo))throw new Error('Arquitetura: fonte alterado desde a análise; reavaliar baseline antes da migração');const text=JSON.stringify(current.action,null,2)+'\n';const path=contained(repo,current.path);
 if(existsSync(path)){if(readFileSync(path,'utf8')!==text)throw new Error('plano de ação existente diverge; preserve histórico');return {status:'unchanged',path:current.path};}
 if(dryRun)return {status:'planned',path:current.path,tasks:current.action.tasks};
 mkdirSync(dirname(path),{recursive:true});atomicFileWrite(path,text,{exclusive:true});return {status:'prepared',path:current.path,tasks:current.action.tasks};
}
export function actionPlan(repo){const current=approvedSDD(repo);const stored=sddRead(repo,current.path).value;if(JSON.stringify(stored)!==JSON.stringify(current.action))throw new Error('plano de ação alterado ou obsoleto');return current;}
export function sddDelegation({repo,id}){
 const {action,plan,state}=actionPlan(repo);const task=action.tasks.find(task=>task.id===id);if(!task)throw new Error('tarefa SDD ausente');
 return {schema_version:1,task_id:`sdd-${action.epoch.slice(0,12)}-${fingerprint(id).slice(0,20)}`,objective:task.deliverables.join('; '),business_context:plan.specification_path,technical_context:plan.design_path,scope:task.write_files,out_of_scope:plan.out_of_scope,assigned_agent:task.owner,supporting_agents:[],required_inputs:[plan.specification_path,plan.design_path,...(state.architecture_path?[state.architecture_path]:[])],expected_deliverables:task.deliverables,constraints:[],file_ownership:{read:task.read_files,write:task.write_files},risks:plan.risks,acceptance_criteria:plan.phases.find(phase=>phase.id===task.phase_id).acceptance_criteria,validation_commands:task.validation_commands,evidence_required:task.test_paths,deadline_or_priority:'normal',human_gate:'none',experience_impact:task.experience_impact??{classification:'unknown',rationale:'Impacto de experiência deve ser classificado no plano aprovado.'},sdd:{plan_sha256:action.plan_sha256,task_id:id,...(task.architecture_impact?{architecture_impact:task.architecture_impact}:{}),...(task.dotnet_package_source_sha256?{dotnet_package_source_sha256:task.dotnet_package_source_sha256}:{})}};
}
export function receiptPath(action,id){return `qa-artifacts/sdd/${action.epoch}/${fingerprint(id)}.json`;}
export function verifyReceipt(repo,action,id,seen=new Set()){
 if(seen.has(id))return;
 seen.add(id);
 const task=action.tasks.find(task=>task.id===id);if(!task)throw new Error('checkpoint de tarefa desconhecida');
 for(const dependency of task.depends_on)verifyReceipt(repo,action,dependency,seen);
 const receipt=sddRead(repo,receiptPath(action,id)).value;
 const delegation=sddDelegation({repo,id});
 if(receipt.plan_sha256!==action.plan_sha256||receipt.approval_sha256!==action.approval_sha256||receipt.task_id!==id||receipt.run_id!==delegation.task_id)throw new Error('checkpoint SDD divergente');
 const run=sddRead(repo,`qa-artifacts/loops/${receipt.run_id}/state.json`);
 if(run.value.phase!=='business'||!isDeepStrictEqual(run.value.delegation,delegation))throw new Error('execução de checkpoint diverge da tarefa SDD de negócio');
 if(fingerprint(run.text)!==receipt.run_sha256||run.value.status!=='ready_for_delivery')throw new Error('execução de checkpoint SDD alterada');
 if(receipt.candidate_sha256!==run.value.engineering?.candidate_sha256||receipt.candidate_sha256!==fingerprint(run.value.engineering?.files)||!Array.isArray(run.value.baseline_files))throw new Error('candidato de checkpoint SDD divergente');
 const expectedEvidence=run.value.engineering?.reviews?.map(item=>({path:item.path,sha256:item.sha256}));
 const requiresUi=run.value.engineering?.required_reviews?.includes('ux_accessibility');
 if(!isDeepStrictEqual(receipt.evidence,expectedEvidence)||!expectedEvidence?.length||run.value.engineering.validation?.status!=='passed'||run.value.engineering.validation?.execution_mode!==(requiresUi?'isolated':'host_controlled')||run.value.engineering.validation?.isolation!==(requiresUi?'verified':'unverified'))throw new Error('checkpoint sem evidências consistentes');
 const engineering=run.value.engineering,validation=engineering.validation;
 verifyOracleAppend(repo,run.value);
 if(engineering.required_reviews?.includes('ux_accessibility')&&(!uiExecutionMatchesState(validation.ui_execution,run.value)||!verifyUiAuthorizationArchive(contained(repo,'qa-artifacts/loops/'+receipt.run_id),validation.ui_execution)||!['ui_build','ui_browser','ui_accessibility'].every(id=>validation.checks?.some(check=>check.id===id&&check.code===0))))throw new Error('checkpoint sem execução UI isolada vinculada');
 if(validation.candidate_sha256!==receipt.candidate_sha256||!Array.isArray(run.value.oracle_files)||validation.oracle_sha256!==fingerprint(run.value.oracle_files))throw new Error('checkpoint sem vínculo de oráculos');
 for(const item of run.value.oracle_files){
  try{if(fingerprint(readFileSync(contained(contained(repo,`qa-artifacts/loops/${receipt.run_id}/oracles`),item.path)))!==item.sha256)throw new Error();}
  catch{throw new Error('oráculo histórico ausente ou alterado');}
 }
 if(!task.test_paths.every(path=>validation.test_files?.some(item=>item.path===path&&item.sha256===engineering.files.find(file=>file.path===path)?.sha256&&(!engineering.required_reviews?.includes('ux_accessibility')||Number.isSafeInteger(item.test_count)&&item.test_count>0))))throw new Error('checkpoint sem atestação de testes previstos');
 for(const item of engineering.reviews)if(!verifyNativeReviewRecord(repo,run.value,item))throw Error('parecer nativo histórico divergente');
 for(const item of receipt.evidence??[])if(fingerprint(readFileSync(contained(repo,item.path)))!==item.sha256)throw new Error('evidência de checkpoint alterada');
 return receipt;
}
export function assertSDDTask({repo,delegation,phase,starting=false}){
 if(phase!=='business'||!sddRequired(repo))return;
 const {action}=actionPlan(repo);
 const architecture=architectureCurrent(repo);
 if(starting&&architecture?.decision.mode==='evolution'&&!architectureEstablished(repo,architecture.decision)&&!action.tasks.some(task=>existsSync(contained(repo,`qa-artifacts/loops/${sddDelegation({repo,id:task.id}).task_id}/state.json`)))&&architecture.decision.migration.baseline_sha256!==architectureSourceSnapshot(repo))throw new Error('Arquitetura: baseline alterado antes do início');
 if(delegation.sdd?.plan_sha256!==action.plan_sha256)throw new Error('tarefa exige vínculo ao plano SDD aprovado');
 const expected=sddDelegation({repo,id:delegation.sdd.task_id});
 if(!isDeepStrictEqual(delegation,expected))throw new Error('delegação diverge da tarefa aprovada no plano SDD');
 for(const dependency of action.tasks.find(task=>task.id===delegation.sdd.task_id).depends_on)verifyReceipt(repo,action,dependency);
 verifySDDFrontier(repo,action,starting?null:delegation);
}
export function sddStatus({repo}){
 if(!sddRequired(repo))return {status:'migration_required',workflow:'legacy-v1',sdd:false};
 const {action,path,plan}=actionPlan(repo);const completed=[];
 for(const task of action.tasks)if(existsSync(contained(repo,receiptPath(action,task.id)))){verifyReceipt(repo,action,task.id);completed.push(task.id);}
 verifySDDFrontier(repo,action);
 const phases=plan.phases.map(phase=>({id:phase.id,completed:action.tasks.filter(task=>task.phase_id===phase.id).every(task=>completed.includes(task.id))}));
 const writer=readWriter(repo);
 const ready=action.tasks.filter(task=>{if(completed.includes(task.id)||!task.depends_on.every(id=>completed.includes(id)))return false;const id=sddDelegation({repo,id:task.id}).task_id;try{if(existsSync(contained(repo,'qa-artifacts/loops/'+id+'/writer-transfer-pending.json')))return false;if(writer&&!writerMatches(repo,id,writer))return false;verifyTransferredWriter(repo,id,writer,{recordArrival:false});return true;}catch{return false;}}).map(task=>task.id);
 const projectState=sddRead(repo,'references/project-state.json').value;
 const status=completed.length===action.tasks.length?'completed':'in_progress';
 const activePhase=phases.find(phase=>!phase.completed)?.id??'completed';
 return {status,path,completed,phases,ready,project_progress:{source:'references/project-state.json + approved SDD plan/checkpoints',scope_status:projectState.scope_status,plan_gate:projectState.plan_gate,active_phase:activePhase,business_implementation:status==='completed'?'completed':ready.length?'ready':'blocked'},capability_recommendations:capabilityRecommendationsStatus({repo})};
}

export function verifySDDFrontier(repo,action,delegation){
 const receipts=action.tasks.filter(task=>existsSync(contained(repo,receiptPath(action,task.id)))).map(task=>verifyReceipt(repo,action,task.id));
 if(!receipts.length)return;
 const edges=receipts.map(receipt=>{const run=sddRead(repo,`qa-artifacts/loops/${receipt.run_id}/state.json`).value;return [fingerprint(run.baseline_files),receipt.candidate_sha256];});
 const latest={candidate_sha256:checkpointFrontier(edges)};
 const current=inventory(repo);if(fingerprint(current)===latest.candidate_sha256)return;
 const candidates=delegation?[delegation]:action.tasks.filter(task=>!receipts.some(receipt=>receipt.task_id===task.id)).map(task=>sddDelegation({repo,id:task.id}));
 for(const task of candidates){
  const path=`qa-artifacts/loops/${task.task_id}/state.json`;if(!existsSync(contained(repo,path)))continue;
  const run=sddRead(repo,path).value;
  if(!run.baseline_files||fingerprint(run.baseline_files)!==latest.candidate_sha256)continue;
  if(!isDeepStrictEqual(run.delegation,task))continue;
  if(changes(run.baseline_files,current).every(path=>owns(task.file_ownership.write,path)))return;
 }
 throw new Error('checkpoint SDD histórico não valida alterações atuais; retome tarefa autorizada ou replaneje');
}

// Use verified execution inventories, never caller-authored checkpoint timestamps.
export function checkpointFrontier(edges){
 const nodes=new Set(edges.flat());const outgoing=new Map([...nodes].map(node=>[node,new Set()]));const adjacent=new Map([...nodes].map(node=>[node,new Set()]));
 for(const [from,to] of edges){adjacent.get(from).add(to);adjacent.get(to).add(from);if(from!==to)outgoing.get(from).add(to);}
 const visited=new Set(),active=new Set();
 function visit(node){if(active.has(node))throw new Error('checkpoints SDD cíclicos exigem reconciliação e nova validação');if(visited.has(node))return;active.add(node);for(const next of outgoing.get(node))visit(next);active.delete(node);visited.add(node);}
 for(const node of nodes)visit(node);
 const connected=new Set();function connect(node){if(connected.has(node))return;connected.add(node);for(const next of adjacent.get(node))connect(next);}
 if(nodes.size)connect(nodes.values().next().value);
 const tips=[...nodes].filter(node=>!outgoing.get(node).size);
 if(connected.size!==nodes.size||tips.length!==1)throw new Error('checkpoints SDD divergentes exigem reconciliação e nova validação');
 return tips[0];
}


// Advisory comparison, not migration or acceptance. The authoritative frontier
// and receipt verification still run unchanged before implementation/delivery.
export function sddResumeDiagnosis({repo}){
 const result={schema_version:1,status:'records_unverified',checkpoints_verified:0,scope:'local_records_only'};
 try{
  const {action}=actionPlan(repo);
  result.plan_sha256=action.plan_sha256;
  result.approval_sha256=action.approval_sha256;
  const receipts=[];
  for(const task of action.tasks)if(existsSync(contained(repo,receiptPath(action,task.id))))receipts.push(verifyReceipt(repo,action,task.id));
  result.checkpoints_verified=receipts.length;
  let reference;
  if(receipts.length){
   const runs=receipts.map(item=>sddRead(repo,`qa-artifacts/loops/${item.run_id}/state.json`).value);
   const tip=checkpointFrontier(runs.map(run=>[fingerprint(run.baseline_files),run.engineering.candidate_sha256]));
   reference=runs.find(run=>run.engineering.candidate_sha256===tip).engineering.files;
   result.reference_kind='verified_checkpoint';
  }else{
   const localRuns=[];
   for(const task of action.tasks){
    const delegation=sddDelegation({repo,id:task.id});
    const path=`qa-artifacts/loops/${delegation.task_id}/state.json`;
    if(!existsSync(contained(repo,path)))continue;
    const run=sddRead(repo,path).value;
    if(run.phase!=='business'||!isDeepStrictEqual(run.delegation,delegation)||!Array.isArray(run.baseline_files))throw new Error();
    localRuns.push(run);
   }
   if(localRuns.length===0){result.current_sha256=fingerprint(inventory(repo));result.status='no_local_history';return result;}
   const baseline=localRuns[0].baseline_files;
   if(!localRuns.every(run=>isDeepStrictEqual(run.baseline_files,baseline))) {result.status='reconciliation_required';return result;}
   reference=baseline;
   result.reference_kind='recorded_run_baseline';
  }
  const current=inventory(repo);
  result.current_sha256=fingerprint(current);
  result.reference_sha256=fingerprint(reference);
  result.areas=inventoryChangeSummary(reference,current);
  if(result.current_sha256===result.reference_sha256){
   result.status=receipts.length?'matches_checkpoint':'matches_baseline';return result;
  }
  // The existing gate determines whether an authorized task may evolve a
  // checkpoint; with no checkpoint a recorded baseline alone cannot prove delivery.
  if(receipts.length){
   try{verifySDDFrontier(repo,action);result.status='authorized_task_changes';}
   catch{result.status='reconciliation_required';}
  }else result.status='baseline_changes_unverified';
 }catch{}
 return result;
}


// A durable lease covers the entire SDD implementation increment, not just the
// duration of one CLI call. Its path is anchored in the actual source so two
// management workspaces attached to that source cannot acquire it independently.
function writerPath(repo){return contained(sourceRoot(repo),'.planejatech/sdd-writer.json');}
function writerIdentity(repo,id){
 const canonical=realpathSync.native(repo);
 // Only store a digest: identical copied plans/link manifests do not make
 // separate management roots the same writer. A moved root requires reconciliation.
 const manager=fingerprint(process.platform==='win32'?canonical.replace(/\\/g,'/').toLowerCase():canonical);
 return {schema_version:2,run_id:id,source_binding_sha256:sourceBinding(repo)??null,manager_sha256:manager};
}
function readWriter(repo){
 const path=writerPath(repo);if(!existsSync(path))return null;
 const stat=lstatSync(path);if(!stat.isFile()||stat.size>4096)throw new Error('registro de escritor inválido');
 const writer=JSON.parse(readFileSync(path,'utf8'));
 if(writer.schema_version!==2||!(/^[a-f0-9]{64}$/.test(writer.manager_sha256??''))||typeof writer.run_id!=='string'||!/^sdd-[a-f0-9]{12}-[a-f0-9]{20}$/.test(writer.run_id))throw new Error('registro de escritor inválido');
 return writer;
}
function writerMatches(repo,id,active){
 if(!active)return false;
 const {transfer_receipt,transfer_receipt_sha256,...identity}=active;
 return isDeepStrictEqual(identity,writerIdentity(repo,id));
}
function transferHistory(repo,id){
 const dir=contained(repo,'qa-artifacts/loops/'+id);
 return existsSync(dir)?readdirSync(dir).filter(name=>/^writer-transfer-[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(name)):[];
}
const sha256Value=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('|')===[...keys].sort().join('|');
const shortText=(value,max=1000)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value);
const isoTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T.*Z$/.test(value)&&Number.isFinite(Date.parse(value));
function verifyEphemeralRecoveryEvidence({evidence,approval,state,stateSha,from,sourceLeaseBytes,targetManagerSha}){
 const e=evidence,a=approval;
 const evidenceKeys=['schema_version','kind','run_id','job_url','artifact_url','source_commit','artifact_sha256','encrypted_backup_sha256','state_sha256','candidate_sha256','source_manager_sha256','source_lease_sha256','platform','runner','job_status','job_conclusion','completed_at','observed_at','verified_by','source_terminated','exclusive_restore'];
 const job=typeof e?.job_url==='string'&&e.job_url.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/actions\/runs\/(\d+)\/job\/(\d+)$/);
 const artifact=typeof e?.artifact_url==='string'&&e.artifact_url.match(/^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/actions\/runs\/(\d+)\/artifacts\/(\d+)$/);
 if(!exactKeys(e,evidenceKeys)||e.schema_version!==1||e.kind!=='operator_verified_github_hosted_job'||!job||!artifact||job[1]!==artifact[1]||job[2]!==artifact[2]||!/^[a-f0-9]{40}$/.test(e.source_commit??'')||!sha256Value(e.artifact_sha256)||!sha256Value(e.encrypted_backup_sha256)||e.run_id!==state.id||e.state_sha256!==stateSha||e.candidate_sha256!==state.engineering?.candidate_sha256||e.source_manager_sha256!==from.manager_sha256||e.source_lease_sha256!==fingerprint(sourceLeaseBytes)||!isDeepStrictEqual(JSON.parse(sourceLeaseBytes),from)||e.platform!=='linux'||!['ubuntu-22.04','ubuntu-24.04'].includes(e.runner)||e.job_status!=='completed'||e.job_conclusion!=='success'||e.source_terminated!==true||e.exclusive_restore!==true||!shortText(e.verified_by,100)||!isoTime(e.completed_at)||!isoTime(e.observed_at)||Date.parse(e.observed_at)<Date.parse(e.completed_at)||Date.parse(e.observed_at)>Date.now())throw Error('evidência de recuperação efêmera inválida ou divergente');
 const approvalKeys=['schema_version','mode','approved_by','source_reference','approved_at','run_id','revision','state_sha256','candidate_sha256','target_manager_sha256','evidence_sha256'];
 if(!exactKeys(a,approvalKeys)||a.schema_version!==1||a.mode!=='ephemeral_writer_recovery_v1'||!shortText(a.approved_by,100)||!shortText(a.source_reference)||!isoTime(a.approved_at)||Date.parse(a.approved_at)<Date.parse(e.observed_at)||Date.parse(a.approved_at)>Date.now()||a.run_id!==state.id||a.revision!==state.revision||a.state_sha256!==stateSha||a.candidate_sha256!==state.engineering?.candidate_sha256||a.target_manager_sha256!==targetManagerSha||a.evidence_sha256!==fingerprint(e))throw Error('aprovação da recuperação não corresponde à evidência, estado e destino');
 assertSanitized(JSON.stringify({evidence:e,approval:a}));
}
function verifyArchivedTransfer(repo,id,active,{seen=new Set(),historical=false}={}){
 const history=transferHistory(repo,id);
 if(!active?.transfer_receipt){if(!historical&&history.length)throw Error('transferência de escritor sem lease vinculado');return null;}
 if(seen.size>=32||seen.has(active.transfer_receipt))throw Error('cadeia de transferência inválida');seen.add(active.transfer_receipt);
 if(!history.includes(active.transfer_receipt)||!(/^[a-f0-9]{64}$/.test(active.transfer_receipt_sha256)))throw Error('recibo de transferência ausente');
 const dir=contained(repo,'qa-artifacts/loops/'+id);
 const record=sddRead(repo,'qa-artifacts/loops/'+id+'/'+active.transfer_receipt);
 const receipt=record.value, {transfer_receipt,transfer_receipt_sha256,...identity}=active;
 if(fingerprint(record.text)!==transfer_receipt_sha256||receipt.run_id!==id||receipt.schema_version!==1||receipt.status!=='transferred'||!isDeepStrictEqual(receipt.to,identity)||receipt.platform!==process.platform||receipt.approval?.target_manager_sha256!==identity.manager_sha256||receipt.approval?.state_sha256!==receipt.state_sha256||receipt.approval?.run_id!==id)throw Error('recibo de transferência divergente');
 const archivedState=contained(dir,active.transfer_receipt.replace(/\.json$/,'.state.json'));
 const prior=readFileSync(archivedState);if(fingerprint(prior)!==receipt.state_sha256)throw Error('estado de transferência histórico divergente');
 const original=JSON.parse(prior);
 if(original.revision!==receipt.approval.revision||original.engineering?.candidate_sha256!==receipt.approval.candidate_sha256||original.id!==id)throw Error('estado de transferência não vinculado');
 const arrival=contained(dir,active.transfer_receipt.replace(/\.json$/,'.arrived.json'));
 const expected={schema_version:1,run_id:id,receipt_sha256:transfer_receipt_sha256,state_sha256:receipt.state_sha256,manager_sha256:identity.manager_sha256};
 if(receipt.from?.run_id!==id||receipt.from.source_binding_sha256!==identity.source_binding_sha256||receipt.from.manager_sha256===identity.manager_sha256)throw Error('origem de transferência divergente');
 if(receipt.recovery||receipt.approval?.mode==='ephemeral_writer_recovery_v1'){
  if(process.platform!=='linux'||receipt.from.source_binding_sha256!==null||receipt.from.transfer_receipt||!receipt.recovery)throw Error('recuperação de escritor inválida');
  const oldLeasePath=contained(dir,active.transfer_receipt.replace(/\.json$/,'.source-lease.json')),oldLeaseStat=lstatSync(oldLeasePath);
  if(!oldLeaseStat.isFile()||oldLeaseStat.size>4096)throw Error('lease de origem da recuperação inválido');
  const oldLease=readFileSync(oldLeasePath);
  verifyEphemeralRecoveryEvidence({evidence:receipt.recovery,approval:receipt.approval,state:original,stateSha:receipt.state_sha256,from:receipt.from,sourceLeaseBytes:oldLease,targetManagerSha:identity.manager_sha256});
 }

 if(receipt.from.transfer_receipt)verifyArchivedTransfer(repo,id,receipt.from,{seen,historical:true});
 if(historical&&(!existsSync(arrival)||!isDeepStrictEqual(JSON.parse(readFileSync(arrival,'utf8')),expected)))throw Error('chegada histórica de transferência ausente ou divergente');
 return {dir,receipt,arrival,original,expected};
}
function verifyTransferredWriter(repo,id,active,{recordArrival=true}={}){
 const archive=verifyArchivedTransfer(repo,id,active);if(!archive)return;
 const {dir,receipt,arrival,original,expected}=archive;
 const current=readFileSync(contained(dir,'state.json')),revision=JSON.parse(current).revision;
 if(existsSync(arrival)){
  if(!isDeepStrictEqual(JSON.parse(readFileSync(arrival,'utf8')),expected)||revision<original.revision||revision===original.revision&&fingerprint(current)!==receipt.state_sha256)throw Error('chegada de transferência divergente');
 }else {
  if(fingerprint(current)!==receipt.state_sha256||fingerprint(inventory(repo))!==original.engineering?.candidate_sha256)throw Error('estado/candidato de transferência divergente');
  for(const row of original.oracle_files??[])if(fingerprint(readFileSync(contained(contained(dir,'oracles'),row.path)))!==row.sha256)throw Error('oráculo de transferência divergente');
  if(recordArrival)atomicFileWrite(arrival,JSON.stringify(expected)+'\n',{exclusive:true});
 }
}
export function claimSDDWriter({repo,delegation,phase}){
 if(phase!=='business'||!sddRequired(repo))return;
 const {action}=actionPlan(repo);
 const task=action.tasks.find(item=>item.id===delegation.sdd?.task_id);
 if(!task)throw new Error('escritor sem tarefa SDD');
 const id=delegation.task_id;
 // A completed task may be inspected idempotently, but must never start another write.
 if(existsSync(contained(repo,receiptPath(action,task.id))))throw new Error('tarefa SDD já concluída; escritor não pode ser reaberto');
 const active=readWriter(repo),expected=writerIdentity(repo,id);
 if(existsSync(contained(repo,'qa-artifacts/loops/'+id+'/writer-transfer-pending.json')))throw new Error('transferência de escritor pendente; preserve a reserva e reconcilie');
 if(active){
  if(!writerMatches(repo,id,active))throw new Error('outro escritor SDD ativo; conclua ou reconcilie a execução antes de iniciar');
  verifyTransferredWriter(repo,id,active);return;
 }
 verifyTransferredWriter(repo,id,null);
 // Pre-lease historical runs cannot silently be abandoned in the same plan.
 for(const other of action.tasks){
  if(other.id===task.id||existsSync(contained(repo,receiptPath(action,other.id))))continue;
  const run=sddDelegation({repo,id:other.id});
  if(existsSync(contained(repo,`qa-artifacts/loops/${run.task_id}/state.json`)))throw new Error('outro escritor SDD registrado; reconcilie a execução antes de iniciar');
 }
 const path=writerPath(repo);mkdirSync(dirname(path),{recursive:true});
 try{atomicFileWrite(path,JSON.stringify(expected)+'\n',{exclusive:true});}
 catch(error){if(error.code!=='EEXIST'||!isDeepStrictEqual(readWriter(repo),expected))throw new Error('outro escritor SDD ativo ou registro indisponível');}
}
export function releaseSDDWriter(repo,id){
 const active=readWriter(repo);
 if(writerMatches(repo,id,active)){verifyTransferredWriter(repo,id,active);unlinkSync(writerPath(repo));}
}

// A controlled move of an unlinked management workspace; the sender is fenced
// before the destination can act. This is not a distributed lock or a proof
// that another machine is inaccessible. The operator must transfer one copy.
export function transferSDDWriter({repo,id,stateSha,targetManagerSha,approval}){
 const active=readWriter(repo),expected=writerIdentity(repo,id);
 if(sourceBinding(repo)||!active||!writerMatches(repo,id,active)||targetManagerSha===expected.manager_sha256||!(/^[a-f0-9]{64}$/.test(targetManagerSha)))throw Error('escritor ou destino de transferência inválido');
 const runDir=contained(repo,'qa-artifacts/loops/'+id),statePath=contained(runDir,'state.json');
 if(fingerprint(readFileSync(statePath))!==stateSha)throw Error('estado alterado antes da transferência');
 const pending=contained(runDir,'writer-transfer-pending.json');
 const history=contained(runDir,'writer-transfer-'+stateSha+'-'+targetManagerSha+'.json');
 if(existsSync(pending)||existsSync(history))throw Error('transferência de escritor já registrada; reconcilie');
 verifyTransferredWriter(repo,id,active);
 const target={...expected,manager_sha256:targetManagerSha};
 const receipt={schema_version:1,status:'transferred',run_id:id,state_sha256:stateSha,platform:process.platform,from:active,to:target,approval,recorded_at:new Date().toISOString()};
 const text=JSON.stringify(receipt,null,2)+'\n';
 atomicFileWrite(pending,text,{exclusive:true});
 const filename=history.split(/[\\/]/).at(-1);
 atomicFileWrite(contained(runDir,filename.replace(/\.json$/,'.state.json')),readFileSync(statePath),{exclusive:true});
 // The old manager is no longer authorized before any transport archive is made.
 atomicFileWrite(writerPath(repo),JSON.stringify({...target,transfer_receipt:filename,transfer_receipt_sha256:fingerprint(text)})+'\n');
 atomicFileWrite(history,text,{exclusive:true});
 unlinkSync(pending);
 return receipt;
}


// Explicit recovery from ONE verified, terminal GitHub-hosted Linux backup.
// The operator observes provider/job termination and verifies the archive
// outside this local CLI; this is not a provider-signed receipt or a global lock.
// No resurrection of incomplete runs, no automatic lease reset or revalidation.
export function recoverEphemeralSDDWriter({repo,id,state,approval,evidence}){
 if(process.platform!=='linux'||sourceBinding(repo))throw Error('recuperação efêmera exige gestão local Linux não vinculada');
 const active=readWriter(repo),target=writerIdentity(repo,id);
 if(!active||active.source_binding_sha256!==null||active.run_id!==id||active.manager_sha256===target.manager_sha256||active.transfer_receipt||active.transfer_receipt_sha256||transferHistory(repo,id).length)throw Error('escritor de recuperação indisponível ou já transferido');
 const runDir=contained(repo,'qa-artifacts/loops/'+id),statePath=contained(runDir,'state.json');
 const stateBytes=readFileSync(statePath),stateSha=fingerprint(stateBytes),original=JSON.parse(stateBytes);
 if(!isDeepStrictEqual(state,original)||original.phase!=='business'||!original.delegation?.sdd||original.status!=='review_pending'||original.engineering?.operation||original.engineering?.native_review||original.engineering?.reviews?.length||original.engineering?.review_attempts?.length||pendingUiDockerJournal(runDir)||original.engineering?.validation?.status!=='passed'||original.engineering?.validation?.environment?.platform!=='linux'||original.engineering.candidate_sha256!==fingerprint(inventory(repo)))throw Error('estado de recuperação inválido ou candidato divergente');
 assertSDDTask({repo,delegation:original.delegation,phase:original.phase});
 const v=original.engineering.validation;
 if(v.candidate_sha256!==original.engineering.candidate_sha256||v.oracle_sha256!==fingerprint(original.oracle_files??[])||v.profile_sha256!==original.engineering.profile_sha256||!Array.isArray(v.checks)||!v.checks.length||v.checks.some(check=>check.code!==0)||original.engineering.required_reviews.includes('ux_accessibility')&&(!uiExecutionMatchesState(v.ui_execution,original)||!verifyUiAuthorizationArchive(runDir,v.ui_execution)))throw Error('validação de recuperação divergente');
 for(const row of original.oracle_files??[])if(fingerprint(readFileSync(contained(contained(runDir,'oracles'),row.path)))!==row.sha256)throw Error('oráculo da recuperação divergente');
 const oldLease=readFileSync(writerPath(repo));
 verifyEphemeralRecoveryEvidence({evidence,approval,state:original,stateSha,from:active,sourceLeaseBytes:oldLease,targetManagerSha:target.manager_sha256});
 const pending=contained(runDir,'writer-transfer-pending.json'),history=contained(runDir,'writer-transfer-'+stateSha+'-'+target.manager_sha256+'.json');
 if(existsSync(pending)||existsSync(history))throw Error('recuperação de escritor já registrada; reconcilie');
 const receipt={schema_version:1,status:'transferred',run_id:id,state_sha256:stateSha,platform:process.platform,from:active,to:target,approval,recovery:evidence,recorded_at:new Date().toISOString()};
 const text=JSON.stringify(receipt,null,2)+'\n',filename=history.split(/[\\/]/).at(-1);
 atomicFileWrite(pending,text,{exclusive:true});
 atomicFileWrite(contained(runDir,filename.replace(/\.json$/,'.state.json')),stateBytes,{exclusive:true});
 atomicFileWrite(contained(runDir,filename.replace(/\.json$/,'.source-lease.json')),oldLease,{exclusive:true});
 if(fingerprint(readFileSync(statePath))!==stateSha||fingerprint(readFileSync(writerPath(repo)))!==fingerprint(oldLease)||fingerprint(inventory(repo))!==original.engineering.candidate_sha256)throw Error('estado de recuperação mudou; preserve journal pendente');
 atomicFileWrite(writerPath(repo),JSON.stringify({...target,transfer_receipt:filename,transfer_receipt_sha256:fingerprint(text)})+'\n');
 atomicFileWrite(history,text,{exclusive:true});
 unlinkSync(pending);
 verifyTransferredWriter(repo,id,{...target,transfer_receipt:filename,transfer_receipt_sha256:fingerprint(text)});
 return receipt;
}
