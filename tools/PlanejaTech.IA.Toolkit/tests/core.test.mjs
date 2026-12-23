import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = new URL('../', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, base), 'utf8'));
const core = async () => {
  const url = new URL('scripts/lib/contracts.mjs', base);
  assert.ok(await import('node:fs').then(fs => fs.existsSync(url)), 'validador de contratos ainda ausente');
  return import(url);
};
test('contratos: revisão válida, tipos e identidade', async () => {
  const { validateContract } = await core();
  const review = read('fabrica/templates/review.json');
  assert.doesNotThrow(() => validateContract('review', review, review.task_id));
  for (const change of [{ extra: true }, { schema_version: '1' }, { findings: {} }, { task_id: '' }, { verdict: 'ok' }])
    assert.throws(() => validateContract('review', { ...review, ...change }, review.task_id));
  assert.throws(() => validateContract('review', review, 'outra-tarefa'));
  assert.throws(() => validateContract('review', { ...review, verdict: 'approved', findings: [{ severity: 'high', title: 'x', evidence: 'x', path: 'x', impact: 'x', recommendation: 'x', line: 1 }] }));
});
test('retorno: completed exige evidência, testes e ausência de pendências', async () => {
  const { validateContract } = await core();
  const result = read('fabrica/templates/return.json');
  assert.doesNotThrow(() => validateContract('return', result));
  assert.throws(() => validateContract('return', { ...result, status: 'completed' }));
  const done = { ...result, status: 'completed', tests_executed: ['npm test'], test_results: ['PASS'], evidence: ['report.json'], pending_items: [], decisions_required: [] };
  assert.doesNotThrow(() => validateContract('return', done));
  assert.throws(() => validateContract('return', { ...done, pending_items: ['escopo'] }));
});
test('delegação: rejeita campos ausentes e ownership inválido', async () => {
  const { validateContract } = await core();
  const data = read('fabrica/templates/delegation.json');
  assert.doesNotThrow(() => validateContract('delegation', data));
  assert.throws(() => validateContract('delegation', { ...data, file_ownership: { read: [], write: 'src' } }));
  const { acceptance_criteria, ...missing } = data;
  assert.throws(() => validateContract('delegation', missing));
});
test('governança: sem escopo, negócio bloqueado e toolkit permitido', async () => {
  const { precheck, route } = await import(new URL('scripts/lib/governance.mjs', base));
  const repo = mkdtempSync(join(tmpdir(), 'planejatech-precheck-'));
  mkdirSync(join(repo, 'references'));
  writeFileSync(join(repo, 'references/project-state.json'), JSON.stringify({ scope_status: 'pending', plan_gate: 'pending' }));
  assert.equal(precheck(repo, 'toolkit').status, 'ready');
  assert.equal(precheck(repo, 'business').status, 'blocked');
  writeFileSync(join(repo, 'references/project-state.json'), JSON.stringify({ scope_status: 'defined', plan_gate: 'pending' }));
  assert.equal(precheck(repo, 'business').status, 'blocked');
  writeFileSync(join(repo, 'references/project-state.json'), JSON.stringify({ scope_status: 'defined', plan_gate: 'approved' }));
  assert.equal(precheck(repo, 'business').status, 'blocked');
  assert.throws(() => precheck(repo, 'unknown'));
  assert.throws(() => route('__proto__'));
  assert.throws(() => route('toString'));
  for (const item of read('fabrica/team/routing-scenarios.yaml').scenarios)
    if (item.expected === 'blocked') assert.throws(() => route(item.category));
    else assert.equal(route(item.category).name, item.expected);
});
test('schema: keyword nova não pode ser ignorada', async () => {
  const { assertSupported } = await core();
  assert.throws(() => assertSupported({ type: 'object', oneOf: [] }), /não suportada/);
});

test('analysis routes have role-specific guidance in the shared planning skill', async () => {
  const { catalog } = await import(new URL('scripts/lib/governance.mjs', base));
  const skill = readFileSync(new URL('fabrica/skills/planejatech-planejamento/SKILL.md', base), 'utf8');
  for (const [route, role, heading] of [
    ['integration-analysis', 'integration-analyst', 'integration-analysis'],
    ['architecture', 'architecture-analyst', 'architecture analysis'],
    ['system-design', 'system-design-analyst', 'system design']
  ]) {
    assert.equal(catalog.routes[route], role);
    assert.equal(catalog.specialists.find(item => item.name === role)?.skill, 'planejatech-planejamento');
    assert.match(skill, new RegExp(`## ${heading}`, 'i'));
  }
});

test('toolkit readiness audit maps purposes, routes, CLI contracts, and evidence limits', async () => {
  const { auditToolkit } = await import('../scripts/lib/toolkit-audit.mjs');
  const { main } = await import('../scripts/toolkit.mjs');
  const catalog = read('fabrica/team/catalog.yaml');
  const help = await main(['help']);
  const commandCount = help.split(/\r?\n/).filter(line => /^  [a-z][a-z0-9-]*\b/.test(line)).length;
  const report = auditToolkit(fileURLToPath(new URL('../../../', import.meta.url)));
  assert.equal(report.structural_status, 'passed');
  assert.ok(report.content.includes(`Papéis especializados: ${catalog.specialists.length}\n`));
  assert.ok(report.content.includes(`Rotas catalogadas: ${Object.keys(catalog.routes).length}\n`));
  assert.ok(report.content.includes(`Comandos documentados na CLI: ${commandCount}\n`));
  assert.match(report.content, /integration-analysis/);
  assert.match(report.content, /Verificações estruturais executadas/);
  assert.match(report.content, /npm run verify/);
  assert.ok(['ready', 'verification_required'].includes(report.status));
});
