import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync, lstatSync, unlinkSync, rmdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { execFileSyncWithFileFallback as execFileSync } from './process-fallback.mjs';
import { assertProjectName, prepareProject } from './project-generator.mjs';
import { contained, assertNoLinks, assertSanitized } from './paths.mjs';
import { restoreAdoption, transactionPath, exactHash, currentHash, atomicFileWrite } from './adoption-recovery.mjs';
import { normalizeInitialContext } from './business-context.mjs';
export { normalizeInitialContext } from './business-context.mjs';
import { assessContext } from './domain-specialist.mjs';
import { checkPolicy } from './policy.mjs';
import { auditToolkit, fingerprintToolkitFiles } from './toolkit-audit.mjs';
import { formatInstallationRequest } from './host-dependencies.mjs';
import { selectedProviders } from './provider-selection.mjs';
import { closeAdoptionFeedback, feedbackLogPath, hasAdoptionFeedback, recordAdoptionSignal } from './toolkit-feedback.mjs';

export const baselineHash = data => exactHash(data.toString('utf8').replaceAll('\r\n', '\n'));
const normalizeRemote = value => {
  const text = value.trim().replace(/^[^/@:]+@([^:]+):/, 'https://$1/');
  try {
    const url = new URL(text);
    return `${url.hostname}${url.pathname}`.replace(/\.git\/?$/i, '').replace(/\/$/, '').toLowerCase();
  } catch { return text.replace(/\.git\/?$/i, '').replace(/\/$/, '').toLowerCase(); }
};
const intentPath = '.scratch/adoption-intent.json';
const discoveryNextStep = 'Continue a descoberta. Recomende a arquitetura mais simples que atenda ao contexto e obtenha aceite antes de materializar o projeto.';
function initialAdoptionIntent(name, problem, provider) {
  assertProjectName(name);
  selectedProviders(provider);
  if (typeof problem !== 'string' || !problem.trim() || problem.trim().length > 1000) {
    throw new Error('Informe o problema em até 1.000 caracteres, sem segredos ou dados pessoais.');
  }
  assertSanitized(problem);
  return {schema_version: 1, status: 'prepared_for_discovery', name, problem: problem.trim(), provider,
    architecture: {starting_profile: 'simple-application', status: 'not_assessed'}};
}
function readAdoptionIntent(root) {
  const file = join(root, intentPath);
  assertNoLinks(file);
  if (!existsSync(file)) return null;
  const info = lstatSync(file);
  if (!info.isFile() || info.size > 8192) throw new Error('intenção de adoção inválida');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  const expected = initialAdoptionIntent(saved?.name, saved?.problem, saved?.provider);
  if (JSON.stringify(saved) !== JSON.stringify(expected)) throw new Error('intenção de adoção inválida');
  return expected;
}
export function onboarding({ repo, name, context }) {
  const identity = JSON.parse(readFileSync(transactionPath(resolve(repo), 'project.json'), 'utf8'));
  if (identity.is_model === false) return { status: 'project_real', name: identity.name, next_step: 'Ler o contexto existente e continuar a descoberta; não repetir adoção.' };
  if (name === undefined && context == null) {
    const intent = readAdoptionIntent(resolve(repo));
    if (intent) return {...intent, intent_path: intentPath, next_step: discoveryNextStep};
  }
  const questions = [];
  if (typeof name !== 'string' || !name.trim()) questions.push('Qual será o nome do projeto?');
  const assessed = assessContext(context);
  questions.push(...assessed.questions.map(q => q.question));
  return { status: questions.length ? 'needs_input' : 'needs_domain_research', questions };
}
export async function adoptProject({ onProgress, ...options }) {
  // Reporting is observational: a broken output sink cannot change
  // validation, writes, or recovery.
  const progress = typeof onProgress === 'function' ? (stage, status, message) => {
    try { onProgress({ stage, status, message }); } catch { /* Output is unavailable. */ }
  } : null;
  progress?.('preflight', 'started', 'Pré-checagem: conferindo a cópia e possíveis conflitos.');
  try {
    return await runAdoption({ ...options, progress });
  } catch (error) {
    progress?.('finish', 'blocked', 'Adoção interrompida. Confira o diagnóstico antes de repetir.');
    throw error;
  }
}
async function runAdoption({ progress, repo, name, context, dryRun = false, inspectOnly = false, details = false, prepareOnly = false, problem, contextFile, technologyDecision, architectureDecision, preparation, technicalResearch, researchRequest, provider, hostDependencies, gitExecFileSync = execFileSync }) {
  const root = resolve(repo);
  assertNoLinks(root);
  const identity = JSON.parse(readFileSync(transactionPath(root, 'project.json'), 'utf8'));
  if (identity.is_model !== true) throw new Error('projeto já é real/adotado; alteração de identidade deve ser uma tarefa explícita');
  if (checkPolicy({ repo: root, action: 'adopt', agent: 'cto', phase: 'discovery' }).status !== 'allowed') throw new Error('política não permite adoção');
  const baselinePath = `tools/${identity.name}.IA.Toolkit/fabrica/template-baseline.json`;
  const baselineSource = readFileSync(transactionPath(root, baselinePath));
  const baseline = JSON.parse(baselineSource.toString('utf8'));
  if (baseline.version !== 1 || !baseline.files || !baseline.canonical_repository) throw new Error('baseline inválido');
  let gitBlocker;
  if (existsSync(join(root, '.git'))) {
    assertNoLinks(join(root, '.git'));
    let remotes;
    try {
      remotes = gitExecFileSync('git', ['-C', root, 'config', '--get-regexp', String.raw`^remote\..*\.(url|pushurl)$`], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      if (error.status === 1) remotes = '';
      else {
        const code = ['EPERM', 'EACCES', 'ENOENT', 'ETIMEDOUT'].includes(error.code) ? error.code : 'git_probe_failed';
        const reason = `Não foi possível verificar os remotos Git (${code}). Reinicie a checagem no executor que consegue iniciar o Git nesta cópia.`;
        if (!inspectOnly) throw new Error(reason);
        gitBlocker = { id: 'git_remotes', status: 'unverified', reason };
      }
    }
    const canonical = normalizeRemote(baseline.canonical_repository);
    if (remotes?.split(/\r?\n/).filter(Boolean).some(line => normalizeRemote(line.replace(/^\S+\s+/, '')) === canonical))
      throw new Error('modelo canônico protegido: use uma cópia/repositório próprio antes de adotar');
  }
  const initial = prepareOnly || (inspectOnly && !contextFile) ? null : normalizeInitialContext(context);
  const old = new Set([...Object.keys(baseline.files), baselinePath]);
  const before = new Map();
  const conflicts = [];
  for (const path of old) {
    const full = transactionPath(root, path);
    if (!existsSync(full)) { conflicts.push(`arquivo do modelo ausente: ${path}`); continue; }
    const data = path === baselinePath ? baselineSource : readFileSync(full);
    const isInput = contextFile && resolve(contextFile) === full && path === 'references/business-context.json';
    if (isInput) {
      let selected;
      try { selected = normalizeInitialContext(JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))); }
      catch { throw new Error('arquivo de contexto selecionado inválido'); }
      if (JSON.stringify(selected) !== JSON.stringify(initial)) throw new Error('contexto selecionado diverge da entrada');
    }
    if (path !== baselinePath && !isInput && baselineHash(data) !== baseline.files[path]) conflicts.push(`arquivo do modelo alterado: ${path}`);
    before.set(path, data);
  }
  if (conflicts.length) throw new Error(`conflito: ${conflicts.slice(0, 10).join('; ')}${conflicts.length > 10 ? `; mais ${conflicts.length - 10} conflito(s)` : ''}`);
  // A resumed model keeps the chosen provider unless an explicit parameter
  // is supplied; a read-only diagnostic never changes the saved intent.
  const saved = readAdoptionIntent(root);
  const selectedProvider = provider ?? saved?.provider ?? identity.provider;
  if (prepareOnly) {
    const intent = initialAdoptionIntent(name, problem, selectedProvider);
    if (saved && JSON.stringify(saved) !== JSON.stringify(intent)) {
      throw new Error('conflito: já existe uma intenção de adoção diferente nesta cópia; preserve o registro existente');
    }
    if (!dryRun && !saved) {
      progress?.('apply', 'started', 'Registrando somente a intenção local, sem materializar o projeto.');
      const target = join(root, intentPath);
      assertNoLinks(target);
      mkdirSync(dirname(target), { recursive: true });
      assertNoLinks(target);
      atomicFileWrite(target, JSON.stringify(intent, null, 2) + '\n', { exclusive: true });
    }
    progress?.('finish', 'completed', dryRun ? 'Prévia da intenção concluída. Nada foi gravado.' : 'Preparação mínima concluída. A arquitetura ainda não foi avaliada.');
    return {...intent, status: dryRun ? 'planned' : intent.status, intent_path: intentPath, next_step: discoveryNextStep};
  }
  // Feedback is observational: neither its storage nor its absence may bypass a gate.
  const observe = code => {
    if (dryRun || inspectOnly) return;
    try { recordAdoptionSignal(root, code); }
    catch { progress?.('feedback', 'unavailable', 'Não foi possível registrar um achado local; preserve o diagnóstico original.'); }
  };
  progress?.('verification', 'started', 'Cópia conferida. Verificando pré-requisitos e evidências.');
  const sourceFingerprint=()=>fingerprintToolkitFiles(baselineSource,path=>before.get(path));
  const readinessReport = auditToolkit(root, {
    provider: selectedProvider, hostDependencies,
    report: inspectOnly ? 'none' : details ? 'full' : 'summary',
    // Reuse only this operation's checked bytes. Fresh checks before and
    // during the transaction below still detect changes after the snapshot.
    sourceFingerprint
  });
  if (readinessReport.structural_status === 'blocked') {
    observe('structural_audit_blocked');
    throw new Error(`auditoria estrutural do toolkit bloqueou a adoção: ${readinessReport.issues.join('; ')}`);
  }
  if (inspectOnly) {
    let scanBlocked=false;
    if(!readinessReport.verification)try{
      const verificationPath=contained(root,'.scratch/toolkit-verification.json');
      const stat=lstatSync(verificationPath);
      if(stat.isFile()&&stat.nlink===1&&stat.size<=64*1024){
        const report=JSON.parse(readFileSync(verificationPath,'utf8'));
        scanBlocked=report.status==='blocked'&&report.source_sha256===sourceFingerprint()
          &&Array.isArray(report.checks)&&report.checks.some(check=>check?.check==='secret_patterns'&&check.status==='blocked');
      }
    }catch{/* An unreadable diagnostic does not grant permission. */}
    const researchRoute = readinessReport.dependencies.research_route;
    const blockers = [
      ...(researchRoute?.status === 'blocked' ? [{id: 'research_route', status: 'blocked', reason_code: researchRoute.reason_code, reason: researchRoute.next_action}] : []),
      ...(gitBlocker ? [gitBlocker] : []),
      ...readinessReport.dependencies.checks.filter(item => item.required && item.status !== 'available')
        .map(({ id, status, reason }) => ({ id, status, reason: reason ?? null })),
      ...(!readinessReport.verification ? [{ id: 'model_verification', status: 'verification_required', reason: scanBlocked?'Execute secret-scan nesta mesma cópia e corrija o problema apontado antes de repetir npm run verify.':'Execute npm run verify em um ambiente que permita os subprocessos e mantenha a evidência junto deste conteúdo.' }] : [])
    ];
    progress?.('finish', blockers.length ? 'blocked' : 'completed', blockers.length
      ? 'Pré-checagem bloqueada. A descoberta pode continuar; veja as pendências no resultado.'
      : 'Pré-checagem concluída. Próximo passo: preparar a adoção.');
    return { status: blockers.length ? 'blocked' : 'ready_for_preparation', blockers,
      discovery_allowed: true,
      research_route: researchRoute ?? {status: 'not_checked', reason_code: 'research_network_not_checked', network: 'not_checked', next_action: 'A coleta oficial ainda precisa verificar o acesso às fontes antes de materializar.'},
      provider: selectedProvider, reviewers: readinessReport.dependencies.providers.map(({ id, status }) => ({ id, status })),
      model_verification: {
        status: readinessReport.verification ? 'current' : 'verification_required',
        ...(scanBlocked?{reason_code:'secret_scan_blocked'}:{}),
        path: '.scratch/toolkit-verification.json'
      },
      next_step: blockers.length
        ? 'Continue a descoberta. Antes de materializar, resolva as pendências listadas e obtenha os aceites aplicáveis.'
        : 'Conclua a descoberta e obtenha os aceites aplicáveis. Não repita npm run verify enquanto o conteúdo e o ambiente permanecerem os mesmos.' };
  }
  if (!dryRun) {
    const blockers = [];
    if (['installation_required', 'verification_required'].includes(readinessReport.dependencies.status)) {
      observe(readinessReport.dependencies.status === 'installation_required' ? 'host_missing' : 'host_unverified');
      blockers.push(formatInstallationRequest(readinessReport.dependencies));
    }
    if (!readinessReport.verification) blockers.push('Execute npm run verify (ou node tools/PlanejaTech.IA.Toolkit/scripts/verify-model.mjs) até obter a evidência aprovada para o conteúdo atual do toolkit.');
    if (blockers.length) throw new Error(`Adoção bloqueada. ${blockers.join(' ')}`);
  }
  progress?.('preview', 'started', 'Preparando a prévia e conferindo as decisões do projeto.');
  const waitNotice = progress && setTimeout(() => {
    progress('preview', 'waiting', 'A preparação ainda está em andamento.');
  }, 3000);
  waitNotice?.unref();
  let files;
  try {
    files = await prepareProject({ source: root, name, provider: selectedProvider, context: initial, technologyDecision, architectureDecision, preparation, technicalResearch, researchRequest, decisionRepo: root, readinessReport });
  } finally {
    if (waitNotice) clearTimeout(waitNotice);
  }
  const newIdentity = JSON.parse(files.get('project.json'));
  newIdentity.adoption = { status: 'adopted', context_path: 'references/business-context.json' };
  files.set('project.json', JSON.stringify(newIdentity, null, 2) + '\n');
  files.set('references/business-context.json', JSON.stringify(initial, null, 2) + '\n');
  files.set('README.md', files.get('README.md').replace('O problema de negócio ainda não foi definido.', 'Projeto real com contexto inicial registrado em references/business-context.json. Continue a descoberta a partir dos fatos já informados.').replace('Nenhum remoto, credencial, aprovação ou evidência de outro projeto foi herdado.', 'Git, remotos existentes e arquivos pessoais foram preservados. Adoção não autoriza push, deploy ou implementação sem os gates aplicáveis.'));
  // An existing feedback log is not a template output to replace or roll back.
  if (files.has(feedbackLogPath) && hasAdoptionFeedback(root)) files.delete(feedbackLogPath);
  for (const path of files.keys()) {
    const full = transactionPath(root, path);
    if (existsSync(full) && !old.has(path)) throw new Error(`conflito: destino já existe: ${path}`);
  }
  const operations = [...new Set([...old, ...files.keys()])].sort((a, b) => a === 'project.json' ? 1 : b === 'project.json' ? -1 : a.localeCompare(b))
    .map(path => ({ path, before: before.has(path) ? exactHash(before.get(path)) : null, after: files.has(path) ? exactHash(Buffer.from(files.get(path), 'utf8')) : null }));
  if (dryRun) {
    progress?.('finish', 'completed', 'Prévia concluída. Nenhum arquivo da cópia foi alterado.');
    return { status: 'planned', name, root, dependencies: readinessReport.dependencies, operations: operations.map(op => ({ path: op.path, action: op.after === null ? 'remove' : op.before === null ? 'create' : 'replace' })), capability_recommendations: { path: 'references/capability-recommendations.md', ...(details ? { content: files.get('references/capability-recommendations.md') } : {}), presentation_required_before_product_work: true } };
  }
  progress?.('apply', 'started', 'Preparando a recuperação e aplicando a adoção.');
  const parent = join(root, '.scratch/adoptions');
  assertNoLinks(parent);
  mkdirSync(parent, { recursive: true });
  const run = mkdtempSync(join(parent, 'adopt-'));
  const journalPath = join(run, 'journal.json');
  for (const [path, data] of before) { const dest = contained(run, `before/${path}`); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, data); }
  for (const [path, text] of files) { const dest = contained(run, `after/${path}`); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, text, 'utf8'); }
  writeFileSync(join(run, 'recover.mjs'), readFileSync(new URL('adoption-recovery.mjs', import.meta.url)));
  const journal = { version: 1, repo: root, status: 'prepared', operations };
  const save = () => atomicFileWrite(journalPath, JSON.stringify(journal, null, 2) + '\n');
  save();
  try {
    // Verify the complete precondition again before the first mutation.
    for (const operation of operations) if (currentHash(transactionPath(root, operation.path)) !== operation.before) throw new Error('conflito após preparação');
    journal.status = 'applying'; save();
    for (const operation of operations) {
      const full = transactionPath(root, operation.path);
      if (currentHash(full) !== operation.before) throw new Error('conflito durante aplicação');
      if (operation.after === null) unlinkSync(full);
      else { mkdirSync(dirname(full), { recursive: true }); atomicFileWrite(full, files.get(operation.path), { exclusive: operation.before === null }); }
    }
    // Remove only empty directories left by controlled removals. Never recurse into user files.
    for (const operation of operations.filter(op => op.after === null)) {
      let directory = dirname(transactionPath(root, operation.path));
      while (directory !== root) {
        try { rmdirSync(directory); }
        catch (error) { if (['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(error.code)) break; throw error; }
        directory = dirname(directory);
      }
    }
    journal.status = 'applied'; save();
  } catch (error) {
    journal.status = 'recovery_required';
    try { save(); } catch { /* Previous complete journal remains usable. */ }
    progress?.('recovery', 'started', 'A aplicação falhou. Tentando restaurar a cópia.');
    try {
      restoreAdoption(journalPath);
    } catch {
      progress?.('recovery', 'blocked', 'Restauração automática bloqueada. Veja o diagnóstico de recuperação.');
      throw new Error(`adoção interrompida; recuperação local necessária: ${journalPath}`);
    }
    observe('apply_rolled_back');
    progress?.('recovery', 'completed', 'Cópia restaurada. A adoção não foi concluída.');
    throw error;
  }
  let feedback;
  try { feedback = closeAdoptionFeedback({repo:root}); }
  catch { feedback = {status:'unavailable',next_step:'Não foi possível preparar o pacote local. Revise o registro e execute feedback-close.'}; }
  if (feedback.status !== 'no_findings') progress?.('feedback', 'completed', feedback.next_step);
  progress?.('finish', 'completed', 'Adoção concluída. Os relatórios estão nos caminhos informados no resultado.');
  return { status: 'adopted', ...(feedback.status === 'no_findings' ? {} : {feedback}), name, root, journal: journalPath, recovery: join(run, 'recover.mjs'), dependencies: readinessReport.dependencies, readiness_report: { status: readinessReport.status, generation_status: 'generated', path: 'references/toolkit-readiness.md', ...(details ? { content: readinessReport.content } : {}), presentation_required_before_product_work: true }, capability_recommendations: { status: 'ready', path: 'references/capability-recommendations.md', ...(details ? { content: files.get('references/capability-recommendations.md') } : {}), presentation_required_before_product_work: true }, next_step: 'Apresente os relatórios de prontidão e de recomendações antes de iniciar qualquer trabalho do produto.' };
}
