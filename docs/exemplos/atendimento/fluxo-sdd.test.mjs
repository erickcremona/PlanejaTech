// Ensaio didático: usa mecanismos reais de SDD e validação local; pesquisa,
// aceite e pareceres são fixtures sintéticos. Nada é copiado a projetos reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { preparationFor } from '../../../tools/IntegraTech.IA.Toolkit/tests/domain-fixture.mjs';
import { normalizeInitialContext } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/business-context.mjs';
import { specialistFiles } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/domain-specialist.mjs';
import { fingerprint } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/candidate.mjs';
import { prepareActionPlan, sddStatus, sddDelegation } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/sdd-workflow.mjs';
import { completeSDDTask } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/sdd-completion.mjs';
import { startTask, advanceTask } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/task-loop.mjs';
import { acceptCandidate, validateCandidate, reviewCandidate, engineeringStatus } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/engineering-loop.mjs';

import { demonstrateIntent, demonstrateEarlyPlanning, demonstrateRelease } from './jornada-release.mjs';

const source = 'src/atendimento.mjs';
const tests = 'src/atendimento.test.mjs';
const validationCommand = `node --test ${tests}`;
const readExample = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Atendimento: plano, candidato real, testes, checkpoint sintético, retomada e distribuição local por estágio', async t => {
  const workspace = mkdtempSync(join(tmpdir(), 'integratech-demo-atendimento-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const repo = join(workspace, 'projeto-fixture-pos-adocao');
  mkdirSync(repo);
  const save = (path, value) => {
    const bytes = typeof value === 'string' ? value : JSON.stringify(value);
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), bytes);
    return fingerprint(bytes);
  };
  const context = normalizeInitialContext({
    problem: 'Atendentes perdem solicitações sem responsável.',
    current_situation: 'Registros manuais não garantem os responsáveis.',
    stakeholders: ['Atendentes fictícios'],
    desired_outcomes: ['Registrar e consultar solicitações em memória'],
    success_criteria: ['Toda solicitação tem assunto e responsável'],
    scope: ['Registrar e listar solicitações'],
    constraints: ['Recorte didático sem interface, serviços ou persistência'],
    known_rules: ['Assunto e responsável obrigatórios; consulta não altera registros']
  });
  await demonstrateIntent(workspace, context);
  // Simula o estado materializado após uma adoção autorizada para o ensaio.
  const state = {
    execution_workflow: 'sdd-v2', scope_status: 'defined', plan_gate: 'approved',
    context_path: 'references/business-context.json',
    plan_path: 'references/business-plan.json',
    approval_path: 'references/approval.json',
    specialist_path: 'references/domain-specialist.json'
  };
  const contextHash = save(state.context_path, context);
  save('project.json', { name: 'Atendimento', provider: 'both', presentation: 'worker', is_model: false });
  demonstrateEarlyPlanning(repo, save);
  // Reutiliza a preparação sintética da suíte; não realiza consulta externa.
  const files = specialistFiles({ name: 'Atendimento', provider: 'both', context, preparation: preparationFor(context) });
  for (const [path, bytes] of files) save(path, bytes);
  const meta = JSON.parse(files.get(state.specialist_path));
  const consultationPath = 'references/domain-consultations/atendimento.json';
  save(consultationPath, {
    schema_version: 1, feature_id: 'atendimento',
    context_sha256: meta.context_sha256, preparation_sha256: meta.preparation_sha256, skill_sha256: meta.skill_sha256,
    findings: ['Fixture sintético: toda solicitação tem assunto e responsável'],
    domain_impacts: ['Validar registro e consulta']
  });
  const specificationPath = 'references/functional-spec.json';
  const specificationHash = save(specificationPath, {
    schema_version: 1, context_sha256: contextHash,
    requirements: [
      { id: 'registro', description: 'Registrar solicitação com assunto e responsável', scenarios: [
        { id: 'registro-valido', given: 'Assunto e responsável válidos', when: 'Registrar', then: 'Solicitação registrada com identificador' }
      ] },
      { id: 'consulta', description: 'Consultar lista sem alterar o registro', scenarios: [
        { id: 'consulta-valida', given: 'Solicitações registradas', when: 'Listar', then: 'Solicitações completas, em ordem e protegidas de alteração indireta' }
      ] }
    ]
  });
  const designPath = 'references/technical-design.json';
  const designHash = save(designPath, {
    schema_version: 1, context_sha256: contextHash, specification_sha256: specificationHash,
    architecture: ['Função JavaScript sem dependências, somente para este exemplo'],
    decisions: ['Dados efêmeros em memória; não é escolha de stack para produto real'],
    validation_strategy: ['Executar os testes reais do exemplo com o perfil Node']
  });
  const taskId = 'atendimento-basico';
  const planHash = save(state.plan_path, {
    schema_version: 2, context_sha256: contextHash, objective: 'Demonstrar registro e consulta de Atendimento',
    scope: ['Registro e consulta em memória'], out_of_scope: ['Interface, banco e integrações'], risks: [],
    consultation_paths: [consultationPath],
    specification_path: specificationPath, specification_sha256: specificationHash,
    design_path: designPath, design_sha256: designHash,
    phases: [{
      id: 'atendimento', depends_on: [], deliverables: ['Registro e consulta funcionais'],
      acceptance_criteria: ['Os dois testes do exemplo passam'], validation_commands: [validationCommand],
      tasks: [{
        id: taskId, requirement_ids: ['registro', 'consulta'], scenario_ids: ['registro-valido', 'consulta-valida'],
        owner: 'application-engineer', read_files: ['src'], write_files: ['src'],
        deliverables: ['Implementar atendimento em memória'],
        validation_commands: [validationCommand], test_paths: [tests],
        experience_impact: { classification: 'not_applicable', rationale: 'Demonstração sem interface de usuário.' }
      }]
    }]
  });
  save('references/approval-source.md', 'Aceite exclusivamente sintético para este ensaio descartável.');
  save(state.approval_path, {
    schema_version: 1, decision: 'approved', context_sha256: contextHash,
    plan_sha256: planHash, approved_by: 'Synthetic test fixture owner', approved_at: '2026-11-11T12:00:00Z',
    source_reference: 'references/approval-source.md'
  });
  save('references/project-state.json', state);
  // Oráculo anterior à implementação: os testes do exemplo são os mesmos.
  save(tests, readExample('./atendimento.test.mjs'));
  save(source, '// Implementação pendente no início do ensaio.\n');

  const preview = prepareActionPlan({ repo, dryRun: true });
  assert.equal(preview.status, 'planned');
  assert.equal(existsSync(join(repo, preview.path)), false);
  const action = prepareActionPlan({ repo });
  assert.equal(action.status, 'prepared');
  assert.deepEqual(sddStatus({ repo }).ready, [taskId]);
  const delegation = sddDelegation({ repo, id: taskId });
  const id = delegation.task_id;
  assert.equal(delegation.sdd.plan_sha256, planHash);
  startTask({ repo, delegation, phase: 'business', provider: 'codex' });
  let run = advanceTask({ repo, id, expectedRevision: 1, event: { type: 'gate_checked' } });
  run = advanceTask({ repo, id, expectedRevision: run.revision, event: { type: 'gate_checked' } });
  assert.equal(run.status, 'implementation_pending');

  // Materializa o candidato didático. Validação padrão: execução real dos testes.
  save(source, readExample('./atendimento.mjs'));
  run = acceptCandidate({ repo, id, expectedRevision: run.revision, profile: 'node-tests-v1' });
  run = await validateCandidate({ repo, id, expectedRevision: run.revision });
  assert.equal(run.status, 'review_pending', JSON.stringify(run.engineering.validation));
  assert.equal(run.engineering.validation.status, 'passed');
  assert.equal(run.engineering.validation.isolation, 'unverified');
  assert.ok(run.engineering.validation.test_files.some(item => item.path === tests));

  // Somente o parecer independente é substituído por simulador; o motor
  // ainda valida vínculos, candidato, escopo e checkpoint.
  const reviewed = [];
  run = await reviewCandidate({ repo, id, expectedRevision: run.revision, dispatcher: async ({ task, files, candidate }) => {
    const type = task.assigned_agent === 'code-reviewer' ? 'code' : 'security';
    reviewed.push(type);
    const path = `qa-artifacts/${task.task_id}.json`;
    save(path, { schema_version: 1, task_id: task.task_id, review_type: type, verdict: 'approved', findings: [], residual_risk: 'Parecer sintético do ensaio; não é revisão independente real.' });
    return { status: 'completed', verdict: 'approved', output: join(repo, path), run_id: task.task_id,
      candidate_sha256: candidate.sha256, package_sha256: fingerprint(files.map(path => ({ path, content: candidate.removed.includes(path) ? null : readFileSync(join(repo, path), 'utf8') }))) };
  } });
  assert.deepEqual(reviewed.sort(), ['code', 'security']);
  assert.equal(run.status, 'ready_for_delivery');
  assert.equal(engineeringStatus({ repo, id }).delivery_valid, true);
  const checkpoint = completeSDDTask({ repo, id: taskId, runId: id });
  assert.equal(checkpoint.status, 'completed');
  const before = readFileSync(join(repo, checkpoint.receipt), 'utf8');
  assert.equal(prepareActionPlan({ repo }).status, 'unchanged');
  assert.deepEqual(sddStatus({ repo }).completed, [taskId]);
  assert.deepEqual(sddStatus({ repo }).ready, []);
  assert.equal(completeSDDTask({ repo, id: taskId, runId: id }).status, 'unchanged');
  assert.equal(readFileSync(join(repo, checkpoint.receipt), 'utf8'), before);
  await demonstrateRelease({ repo, workspace, runId: id, sourcePath: source, save });
});
