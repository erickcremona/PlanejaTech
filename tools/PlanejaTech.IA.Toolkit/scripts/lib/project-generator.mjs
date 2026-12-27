import {requireProductTools} from './product-tools.mjs';
import {inspectArchitectureDecision} from './architecture-decision.mjs';
import {productDocuments} from './product-entry.mjs';
import { designDraft,designPath } from './interface-design.mjs';
import { interfaceFiles } from './interface-profile.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, mkdtempSync, rmSync, rmdirSync, renameSync } from 'node:fs';
import { resolve, relative, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contained, assertNoLinks } from './paths.mjs';
import { inspectTechnologyDecision, readTechnologyApprovalEvidence } from './technology-decision.mjs';
import { specialistFiles, digest } from './domain-specialist.mjs';
import { technicalResearchPath, technicalResearchHash, technicalResearchText, verifyTechnicalResearchOnline, readTechnicalFileSnapshot } from './technical-research.mjs';
import { verifyResearch, verifyTechnologySources } from './domain-research.mjs';
import { normalizeInitialContext } from './business-context.mjs';
import { selectedProviders } from './provider-selection.mjs';
import { initialTraceability } from './traceability-sync.mjs';
import { providerFiles } from './installer.mjs';
import { auditToolkit, toolkitSourceFingerprint } from './toolkit-audit.mjs';
import { inspectHostDependencies, formatInstallationRequest } from './host-dependencies.mjs';
import { inspectCapabilityRecommendations, renderCapabilityRecommendations } from './capability-recommendations.mjs';

const sourceRoot = fileURLToPath(new URL('../../../../', import.meta.url));
export function assertProjectName(name) {
  if (typeof name !== 'string' || !/^[A-Z][A-Za-z0-9]{0,49}$/.test(name)
    || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(name)) throw new Error('nome inválido: use PascalCase alfanumérico, sem nomes reservados');
}
export async function prepareProject({ name, provider = 'both', source = sourceRoot, context, technologyDecision, architectureDecision, preparation, technicalResearch, researchRequest, decisionRepo = source, hostDependencies, readinessReport: existingReadiness }) {
  if (!technologyDecision) throw new Error('Decisão tecnológica pesquisada e aprovada obrigatória.');
  context=structuredClone(context);technologyDecision=structuredClone(technologyDecision);architectureDecision=structuredClone(architectureDecision);preparation=structuredClone(preparation);technicalResearch=structuredClone(technicalResearch);
  const approvedSnapshot=readTechnologyApprovalEvidence(technologyDecision,decisionRepo),approvedBytes=approvedSnapshot.bytes;
  const sameEvidence=(a,b)=>a.bytes.equals(b.bytes)&&JSON.stringify(a.identity)===JSON.stringify(b.identity);
  const ensureApprovalUnchanged=()=>{if(!sameEvidence(readTechnologyApprovalEvidence(technologyDecision,decisionRepo),approvedSnapshot))throw new Error('aceite tecnológico alterado durante a preparação; preserve o registro e reavalie');};
  const technology = inspectTechnologyDecision({ decision: technologyDecision, context, repo: decisionRepo, requireApproval: true, preparation, technicalResearch });
  requireProductTools(technology.selection,decisionRepo);
  verifyTechnologySources(technologyDecision, preparation,{context,technicalResearch});
  await verifyResearch({ context, preparation, request: researchRequest });
  ensureApprovalUnchanged();
  if(technicalResearch){
    const sha=technicalResearchHash(technicalResearch),proof=await verifyTechnicalResearchOnline({context,preparation,decision:technologyDecision,technicalResearch});
    if(proof.technical_research_sha256!==sha||technicalResearchHash(technicalResearch)!==sha)throw new Error('Pesquisa técnica: pacote alterado entre planejamento e verificação');
  }
  ensureApprovalUnchanged();
  inspectCapabilityRecommendations({ repo: source, preparation });
  if (!architectureDecision) throw new Error('Decisão arquitetural pesquisada e aprovada obrigatória.');
  const initialContext = normalizeInitialContext(context);
  const architecture = inspectArchitectureDecision({ repo: decisionRepo, context: initialContext, technologyDecision, decision: architectureDecision, requireApproval: true });
  if (architecture.mode !== 'initial' || architectureDecision.layout.name !== name || architectureDecision.layout.stack !== technology.selection.stack) throw new Error('Decisão arquitetural diverge do produto ou da stack aprovada.');
  assertProjectName(name);
  selectedProviders(provider);
  const identity = JSON.parse(readFileSync(resolve(source, 'project.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(contained(source, `tools/${identity.name}.IA.Toolkit/fabrica/project-template.json`), 'utf8'));
  const slug = name.toLowerCase();
  const render = text => text.replaceAll(identity.name, name).replaceAll(identity.slug, slug);
  // Internal IDs were checked against the source catalog. They must also
  // resolve in the adopted catalog after renaming. Preserve the caller's
  // preparation, all research receipts, external names and business facts.
  preparation = structuredClone(preparation);
  for (const item of preparation.capability_recommendations.items) {
    if (item.scope === 'toolkit_builtin') item.name = render(item.name);
  }
  const files = new Map();
  const readinessReport = existingReadiness ?? auditToolkit(source, { provider, hostDependencies });
  if (readinessReport.status === 'blocked') throw new Error(`auditoria estrutural bloqueou a criação: ${readinessReport.issues.join('; ')}`);
  files.set('references/toolkit-readiness.md', readinessReport.content);
  const capabilityReport = renderCapabilityRecommendations({ name, context: initialContext, preparation });
  files.set('references/capability-recommendations.md', capabilityReport);
  const sourceSkills = [];
  for (const path of manifest.files) {
    if (typeof path !== 'string' || /(^|\/)(?:\.git|\.scratch|\.vs|bin|obj|secrets|node_modules|qa-artifacts|runtime-publish)(?:\/|$)/i.test(path)) throw new Error('manifesto inválido');
    if (path.endsWith('/template-baseline.json')) continue;
    if (['AGENTS.md', 'CLAUDE.md'].includes(path) || /^\.(?:codex|agents|claude|cursor)\//.test(path)) continue;
    // Controlled example files belong to the original model, so adoption can remove them.
    const internalFixture = path.startsWith(`tools/${identity.name}.IA.Toolkit/tests/fixtures/`);
    if (path.startsWith('src/') || path.startsWith('tests/') || (!internalFixture && /\.(?:sln|csproj)$/i.test(path)) || ['global.json', 'Directory.Build.props'].includes(path)) continue;
    const origin = contained(source, path);
    const stat = statSync(origin);
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('origem inválida');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(origin));
    const skill = path.match(/\/fabrica\/skills\/([^/]+)\/SKILL\.md$/);
    if (skill) sourceSkills.push([skill[1], text]);
    const destination = render(path);
    if (files.has(destination)) throw new Error('colisão de arquivos');
    files.set(destination, ['THIRD-PARTY-NOTICES.md','AUTHORS.md'].includes(path) ? text : render(text));
  }
  const rolesPath = manifest.files.find(path => path.endsWith('/fabrica/team/catalog.yaml'));
  const roles = JSON.parse(readFileSync(contained(source, rolesPath), 'utf8')).specialists;
  for (const [path, text] of providerFiles(provider, roles, sourceSkills, {productName:name})) {
    const productEntry = text.replace('Continue o produto existente.', 'Antes de qualquer trabalho de produto na primeira sessão, leia references/toolkit-readiness.md e references/capability-recommendations.md; verifique capability-status antes de apresentar as recomendações como atuais. Se estiverem obsoletas, faça nova pesquisa e use capability-report para atualização preservando o histórico. Recomendações não instalam componentes. Continue o produto existente.');
    files.set(render(path), render(productEntry));
  }
  const architectural=structuredClone(architectureDecision);
  const architecturalSnapshot=readTechnicalFileSnapshot(contained(decisionRepo,architectural.approval.source_reference),256*1024),architecturalBytes=architecturalSnapshot.bytes;
  if(digest(architecturalBytes)!==architectural.approval.source_reference_sha256)throw new Error('aceite arquitetural alterado durante preparação');
  const architecturalEvidence=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(architecturalBytes);
  architectural.approval.source_reference='references/architecture-approval.md';
  files.set('references/architecture-approval.md',architecturalEvidence);
  files.set('references/architecture-decision.json',JSON.stringify(architectural,null,2)+'\n');
  files.set('project.json', JSON.stringify({ schema_version: 1, name, slug, provider, is_model: false }, null, 2) + '\n');
  const decision = structuredClone(technologyDecision);
  ensureApprovalUnchanged();
  const evidence = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(approvedBytes);
  decision.approval.source_reference = 'references/technology-approval.md';
  files.set('references/technology-approval.md', evidence);
  files.set('references/technology-decision.json', JSON.stringify(decision, null, 2) + '\n');
  files.set('references/business-context.json', JSON.stringify(initialContext, null, 2) + '\n');
  files.set('references/toolkit-feedback.jsonl', '');
  files.set('references/toolkit-feedback.md', `# Feedback da adoção

O registro local \`references/toolkit-feedback.jsonl\` é append-only. Em aplicação real, o toolkit registra sinais técnicos conhecidos, como dependência obrigatória não verificável, bloqueio estrutural ou recuperação após uma falha. Pré-checagem e dry-run não gravam. O registro não decide a causa final e a captura não interrompe o trabalho.

Quem conduz a adoção registra por iniciativa própria, com \`feedback-add --file arquivo.json\`, problemas que o código não pode perceber: releituras ou verificações redundantes, instruções conflitantes, bloqueios que não se aplicam à tarefa e saídas desnecessárias. Consulte \`feedback-list\` para evitar duplicatas. Use etapa (stage), descrição (description), evidência (evidence), impacto (project_impact), classificação (modelo/ambiente/produto/inconclusivo) e melhoria sugerida (suggested_improvement). Preencha \`sanitized_description\`, \`sanitized_evidence\`, \`sanitized_impact\` e \`sanitized_improvement\` apenas com dados técnicos mínimos; o pacote não usa os campos brutos. Nunca registre segredos nem exporte código, documentos, dados pessoais ou contexto privado.

No encerramento, rode \`npm run toolkit -- feedback-close\`. Se houver achados pendentes, apresente a contagem e o caminho em \`.scratch/\`; peça ao usuário que revise e envie somente o JSON sanitizado à pessoa responsável pelo repositório-modelo de origem. Se faltar sanitização, registre uma versão sanitizada com feedback-add e marque a entrada original como adiada com o motivo, preservando o histórico. Não compartilhe o JSONL bruto. Se não houver achados pendentes, nenhum pacote ou aviso de envio é necessário. Não envie nenhum arquivo automaticamente. A triagem e as correções do modelo são decisões separadas.
`);
  for (const [path, text] of specialistFiles({ name, provider, context, preparation })) files.set(path, text);
  for (const [path, text] of interfaceFiles({ name, provider, context, decision, technicalResearch })) files.set(path, text);
  const finalState = {
    schema_version: 1,
    scope_status: 'pending',
    plan_gate: 'pending',
    active_phase: 'discovery',
    execution_workflow: 'sdd-v2',
    architecture_mode: 'managed-v1',
    architecture_path: 'references/architecture-decision.json',
    system_design_mode: 'contextual-v1',
    context_path: 'references/business-context.json',
    technology_decision_path: 'references/technology-decision.json',
    plan_path: null,
    approval_path: null,
    business_implementation: 'blocked_until_scope_and_plan',
    capability_recommendations_sha256: digest(capabilityReport),
    external_actions_authorized: false
  };
  if (files.has('references/interface-profile.json')) {
    finalState.interface_profile_path = 'references/interface-profile.json';
    files.set(designPath,JSON.stringify(designDraft(JSON.parse(files.get(finalState.interface_profile_path)),context),null,2)+'\n');
  }
  if(technicalResearch){
    finalState.technical_research_path=technicalResearchPath(technicalResearch);
    finalState.technical_research_sha256=technicalResearchHash(technicalResearch);
    files.set(finalState.technical_research_path,technicalResearchText(technicalResearch));
  }
  finalState.specialist_path = 'references/domain-specialist.json';
  finalState.workflow_status = 'materialized';
  files.set('references/project-state.json', JSON.stringify(finalState, null, 2) + '\n');
  files.set('references/traceability-graph.json', JSON.stringify({ schema_version: 1, nodes: [], edges: [] }, null, 2) + '\n');
  files.set('references/traceability-graph.json', JSON.stringify(initialTraceability(files), null, 2) + '\n');
  for(const [path,text] of productDocuments({name,context:initialContext,preparation,decision,architecture:architectural,authorship:files.get('AUTHORS.md'),toolkitManual:files.get(`tools/${name}.IA.Toolkit/fabrica/toolkit-manual.md`)})) files.set(path,text);
  ensureApprovalUnchanged();
  if(!sameEvidence(readTechnicalFileSnapshot(contained(decisionRepo,architectureDecision.approval.source_reference),256*1024),architecturalSnapshot))throw new Error('aceite arquitetural alterado durante preparação');
  return files;
}
export async function createProject({ name, target, provider = 'both', dryRun = false, context, technologyDecision, architectureDecision, preparation, technicalResearch, researchRequest, decisionRepo = sourceRoot, hostDependencies: injectedHostDependencies, readinessReport: injectedReadinessReport }) {
  if (typeof target !== 'string' || !target.trim()) throw new Error('destino obrigatório');
  const root = resolve(target);
  const rel = relative(sourceRoot, root);
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) throw new Error('destino deve ficar fora do modelo');
  assertNoLinks(root);
  if (existsSync(root) && (!statSync(root).isDirectory() || readdirSync(root).length)) throw new Error('destino deve ser uma pasta vazia');
  const hostDependencies = injectedHostDependencies ?? inspectHostDependencies({ repo: sourceRoot, provider });
  const sourceIsModel = JSON.parse(readFileSync(resolve(sourceRoot, 'project.json'), 'utf8')).is_model === true;
  const files = await prepareProject({ name, provider, context, technologyDecision, architectureDecision, preparation, technicalResearch, researchRequest, decisionRepo, hostDependencies, readinessReport: injectedReadinessReport });
  const capabilityReport = files.get('references/capability-recommendations.md');
  if (!dryRun && ['installation_required', 'verification_required'].includes(hostDependencies.status)) throw new Error(formatInstallationRequest(hostDependencies));
  const readiness = injectedReadinessReport ?? auditToolkit(sourceRoot, { provider, hostDependencies });
  if (injectedReadinessReport && (readiness.status !== 'ready' || readiness.structural_status !== 'passed'
    || sourceIsModel && (readiness.verification?.status !== 'passed' || readiness.verification.source_sha256 !== toolkitSourceFingerprint(sourceRoot)
      || !Array.isArray(readiness.verification.checks) || !readiness.verification.checks.length))) throw new Error('Relatório de prontidão injetado inválido ou obsoleto.');
  if (readiness.structural_status === 'blocked') throw new Error(`auditoria estrutural bloqueou a criação: ${readiness.issues.join('; ')}`);
  if (!dryRun && sourceIsModel && !readiness.verification) throw new Error('Criação bloqueada: execute npm run verify e vincule a evidência ao conteúdo atual do toolkit.');
  for (const path of files.keys()) contained(root, path);
  if (dryRun) return { status: 'planned', name, provider, dependencies: hostDependencies, readiness: { status: readiness.status, verification: readiness.verification ?? null }, files: [...files.keys()], capability_recommendations: { path: 'references/capability-recommendations.md', content: capabilityReport, presentation_required_before_product_work: true } };
  // Recheck immediately before creating files; only explicit destinations are written.
  assertNoLinks(root);
  if (existsSync(root) && readdirSync(root).length) throw new Error('destino alterado durante planejamento');
  // Build outside the final destination, then publish the entire tree at once.
  const parent = dirname(root);
  assertNoLinks(parent); mkdirSync(parent, { recursive: true });
  const staging = mkdtempSync(resolve(parent, '.factory-create-'));
  let removedEmpty = false;
  try {
    for (const [path, text] of files) {
      const full = contained(staging, path);
      mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, text, 'utf8');
    }
    assertNoLinks(root);
    if (existsSync(root)) {
      if (!statSync(root).isDirectory() || readdirSync(root).length) throw new Error('destino alterado durante preparação');
      rmdirSync(root); removedEmpty = true;
    }
    renameSync(staging, root);
  } catch (error) {
    if (removedEmpty && !existsSync(root)) mkdirSync(root);
    throw error;
  } finally { if (existsSync(staging)) rmSync(staging, { recursive: true, force: true }); }
  const readinessReport = readiness;
  return { status: 'created', name, provider, target: root, files: files.size, dependencies: hostDependencies, readiness_report: { status: readinessReport.status, generation_status: 'generated', path: 'references/toolkit-readiness.md', content: readinessReport.content, presentation_required_before_product_work: true }, capability_recommendations: { status: 'ready', path: 'references/capability-recommendations.md', content: capabilityReport, presentation_required_before_product_work: true }, next_step: 'Apresente os relatórios de prontidão e de recomendações antes de iniciar qualquer trabalho do produto.' };
}
