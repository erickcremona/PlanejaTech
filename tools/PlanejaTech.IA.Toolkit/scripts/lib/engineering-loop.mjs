import {createNativePackage,reserveNativeBatch,verifyNativeResponses,recordNativeResponse,verifyNativeReviewRecord,recordNativeProbeFailure} from './native-review.mjs';
import {sourceRoot,sourceFile,linkedProject,interfaceSourcePath} from './project-locations.mjs';
import {assertSDDTask,sddRequired,claimSDDWriter,transferSDDWriter,recoverEphemeralSDDWriter} from './sdd-workflow.mjs';
import { inspectDesign } from './interface-design.mjs';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { inventory, fingerprint, changes, owns } from './candidate.mjs';
import { inspectTask, taskPaths, persist, snapshot } from './task-loop.mjs';
import { validateAgainstSchema, loadSchema, validateContract } from './contracts.mjs';
import { precheck } from './governance.mjs';
import { checkPolicy } from './policy.mjs';
import { dispatch } from './dispatcher.mjs';
import { checkProvider } from './providers.mjs';
import { contained, assertNoLinks, assertSanitized, reviewVisualDiagnostic } from './paths.mjs';
import { inspectInterface } from './interface-profile.mjs';
import { validateIsolated, VALIDATION_INVENTORY_LIMITS } from './isolated-validation.mjs';
import { evaluateUxGate } from './ux-gate.mjs';
import {validUiExecution,uiExecutionMatchesState,archiveUiAuthorization,verifyUiAuthorizationArchive,pendingUiDockerJournal} from './ui-isolated-linux.mjs';

const limits = Object.freeze({ attempts: 3, corrections: 2, active_ms: 600000 });
const profiles = ['node-tests-v1', 'dotnet-offline-v1','dotnet-mstest-offline-v1'];
const dotnetProfile = profile => profile === 'dotnet-offline-v1' || profile === 'dotnet-mstest-offline-v1';
function approvedDotnetSource(repo,state,profile) {
  if(!dotnetProfile(profile))return undefined;
  const sha=state.delegation.sdd?.dotnet_package_source_sha256;
  const approved=state.phase==='business' && sddRequired(repo) && state.delegation.sdd;
  if(sha!==undefined&&(!approved||!/^[a-f0-9]{64}$/.test(sha)))throw new Error('Fonte .NET exige hash vinculado ao plano SDD aprovado');
  if(profile==='dotnet-mstest-offline-v1'&&(!approved||!sha||!state.delegation.evidence_required?.length||state.delegation.evidence_required.some(p=>!/(?:^|\/)tests?\/.+\.csproj$/i.test(p))))throw new Error('MSTest exige projetos de teste explícitos e fonte .NET no plano SDD aprovado');
  return sha?{path:contained(repo,'qa-artifacts/dotnet-packages/'+sha),sha256:sha}:undefined;
}
const executableChange = changed => changed.some(path => /\.(?:[cm]?[jt]sx?|[cm]?[jt]s|cs|py|go|rs|java|kt|kts|swift|rb|php|sh|ps1|sql|yml|yaml|toml|xml|json)$/i.test(path));
const documentationOnly = changed => changed.length > 0 && changed.every(path => /\.(?:md|mdx|txt|rst|adoc)$/i.test(path));
function requiredReviewTypes(repo,state,changed){
 const codeChanges=executableChange(changed)||Boolean(state.phase==='business'&&state.delegation.sdd?.plan_sha256&&sddRequired(repo));
 const securityPaths=changed.some(path=>/(?:^|\/)(?:security|auth|authorization|crypto|secrets?|privacy|governance|policy|risk)(?:\/|\.)|(?:package-lock|pnpm-lock|yarn\.lock|Directory\.Packages\.props)/i.test(path));
 const baseReviews=[...(codeChanges?['code']:[]),...(codeChanges||securityPaths?['security']:[])];
 const architectureImpact=state.delegation.sdd?.architecture_impact;
 const architectureReviews=[];
 if(architectureImpact){
  if(!['N0','N1','N2','N3','N4'].includes(architectureImpact.classification))throw new Error('impacto arquitetural precisa ser revalidado antes do candidato');
  if(['N2','N3','N4'].includes(architectureImpact.classification))architectureReviews.push('architecture');
  if(architectureImpact.signals?.includes('data_persistence'))architectureReviews.push('data');
 }
 const impact=state.delegation.experience_impact;
 if(impact?.classification==='unknown')throw new Error('impacto de UX precisa ser classificado antes do candidato');
 if(impact&&!['direct','indirect','not_applicable'].includes(impact.classification))throw new Error('classificação de impacto UX inválida');
 const registered=existsSync(contained(repo,'references/interface-profile.json'));
 if(!registered){
  if(linkedProject(repo)){
   const paths=[...new Set([...changed,...inventory(repo).map(item=>item.path)])];
   const signals=paths.some(interfaceSourcePath);
   const inlineUI=changed.some(path=>{
    if(!/\.(?:[cm]?[jt]s|cs|kt)$/i.test(path))return false;
    const full=sourceFile(repo,path);if(!existsSync(full))return false;
    const text=readFileSync(full,'utf8');return /(?:\bfrom\s*['"](?:react(?:['"/])|@angular\/|vue['"]|svelte(?:['"/]))|\b(?:require|import)\s*\(\s*['"](?:react(?:['"/])|@angular\/|vue['"]|svelte(?:['"/]))|\bReact\.createElement\b|\bMicrosoft\.Maui\b|\bRenderTreeBuilder\b|\bdocument\.(?:querySelector|createElement|getElementById)\b|<\/[A-Za-z][\w.:-]*\s*>|<[A-Za-z][\w.:-]*(?:\s[^<>]*)?\s*\/>)/i.test(text);
   });
   if(['direct','indirect'].includes(impact?.classification))throw new Error('impacto UX exige perfil de interface aprovado antes do candidato');
   if(changed.some(interfaceSourcePath)||inlineUI||signals&&changed.some(path=>/\.(?:[cm]?[jt]s|cs|kt|json)$/i.test(path)))throw new Error('interface existente exige classificação e perfil de interface aprovado antes do candidato');
  }

  if(state.assigned_agent==='ui-engineer')throw new Error('agente UI exige especialização aprovada');
  return [...baseReviews,...architectureReviews];
 }
 const meta=inspectInterface(repo);
 const changedUI=state.assigned_agent==='ui-engineer'||changed.some(path=>owns(meta.selection.source_roots,path));
 if(impact?.classification==='not_applicable'&&changedUI)throw new Error('impacto UX marcado como não aplicável diverge das alterações de interface');
 const affectsUI=changedUI||['direct','indirect'].includes(impact?.classification);
 if(affectsUI)inspectDesign(repo);
 return affectsUI?[...baseReviews,...architectureReviews,'ux_accessibility']:[...baseReviews,...architectureReviews];
}
function gate(repo, state) {
  validateContract('delegation', state.delegation);
  assertSDDTask({repo,delegation:state.delegation,phase:state.phase});
  if (fingerprint(state.delegation) !== state.delegation_sha256 || state.delegation.task_id !== state.id)
    throw new Error('delegação divergente');
  if (state.human_gate !== 'none' || precheck(repo, state.phase).status !== 'ready'
    || checkPolicy({ repo, action: state.phase === 'toolkit' ? 'implement_toolkit' : 'implement', agent: state.assigned_agent, phase: state.phase }).status !== 'allowed')
    throw new Error('gate ou política bloqueado');
}
function load(repo, id, expectedRevision,{allowNative=false}={}) {
  const state = inspectTask({ repo, id });
  if(pendingUiDockerJournal(taskPaths(repo,id).dir))throw Error('encerramento Docker não comprovado; preserve journal e staging');
  if(state.engineering?.native_review?.pending&&!allowNative)throw Error('reserva de revisão nativa pendente; preserve orçamento e pacote');
  if (state.revision !== expectedRevision) throw new Error('revisão divergente');
  if (!state.baseline_files || !state.delegation) throw new Error('registro legado: inicie nova tarefa com inventário');
  gate(repo, state);
  claimSDDWriter({repo,delegation:state.delegation,phase:state.phase});
  const { snapshot_matches, ...stored } = state;
  return stored;
}
function save(repo, state, type, reason) {
  state.revision++;
  state.events.push({ revision: state.revision, type, at: new Date().toISOString(), ...(reason?{reason}:{}) });
  validateAgainstSchema(loadSchema('task-run'), state);
  persist(taskPaths(repo, state.id), state);
  return state;
}
function acquire(repo, id) {
  const paths = taskPaths(repo, id);
  if (existsSync(paths.lock)) throw new Error('criação da tarefa ainda bloqueada');
  const lock = contained(paths.root, `${id}.transition.lock`);
  writeFileSync(lock, JSON.stringify({ id, pid: process.pid }), { flag: 'wx' });
  return () => unlinkSync(lock);
}
function current(repo, state) {
  return fingerprint(inventory(repo)) === state.engineering.candidate_sha256;
}
function remaining(state) {
  const left = limits.active_ms - state.engineering.spent_ms;
  if (left <= 0) throw new Error('orçamento esgotado');
  return Math.min(left, 120000);
}
export function acceptCandidate({ repo, id, expectedRevision, profile }) {
  const release = acquire(repo, id);
  try {
    if (!profiles.includes(profile)) throw new Error('perfil não suportado');
    const state = load(repo, id, expectedRevision);
    approvedDotnetSource(repo,state,profile);
    if (!['implementation_pending', 'correction_pending', 'validation_blocked', 'review_blocked', 'ready_for_delivery'].includes(state.status)) throw new Error('estado não permite candidato');
    const files = inventory(repo);
    const transition=state.architecture_oracle_transition;if(transition&&files.find(f=>f.path===transition.path)?.sha256!==transition.target_sha256)throw new Error('Candidato deve atualizar o oráculo arquitetural para o alvo aprovado');
    const changed = changes(state.baseline_files, files);
    if (changed.some(path => !owns(state.ownership.write, path))) throw new Error('alterações fora do ownership ou insumos alterados');
    const candidateHash = fingerprint(files);
    if (state.engineering?.history.includes(candidateHash)) throw new Error('candidato sem progresso ou repetido');
    if (state.engineering && (state.correction_count >= limits.corrections || state.attempts >= limits.attempts)) throw new Error('orçamento de correções esgotado');
    if (state.engineering) { remaining(state); state.correction_count++; }
    state.engineering = {
      version: 1, profile, profile_sha256: fingerprint(readFileSync(new URL('../../fabrica/validation-profiles.json', import.meta.url))),
      candidate_sha256: candidateHash, files, changed_files: changed,
      required_reviews: requiredReviewTypes(repo,state,changed), reviews: [], review_attempts: [], validation: null,
      history: [...(state.engineering?.history ?? []), candidateHash],
      spent_ms: state.engineering?.spent_ms ?? 0, automatic_executor: false
    };
    state.snapshot = snapshot(repo, { file_ownership: state.ownership });
    state.status = 'validation_pending';
    return save(repo, state, 'candidate_accepted');
  } finally { release(); }
}
function uiValidationChecks(repo,state){
 if(!state.engineering.required_reviews.includes('ux_accessibility'))return [];
 const meta=inspectInterface(repo);
 return meta.selection.platform==='web'?['ui_build','ui_browser','ui_accessibility']:['ui_build','ui_native'];
}
function validValidation(value, profile, extraChecks=[]) {
  if (value?.status === 'passed' && value.execution_mode === 'not_applicable' && value.isolation === 'not_applicable')
    return value.validation_kind === 'documentation_snapshot' && value.checks?.some(check => check.id === 'inventory' && check.code === 0);
  return value?.status === 'passed' && (extraChecks.length?value.execution_mode==='isolated'&&value.isolation==='verified'&&validUiExecution(value.ui_execution):value.execution_mode==='host_controlled'&&value.isolation==='unverified')
    && Array.isArray(value.checks) && value.checks.length > 0 && value.checks.every(check => check.code === 0)
    && ['inventory', 'frozen_oracles', 'host_controls', profile,...extraChecks].every(id => value.checks.some(check => check.id === id && check.code === 0))
    && (profile!=='dotnet-mstest-offline-v1'||Array.isArray(value.test_files)&&value.test_files.length>0&&value.test_files.every(item=>Number.isSafeInteger(item.test_count)&&item.test_count>0))
    && value.environment && typeof value.environment.platform === 'string' && typeof value.environment.runtime === 'string';
}
function sanitizeValidation(result, profile, extraChecks=[]) {
  const status = validValidation(result, profile, extraChecks) ? 'passed' : result?.status === 'failed' && ['host_controlled','isolated'].includes(result.execution_mode) ? 'failed' : 'blocked';
  const checks = Array.isArray(result?.checks) ? result.checks.slice(0, 50).map(item => ({ id: /^[a-z0-9_-]{1,80}$/.test(item.id) ? item.id : 'criterion', code: Number.isInteger(item.code) ? item.code : null })) : [];
  const kinds=new Set(['test_failure','file_or_hook_failure','incomplete_oracles','timeout','output_limit','host_execution_unavailable']);
  const names=new Set(['AssertionError','TypeError','ReferenceError','SyntaxError','RangeError','URIError','AggregateError','Error','unknown']);
  const codes=new Set(['ERR_TEST_FAILURE','ERR_ASSERTION','ERR_MODULE_NOT_FOUND','ERR_REQUIRE_ESM','ERR_INVALID_ARG_TYPE','ENOENT','EACCES','EPERM','ETIMEDOUT']);
  const diagnostics=Array.isArray(result?.diagnostics)?result.diagnostics.slice(0,10).flatMap(item=>{
    if(!item||typeof item.case_id!=='string'||!/^case-[a-f0-9]{16}$/.test(item.case_id)||!kinds.has(item.kind))return [];
    const file=typeof item.file==='string'&&item.file.length<=300&&!/[\x00-\x1f\x7f]/.test(item.file)&&!item.file.startsWith('/')&&!item.file.includes('\\')&&!item.file.split('/').includes('..')?item.file:null;
    return [{kind:item.kind,case_id:item.case_id,file,file_id:typeof item.file_id==='string'&&/^file-[a-f0-9]{16}$/.test(item.file_id)?item.file_id:null,
      error_name:names.has(item.error_name)?item.error_name:'unknown',error_code:codes.has(item.error_code)?item.error_code:null}];
  }):[];
  const restoreDependencies=result?.reason_code==='dotnet_restore_package_unavailable'&&Array.isArray(result?.restore_dependencies)?result.restore_dependencies.slice(0,5).flatMap(item=>{
    if(!item||!['NU1101','NU1102'].includes(item.code))return [];
    return [{code:item.code,...(typeof item.package_id==='string'&&/^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,78}[a-zA-Z0-9])?$/.test(item.package_id)?{package_id:item.package_id}:{}),
      ...(typeof item.requested_version==='string'&&item.requested_version.length<=64&&/^(?:[<>=\[\( ]*)\d+(?:\.\d+){0,3}(?:[-+][a-zA-Z0-9.-]+)?(?: *, *\d+(?:\.\d+){0,3}(?:[-+][a-zA-Z0-9.-]+)?)?[\]\)]?$/.test(item.requested_version)?{requested_version:item.requested_version}:{})}];
  }):[];
  if (result?.validation_kind === 'documentation_snapshot' && status === 'passed') return { status, validation_kind: result.validation_kind, test_files: [], reason_code: 'documentation_snapshot_current', isolation: 'not_applicable', execution_mode: 'not_applicable', checks, environment: { platform: process.platform, runtime: process.version } };
  return { status, ...(status==='passed'&&extraChecks.length?{ui_execution:{backend:result.ui_execution.backend,...(result.ui_execution.image_id?{image_id:result.ui_execution.image_id}:{}),isolation:result.ui_execution.isolation,cache_sha256:result.ui_execution.cache_sha256,browser_sha256:result.ui_execution.browser_sha256,source_manifest_sha256:result.ui_execution.source_manifest_sha256,source_approval_sha256:result.ui_execution.source_approval_sha256,source_evidence_sha256:result.ui_execution.source_evidence_sha256,frozen_dependencies_sha256:result.ui_execution.frozen_dependencies_sha256,candidate_dependencies_sha256:result.ui_execution.candidate_dependencies_sha256,frozen_dist_sha256:result.ui_execution.frozen_dist_sha256,candidate_dist_sha256:result.ui_execution.candidate_dist_sha256,inputs_sha256:result.ui_execution.inputs_sha256,oracles_sha256:result.ui_execution.oracles_sha256,frozen_test_files:result.ui_execution.frozen_test_files.map(({path,kind,sha256,test_count})=>({path,kind,sha256,test_count})),candidate_test_files:result.ui_execution.candidate_test_files.map(({path,kind,sha256,test_count})=>({path,kind,sha256,test_count}))}}:{}), test_files:Array.isArray(result?.test_files)?result.test_files.filter(item=>typeof item.path==='string'&&typeof item.sha256==='string').slice(0,2048).map(item=>({path:item.path,sha256:item.sha256,...(Number.isSafeInteger(item.test_count)&&item.test_count>0?{test_count:item.test_count}:{})})):[], ...(typeof result?.execution_started==='boolean'?{execution_started:result.execution_started}:{}), ...(diagnostics.length?{diagnostics}:{}), ...(restoreDependencies.length?{restore_dependencies:restoreDependencies}:{}), ...(result?.reason_code==='inventory_limit'?{inventory_limits:VALIDATION_INVENTORY_LIMITS}:{}), reason_code: typeof result?.reason_code === 'string' && /^[a-z0-9_]{1,100}$/.test(result.reason_code) ? result.reason_code : status === 'blocked' ? 'validation_unavailable_or_candidate_changed' : 'criteria_observed', isolation: status==='passed'&&extraChecks.length?'verified':'unverified', execution_mode: ['host_controlled','isolated'].includes(result?.execution_mode)?result.execution_mode:'unknown', checks,
    environment: { platform: typeof result?.environment?.platform === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(result.environment.platform) ? result.environment.platform : 'unknown', runtime: typeof result?.environment?.runtime === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(result.environment.runtime) ? result.environment.runtime : 'unknown' } };
}
export async function validateCandidate({ repo, id, expectedRevision, validator = validateIsolated }) {
  const release = acquire(repo, id);
  let preserveLock=false;
  try {
    const state = load(repo, id, expectedRevision);
    if (!['validation_pending', 'validation_blocked'].includes(state.status)) throw new Error('validação não permitida');
    if (!current(repo, state) || !inspectTask({ repo, id }).snapshot_matches) throw new Error('candidato ou insumos divergentes');
    if (state.attempts >= limits.attempts) throw new Error('orçamento de tentativas esgotado');
    if (fingerprint(readFileSync(new URL('../../fabrica/validation-profiles.json', import.meta.url))) !== state.engineering.profile_sha256) throw new Error('perfil alterado');
    const timeoutMs = remaining(state);
    const dotnetPackageSource=approvedDotnetSource(repo,state,state.engineering.profile);
    const extraChecks=uiValidationChecks(repo,state);
    state.status = 'validating'; state.attempts++;
    state.engineering.operation = { kind: 'validation', started_at: new Date().toISOString(), pid: process.pid };
    save(repo, state, 'validation_started');
    const started = performance.now();
    let observed;
    try {
      if (documentationOnly(state.engineering.changed_files)&&!(state.phase==='business'&&state.delegation.sdd?.plan_sha256&&sddRequired(repo))) {
        observed = { status: 'passed', validation_kind: 'documentation_snapshot', execution_mode: 'not_applicable', isolation: 'not_applicable', checks: [{ id: 'inventory', code: 0 }], environment: { platform: process.platform, runtime: process.version } };
      } else {
      const files = Object.fromEntries(state.engineering.files.filter(item => owns([...state.ownership.read, ...state.ownership.write], item.path)).map(item => [item.path, item.sha256]));
      // Legacy runs may have captured unrelated test files. Their historical
      // oracle manifest must not be shortened or represented as executed.
      if((state.oracle_files??[]).some(item=>!owns([...state.ownership.read,...state.ownership.write],item.path))){
        observed={status:'blocked',reason_code:'oracle_outside_ownership',execution_started:false};
      }else observed = await validator({ repo:sourceRoot(repo), files, profile: state.engineering.profile, timeoutMs, dotnetPackageSource, requiredUiChecks:extraChecks,uiFramework:extraChecks.length?inspectInterface(repo)?.selection?.framework:undefined, uiJournal:extraChecks.length?{root:taskPaths(repo,id).dir,run_id:id,candidate_sha256:state.engineering.candidate_sha256}:undefined, requestedTests:state.delegation.sdd||extraChecks.length?state.delegation.evidence_required:[], oracles: { root: contained(taskPaths(repo, id).dir, 'oracles'), files: Object.fromEntries((state.oracle_files ?? []).map(item => [item.path, item.sha256])) } });
      }
      if (observed?.status==='passed' && state.engineering.profile==='dotnet-mstest-offline-v1' && !state.delegation.evidence_required.every(path=>observed.test_files?.some(row=>row.path===path&&row.sha256===state.engineering.files.find(f=>f.path===path)?.sha256&&Number.isSafeInteger(row.test_count)&&row.test_count>0))) observed={...observed,status:'blocked',reason_code:'requested_tests_not_observed'};
      if(observed?.status==='passed'&&extraChecks.length&&(!uiExecutionMatchesState(observed.ui_execution,state)||!state.delegation.evidence_required.every(path=>observed.test_files?.some(row=>row.path===path&&row.sha256===state.engineering.files.find(file=>file.path===path)?.sha256&&Number.isSafeInteger(row.test_count)&&row.test_count>0)))) observed={...observed,status:'blocked',reason_code:'ui_evidence_invalid'};
      if(observed?.status==='passed'&&extraChecks.length)archiveUiAuthorization(sourceRoot(repo),taskPaths(repo,id).dir,observed.ui_execution);
      gate(repo, state);
      if (!current(repo, state) || !inspectTask({ repo, id }).snapshot_matches) observed = { status: 'blocked' };
    } catch { observed = { status: 'blocked' }; }
    if(extraChecks.length&&(observed?.reason_code==='ui_cleanup_unconfirmed'||pendingUiDockerJournal(taskPaths(repo,id).dir))){preserveLock=true;observed={status:'blocked',reason_code:'ui_cleanup_unconfirmed',execution_started:true,execution_mode:'isolated'};}
    state.engineering.spent_ms += Math.ceil(performance.now() - started);
    const blockedBeforeExecution = observed?.status === 'blocked' && observed?.execution_started === false;
    if (blockedBeforeExecution) state.attempts = Math.max(0, state.attempts - 1);
    if(!preserveLock)delete state.engineering.operation;
    const evidence = sanitizeValidation(observed, state.engineering.profile, extraChecks);
    state.engineering.validation = { ...evidence, candidate_sha256: state.engineering.candidate_sha256, oracle_sha256: fingerprint(state.oracle_files ?? []), profile_sha256: state.engineering.profile_sha256 };
    if(preserveLock){state.status='validating';return save(repo,state,'operation_interrupted');}
    state.status = evidence.status === 'passed' ? state.engineering.required_reviews.length ? 'review_pending' : 'ready_for_delivery' : evidence.status === 'failed' ? 'correction_pending' : 'validation_blocked';
    return save(repo, state, 'validation_finished');
  } finally { if(!preserveLock)release(); }
}
export async function reviewCandidate({ repo, id, expectedRevision, dispatcher = dispatch, providerProbe = checkProvider, files: requestedFiles }) {
  const release = acquire(repo, id);
  try {
    const state = load(repo, id, expectedRevision);
    if (!['review_pending', 'review_blocked'].includes(state.status) || state.engineering.validation?.status !== 'passed') throw new Error('validação observada exigida');
    if (!current(repo, state) || !inspectTask({ repo, id }).snapshot_matches) throw new Error('parecer ou candidato obsoleto');
    const reviewTypes=requiredReviewTypes(repo,state,state.engineering.changed_files);
    if (JSON.stringify(reviewTypes)!==JSON.stringify(state.engineering.required_reviews)) throw new Error('tipos de revisão divergentes');
    const files = [...new Set(requestedFiles ?? state.engineering.changed_files)].sort();
    if (state.engineering.changed_files.some(path => !files.includes(path)) || files.some(path => !owns([...state.ownership.read, ...state.ownership.write], path)))
      throw new Error('pacote deve cobrir todas as alterações e respeitar ownership');
    const hashes = Object.fromEntries(state.engineering.files.map(item => [item.path, item.sha256]));
    const removed = files.filter(path => !Object.hasOwn(hashes, path));
    if (removed.some(path => !state.baseline_files.some(item => item.path === path))) throw new Error('arquivo de revisão inexistente');
    const candidate = { sha256: state.engineering.candidate_sha256, hashes, removed };
    // Dispatcher bounds and sanitizes its package. Never silently truncate a review.
    if (!files.length || files.length > 80) throw new Error('pacote deve conter de 1 a 80 arquivos; reduza o ownership de leitura');
    if (state.engineering.review_attempts?.length) throw new Error('revisão já tentada para este candidato; repetição bloqueada');
    // An image cannot be silently converted to UTF-8 or omitted. Block
    // before review reservations/provider invocation; this is a capability
    // gap, not a failed review or an exhausted attempt.
    const visual=reviewVisualDiagnostic(sourceRoot(repo),files,candidate,state.provider);
    if(visual){
      state.status='review_blocked';
      return save(repo,state,'review_preflight_blocked',visual.reason_code);
    }
    const expectedPackageHash = fingerprint(files.map(path => ({ path, content: removed.includes(path) ? null : readFileSync(sourceFile(repo, path), 'utf8') })));
    state.engineering.reviews = [];
    state.status = 'reviewing';
    state.engineering.operation = { kind: 'review', started_at: new Date().toISOString(), pid: process.pid };
    remaining(state); save(repo, state, 'review_started');
    const started = performance.now();
    try {
      // Code/security share one immutable candidate; UX remains a later gate.
      const technical=reviewTypes.filter(type=>type!=='ux_accessibility');
      const batches=[];
      for(let index=0;index<technical.length;index+=2)batches.push(technical.slice(index,index+2));
      if(reviewTypes.includes('ux_accessibility'))batches.push(['ux_accessibility']);
      for(const types of batches){
        const jobs=types.map(type=>({type,task:{...structuredClone(state.delegation),task_id:`review-${fingerprint({id,candidate:state.engineering.candidate_sha256,type}).slice(0,32)}`,objective:type==='architecture'?'Revisar independentemente conformidade arquitetural, limites, decisões vinculadas, contratos e fitness functions aplicáveis.':type==='data'?'Revisar independentemente integridade, consistência, concorrência e migrações de dados.':state.delegation.objective,technical_context:type==='architecture'?`${state.delegation.technical_context}\nRevisão arquitetural do nível ${state.delegation.sdd?.architecture_impact?.classification}: confronte sinais, módulos, ADR/decisão, contratos, testes, riscos, rollback e arquivos alterados. Para N4, desafie premissas, falhas, compatibilidade e reversibilidade.`:type==='data'?`${state.delegation.technical_context}\nRevisão de dados: valide integridade, consistência, concorrência, isolamento, migração e recuperação.`:state.delegation.technical_context,assigned_agent:type==='code'||type==='architecture'?'code-reviewer':type==='security'?'security-reviewer':type==='data'?'data-migration-reviewer':'ux-accessibility-reviewer',file_ownership:{read:[...files],write:[]}}}));
        const timeLeft=limits.active_ms-state.engineering.spent_ms-Math.ceil(performance.now()-started);
        if(timeLeft<100)throw new Error('orçamento esgotado');
        if(dispatcher===dispatch){
          let unavailable=null;
          for(const {task}of jobs){
            const decision=checkPolicy({repo,action:'review',agent:task.assigned_agent,phase:state.phase});
            if(decision.status!=='allowed'){unavailable='review_policy_blocked';break;}
          }
          if(!unavailable){
            try{const result=await providerProbe(state.provider,undefined,{timeoutMs:Math.min(15000,timeLeft)});if(result.status!=='available')unavailable='review_provider_unavailable';}
            catch{unavailable='review_provider_unavailable';}
          }
          if(unavailable){state.status='review_blocked';delete state.engineering.operation;return save(repo,state,'review_preflight_blocked');}
        }
        // Persist every reservation before any child starts; interruption cannot replay peers.
        for(const {type,task}of jobs)state.engineering.review_attempts.push({type,task_id:task.task_id,candidate_sha256:state.engineering.candidate_sha256});
        persist(taskPaths(repo,id),state);
        const results=await Promise.allSettled(jobs.map(({type,task})=>Promise.resolve().then(()=>dispatcher({repo,task,reviewType:type,candidate:structuredClone(candidate),phase:state.phase,provider:state.provider,files:[...files],timeoutMs:Math.min(120000,timeLeft)}))));
        // The transition lock is held until all children have settled, even after failure.
        gate(repo,state);
        if(!current(repo,state)||!inspectTask({repo,id}).snapshot_matches)throw new Error('snapshot divergente');
        for(const [index,result]of results.entries()){
          const {type,task}=jobs[index];
          try{
            if(result.status!=='fulfilled')throw new Error('revisor falhou');
            const response=result.value;
            if(response.status!=='completed'||typeof response.run_id!=='string'||response.candidate_sha256!==candidate.sha256||response.package_sha256!==expectedPackageHash)throw new Error('resposta de revisão inválida');
            const path=relative(resolve(repo),resolve(response.output)).replaceAll('\\','/');
            if(!path.startsWith('qa-artifacts/')||isAbsolute(path))throw new Error('parecer fora dos artefatos');
            const output=contained(repo,path);assertNoLinks(output);
            const text=readFileSync(output,'utf8');assertSanitized(text);
            const report=JSON.parse(text);validateContract('review',report,task.task_id);
            if(report.review_type!==type||report.verdict!==response.verdict)throw new Error('parecer divergente');
            state.engineering.reviews.push({type,run_id:response.run_id,path,sha256:fingerprint(text),package_sha256:expectedPackageHash,candidate_sha256:state.engineering.candidate_sha256,verdict:report.verdict});
            if(type==='ux_accessibility'){
              const impact=state.delegation.experience_impact;
              const outcome=evaluateUxGate({applicability:impact?.classification==='indirect'?'indirect':'direct',dependency:'available',evidenceAvailable:true,review:report});
              if(outcome.outcome==='blocked')state.status='review_blocked';
              else if(outcome.outcome==='rejected'&&state.status!=='review_blocked')state.status='correction_pending';
            }else if(report.verdict!=='approved'||report.findings.length){state.status='correction_pending';}
          }catch{state.status='review_blocked';}
        }
        if(state.status!=='reviewing')break;
      }
      if (state.status === 'reviewing') state.status = state.engineering.reviews.length === reviewTypes.length ? 'ready_for_delivery' : 'review_blocked';
    } catch { state.status = 'review_blocked'; }
    state.engineering.spent_ms += Math.ceil(performance.now() - started);
    delete state.engineering.operation;
    return save(repo, state, 'review_finished');
  } finally { release(); }
}
export function engineeringStatus({ repo, id }) {
  const state = inspectTask({ repo, id });
  let deliveryValid = false;
  try {
    gate(repo, state);
    deliveryValid = state.status === 'ready_for_delivery' && state.snapshot_matches && current(repo, state)
      && state.engineering.validation.status === 'passed'
      && validValidation(state.engineering.validation, state.engineering.profile, uiValidationChecks(repo,state))
      && (!uiValidationChecks(repo,state).length||uiExecutionMatchesState(state.engineering.validation.ui_execution,state)&&verifyUiAuthorizationArchive(taskPaths(repo,id).dir,state.engineering.validation.ui_execution))
      && state.engineering.validation.candidate_sha256 === state.engineering.candidate_sha256
      && state.engineering.validation.oracle_sha256 === fingerprint(state.oracle_files ?? [])
      && (state.oracle_files ?? []).every(item => fingerprint(readFileSync(contained(contained(taskPaths(repo, id).dir, 'oracles'), item.path))) === item.sha256)
      && state.engineering.profile_sha256 === fingerprint(readFileSync(new URL('../../fabrica/validation-profiles.json', import.meta.url)))
      && JSON.stringify(requiredReviewTypes(repo,state,state.engineering.changed_files))===JSON.stringify(state.engineering.required_reviews)
      && state.engineering.required_reviews.every(type => {
        const item=state.engineering.reviews.find(review=>review.type===type&&review.candidate_sha256===state.engineering.candidate_sha256);
        if(!item||fingerprint(readFileSync(contained(repo,item.path)))!==item.sha256||!verifyNativeReviewRecord(repo,state,item))return false;
        if(type!=='ux_accessibility')return item.verdict==='approved';
        const report=JSON.parse(readFileSync(contained(repo,item.path),'utf8'));
        const impact=state.delegation.experience_impact;
        return ['approved','approved_with_remarks'].includes(evaluateUxGate({applicability:impact?.classification==='indirect'?'indirect':'direct',dependency:'available',evidenceAvailable:true,review:report}).outcome);
      });
  } catch { deliveryValid = false; }
  const uxReview=state.engineering?.reviews?.find(item=>item.type==='ux_accessibility');
  let ux_gate=null;
  if(uxReview){try{const impact=state.delegation.experience_impact;ux_gate=evaluateUxGate({applicability:impact?.classification==='indirect'?'indirect':'direct',dependency:'available',evidenceAvailable:true,review:JSON.parse(readFileSync(contained(repo,uxReview.path),'utf8'))});}catch{ux_gate={outcome:'blocked',reason:'ux_gate_record_unavailable'};}}
  else if(state.delegation?.experience_impact?.classification==='not_applicable')ux_gate={outcome:'not_applicable',reason:state.delegation.experience_impact.rationale};
  return { ...state, ux_gate, effective_status: state.status === 'ready_for_delivery' && !deliveryValid ? 'stale' : state.status, delivery_valid: deliveryValid, automatic_executor: false };
}

export function handoffTask({ repo, id, expectedRevision, provider }) {
  const release = acquire(repo, id);
  try {
    if (!['codex', 'claude', 'cursor'].includes(provider)) throw new Error('provedor inválido');
    const state = load(repo, id, expectedRevision);
    if (state.engineering?.operation || !inspectTask({ repo, id }).snapshot_matches || state.engineering && !current(repo, state)) throw new Error('snapshot ou candidato divergente');
    if (provider === state.provider) return state;
    state.provider = provider;
    return save(repo, state, 'provider_changed');
  } finally { release(); }
}

// Only a quiescent candidate at its currently authorized writer can move.
// Approval binds the unchanged raw state, candidate and destination identity.
export function transferCandidateWriter({repo,id,expectedRevision,targetRoot,approval}){
 const release=acquire(repo,id);
 try{
  if(linkedProject(repo)||!existsSync(contained(repo,'.planejatech/sdd-writer.json')))throw Error('escritor original indisponível');
  const state=load(repo,id,expectedRevision);
  if(state.phase!=='business'||!state.delegation.sdd||!['validation_pending','review_pending','validation_blocked','review_blocked'].includes(state.status)||state.engineering?.operation||!current(repo,state)||!inspectTask({repo,id}).snapshot_matches)throw Error('estado não permite transferência');
  if(typeof targetRoot!=='string'||!isAbsolute(targetRoot)||resolve(targetRoot)!==targetRoot||/[\x00-\x1f\x7f]/.test(targetRoot))throw Error('destino absoluto canônico obrigatório');
  const targetManagerSha=fingerprint(process.platform==='win32'?targetRoot.replace(/\\/g,'/').toLowerCase():targetRoot);
  const stateSha=fingerprint(readFileSync(taskPaths(repo,id).state));
  const keys=['schema_version','approved_by','source_reference','approved_at','run_id','revision','state_sha256','candidate_sha256','target_manager_sha256'];
  if(!approval||JSON.stringify(Object.keys(approval).sort())!==JSON.stringify(keys.sort())||approval.schema_version!==1||approval.run_id!==id||approval.revision!==expectedRevision||approval.state_sha256!==stateSha||approval.candidate_sha256!==state.engineering.candidate_sha256||approval.target_manager_sha256!==targetManagerSha||typeof approval.approved_by!=='string'||!approval.approved_by.trim()||approval.approved_by.length>100||typeof approval.source_reference!=='string'||!approval.source_reference.trim()||approval.source_reference.length>1000||!Number.isFinite(Date.parse(approval.approved_at)))throw Error('aprovação de transferência não corresponde ao estado e destino');
  assertSanitized(JSON.stringify(approval));
  return transferSDDWriter({repo,id,stateSha,targetManagerSha,approval});
 }finally{release();}
}

// Reconcile one immutable validated backup after operator-verified termination.
// Unlike normal transfer, the old writer cannot be reached, so explicit
// terminal evidence and owner approval are mandatory and remain in the lease chain.
export function recoverEphemeralCandidateWriter({repo,id,expectedRevision,approval,evidence}){
 const release=acquire(repo,id);
 try{
  const state=inspectTask({repo,id});
  if(linkedProject(repo)||state.phase!=='business'||!state.delegation.sdd||state.revision!==expectedRevision||state.status!=='review_pending'||state.engineering?.operation||state.engineering?.native_review||state.engineering?.reviews?.length||state.engineering?.review_attempts?.length||pendingUiDockerJournal(taskPaths(repo,id).dir)||!state.snapshot_matches||!current(repo,state))throw Error('estado não permite recuperação de escritor');
  gate(repo,state);
  const v=state.engineering.validation,checks=uiValidationChecks(repo,state);
  if(!validValidation(v,state.engineering.profile,checks)||v.candidate_sha256!==state.engineering.candidate_sha256||v.oracle_sha256!==fingerprint(state.oracle_files??[])||v.profile_sha256!==state.engineering.profile_sha256||state.engineering.profile_sha256!==fingerprint(readFileSync(new URL('../../fabrica/validation-profiles.json',import.meta.url)))||checks.length&&(!uiExecutionMatchesState(v.ui_execution,state)||!verifyUiAuthorizationArchive(taskPaths(repo,id).dir,v.ui_execution))||!state.delegation.evidence_required.every(path=>v.test_files?.some(row=>row.path===path&&row.sha256===state.engineering.files.find(f=>f.path===path)?.sha256&&(!checks.length||Number.isSafeInteger(row.test_count)&&row.test_count>0))))throw Error('validação da recuperação não confere');
  const {snapshot_matches,...stored}=state;
  return recoverEphemeralSDDWriter({repo,id,state:stored,approval,evidence});
 }finally{release();}
}

// Explicit native mode: reservations precede human/agent work. The controller
// records real observed context evidence; this cannot authenticate host identity.
export function prepareNativeReview({repo,id,expectedRevision,approval,files,visualEvidence,visualRoot}){
 const release=acquire(repo,id);
 try{
  const state=load(repo,id,expectedRevision);
  if(linkedProject(repo)||state.phase!=='business'||!state.delegation.sdd||state.status!=='review_pending'||state.engineering.validation?.status!=='passed'||!current(repo,state)||!inspectTask({repo,id}).snapshot_matches||JSON.stringify(requiredReviewTypes(repo,state,state.engineering.changed_files))!==JSON.stringify(state.engineering.required_reviews))throw Error('estado não permite revisão nativa');
  const checks=uiValidationChecks(repo,state);
  if(!validValidation(state.engineering.validation,state.engineering.profile,checks)||state.engineering.validation.candidate_sha256!==state.engineering.candidate_sha256||state.engineering.validation.oracle_sha256!==fingerprint(state.oracle_files??[])||state.engineering.profile_sha256!==fingerprint(readFileSync(new URL('../../fabrica/validation-profiles.json',import.meta.url)))||!state.oracle_files.every(f=>fingerprint(readFileSync(contained(contained(taskPaths(repo,id).dir,'oracles'),f.path)))===f.sha256)||(checks.length&&(!uiExecutionMatchesState(state.engineering.validation.ui_execution,state)||!verifyUiAuthorizationArchive(taskPaths(repo,id).dir,state.engineering.validation.ui_execution))))throw Error('validação observada ou oráculos divergentes');
  const mandatoryExtra=checks.length?[inspectDesign(repo).design_reference.prototype_path,'references/interface-design.json']:[];
  let native=state.engineering.native_review;
  if(!native){
   if(state.engineering.review_attempts.length)throw Error('revisão já reservada para candidato');
   native=createNativePackage({repo,state,stateSha:fingerprint(readFileSync(taskPaths(repo,id).state)),approval,requestedFiles:files,mandatoryExtra,visualEvidence,visualRoot});
  }else if(files||approval||visualEvidence||native.pending)throw Error('pacote nativo já fixado');
  if(state.engineering.reviews.some(item=>!verifyNativeReviewRecord(repo,state,item)))throw Error('parecer nativo anterior divergente');
  const done=new Set(state.engineering.reviews.map(r=>r.type)),next=state.engineering.required_reviews.filter(type=>type!=='ux_accessibility'&&!done.has(type));
  const types=next.length?next.slice(0,2):state.engineering.required_reviews.filter(type=>!done.has(type));
  if(!types.length||types.some(type=>state.engineering.review_attempts.some(row=>row.type===type)))throw Error('revisão nativa já reservada');
  for(const type of types){const agent=type==='code'||type==='architecture'?'code-reviewer':type==='security'?'security-reviewer':type==='data'?'data-migration-reviewer':'ux-accessibility-reviewer';if(checkPolicy({repo,action:'review',agent,phase:state.phase}).status!=='allowed')throw Error('política de revisão nativa bloqueada');}
  const reserved=reserveNativeBatch({repo,state,native,types,timeoutMs:remaining(state)});
  native.pending={path:reserved.path,sha256:reserved.sha256};state.engineering.native_review=native;
  for(const role of reserved.reservation.roles)state.engineering.review_attempts.push({type:role.type,task_id:role.task_id,candidate_sha256:state.engineering.candidate_sha256});
  const saved=save(repo,state,'review_started');
  return {schema_version:1,status:'native_review_reserved',id,revision:saved.revision,reservation:reserved.reservation,package_path:reserved.package_path,visual:reserved.visual,assurance:'operator_observed_not_host_signed'};
 }finally{release();}
}
export function completeNativeReview({repo,id,expectedRevision,responses}){
 const release=acquire(repo,id);
 try{
  const state=load(repo,id,expectedRevision,{allowNative:true});
  const native=state.engineering?.native_review;
  if(state.status!=='review_pending'||!native?.pending||!current(repo,state)||!inspectTask({repo,id}).snapshot_matches)throw Error('reserva nativa ausente ou candidato divergente');
  const verified=verifyNativeResponses({repo,state,native,responses});
  if(verified.elapsed<0||verified.elapsed>remaining(state))throw Error('orçamento de revisão nativa esgotado');
  let blocked=false,rejected=false;
  for(const {role,row} of verified.result){
   const item=recordNativeResponse({repo,state,native,reservation:verified.reservation,role,row});
   state.engineering.reviews.push(item);
   if(role.type==='ux_accessibility'){
    const outcome=evaluateUxGate({applicability:state.delegation.experience_impact?.classification==='indirect'?'indirect':'direct',dependency:'available',evidenceAvailable:true,review:row.report}).outcome;
    if(outcome==='blocked')blocked=true;else if(outcome==='rejected')rejected=true;
   }else if(row.report.verdict==='blocked')blocked=true;else if(row.report.verdict!=='approved'||row.report.findings.length)rejected=true;
  }
  state.engineering.spent_ms+=verified.elapsed;
  delete native.pending;
  state.status=blocked?'review_blocked':rejected?'correction_pending':state.engineering.reviews.length===state.engineering.required_reviews.length?'ready_for_delivery':'review_pending';
  return save(repo,state,'review_finished');
 }finally{release();}
}

export function blockNativeReview({repo,id,expectedRevision}){
 const release=acquire(repo,id);
 try{
  const state=load(repo,id,expectedRevision,{allowNative:true}),native=state.engineering?.native_review;
  if(state.status!=='review_pending'||!native?.pending||!current(repo,state)||!inspectTask({repo,id}).snapshot_matches)throw Error('reserva nativa ausente ou candidato divergente');
  const blocked=recordNativeProbeFailure({repo,state,native});
  native.blocked={path:blocked.path,sha256:blocked.sha256};
  state.engineering.spent_ms+=Math.min(remaining(state),Math.max(0,Date.now()-Date.parse(blocked.started_at)));
  delete native.pending;state.status='review_blocked';
  return save(repo,state,'review_finished','native_write_probe_succeeded');
 }finally{release();}
}
