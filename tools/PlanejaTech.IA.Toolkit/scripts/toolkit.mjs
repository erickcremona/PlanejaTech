#!/usr/bin/env node
import {nativeInventoryCommand,nativeInventoryFailure} from './lib/native-inventory.mjs';
import {inspectProductTools} from './lib/product-tools.mjs';
import {assessSystemDesign} from './lib/system-design.mjs';
import {assessArchitecture,inspectArchitectureDecision,architectureDigest} from './lib/architecture-decision.mjs';
import {architectureSourceSnapshot,architectureRead} from './lib/architecture-inspection.mjs';
import {reviewArchitecture,completeArchitecture} from './lib/architecture-workflow.mjs';
import {routeRequest} from './lib/request-routing.mjs';
import {initializeRelease,checkRelease,deployRelease,recordReleaseValidation,reconcileRelease} from './lib/release-workflow.mjs';
import {productStatus} from './lib/product-status.mjs';
import {releasePreflight} from './lib/release-preflight.mjs';
import {attachProject,attachedProject,listAttachedProjects} from './lib/project-attachment.mjs';
import { initializeDesign,inspectDesign,designHash } from './lib/interface-design.mjs';
import {prepareActionPlan,sddDelegation,sddStatus} from './lib/sdd-workflow.mjs';
import {completeSDDTask} from './lib/sdd-completion.mjs';
import { interfaceRegistry } from './lib/interface-selection.mjs';
import { prepareInterface,prepareSupplementalInterface, interfaceStatus, recoverInterface } from './lib/interface-profile.mjs';
import { generateInterface, validateInterface } from './lib/interface-generator.mjs';
import {recordUiSources,authorizeUiSource} from './lib/ui-isolated-linux.mjs';
import { readFileSync, writeFileSync, existsSync, lstatSync } from 'node:fs';
import { contained, assertNoLinks } from './lib/paths.mjs';
import { dotnetSourceDigest } from './lib/isolated-validation.mjs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { catalog, precheck, checkProposedSDDPlan, route, factoryRoot, sha256 } from './lib/governance.mjs';
import { validateContract, loadSchema, assertSupported, contractKinds } from './lib/contracts.mjs';
import { install, validateInstalled, repoRoot } from './lib/installer.mjs';
import { checkProvider, diagnoseProviders } from './lib/providers.mjs';
import { diagnoseLocalSetup } from './lib/environment-readiness.mjs';
import { inspectHostDependencies, inspectValidationHost } from './lib/host-dependencies.mjs';
import { dispatch } from './lib/dispatcher.mjs';
import { createProject } from './lib/project-generator.mjs';
import { adoptProject, onboarding } from './lib/project-adoption.mjs';
import { inspectTechnologyDecision, technologyContextHash } from './lib/technology-decision.mjs';
import { assessContext, inspectPreparation } from './lib/domain-specialist.mjs';
import { collectTechnicalResearch,revalidateTechnicalResearch,inspectTechnicalResearch,readTechnicalJson,readTechnicalFile,technicalResearchHash } from './lib/technical-research.mjs';
import { collectResearch, verifyResearch, diagnoseResearch } from './lib/domain-research.mjs';
import { inspectCapabilityRecommendations } from './lib/capability-recommendations.mjs';
import { capabilityRecommendationsStatus } from './lib/capability-recommendations.mjs';
import { refreshCapabilityRecommendations } from './lib/capability-report.mjs';
import { inspectSpecialist, prepareSpecialist, recordConsultation, inspectConsultation, repositorySnapshot, runCoherenceChecks, completeCoherence, inspectCoherence, readDocument } from './lib/domain-workflow.mjs';
import { restoreAdoption } from './lib/adoption-recovery.mjs';
import { checkPolicy, policyConfig } from './lib/policy.mjs';
import { inspectRun, closeInterruptedRun } from './lib/runs.mjs';
import { evaluateLocal, evaluateProtocol } from './lib/evaluations.mjs';
import { syncGraph } from './lib/traceability-sync.mjs';
import { validateGraph, graphImpact } from './lib/traceability-graph.mjs';
import { scanRepository } from './lib/secret-scan.mjs';
import { acceptCandidate, validateCandidate, reviewCandidate, engineeringStatus, handoffTask } from './lib/engineering-loop.mjs';
import { startTask, inspectTask, advanceTask, recoverTask, freezeTaskOracles } from './lib/task-loop.mjs';
import { captureFeedback, listFeedback, exportFeedback, updateFeedback, importFeedback, closeAdoptionFeedback } from './lib/toolkit-feedback.mjs';
import { diagnoseWindowsLaunchFailure } from './lib/windows-diagnostics.mjs';
import { taskRunSummary, traceabilitySummary } from './lib/task-run-summary.mjs';

const help = `PlanejaTech Toolkit — Node.js >=24.14.0
  help
  system-design-assess --context-file PATH --specification-file PATH
  architecture-assess --context-file PATH [--requirements-file PATH] [--repo PATH]
  architecture-check --context-file PATH --technology-file PATH --decision-file PATH [--preparation-file PATH --technical-research-file PATH] [--repo PATH]
  architecture-hash --decision-file PATH
  architecture-status [--repo PATH] [--project ID]
  architecture-baseline [--repo PATH] [--project ID]
  architecture-complete [--repo PATH] [--project ID]
  product-status [--id RELEASE_ID] [--stage staging|production] [--provider codex|claude|cursor|both|all] [--repo PATH] [--project ID]
  release-preflight [--plan-file PATH] [--repo PATH] [--project ID]
  release-init --id ID [--repo PATH] [--project ID]
  release-check --id ID [--stage staging|production] [--repo PATH] [--project ID]
  release-deploy --id ID --approval-file PATH [--stage staging|production] [--dry-run] [--repo PATH] [--project ID]
  release-validate --id ID --evidence-file PATH [--stage staging|production] [--repo PATH] [--project ID]
  release-reconcile --id ID --receipt-file PATH [--evidence-file PATH] [--dry-run] [--repo PATH] [--project ID]
  attach-project --id ID [--source PATH] [--name NOME] [--context-file PATH] [--provider codex|claude|cursor|both|all] [--dry-run] [--repo TOOLKIT]
  attached-projects [--repo TOOLKIT]
  project-status --project ID [--repo TOOLKIT]
  sdd-plan-check --plan-file PATH [--repo PATH] [--project ID]
  sdd-plan [--dry-run] [--repo PATH]
  sdd-task --id TASK_ID [--repo PATH]
  sdd-status [--repo PATH]
  capability-status [--repo PATH]
  capability-report --repo PATH --preparation-file PATH
  sdd-complete --id TASK_ID --run-id RUN_ID [--repo PATH]
  ui-capabilities
  ui-design-hash [--repo PATH]
  ui-design-init [--repo PATH]
  ui-design-check [--repo PATH]
  ui-prepare [--repo PATH] [--technical-research-file PATH] [--dry-run]
  ui-recover [--repo PATH]
  ui-status [--repo PATH]
  ui-generate [--repo PATH] [--dry-run]
  ui-validate [--repo PATH] [--local]
  ui-source-record [--repo PATH]
  ui-source-authorize --manifest-sha256 HASH --source-reference PATH --approved-by NAME [--repo PATH]
  doctor [--quick] [--provider codex|claude|cursor|both|all] [--repo PATH]
  dependencies [--provider codex|claude|cursor|both|all] [--repo PATH]
  validation-host [--provider codex|claude|cursor|both|all] [--repo PATH]
  graph sync [--repo PATH] [--file RELATIVE] [--dry-run] [--accept-changes]
  graph validate [--repo PATH] [--file RELATIVE]
  graph impact --id ID [--repo PATH] [--file RELATIVE]
  policy-check --action ${Object.keys(policyConfig().actions).join('|')} --agent PAPEL --phase FASE [--repo PATH]
  eval --mode local|protocol [--provider codex|claude] [--trials 1..3] [--live]
  run-state --id RUN_ID [--repo PATH]
  loop-start --task PATH --phase FASE --provider codex|claude|cursor [--repo PATH]
  loop-freeze-oracles --id RUN_ID --revision N [--repo PATH]
  loop-candidate --id RUN_ID --revision N --profile node-tests-v1|dotnet-offline-v1|dotnet-mstest-offline-v1 [--repo PATH]
  dotnet-source-check [--digest SHA256] [--repo PATH]
  loop-validate --id RUN_ID --revision N [--repo PATH]
  loop-handoff --id RUN_ID --revision N --provider codex|claude|cursor [--repo PATH]
  loop-review --id RUN_ID --revision N [--files a,b] [--repo PATH]
  loop-status --id RUN_ID [--repo PATH]
  Lifecycle commands return compact versioned summaries by default; add --full for diagnostics.
  loop-recover --id RUN_ID [--repo PATH]
  loop-advance --id RUN_ID --revision N --event gate_checked [--repo PATH]
  close-interrupted-run --id RUN_ID [--repo PATH]
  secret-scan [--repo PATH]
  research-diagnose --context-file PATH --preparation-file PATH [--offline]
  research-collect --context-file PATH --preparation-file PATH --output PATH
  technical-research-collect --context-file PATH --decision-file PATH --preparation-file PATH --technical-research-file PATH --output PATH
  technical-research-revalidate --context-file PATH --decision-file PATH --preparation-file PATH --technical-research-file PATH --output PATH
  technical-research-check --context-file PATH --decision-file PATH --preparation-file PATH --technical-research-file PATH [--repo PATH]
  specialist-check --context-file PATH --preparation-file PATH
  specialist-prepare --repo PATH --preparation-file PATH
  specialist-status [--repo PATH]
  consultation-record --repo PATH --file PATH
  consultation-check --repo PATH --file PATH
  coherence-snapshot [--repo PATH]
  coherence-run [--repo PATH]
  coherence-check --repo PATH --report-file PATH
  coherence-status [--repo PATH]
  native-inventory-pe --sha256 HASH (bytes PE via stdin)
  native-inventory-check --manifest-sha256 HASH --context-sha256 HASH --decision-sha256 HASH --requirements-sha256 HASH (JSON compacto via stdin)
  technology-check --context-file PATH [--decision-file PATH] [--preparation-file PATH --technical-research-file PATH] [--repo PATH]
  onboarding [--repo PATH] [--name NomeProjeto] [--context-file PATH]
  adopt-project --name NomeProjeto --context-file PATH [--provider codex|claude|cursor|both|all] --preparation-file PATH --technology-file PATH --architecture-file PATH [--technical-research-file PATH] [--repo PATH] [--dry-run] [--details] [--progress]
  adoption-start --name NomeProjeto --problem RESUMO [--repo PATH] [--provider codex|claude|cursor|both|all] [--dry-run] [--progress]
  adoption-preflight [--repo PATH] [--provider codex|claude|cursor|both|all] [--context-file PATH] [--progress]
  restore-adoption --journal PATH [--dry-run]
  create-project --name NomeProjeto --target PATH [--repo RAIZ_DO_ACEITE] [--provider codex|claude|cursor|both|all] --context-file PATH --preparation-file PATH --technology-file PATH --architecture-file PATH [--technical-research-file PATH] [--dry-run]
  precheck --phase toolkit|discovery|design|business [--repo PATH]
  route --request "PEDIDO DO USUÁRIO" [--last-asset image|animation|diagram]
  route --category ${Object.keys(catalog.routes).join('|')}
  providers
  hash --file PATH
  install --provider codex|claude|cursor|both|all [--target PATH] [--dry-run]
  validate [--provider codex|claude|cursor|both|all] [--repo PATH]
  contract --kind ${contractKinds.join('|')} --file PATH
  dispatch --provider codex|claude --task PATH --files PATH --phase toolkit|discovery|design|business [--repo PATH] [--timeout 120000]
  resume --file PATH
  feedback-add --file PATH [--repo PATH]
  feedback-list [--repo PATH]
  feedback-close [--repo PATH]
  feedback-export [--repo PATH]
  feedback-import --file PACOTE_SANITIZADO.json [--repo PATH]
  feedback-triage --id ID --status triado|rejeitado|adiado|"promovido ao modelo" --file PATH [--repo PATH]
  windows-diagnose --message "ERRO OBSERVADO"

--project ID seleciona explicitamente um sistema anexado nos comandos de SDD, loop,
especialista, coerência, grafo, interface, precheck e dispatch. --repo continua
apontando para a instalação do toolkit; não use o caminho do fonte como gestão.

--files aponta para JSON array de caminhos relativos explícitos. Dispatcher somente
para revisores, sobre pacote textual limitado. Implementação usa a sessão nativa
Codex/Claude Code/Cursor com os adaptadores selecionados e permissões vigentes.
Automação de revisão e avaliações externas: somente Codex/Claude. Sem fallback.
resume valida e mostra handoff; não executa ações nem transfere autorização.`;

export async function main(argv, services = {}) {
  let [command = 'help', ...args] = argv;
  if (command === 'graph') {
    const [operation, ...flags] = args;
    if (!['validate', 'impact', 'sync'].includes(operation)) throw new Error('operação de grafo inválida');
    command = `graph-${operation}`; args = flags;
  }
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (!/^--[a-z][a-z0-9-]*$/.test(args[i])) throw new Error('argumento inválido');
    const name = args[i].slice(2);
    if (Object.hasOwn(options, name)) throw new Error('argumento duplicado');
    if (['dry-run', 'live', 'accept-changes', 'local', 'quick', 'full', 'details', 'progress', 'offline'].includes(name)) options[name] = true;
    else {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error('valor de argumento ausente');
      options[name] = args[++i];
    }
  }
  const allowed = {
    'graph-sync': ['repo', 'file', 'dry-run', 'accept-changes'],
    'graph-validate': ['repo', 'file'], 'graph-impact': ['repo', 'file', 'id'],
    'ui-recover': ['repo'], 'ui-design-hash':['repo'],'ui-design-init':['repo'],'ui-design-check':['repo'],'ui-capabilities': [], 'ui-prepare': ['repo','dry-run'], 'ui-status': ['repo'], 'ui-generate': ['repo','dry-run'], 'ui-validate': ['repo','local'],'ui-source-record':['repo'],'ui-source-authorize':['repo','manifest-sha256','source-reference','approved-by'],
    'product-status':['repo','id','stage','provider'],'release-preflight':['repo','plan-file'],
    'release-init':['repo','id'],'release-check':['repo','id','stage'],'release-deploy':['repo','id','stage','approval-file','dry-run'],'release-validate':['repo','id','stage','evidence-file'],'release-reconcile':['repo','id','receipt-file','evidence-file','dry-run'],
    'sdd-plan-check':['repo','plan-file'],'sdd-plan':['repo','dry-run'],'sdd-task':['repo','id'],'sdd-status':['repo'],'sdd-complete':['repo','id','run-id'],
    'capability-status':['repo'],'capability-report':['repo','preparation-file'],
    'attach-project':['repo','id','source','name','provider','context-file','dry-run'], 'attached-projects':['repo'], 'project-status':['repo','project'],
    help: [], 'create-project': ['repo', 'name', 'target', 'provider', 'dry-run', 'context-file', 'technology-file', 'preparation-file'], precheck: ['repo', 'phase'], route: ['category','request','last-asset'], providers: [], hash: ['file'],
    onboarding: ['repo', 'name', 'context-file'], 'adopt-project': ['repo', 'name', 'context-file', 'dry-run', 'technology-file', 'provider', 'preparation-file', 'details', 'progress'], 'technology-check': ['repo', 'context-file', 'decision-file'], 'restore-adoption': ['journal', 'dry-run'],
    'research-diagnose': ['context-file', 'preparation-file', 'offline'], 'research-collect': ['context-file', 'preparation-file', 'output'], 'specialist-check': ['context-file', 'preparation-file'], 'specialist-prepare': ['repo', 'preparation-file'], 'specialist-status': ['repo', 'full'], 'consultation-record': ['repo', 'file'], 'consultation-check': ['repo', 'file'], 'coherence-snapshot': ['repo'], 'coherence-run': ['repo', 'full'], 'coherence-check': ['repo', 'report-file'], 'coherence-status': ['repo'],
    doctor: ['quick', 'repo', 'provider'], dependencies: ['repo', 'provider'], 'policy-check': ['action', 'agent', 'phase', 'repo'], eval: ['mode', 'provider', 'trials', 'live'], 'run-state': ['id', 'repo'], 'close-interrupted-run': ['id', 'repo'], 'secret-scan': ['repo'],
    install: ['provider', 'target', 'dry-run'], validate: ['provider', 'repo'],
    contract: ['kind', 'file'], dispatch: ['provider', 'task', 'files', 'phase', 'repo', 'timeout'], resume: ['file'],
    'loop-handoff': ['id', 'revision', 'provider', 'repo', 'full'], 'loop-candidate': ['id', 'revision', 'profile', 'repo', 'full'], 'loop-validate': ['id', 'revision', 'repo', 'full'], 'loop-review': ['id', 'revision', 'files', 'repo', 'full'],
    'loop-start': ['task', 'phase', 'provider', 'repo', 'full'],'loop-freeze-oracles':['id','revision','repo','full'], 'loop-status': ['id', 'repo', 'full'],
    'feedback-add':['repo','file'],'feedback-list':['repo'],'feedback-close':['repo'],'feedback-export':['repo'],'feedback-import':['repo','file'], 'feedback-triage':['repo','id','status','file'],
    'windows-diagnose':['message'], 'native-inventory-pe':['sha256'], 'native-inventory-check':['manifest-sha256','context-sha256','decision-sha256','requirements-sha256'],
    'validation-host': ['repo', 'provider'], 'dotnet-source-check':['repo','digest'],
    'adoption-preflight': ['repo', 'provider', 'context-file', 'progress'],
    'adoption-start': ['repo', 'name', 'problem', 'provider', 'dry-run', 'progress'],
    'loop-advance': ['id', 'revision', 'event', 'repo', 'full'], 'loop-recover': ['id', 'repo', 'full']
  };
  Object.assign(allowed,{'system-design-assess':['context-file','specification-file'],'architecture-assess':['repo','context-file','requirements-file'],'architecture-check':['repo','context-file','technology-file','decision-file'],'architecture-hash':['decision-file'],'architecture-status':['repo'],'architecture-baseline':['repo'],'architecture-complete':['repo']});
  allowed['create-project'].push('architecture-file','technical-research-file');allowed['adopt-project'].push('architecture-file','technical-research-file');
  allowed['ui-prepare'].push('technical-research-file');allowed['technology-check'].push('preparation-file','technical-research-file');
  allowed['architecture-check'].push('preparation-file','technical-research-file');
  for(const name of ['technical-research-collect','technical-research-revalidate','technical-research-check'])allowed[name]=['context-file','decision-file','preparation-file','technical-research-file',...(name==='technical-research-check'?['repo']:['output'])];
  const projectCommands=['dotnet-source-check','system-design-assess','architecture-status','architecture-baseline','architecture-complete','product-status','release-preflight','release-init','release-check','release-deploy','release-validate','release-reconcile','dispatch','precheck','policy-check','loop-start','loop-advance','loop-freeze-oracles','loop-candidate','loop-validate','loop-review','loop-status','loop-handoff','loop-recover','run-state','close-interrupted-run','specialist-prepare','specialist-status','consultation-record','consultation-check','coherence-snapshot','coherence-run','coherence-check','coherence-status','sdd-plan-check','sdd-plan','sdd-task','sdd-complete','sdd-status','capability-status','capability-report','graph-sync','graph-validate','graph-impact','ui-design-hash','ui-design-init','ui-design-check','ui-prepare','ui-recover','ui-status','ui-generate','ui-validate','ui-source-record','ui-source-authorize','technology-check'];
  for(const name of projectCommands)allowed[name].push('project');
  if (!Object.hasOwn(allowed, command) || Object.keys(options).some(key => !allowed[command].includes(key))) throw new Error('comando/opção desconhecido');
  if(command==='native-inventory-pe'||command==='native-inventory-check')return nativeInventoryCommand(command,options);
  const read = path => JSON.parse(readFileSync(resolve(path), 'utf8'));
  const readBoundedJson = path => {
    try {
      const full=resolve(path), info=lstatSync(full);
      if(!info.isFile()||info.size>2*1024*1024)throw new Error();
      const bytes=readFileSync(full);
      if(bytes.length>2*1024*1024)throw new Error();
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    }catch(error){throw Object.assign(new Error('Documento JSON inválido ou acima do limite.'),{reason_code:error.code==='ENOENT'?'document_missing':'document_invalid'});}
  };
  const consultationReasons={
    document_invalid:'Confira se o arquivo é JSON UTF-8 válido e está dentro do limite.',
    document_missing:'Confira o arquivo de consulta ou os registros locais do especialista.',
    specialist_missing:'Conclua a preparação do especialista antes da consulta.',
    specialist_preparation_invalid:'Confira a pesquisa e o contexto vinculados ao especialista.',
    specialist_binding_mismatch:'Reconcilie o contexto e a preparação com o especialista atual.',
    specialist_skill_mismatch:'Confira a skill e os adaptadores vinculados ao especialista.',
    consultation_contract_invalid:'Confira os campos do contrato domain-consultation e retire dados sensíveis.',
    consultation_id_invalid:'Use um identificador de funcionalidade válido.',
    consultation_binding_mismatch:'Vincule a consulta ao contexto, à preparação e à skill atuais.',
    consultation_already_exists:'Preserve a consulta anterior e use uma nova versão do identificador.'
  };

  const readContext = path => {
    if (!path) return undefined;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(readTechnicalFile(resolve(path)));
      return /^[\s]*[\[{"]/.test(text) ? JSON.parse(text) : text;
    } catch { throw new Error('Não foi possível ler o contexto inicial como texto UTF-8/JSON válido.'); }
  };
  const readDecision = path => {
    if (!path) return undefined;
    try {
      const data = readTechnicalFile(resolve(path));
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    } catch { throw new Error('Não foi possível ler a decisão tecnológica como JSON válido.'); }
  };
  const readSupplementalInput=path=>options['technical-research-file']&&path?readTechnicalJson(resolve(path)).value:readDecision(path);
  if(command==='attach-project')return attachProject({repo:resolve(options.repo??repoRoot),id:options.id,source:options.source,name:options.name,provider:options.provider,context:readContext(options['context-file']),dryRun:options['dry-run']??false});
  if(command==='attached-projects')return listAttachedProjects({repo:resolve(options.repo??repoRoot)});
  if(command==='project-status'){const item=attachedProject({repo:resolve(options.repo??repoRoot),id:options.project});return {status:'attached',...item};}
  let selection;
  const requestedRoot=command==='product-status'?resolve(options.repo??repoRoot):undefined;
  if(options.project){selection=attachedProject({repo:resolve(options.repo??repoRoot),id:options.project});options.repo=selection.repo;}
  const automatic = ['precheck', 'loop-start', 'loop-advance', 'specialist-status', 'coherence-run'].includes(command)
    ? syncGraph({ repo: resolve(options.repo ?? repoRoot) }) : undefined;
  const withTraceability = (result, taskRun = false) => {
    const repo = resolve(options.repo ?? repoRoot);
    const compact = taskRun && !options.full && result?.task_id ? taskRunSummary({ repo, state: result }) : result;
    return {...compact,...(automatic?{traceability:options.full?automatic:traceabilitySummary(automatic)}:{}),...(selection?{project_id:selection.id}:{})};
  };
  const lifecycleOutput = (result, repo = resolve(options.repo ?? repoRoot)) =>
    options.full || !result?.task_id ? result : taskRunSummary({ repo, state: result });
  switch (command) {
    case 'system-design-assess': {
      if(!options['context-file']||!options['specification-file'])throw new Error('context-file e specification-file são obrigatórios.');
      return assessSystemDesign({context:readContext(options['context-file']),specification:readDecision(options['specification-file']),contextHash:sha256(readFileSync(resolve(options['context-file'])))});
    }
    case 'architecture-assess': return assessArchitecture({context:readContext(options['context-file']),requirements:readDecision(options['requirements-file']),repo:resolve(options.repo??repoRoot)});
    case 'architecture-check': {
      const repo=resolve(options.repo??repoRoot),context=options['technical-research-file']?readSupplementalInput(options['context-file']):readContext(options['context-file']),technologyDecision=readSupplementalInput(options['technology-file']);
      if(technologyDecision?.research_mode==='supplemental-v1')inspectTechnologyDecision({repo,context,decision:technologyDecision,requireApproval:true,preparation:readSupplementalInput(options['preparation-file']),technicalResearch:options['technical-research-file']?readTechnicalJson(resolve(options['technical-research-file'])).value:undefined});
      return inspectArchitectureDecision({repo,context,technologyDecision,decision:readDecision(options['decision-file']),requireApproval:true});
    }
    case 'architecture-hash': return {decision_sha256:architectureDigest(readDecision(options['decision-file']))};
    case 'architecture-baseline': return {source_sha256:architectureSourceSnapshot(resolve(options.repo??repoRoot))};
    case 'architecture-status': return reviewArchitecture({repo:resolve(options.repo??repoRoot)});
    case 'architecture-complete': return completeArchitecture({repo:resolve(options.repo??repoRoot)});
    case 'graph-sync': return syncGraph({ repo: resolve(options.repo ?? repoRoot), file: options.file, dryRun: options['dry-run'] ?? false, acceptChanges: options['accept-changes'] ?? false });
    case 'graph-validate': return validateGraph({ repo: resolve(options.repo ?? repoRoot), file: options.file });
    case 'graph-impact': if (!options.id) throw new Error('id obrigatório'); return graphImpact({ repo: resolve(options.repo ?? repoRoot), file: options.file, id: options.id });
    case 'ui-design-hash': return designHash(resolve(options.repo??repoRoot));
    case 'ui-design-init': return initializeDesign({repo:resolve(options.repo??repoRoot)});
    case 'ui-design-check': return inspectDesign(resolve(options.repo??repoRoot))??{status:'not_required'};
    case 'ui-capabilities': return interfaceRegistry();
    case 'ui-recover': return recoverInterface({repo:resolve(options.repo??repoRoot)});
    case 'ui-prepare': {
      const input={repo:resolve(options.repo??repoRoot),dryRun:options['dry-run']??false};
      return options['technical-research-file']?await prepareSupplementalInterface({...input,technicalResearch:readTechnicalJson(resolve(options['technical-research-file'])).value}):prepareInterface(input);
    }
    case 'ui-status': return interfaceStatus(resolve(options.repo??repoRoot));
    case 'ui-generate': return generateInterface({repo:resolve(options.repo??repoRoot),dryRun:options['dry-run']??false});
    case 'ui-source-authorize': return authorizeUiSource({repo:resolve(options.repo??repoRoot),manifestSha256:options['manifest-sha256'],sourceReference:options['source-reference'],approvedBy:options['approved-by']});
    case 'ui-source-record': return recordUiSources(resolve(options.repo??repoRoot));
    case 'ui-validate': return validateInterface({repo:resolve(options.repo??repoRoot),local:options.local??false});
    case 'sdd-plan-check': return checkProposedSDDPlan(resolve(options.repo??repoRoot), options['plan-file']);
    case 'sdd-plan': return prepareActionPlan({repo:resolve(options.repo??repoRoot),dryRun:options['dry-run']??false});
    case 'sdd-task': return sddDelegation({repo:resolve(options.repo??repoRoot),id:options.id});
    case 'sdd-status': return sddStatus({repo:resolve(options.repo??repoRoot)});
    case 'capability-status': return capabilityRecommendationsStatus({repo:resolve(options.repo??repoRoot)});
    case 'capability-report': return await refreshCapabilityRecommendations({repo:resolve(options.repo??repoRoot),preparation:readDecision(options['preparation-file'])});
    case 'sdd-complete': return completeSDDTask({repo:resolve(options.repo??repoRoot),id:options.id,runId:options['run-id']});
    case 'product-status': return {...await productStatus({repo:resolve(options.repo??repoRoot),releaseId:options.id,stage:options.stage,provider:options.provider,commandScope:{root:requestedRoot,project:selection?.id,launcher:fileURLToPath(import.meta.url)}}),...(selection?{project_id:selection.id}:{})};
    case 'release-preflight': return {...releasePreflight({repo:resolve(options.repo??repoRoot),planFile:options['plan-file']}),...(selection?{project_id:selection.id}:{})};
    case 'release-validate': return recordReleaseValidation({repo:resolve(options.repo??repoRoot),id:options.id,stage:options.stage,evidenceFile:options['evidence-file']});
    case 'release-reconcile': return reconcileRelease({repo:resolve(options.repo??repoRoot),id:options.id,receiptFile:options['receipt-file'],evidenceFile:options['evidence-file'],dryRun:options['dry-run']??false});
    case 'release-init':return initializeRelease({repo:resolve(options.repo??repoRoot),id:options.id});
    case 'release-check':return checkRelease({repo:resolve(options.repo??repoRoot),id:options.id,stage:options.stage});
    case 'release-deploy':return deployRelease({repo:resolve(options.repo??repoRoot),id:options.id,stage:options.stage,approvalFile:options['approval-file'],dryRun:options['dry-run']??false});
    case 'help': return help;
    case 'feedback-add': return captureFeedback({repo:resolve(options.repo??repoRoot),record:read(options.file)});
    case 'feedback-close': return closeAdoptionFeedback({repo:resolve(options.repo??repoRoot)});
    case 'feedback-list': return listFeedback({repo:resolve(options.repo??repoRoot)});
    case 'feedback-export': return exportFeedback({repo:resolve(options.repo??repoRoot)});
    case 'feedback-import': return importFeedback({repo:resolve(options.repo??repoRoot),package:readBoundedJson(options.file)});
    case 'windows-diagnose': return diagnoseWindowsLaunchFailure(options.message);
    case 'feedback-triage': return updateFeedback({repo:resolve(options.repo??repoRoot),id:options.id,status:options.status,...read(options.file)});
    case 'doctor': {
      if(options.provider!==undefined&&!['codex','claude','cursor','both','all'].includes(options.provider))return {status:'blocked',reason_code:'invalid_provider',next_step:'Escolha codex, claude, cursor, both (Codex e Claude) ou all (os três).'};
      const local = await diagnoseLocalSetup({ repo: resolve(options.repo ?? repoRoot), provider:options.provider, runner: services.environmentRunner });
      return options.quick ? local : { ...local, provider_clis: await diagnoseProviders() };
    }
    case 'dependencies': return inspectHostDependencies({ repo: resolve(options.repo ?? repoRoot), provider: options.provider });
    case 'validation-host': return inspectValidationHost({ repo: resolve(options.repo ?? repoRoot), provider: options.provider });
    case 'dotnet-source-check': {
      const digest=options.digest;
      if(digest!==undefined&&!/^[a-f0-9]{64}$/.test(digest))throw new Error('hash da fonte .NET inválido');
      try{
        const measured=await dotnetSourceDigest(contained(resolve(options.repo??repoRoot),'qa-artifacts/dotnet-packages/'+(digest??'incoming')));
        if(digest&&measured.sha256!==digest)return {status:'blocked',reason_code:'dotnet_feed_digest_mismatch',next_step:'Conferir os pacotes aprovados; não substituir o conteúdo da fonte.'};
        return {status:'measured',...measured,assurance:'local_packages_only_not_restore_or_approval'};
      }catch(error){
        const code=['dotnet_feed_invalid','dotnet_feed_limit','timeout'].includes(error.message)?error.message:'dotnet_feed_access_denied';
        return {status:'blocked',reason_code:code,next_step:'Prepare uma fonte local com pacotes verificáveis; nenhuma restauração ou rede foi executada.'};
      }
    }

    case 'policy-check': return checkPolicy({ repo: resolve(options.repo ?? repoRoot), action: options.action, agent: options.agent, phase: options.phase });
    case 'eval': if (options.mode === 'local') return evaluateLocal(); if (options.mode === 'protocol') return evaluateProtocol({ provider: options.provider, live: options.live ?? false, trials: options.trials ? Number(options.trials) : 1 }); throw new Error('modo de avaliação inválido');
    case 'run-state': return inspectRun(resolve(options.repo ?? repoRoot), options.id);
    case 'loop-start': return withTraceability(startTask({ repo: resolve(options.repo ?? repoRoot), delegation: read(options.task), phase: options.phase, provider: options.provider }), true);
    case 'loop-status': return lifecycleOutput(engineeringStatus({ repo: resolve(options.repo ?? repoRoot), id: options.id }));
    case 'loop-freeze-oracles':
    case 'loop-handoff':
    case 'loop-candidate':
    case 'loop-validate':
    case 'loop-review': {
      if (!/^[1-9]\d*$/.test(options.revision ?? '')) throw new Error('revisão inválida');
      const input = { repo: resolve(options.repo ?? repoRoot), id: options.id, expectedRevision: Number(options.revision) };
      if(command==='loop-freeze-oracles')return lifecycleOutput(freezeTaskOracles(input),input.repo);
      if (command === 'loop-handoff') return lifecycleOutput(handoffTask({ ...input, provider: options.provider }), input.repo);
      if (command === 'loop-candidate') return lifecycleOutput(acceptCandidate({ ...input, profile: options.profile }), input.repo);
      if (command === 'loop-validate') return lifecycleOutput(await validateCandidate(input), input.repo);
      return lifecycleOutput(await reviewCandidate({ ...input, files: options.files?.split(',') }), input.repo);
    }
    case 'loop-recover': return lifecycleOutput(recoverTask({ repo: resolve(options.repo ?? repoRoot), id: options.id }));
    case 'loop-advance':
      if (!/^\d+$/.test(options.revision ?? '') || options.event !== 'gate_checked') throw new Error('transição inválida');
      return withTraceability(advanceTask({ repo: resolve(options.repo ?? repoRoot), id: options.id, expectedRevision: Number(options.revision), event: { type: options.event } }), true);
    case 'close-interrupted-run': return closeInterruptedRun(resolve(options.repo ?? repoRoot), options.id);
    case 'secret-scan': return scanRepository(resolve(options.repo ?? repoRoot));
    case 'technical-research-collect':
    case 'technical-research-revalidate':
    case 'technical-research-check': {
      const repo=resolve(options.repo??repoRoot);
      const [context,decision,preparation,technicalResearch]=['context-file','decision-file','preparation-file','technical-research-file'].map(key=>readTechnicalJson(resolve(options[key])).value);
      const input={context,decision,preparation,technicalResearch};
      inspectTechnologyDecision({...input,repo});
      if(command==='technical-research-check')return inspectTechnicalResearch(input);
      if(!options.output||existsSync(resolve(options.output)))throw new Error('Informe saída nova; não sobrescreva evidência existente.');
      assertNoLinks(resolve(options.output));
      if(services.researchRequest!==undefined)throw new Error('Pesquisa técnica: injeção de transporte não permitida');
      const output=command==='technical-research-collect'?await collectTechnicalResearch(input):await revalidateTechnicalResearch(input);
      assertNoLinks(resolve(options.output));
      writeFileSync(resolve(options.output), JSON.stringify(output,null,2)+'\n',{flag:'wx'});
      return {status:command==='technical-research-collect'?'collected':'revalidated',technical_research_sha256:technicalResearchHash(output),output:resolve(options.output),business_authorized:false,next_step:command==='technical-research-collect'?'Revise os achados e revalide a pesquisa técnica.':'Solicite aceite humano do pacote exato; não autoriza implementação.'};
    }
    case 'research-diagnose': {
      const context = readContext(options['context-file']);
      const preparation = readDecision(options['preparation-file']);
      inspectPreparation({ context, preparation });
      if(preparation.capability_recommendations) inspectCapabilityRecommendations({ repo:repoRoot, preparation, requireReceipts:false });
      return diagnoseResearch({ context, preparation, offline:options.offline, request:services.researchRequest });
    }
    case 'research-collect': {
      if (!options.output || existsSync(resolve(options.output))) throw new Error('Informe saída nova; não sobrescreva evidência existente.');
      const context = readContext(options['context-file']);
      const input = readDecision(options['preparation-file']);
      inspectPreparation({ context, preparation:input });
      if(input.capability_recommendations) inspectCapabilityRecommendations({ repo:repoRoot, preparation:input, requireReceipts:false });
      const preparation = await collectResearch({ context, preparation:input, request:services.researchRequest });
      if(preparation.capability_recommendations) inspectCapabilityRecommendations({ repo:repoRoot, preparation });
      writeFileSync(resolve(options.output), JSON.stringify(preparation, null, 2) + '\n', { flag: 'wx' });
      return { status: 'collected', output: resolve(options.output), next_step: 'Revisar os achados contra o conteúdo consultado antes de criar.' };
    }
    case 'specialist-check': {
      const context = readContext(options['context-file']);
      const assessment = assessContext(context);
      if (assessment.status !== 'ready') return assessment;
      const preparation = readDecision(options['preparation-file']);
      const checked = inspectPreparation({ context, preparation });
      inspectCapabilityRecommendations({ repo: repoRoot, preparation });
      await verifyResearch({ context, preparation, request:services.researchRequest });
      return { ...checked, capability_recommendations: 'complete' };
    }
    case 'specialist-prepare': return await prepareSpecialist({ repo: resolve(options.repo ?? repoRoot), preparation: readDecision(options['preparation-file']) });
    case 'specialist-status': return withTraceability(inspectSpecialist(resolve(options.repo ?? repoRoot)));
    case 'consultation-record':
    case 'consultation-check': {
      try{
        const repo=resolve(options.repo??repoRoot),record=readBoundedJson(options.file);
        return command==='consultation-record'?recordConsultation({repo,record}):inspectConsultation(repo,record);
      }catch(error){
        const reason_code=Object.hasOwn(consultationReasons,error.reason_code)?error.reason_code:'consultation_unavailable';
        return {status:'blocked',reason_code,next_step:consultationReasons[reason_code]??'Confira os registros, as permissões locais e o contexto antes de repetir.'};
      }
    }
    case 'coherence-snapshot': return { snapshot_sha256: repositorySnapshot(resolve(options.repo ?? repoRoot)) };
    case 'coherence-run': return withTraceability(runCoherenceChecks({ repo: resolve(options.repo ?? repoRoot) }));
    case 'coherence-check': return completeCoherence({ repo: resolve(options.repo ?? repoRoot), report: read(options['report-file']) });
    case 'coherence-status': {
      const repo = resolve(options.repo ?? repoRoot); return inspectCoherence({ repo, report: readDocument(repo, 'references/domain-coherence.json') });
    }
    case 'technology-check': {
      const context=options['technical-research-file']?readSupplementalInput(options['context-file']):readContext(options['context-file']);
      const context_sha256 = technologyContextHash(context);
      if (!options['decision-file']) return { status: 'needs_research', context_sha256, next_step: 'Entender restrições e experiência da equipe, consultar fontes externas e registrar alternativas/decisão antes de gerar.' };
      const repo=resolve(options.repo??repoRoot);
      const raw=readSupplementalInput(options['decision-file']),preparation=readSupplementalInput(options['preparation-file']),technicalResearch=options['technical-research-file']?readTechnicalJson(resolve(options['technical-research-file'])).value:undefined;
      const decision=inspectTechnologyDecision({context,decision:raw,repo,preparation,technicalResearch});
      const research=technicalResearch?inspectTechnicalResearch({context,decision:raw,preparation,technicalResearch}):undefined;
      return {...decision,...(research?{technical_research:research}:{}),environment:inspectProductTools(decision.selection,{repo})};
    }
    case 'onboarding': return onboarding({ repo: resolve(options.repo ?? repoRoot), name: options.name, context: readContext(options['context-file']) });
    case 'adoption-start': return await adoptProject({
      repo: resolve(options.repo ?? repoRoot), name: options.name, problem: options.problem, provider: options.provider,
      prepareOnly: true, dryRun: options['dry-run'] ?? false, gitExecFileSync: services.adoptionGitExec,
      onProgress: (options.progress || services.interactiveAdoptionProgress) ? services.onAdoptionProgress : undefined
    });
    case 'adoption-preflight':
    case 'adopt-project': return await adoptProject({ provider: options.provider, repo: resolve(options.repo ?? repoRoot), name: options.name, context: options['technical-research-file']?readSupplementalInput(options['context-file']):readContext(options['context-file']), technologyDecision: readSupplementalInput(options['technology-file']), architectureDecision:readSupplementalInput(options['architecture-file']), preparation: readSupplementalInput(options['preparation-file']), technicalResearch:options['technical-research-file']?readTechnicalJson(resolve(options['technical-research-file'])).value:undefined, researchRequest: services.researchRequest, hostDependencies: services.hostDependencies, contextFile: options['context-file'] ? resolve(options['context-file']) : undefined, dryRun: options['dry-run'] ?? false, inspectOnly: command === 'adoption-preflight', details: options.details ?? false, onProgress: (options.progress || services.interactiveAdoptionProgress) ? services.onAdoptionProgress : undefined });
    case 'restore-adoption': if (!options.journal) throw new Error('journal obrigatório'); return restoreAdoption(resolve(options.journal), { dryRun: options['dry-run'] ?? false });
    case 'hash': return { sha256: sha256(readFileSync(resolve(options.file))) };
    case 'create-project': {
      const source = repoRoot;
      return await createProject({ name: options.name, target: options.target, provider: options.provider, context: options['technical-research-file']?readSupplementalInput(options['context-file']):readContext(options['context-file']), technologyDecision: readSupplementalInput(options['technology-file']), architectureDecision:readSupplementalInput(options['architecture-file']), preparation: readSupplementalInput(options['preparation-file']), technicalResearch:options['technical-research-file']?readTechnicalJson(resolve(options['technical-research-file'])).value:undefined, researchRequest: services.researchRequest, hostDependencies: services.hostDependencies, readinessReport: services.readinessReport, decisionRepo: resolve(options.repo ?? repoRoot), dryRun: options['dry-run'] ?? false });
    }
    case 'precheck': return withTraceability(precheck(resolve(options.repo ?? repoRoot), options.phase));
    case 'route': if(options.request!==undefined){if(options.category!==undefined)throw new Error('Use categoria ou pedido, não ambos');return routeRequest({request:options.request,lastAsset:options['last-asset']});}if(options['last-asset']!==undefined)throw new Error('Contexto visual exige pedido');return route(options.category);
    case 'providers': return Promise.all(['codex', 'claude', 'cursor'].map(provider => checkProvider(provider)));
    case 'install': return install(options.target ?? repoRoot, options.provider, { dryRun: options['dry-run'] ?? false });
    case 'contract': validateContract(options.kind, read(options.file)); return { status: 'valid', kind: options.kind };
    case 'resume': return validateContract('handoff', read(options.file));
    case 'validate': {
      const currentRoot = resolve(options.repo ?? repoRoot);
      const errors = validateInstalled(currentRoot, options.provider);
      for (const kind of contractKinds) assertSupported(loadSchema(kind));
      for (const role of catalog.specialists) {
        readFileSync(new URL(`skills/${role.skill}/SKILL.md`, factoryRoot), 'utf8');
        if (role.kind === 'reviewer' && !role.read_only) errors.push('reviewer deve ser read_only');
      }
      if (catalog.entrypoint !== 'cto' || catalog.delegation_depth_max !== 1) errors.push('governança divergente');
      return { status: errors.length ? 'blocked' : 'valid', errors, roles: catalog.specialists.length };
    }
    case 'dispatch': return dispatch({ repo: resolve(options.repo ?? repoRoot), provider: options.provider,
      task: read(options.task), phase: options.phase, files: read(options.files), timeoutMs: options.timeout === undefined ? 120000 : Number(options.timeout) });
  }
}
export function formatOperationalError(command,error){
  const code=typeof error?.code==='string'&&/^[A-Z0-9_]{2,24}$/.test(error.code)?error.code:null;
  if(!code)return null;
  const recovery={
    EPERM:'verifique as permissões de escrita do diretório; preserve o destino e inspecione temporários antes de removê-los.',
    EACCES:'verifique as permissões de escrita do diretório e tente novamente após corrigir o acesso.',
    EEXIST:'o destino já existe; preserve seu conteúdo e escolha um novo identificador ou reconcilie o registro.',
    ENOENT:'confirme que a pasta de destino existe e que o caminho informado está correto.',
    ENOTDIR:'confirme a estrutura da pasta de destino e preserve os arquivos existentes.',
    ENOSPC:'libere espaço em disco e confira os artefatos parciais antes de repetir.',
    EMFILE:'feche recursos/processos que mantenham muitos arquivos abertos e repita a operação.',
    ENFILE:'reduza a concorrência no host e repita a operação.'
  }[code]??'consulte o código operacional, preserve o destino e inspecione os artefatos antes de repetir.';
  const safeCommand=typeof command==='string'&&/^[a-z0-9-]{1,48}$/.test(command)?command:'toolkit';
  return `Comando ${safeCommand}: erro operacional ${code}; ${recovery}`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await main(process.argv.slice(2), {
      interactiveAdoptionProgress: Boolean(process.stderr.isTTY),
      onAdoptionProgress: ({ message }) => console.error(`[adoção] ${message}`)
    });
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    if (['blocked', 'failed', 'needs_input', 'empty', 'needs_review', 'needs_clarification', 'preparing', 'installation_required', 'verification_required'].includes(result?.status) || result?.failed > 0) process.exitCode = 2;
  } catch (error) {
    // Adoption errors identify controlled conflicts/recovery paths, never print file contents.
    if(['native-inventory-pe','native-inventory-check'].includes(process.argv[2]))console.log(JSON.stringify(nativeInventoryFailure(error),null,2));
    else if(formatOperationalError(process.argv[2],error))console.error(formatOperationalError(process.argv[2],error));
    else if (['install', 'adopt-project', 'adoption-start', 'adoption-preflight', 'restore-adoption', 'create-project', 'dependencies', 'research-diagnose', 'research-collect', 'technical-research-collect','technical-research-revalidate','technical-research-check','specialist-check', 'specialist-prepare', 'specialist-status', 'consultation-record', 'consultation-check', 'coherence-check', 'coherence-status', 'coherence-run','capability-report'].includes(process.argv[2])) console.error(error instanceof SyntaxError ? 'Documento da operação inválido.' : error.message);
    else console.error('Operação rejeitada: verifique comando, arquivos, contratos e conflitos. Use help.');
    process.exitCode = 2;
  }
}
