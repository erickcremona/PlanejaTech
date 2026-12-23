// Helpers exclusivos da demonstração. Não são usados na adoção ou publicação real.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { adoptProject, onboarding } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/project-adoption.mjs';
import { releasePreflight } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/release-preflight.mjs';
import { initializeRelease, checkRelease, releaseEvidenceBinding, releaseCriteria, deployRelease, recordReleaseValidation } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/release-workflow.mjs';
import { productStatus } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/product-status.mjs';
import { fingerprint } from '../../../tools/IntegraTech.IA.Toolkit/scripts/lib/candidate.mjs';

const modelRoot = fileURLToPath(new URL('../../../', import.meta.url));
const baselinePath = 'tools/IntegraTech.IA.Toolkit/fabrica/template-baseline.json';

export async function demonstrateIntent(workspace, context) {
  const model = join(workspace, 'copia-modelo');
  const baseline = JSON.parse(readFileSync(join(modelRoot, baselinePath), 'utf8'));
  for (const file of [...Object.keys(baseline.files), baselinePath]) {
    const destination = join(model, file);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, readFileSync(join(modelRoot, file)));
  }
  const input = { repo: model, name: 'Atendimento', provider: 'both', problem: context.problem, prepareOnly: true };
  const preview = await adoptProject({ ...input, dryRun: true });
  assert.equal(preview.status, 'planned');
  assert.equal(existsSync(join(model, preview.intent_path)), false);
  const result = await adoptProject(input);
  assert.equal(result.status, 'prepared_for_discovery');
  assert.equal(JSON.parse(readFileSync(join(model, 'project.json'), 'utf8')).is_model, true);
  assert.deepEqual(await adoptProject(input), result);
  assert.equal(onboarding({ repo: model }).name, 'Atendimento');
  // A fase seguinte é um projeto de fixture que representa o estado pós-adoção.
  // Não se declara que as pesquisas, decisões e permissões de adoção foram obtidas.
}

export function demonstrateEarlyPlanning(repo, save) {
  save('references/release-strategy.json', {
    schema_version: 1, product_type: 'cli', distribution: 'local-file',
    network_required: false, persistent_data: false, external_credentials: false,
    public_domain: false, checks: {}
  });
  const report = releasePreflight({ repo });
  assert.equal(report.status, 'planning');
  const status = id => report.checks.find(row => row.id === id)?.status;
  for (const id of ['store_account', 'hosting', 'public_domain', 'secrets', 'backup_migration']) {
    assert.equal(status(id), 'not_applicable', id);
  }
  for (const id of ['artifact_build', 'staging', 'smoke_tests']) {
    assert.equal(status(id), 'pending', id);
  }
}

function smokeDelivery(destination) {
  // Executa o arquivo efetivamente distribuído, não o fonte do projeto.
  // O caminho é recebido como argumento, não interpolado no programa.
  return execFileSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import { pathToFileURL } from 'node:url';
    const { criarAtendimento } = await import(pathToFileURL(process.argv[1]));
    const app = criarAtendimento();
    app.registrar('Solicitação de demonstração','Pessoa fictícia');
    assert.equal(app.listar().length, 1);
    assert.equal(app.listar()[0].responsavel, 'Pessoa fictícia');
    assert.throws(() => app.registrar('Solicitação inválida', ''));
    console.log('SMOKE_ATENDIMENTO_OK');
  `, destination], { encoding: 'utf8', timeout: 5000, env: {} }).trim();
}

export async function demonstrateRelease({ repo, workspace, runId, sourcePath, save }) {
  const id = 'atendimento-v1';
  const staging = join(workspace, 'homologacao');
  const production = join(workspace, 'producao-local');
  mkdirSync(staging);
  mkdirSync(production);
  const destinations = { staging: join(staging, 'atendimento.mjs'), production: join(production, 'atendimento.mjs') };
  const bytes = readFileSync(join(repo, sourcePath));
  const artifactPath = 'qa-artifacts/atendimento.mjs';
  mkdirSync(dirname(join(repo, artifactPath)), { recursive: true });
  writeFileSync(join(repo, artifactPath), bytes);
  const artifactHash = fingerprint(bytes);
  const draft = initializeRelease({ repo, id });
  assert.equal(draft.status, 'draft');
  const plan = JSON.parse(readFileSync(join(repo, draft.path), 'utf8'));
  assert.equal(checkRelease({ repo, id }).status, 'preparing');
  plan.run_id = runId;
  plan.artifact = { path: artifactPath, sha256: artifactHash };
  plan.target = {
    kind: 'local-artifact', environment: 'staging', destination: destinations.staging,
    rationale: 'Cópia local fictícia sem serviço remoto.',
    research: [{ url: 'https://example.com/synthetic', accessed_at: '2026-01-01',
      finding: 'Fixture de planejamento, não é pesquisa externa efetiva.' }]
  };
  const evidencePath = 'qa-artifacts/evidencias-release-fixture.md';
  const evidenceHash = save(evidencePath, 'Fixture sintético exclusivo do ensaio: critérios de preparação exercitam o contrato, não são garantias reais de operação.');
  function prepareCriteria() {
    for (const key of releaseCriteria) plan.criteria[key] = {
      status: 'passed', release_binding_sha256: releaseEvidenceBinding(plan), verified_by: 'Synthetic fixture owner',
      verified_at: new Date().toISOString(), statement: 'Registro sintético de preparação do ensaio, sem aceite humano real.',
      evidence_path: evidencePath, evidence_sha256: evidenceHash
    };
    save(draft.path, plan);
  }
  function approve(stage, readiness) {
    const path = `qa-artifacts/aceite-${stage}-fixture.json`;
    save(path, {
      kind: 'release_deploy', decision: 'approved', stage, manifest_sha256: readiness.manifest_sha256,
      approved_by: 'Synthetic fixture owner', approved_at: new Date().toISOString(),
      source_reference: evidencePath, source_reference_sha256: evidenceHash
    });
    return join(repo, path);
  }
  async function distributeAndObserve(stage, approvalFile) {
    const readiness = checkRelease({ repo, id, stage });
    assert.equal(readiness.status, stage === 'staging' ? 'ready_for_staging' : 'ready_for_production', JSON.stringify(readiness.blockers));
    const preview = deployRelease({ repo, id, stage, dryRun: true });
    assert.equal(preview.status, 'planned');
    assert.equal(existsSync(destinations[stage]), false);
    assert.throws(() => deployRelease({ repo, id, stage }));
    assert.equal(existsSync(destinations[stage]), false);
    const deployment = deployRelease({ repo, id, stage, approvalFile });
    assert.equal(deployment.status, 'distributed');
    assert.equal(deployment.scope, 'artifact_copy_only');
    assert.equal(deployment.application_health, 'not_observed');
    assert.deepEqual(checkRelease({ repo, id, stage }).post_deploy_validation,
      { status: 'pending', distribution: 'distributed' });
    const distributedStatus = await productStatus({ repo });
    assert.equal(distributedStatus.release.selection, 'automatic');
    assert.equal(distributedStatus.release.stage, stage);
    assert.equal(distributedStatus.release.distribution, 'distributed');
    assert.equal(distributedStatus.release.validation, 'pending');
    assert.equal(distributedStatus.current_phase, stage);
    assert.equal(distributedStatus.stages.find(item => item.id === stage).status, 'in_progress');
    assert.equal(fingerprint(readFileSync(destinations[stage])), artifactHash);
    const smoke = smokeDelivery(destinations[stage]);
    assert.equal(smoke, 'SMOKE_ATENDIMENTO_OK');
    const path = `qa-artifacts/smoke-${stage}.md`;
    const digest = save(path, `Execução local real do arquivo distribuído em ${stage}: ${smoke}; artefato ${artifactHash}. Atestação sintética de fixture, sem certificação de ambiente real.`);
    const record = `qa-artifacts/validacao-${stage}-fixture.json`;
    save(record, {
      schema_version: 1, release_id: id, stage, manifest_sha256: readiness.manifest_sha256,
      artifact_sha256: artifactHash, destination: destinations[stage],
      receipt_path: relative(repo, deployment.receipt).split('\\').join('/'), status: 'passed',
      verified_by: 'Synthetic fixture owner', verified_at: new Date().toISOString(),
      statement: 'Smoke real do artefato local; aceite de fixture somente para demonstrar o vínculo.',
      evidence_path: path, evidence_sha256: digest,
      checks: Object.fromEntries(Object.entries({
        smoke_tests: 'Execução real do Node importando o arquivo distribuído.',
        critical_flows: 'Registro, consulta e rejeição de responsável vazio verificados.',
        observability: 'Código de saída e marcador local do smoke foram observados.',
        rollback: 'Fixture de ensaio: cópias separadas e sem sobrescrita; não comprova rollback real.'
      }).map(([id, statement]) => [id, { status: 'passed', statement, evidence_path: path, evidence_sha256: digest }]))
    });
    return { record };
  }
  prepareCriteria();
  const stagingReady = checkRelease({ repo, id, stage: 'staging' });
  const stagingApproval = approve('staging', stagingReady);
  const stagingPlanBytes = readFileSync(join(repo, draft.path), 'utf8');
  const stagingEvidence = await distributeAndObserve('staging', stagingApproval);
  assert.equal(existsSync(destinations.production), false);
  plan.target = { ...plan.target, environment: 'production', destination: destinations.production };
  prepareCriteria();
  const blocked = checkRelease({ repo, id, stage: 'production' });
  assert.notEqual(blocked.status, 'ready_for_production', 'Produção não pode dispensar a validação da homologação.');
  assert.throws(() => deployRelease({ repo, id, stage: 'production', approvalFile: stagingApproval }));
  assert.equal(existsSync(destinations.production), false);

  // Restaura os bytes do manifesto de homologação para registrar a observação
  // do seu recibo, antes de elaborar o manifesto de produção.
  save(draft.path, stagingPlanBytes);
  const stagingValidation = recordReleaseValidation({ repo, id, stage: 'staging', evidenceFile: stagingEvidence.record });
  assert.equal(stagingValidation.status, 'validated');
  const validationBytes = readFileSync(join(repo, stagingValidation.path));
  assert.equal(checkRelease({ repo, id, stage: 'staging' }).post_deploy_validation.status, 'validated');
  const validatedStaging = await productStatus({ repo });
  assert.equal(validatedStaging.release.selection, 'automatic');
  assert.equal(validatedStaging.release.validation, 'validated');
  assert.equal(validatedStaging.stages.find(item => item.id === 'staging').status, 'completed');
  assert.equal(validatedStaging.current_phase, 'production');
  assert.equal(existsSync(destinations.production), false);
  // Mesma versão/artefato; o novo manifesto fixa a validação exata de homologação.
  assert.equal(stagingValidation.validation_sha256, fingerprint(validationBytes));
  plan.target = { ...plan.target, environment: 'production', destination: destinations.production };
  // Até um hash incorreto da homologação, vinculado ao novo manifesto, bloqueia.
  plan.staging_validation_sha256 = '0'.repeat(64);
  prepareCriteria();
  assert.ok(checkRelease({ repo, id, stage: 'production' }).blockers.includes('staging_validation'));
  assert.equal(existsSync(destinations.production), false);
  plan.staging_validation_sha256 = stagingValidation.validation_sha256;
  prepareCriteria();
  const productionReady = checkRelease({ repo, id, stage: 'production' });
  assert.equal(productionReady.status, 'ready_for_production', JSON.stringify(productionReady.blockers));
  assert.throws(() => deployRelease({ repo, id, stage: 'production', approvalFile: stagingApproval }));
  assert.equal(existsSync(destinations.production), false);
  const productionApproval = approve('production', productionReady);
  const productionEvidence = await distributeAndObserve('production', productionApproval);
  const productionValidation = recordReleaseValidation({ repo, id, stage: 'production', evidenceFile: productionEvidence.record });
  assert.equal(productionValidation.status, 'validated');
  assert.deepEqual(readFileSync(join(repo, stagingValidation.path)), validationBytes);
  assert.equal(checkRelease({ repo, id, stage: 'production' }).post_deploy_validation.status, 'validated');
  const validatedProduction = await productStatus({ repo });
  assert.equal(validatedProduction.release.selection, 'automatic');
  assert.equal(validatedProduction.release.validation, 'validated');
  assert.equal(validatedProduction.stages.find(item => item.id === 'staging').status, 'completed');
  assert.equal(validatedProduction.stages.find(item => item.id === 'production').status, 'completed');
  assert.equal(validatedProduction.current_phase, 'operation');
  assert.equal(fingerprint(readFileSync(destinations.staging)), artifactHash);
  assert.equal(fingerprint(readFileSync(destinations.production)), artifactHash);
}
