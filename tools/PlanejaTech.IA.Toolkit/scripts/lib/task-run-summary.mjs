import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { snapshot, taskPaths } from './task-loop.mjs';
import { changes, inventory } from './candidate.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function snapshotSummary(repo, state) {
  const matches = state.snapshot_matches ?? snapshot(repo, { file_ownership: state.ownership }) === state.snapshot;
  const before = state.engineering?.files ?? state.baseline_files;
  if (!Array.isArray(before)) return { matches, inventory: 'unavailable' };
  let after;
  try { after = inventory(repo); }
  catch { return { matches, inventory: 'unavailable' }; }
  const previous = new Set(before.map(file => file.path));
  const current = new Set(after.map(file => file.path));
  const groups = { added: [], removed: [], modified: [] };
  for (const path of changes(before, after)) {
    const group = !previous.has(path) ? 'added' : !current.has(path) ? 'removed' : 'modified';
    groups[group].push(path);
  }
  return {
    matches,
    inventory: 'compared',
    reference: state.engineering ? 'candidate' : 'task_baseline',
    files: Object.fromEntries(Object.entries(groups).map(([kind, paths]) => [kind, {
      count: paths.length, paths: paths.slice(0, 10)
    }]))
  };
}

function nextAction(state) {
  const status=state.effective_status??state.status;
  switch (status) {
    case 'awaiting_gate': return state.human_gate==='none'
      ? 'Reavalie os gates com loop-advance --id <run_id> --revision <revision> --event gate_checked.'
      : 'Atenda ao gate humano registrado e reavalie os gates antes de avançar.';
    case 'implementation_pending': return 'Implemente somente os arquivos em ownership.write.';
    case 'validating':
      if(state.engineering?.validation?.reason_code==='ui_cleanup_unconfirmed')return 'A conclusão dos containers Docker não foi comprovada. Preserve o journal de identidades, staging, oráculos, tentativa e lock. O operador deve auditar as identidades exatas antes de uma reconciliação; não retome automaticamente nem remova o bloqueio.';
      return 'A validação está em execução. Aguarde o término; se houver interrupção, preserve evidências e confira o executor antes da recuperação.';
    case 'validation_pending': return 'Execute a validação do candidato aprovado; não altere os oráculos originais.';
    case 'validation_blocked': {
      const reason=state.engineering?.validation?.reason_code??'';
      if(reason.startsWith('dotnet_sdk_'))return 'Confira a instalação, versão e inventário seguro do SDK .NET no executor; não altere o produto. Repita a validação somente após uma mudança comprovada.';
      if(reason.startsWith('dotnet_feed_')||reason==='dotnet_restore_package_unavailable')return 'Confira a fonte local de pacotes e o hash aprovado no plano. Não use rede ou cache global automaticamente, nem repita sem reconciliar a causa.';
      if(reason==='no_tests'||reason==='requested_tests_invalid'||reason==='requested_tests_not_observed')return 'Confira o perfil e os projetos de teste declarados no plano, incluindo os oráculos congelados. Não marque testes ausentes como aprovados.';
      if(reason==='isolated_ui_executor_unavailable'||reason.startsWith('ui_browser_unavailable')||reason==='ui_backend_probe')return 'O planejado exige compilação, navegador e acessibilidade em executor isolado. Confira o backend Linux e o Chromium preparado; validação local é apenas diagnóstico. Não remova testes para aprovar.';
      if(reason==='ui_dependency_source_invalid'||reason.startsWith('ui_dependency_restore')||reason==='ui_dependency_source_changed')return 'Prepare novamente apenas dependências públicas do lockfile e navegador oficial em fonte local isolada, sem cache global. Confira os hashes e não altere o produto por falha do ambiente.';
      if(reason==='ui_staging_quota_required')return 'Prepare executor Linux com quota temporária dedicada e medida, conforme o workflow autorizado; não use disco normal ou elevação automática.';
      if(reason==='ui_source_approval_required'||reason==='ui_source_approval_changed')return 'A fonte de dependências/imagem precisa autorização técnica independente vinculada ao manifesto e evidência verificável; preserve os registros existentes.';
      if(reason==='ui_frozen_oracles_missing')return 'Congele testes Node, navegador e axe declarados antes de alterar código. Use loop-freeze-oracles somente com arquivos novos de testes previstos; se já houve mudanças de produto, preserve e reconcilie o planejamento.';
      if(reason==='ui_tests_not_declared'||reason==='unsupported_ui_test_runner'||reason==='ui_evidence_invalid')return 'Confira testes Playwright e de acessibilidade separados, explicitamente vinculados ao plano, e seus resultados reais. Replaneje se faltar teste ou executor compatível.';
      if(reason==='oracle_outside_ownership')return 'A execução antiga capturou oráculos fora do escopo autorizado. Preserve a evidência histórica e reconcilie formalmente o escopo em vez de executar ou descartar arquivos alheios.';
      if(reason==='inventory_limit')return 'O limite do inventário de validação foi atingido. Confira os limites informados e o escopo; preserve os arquivos e não ignore evidências para forçar aprovação.';
      if(reason==='staged_inventory_changed')return 'Uma entrada temporária foi alterada durante a execução. Revise os testes e o candidato; preserve a tentativa observada e não repita automaticamente.';
      if(reason==='node_runtime_incompatible'||reason==='node_test_isolation_unavailable')return 'Confira a versão de Node e o recurso de execução exigido no executor antes de repetir a validação; não altere o produto por causa do ambiente.';
      if(reason==='cleanup_failed')return 'O executor não conseguiu remover a cópia temporária. Preserve o bloqueio, verifique os processos do próprio teste e não altere permissões nem encerre processos alheios.';
      if(reason==='host_execution_unavailable'||reason==='symlink_unavailable')return 'O ambiente não comprovou a capacidade de executar o teste. Verifique o executor e suas permissões; não corrija código sem reproduzir uma falha de produto.';
      return 'Investigue o bloqueio e execute loop-validate --id <run_id> --revision <revision> somente após resolver a causa.';
    }
    case 'review_pending':
    case 'review_blocked': {
      const last=state.events?.at(-1);
      if(last?.type==='review_preflight_blocked'&&['review_visual_candidate_required','review_visual_input_invalid','review_visual_provider_unsupported','review_visual_transport_unavailable'].includes(last.reason))
        return 'A revisão exige imagem, mas o transporte visual seguro não está disponível para este pacote. Preserve a imagem e o candidato; não converta ou omita anexos nem repita a revisão antes de reconciliar a capacidade.';
      const completed=new Set((state.engineering?.reviews??[]).map(item=>item.type));
      const pending=(state.engineering?.required_reviews??[]).filter(type=>!completed.has(type));
      return pending.length?`Resolva os pareceres pendentes (${pending.join(', ')}) e reavalie o gate.`:'Reconcilie os pareceres e gates antes de avançar.';
    }
    case 'correction_pending': {
      const reason=state.engineering?.validation?.reason_code;
      if(reason==='dotnet_restore_failed'||reason==='dotnet_restore_package_unavailable')return 'Separe falha de restauração/dependência de falha no código. Confira a fonte aprovada e o estágio de restore antes de alterar o candidato.';
      return 'Corrija os achados e registre um novo candidato autorizado.';
    }
    case 'ready_for_delivery': return 'Apresente a entrega e conclua a tarefa pelo fluxo SDD aplicável.';
    case 'stale': return 'Reconcilie o candidato e as evidências atuais antes de concluir a tarefa.';
    default: return 'Consulte o estado completo para determinar a próxima ação.';
  }
}

export function taskRunSummary({ repo, state }) {
  const statePath = `qa-artifacts/loops/${state.id}/state.json`;
  const stateBytes = readFileSync(taskPaths(repo, state.id).state);
  const persisted=JSON.parse(stateBytes.toString('utf8'));
  const projection=structuredClone(state);
  for(const key of ['snapshot_matches','ux_gate','effective_status','delivery_valid','automatic_executor'])delete projection[key];
  if(JSON.stringify(persisted)!==JSON.stringify(projection))throw new Error('Registro mudou durante o resumo; consulte loop-status novamente.');
  const validation = state.engineering?.validation;
  const checks = validation?.checks ?? [];
  const lastGate = [...(state.events ?? [])].reverse().find(event => event.type === 'gate_checked');
  const status = state.effective_status ?? state.status;
  return {
    summary_type: 'task-run-summary',
    schema_version: 1,
    id: state.id,
    task_id: state.task_id,
    run_id: state.id,
    phase: state.phase,
    provider: state.provider,
    revision: state.revision,
    status: state.status,
    candidate_sha256: state.engineering?.candidate_sha256??null,
    effective_status: status,
    snapshot: snapshotSummary(repo, state),
    gates: {
      human: state.human_gate,
      last_check: lastGate ? { result: lastGate.result, reason: lastGate.reason ?? null } : null,
      required_reviews: [...(state.engineering?.required_reviews ?? [])],
      completed_reviews: (state.engineering?.reviews ?? []).map(item => item.type)
    },
    validation: validation ? {
      status: validation.status,
      profile: state.engineering?.profile??null,
      package_source_sha256: state.delegation?.sdd?.dotnet_package_source_sha256??null,
      execution_started: validation.execution_started??null,
      reason_code: validation.reason_code ?? null,
      execution_mode: validation.execution_mode ?? null,
      isolation: validation.isolation ?? null,
      diagnostics: validation.diagnostics ?? [],
      restore_dependencies: validation.restore_dependencies ?? [],
      ...(validation.inventory_limits?{inventory_limits:validation.inventory_limits}:{}),
      ...(validation.ui_execution?{ui_execution:{backend:validation.ui_execution.backend,isolation:validation.ui_execution.isolation,image_id:validation.ui_execution.image_id,source_manifest_sha256:validation.ui_execution.source_manifest_sha256,frozen_test_files:validation.ui_execution.frozen_test_files.length,candidate_test_files:validation.ui_execution.candidate_test_files.length}}:{}),
      checks: {
        passed: checks.filter(item => item.code === 0).length,
        failed: checks.filter(item => item.code !== 0 && item.code !== null).length,
        unrecognized: checks.filter(item => item.code === null).length
      }
    } : null,
    reviews: (state.engineering?.reviews ?? []).map(({ type, verdict, candidate_sha256 }) => ({ type, verdict, candidate_sha256 })),
    ownership: { write: [...(state.ownership?.write ?? [])] },
    delivery_valid: state.delivery_valid ?? null,
    next_action: nextAction(state),
    state: { path: statePath, sha256: sha256(stateBytes) }
  };
}

export function traceabilitySummary(report) {
  const changes = report?.changes ?? {};
  const count = key => Array.isArray(changes[key]) ? changes[key].length : 0;
  return {
    status: report?.status ?? 'unknown',
    changes: {
      added_nodes: count('add_nodes'), updated_nodes: count('update_nodes'), removed_nodes: count('remove_nodes'),
      added_edges: count('add_edges'), removed_edges: count('remove_edges')
    },
    changed_sources: report?.changed_sources?.length ?? 0,
    review_required: report?.review_required?.length ?? 0,
    warnings: report?.warnings?.length ?? 0,
    suggestions: report?.suggestions?.length ?? 0,
    errors: (report?.errors ?? []).map(error => error.code).filter(code => typeof code === 'string')
  };
}
