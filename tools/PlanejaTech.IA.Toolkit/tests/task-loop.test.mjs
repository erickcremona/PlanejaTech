import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTask, inspectTask, advanceTask, recoverTask } from '../scripts/lib/task-loop.mjs';
import { main } from '../scripts/toolkit.mjs';
import { checkPolicy } from '../scripts/lib/policy.mjs';
import { verifyArchitectureOracles } from '../scripts/lib/architecture-oracles.mjs';

test('archived architecture oracle transitions are checked without regeneration', async () => {
  const path = 'tests/Legacy.Arquitetura.Tests/Program.cs';
  const state = {
    architecture_oracle_transition: { path, original_sha256: 'a'.repeat(64), target_sha256: 'b'.repeat(64), decision_sha256: 'c'.repeat(64) },
    baseline_files: [{ path, sha256: 'a'.repeat(64) }],
    oracle_files: [{ path, sha256: 'b'.repeat(64) }]
  };
  assert.equal(verifyArchitectureOracles('unused-for-archived-record', state), true);
  state.oracle_files[0].sha256 = 'd'.repeat(64);
  assert.throws(() => verifyArchitectureOracles('unused-for-archived-record', state), /arquivada inválida/);
});

function fixture() {
  const repo = mkdtempSync(join(tmpdir(), 'task-loop-'));
  mkdirSync(join(repo, 'references'));
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'references/project-state.json'), JSON.stringify({ scope_status: 'pending', plan_gate: 'pending' }));
  writeFileSync(join(repo, 'references/business-context.json'), '{}');
  writeFileSync(join(repo, 'task.json'), JSON.stringify({
    schema_version: 1, task_id: 'loop-1', objective: 'Validar loop',
    business_context: '', technical_context: '', scope: ['src'], out_of_scope: [],
    assigned_agent: 'platform-engineer', supporting_agents: [], required_inputs: [],
    expected_deliverables: ['resultado'], constraints: [], file_ownership: { read: ['.'], write: ['src'] },
    risks: [], acceptance_criteria: ['validar'], validation_commands: [], evidence_required: [],
    deadline_or_priority: 'normal', human_gate: 'none'
  }));
  writeFileSync(join(repo, 'src', 'initial.txt'), 'initial');
  return repo;
}

test('starts blocked until a valid explicit transition', async () => {
  const repo = fixture();
  try {
    const state = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    assert.equal(state.status, 'awaiting_gate');
    assert.equal(inspectTask({ repo, id: state.id }).revision, 1);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('compact status diagnoses file drift and keeps a moved checkout comparable', async () => {
  const repo = fixture();
  const moved = `${repo}-moved`;
  try {
    const { renameSync } = await import('node:fs');
    const { id } = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    renameSync(repo, moved);
    const status = () => main(['loop-status', '--id', id, '--repo', moved]);
    assert.equal((await status()).snapshot.matches, true);
    writeFileSync(join(moved, 'src/new.txt'), 'new');
    writeFileSync(join(moved, 'src/initial.txt'), 'changed');
    rmSync(join(moved, 'task.json'));
    const { snapshot } = await status();
    assert.equal(snapshot.matches, false);
    assert.deepEqual(snapshot.files, {
      added: { count: 1, paths: ['src/new.txt'] },
      removed: { count: 1, paths: ['task.json'] },
      modified: { count: 1, paths: ['src/initial.txt'] }
    });
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(moved, { recursive: true, force: true });
  }
});

test('retries with the same task identity resume one loop and conflicting reuse is rejected', async () => {
  const repo = fixture();
  try {
    const delegation = JSON.parse(readFileSync(join(repo, 'task.json')));
    const started = startTask({ repo, delegation, phase: 'toolkit', provider: 'codex' });
    const retried = startTask({ repo, delegation, phase: 'toolkit', provider: 'codex' });
    assert.equal(retried.id, started.id);
    assert.equal(retried.revision, started.revision);
    assert.throws(() => startTask({ repo, delegation: { ...delegation, objective: 'Outra tarefa' }, phase: 'toolkit', provider: 'codex' }), /identidade/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('persists the selected Cursor provider without changing the task identity', async () => {
  const repo = fixture();
  try {
    const state = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'cursor' });
    assert.equal(state.provider, 'cursor');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('requires expected revision and persists an append-only transition', async () => {
  const repo = fixture();
  try {
    const started = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    assert.throws(() => advanceTask({ repo, id: started.id, expectedRevision: 0, event: { type: 'gate_checked' } }), /revisão/);
    const advanced = advanceTask({ repo, id: started.id, expectedRevision: 1, event: { type: 'gate_checked' } });
    assert.equal(advanced.status, 'awaiting_gate');
    const ready = advanceTask({ repo, id: started.id, expectedRevision: 2, event: { type: 'gate_checked' } });
    assert.equal(ready.status, 'implementation_pending');
    assert.equal(ready.revision, 3);
    assert.equal(inspectTask({ repo, id: started.id }).revision, 3);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('CLI exposes task creation, inspection, and gate recheck without accepting an asserted approval', async () => {
  const repo = fixture();
  try {
    const started = await main(['loop-start', '--task', join(repo, 'task.json'), '--phase', 'toolkit', '--provider', 'codex', '--repo', repo]);
    assert.equal(started.status, 'awaiting_gate');
    assert.equal(started.summary_type, 'task-run-summary');
    assert.equal(started.schema_version, 1);
    assert.equal(started.ownership.write[0], 'src');
    assert.match(started.state.sha256, /^[a-f0-9]{64}$/);
    await assert.rejects(main(['loop-advance', '--id', started.id, '--revision', '1', '--event', 'approved', '--repo', repo]));
    const checked = await main(['loop-advance', '--id', started.id, '--revision', '1', '--event', 'gate_checked', '--repo', repo]);
    assert.equal(checked.status, 'awaiting_gate');
    assert.equal((await main(['loop-status', '--id', started.id, '--repo', repo])).revision, 2);
    assert.equal((await main(['loop-status', '--id', started.id, '--repo', repo, '--full'])).events.length, 2);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('rejects transitions after owned files change', async () => {
  const repo = fixture();
  try {
    const started = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    writeFileSync(join(repo, 'src', 'initial.txt'), 'changed');
    assert.equal(inspectTask({ repo, id: started.id }).snapshot_matches, false);
    assert.throws(() => advanceTask({ repo, id: started.id, expectedRevision: 1, event: { type: 'gate_checked' } }), /snapshot/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('rejects a locally edited state that claims an unobserved delivery status', async () => {
  const repo = fixture();
  try {
    const started = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    const statePath = join(repo, 'qa-artifacts', 'loops', started.id, 'state.json');
    const altered = JSON.parse(readFileSync(statePath, 'utf8'));
    altered.status = 'ready_for_delivery';
    writeFileSync(statePath, JSON.stringify(altered));
    assert.throws(() => inspectTask({ repo, id: started.id }));
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('recovery refuses live writers and clears a confirmed dead transition lock', async () => {
  const repo = fixture();
  try {
    const started = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    const lock = join(repo, 'qa-artifacts', 'loops', `${started.id}.transition.lock`);
    mkdirSync(join(repo, 'qa-artifacts', 'loops'), { recursive: true });
    writeFileSync(lock, JSON.stringify({ id: started.id, pid: process.pid }));
    assert.throws(() => recoverTask({ repo, id: started.id }), /não confirmado/);
    writeFileSync(lock, JSON.stringify({ id: started.id, pid: 2147483647 }));
    assert.equal(recoverTask({ repo, id: started.id }).revision, 1);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('recovery clears an interrupted task creation before allowing an idempotent retry', async () => {
  const repo = fixture();
  try {
    const root = join(repo, 'qa-artifacts', 'loops');
    mkdirSync(join(root, 'loop-1'), { recursive: true });
    writeFileSync(join(root, 'loop-1', 'partial.tmp'), 'partial');
    writeFileSync(join(root, 'loop-1.lock'), JSON.stringify({ id: 'loop-1', pid: 2147483647, stage: 'creating' }));

    const recovered = recoverTask({ repo, id: 'loop-1' });

    assert.equal(recovered.status, 'recovered');
    assert.equal(recovered.stage, 'creation');
    assert.equal(existsSync(join(root, 'loop-1.lock')), false);
    assert.equal(existsSync(join(root, 'loop-1')), false);
    assert.equal(readFileSync(join(repo,recovered.quarantine,'partial.tmp'),'utf8'),'partial');
    const started = startTask({ repo, delegation: JSON.parse(readFileSync(join(repo, 'task.json'))), phase: 'toolkit', provider: 'codex' });
    assert.equal(started.revision, 1);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('recovery keeps an incomplete creation lock when its writer cannot be identified', async () => {
  const repo = fixture();
  try {
    const root = join(repo, 'qa-artifacts', 'loops');
    mkdirSync(join(root, 'loop-1'), { recursive: true });
    writeFileSync(join(root, 'loop-1', 'partial.tmp'), 'partial');
    writeFileSync(join(root, 'loop-1.lock'), '{"id":"loop-1","pid":');

    assert.throws(() => recoverTask({ repo, id: 'loop-1' }), /lock inválido/);
    assert.equal(existsSync(join(root, 'loop-1.lock')), true);
    assert.equal(existsSync(join(root, 'loop-1', 'partial.tmp')), true);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('toolkit write policy is limited to the platform engineer in toolkit phase', async () => {
  const repo = fixture();
  try {
    assert.equal(checkPolicy({ repo, action: 'implement_toolkit', agent: 'platform-engineer', phase: 'toolkit' }).status, 'allowed');
    assert.equal(checkPolicy({ repo, action: 'implement_toolkit', agent: 'application-engineer', phase: 'toolkit' }).status, 'blocked');
    assert.equal(checkPolicy({ repo, action: 'implement_toolkit', agent: 'platform-engineer', phase: 'business' }).status, 'blocked');
    assert.equal(checkPolicy({ repo, action: 'implement', agent: 'platform-engineer', phase: 'toolkit' }).status, 'blocked');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});

test('orphaned partial creation without lock is quarantined before an idempotent retry',()=>{
 const repo=fixture();
 try{
  const root=join(repo,'qa-artifacts','loops');mkdirSync(join(root,'loop-1'),{recursive:true});
  writeFileSync(join(root,'loop-1','partial.tmp'),'preserve');
  const recovered=recoverTask({repo,id:'loop-1'});
  assert.equal(recovered.status,'recovered');
  assert.equal(readFileSync(join(repo,recovered.quarantine,'partial.tmp'),'utf8'),'preserve');
  assert.equal(startTask({repo,delegation:JSON.parse(readFileSync(join(repo,'task.json'))),phase:'toolkit',provider:'codex'}).revision,1);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('freezes only regression tests inside the authorized union of read/write ownership', () => {
  const repo = fixture();
  try {
    const delegation=JSON.parse(readFileSync(join(repo,'task.json')));
    delegation.file_ownership={read:['src'],write:['src']};
    mkdirSync(join(repo,'tools/Another.IA.Toolkit/tests'),{recursive:true});
    const outside='tools/Another.IA.Toolkit/tests/outside.test.mjs';
    writeFileSync(join(repo,outside),"import test from 'node:test'; test('outside',()=>{});");
    writeFileSync(join(repo,'src/owned.test.mjs'),"import test from 'node:test'; test('owned',()=>{});");
    const result=startTask({repo,delegation,phase:'toolkit',provider:'codex'});
    assert.ok(result.baseline_files.some(item=>item.path===outside));
    assert.deepEqual(result.oracle_files.map(item=>item.path),['src/owned.test.mjs']);
    assert.equal(existsSync(join(repo,'qa-artifacts/loops',result.id,'oracles',outside)),false);
  } finally {rmSync(repo,{recursive:true,force:true});}
});
