import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const toolkit = new URL('../', import.meta.url);
function fixture() {
  const repo = mkdtempSync(join(tmpdir(), 'integratech-dispatch-'));
  mkdirSync(join(repo, 'references'));
  writeFileSync(join(repo, 'references/project-state.json'), JSON.stringify({ scope_status: 'pending', plan_gate: 'pending' }));
  writeFileSync(join(repo, 'README.md'), 'base neutra');
  const task = JSON.parse(readFileSync(new URL('fabrica/templates/delegation.json', toolkit), 'utf8'));
  const review = JSON.parse(readFileSync(new URL('fabrica/templates/review.json', toolkit), 'utf8'));
  review.verdict = 'approved';
  return { repo, task, review };
}
test('dispatcher: revisão validada produz handoff comum em ambos provedores', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  for (const provider of ['codex', 'claude']) {
    const { repo, task, review } = fixture();
    const result = await dispatch({ repo, provider, task, files: ['README.md'], phase: 'toolkit',
      probe: async () => ({ status: 'available' }),
      runner: async invocation => {
        assert.equal(invocation.shell, false);
        assert.ok(invocation.input.includes('base neutra'));
        return { code: 0, stdout: provider === 'claude' ? JSON.stringify({ type: 'result', is_error: false, structured_output: review }) : JSON.stringify(review) };
      } });
    assert.equal(result.status, 'completed');
    const handoff = JSON.parse(readFileSync(result.handoff, 'utf8'));
    assert.equal(handoff.provider, provider);
    assert.equal(handoff.task_id, task.task_id);
    assert.equal(handoff.verdict, 'approved');
    assert.ok(existsSync(result.output));
  }
});
test('dispatcher: indisponibilidade, erro, timeout e JSON inválido não concluem', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  for (const response of [{ code: 1, stdout: 'secret never copy' }, { code: null, timedOut: true }, { code: 0, stdout: '{}' }, { code: 0, stdout: 'not json' }]) {
    const { repo, task } = fixture();
    const result = await dispatch({ repo, task, provider: 'claude', phase: 'toolkit', files: ['README.md'],
      probe: async () => ({ status: 'available' }), runner: async () => response });
    assert.equal(result.status, 'blocked');
    assert.equal('output' in result, false);
    assert.ok(!JSON.stringify(result).includes('secret never copy'));
  }
  const { repo, task } = fixture();
  let called = false;
  const result = await dispatch({ repo, task, provider: 'claude', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'unavailable' }), runner: async () => { called = true; } });
  assert.equal(result.status, 'blocked');
  assert.equal(called, false);
});
test('dispatcher preserves sanitized stable diagnostics for unusable review responses', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { inspectRun } = await import(new URL('scripts/lib/runs.mjs', toolkit));
  for (const [response, expected] of [
    [{ code: 0, stdout: '' }, 'empty_output'],
    [{ code: 0, stdout: '{' }, 'invalid_json'],
    [{ code: 0, stdout: JSON.stringify({ task_id: 'wrong', review_type: 'code' }) }, 'identity_role_mismatch'],
    [null, 'contract_invalid'],
    [{ code: null, timedOut: true, stdout: '' }, 'timeout']
  ]) {
    const { repo, task, review } = fixture();
    const actualResponse = response ?? { code: 0, stdout: JSON.stringify({ task_id: task.task_id, review_type: review.review_type }) };
    const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
      probe: async () => ({ status: 'available' }), runner: async () => actualResponse });
    assert.equal(result.reason_code, expected);
    assert.equal(inspectRun(repo, result.run_id).reason_code, expected);
  }
});
test('dispatcher: bloqueia escopo, gate, executor mutante, escape e segredos', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { repo, task, review } = fixture();
  const opts = { repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }), runner: async () => ({ code: 0, stdout: JSON.stringify(review) }) };
  assert.equal((await dispatch({ ...opts, phase: 'business' })).status, 'blocked');
  assert.equal((await dispatch({ ...opts, task: { ...task, human_gate: 'pending' } })).status, 'blocked');
  assert.equal((await dispatch({ ...opts, task: { ...task, assigned_agent: 'application-engineer' } })).status, 'blocked');
  assert.equal((await dispatch({ ...opts, files: ['../outside.txt'] })).status, 'blocked');
  writeFileSync(join(repo, '.env'), 'PASSWORD=do-not-send');
  assert.equal((await dispatch({ ...opts, files: ['.env'] })).status, 'blocked');
  writeFileSync(join(repo, 'README.md'), 'api_key = "never-send-this"');
  assert.equal((await dispatch(opts)).status, 'blocked');
});
test('dispatcher: apaga saída bruta e respeita ownership de leitura', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { repo, task } = fixture();
  let rawPath;
  const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }), runner: async invocation => {
      rawPath = invocation.outputPath;
      writeFileSync(rawPath, 'invalid-sensitive-response');
      return { code: 0, stdout: 'invalid-sensitive-response' };
    } });
  assert.equal(result.status, 'blocked');
  assert.equal(existsSync(rawPath), false);
  const outsideOwnership = await dispatch({ repo, task: { ...task, file_ownership: { read: ['src/'], write: [] } }, provider: 'codex',
    phase: 'toolkit', files: ['README.md'], probe: async () => { throw new Error('não deveria executar'); } });
  assert.equal(outsideOwnership.status, 'blocked');
  assert.match(outsideOwnership.reason, /ownership/i);
});

test('dispatcher binds the exact package to expected hashes and rejects mutation during review', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { createHash } = await import('node:crypto');
  const { repo, task, review } = fixture();
  const hash = value => createHash('sha256').update(value).digest('hex');
  const candidate = { sha256: hash('candidate'), hashes: { 'README.md': hash('base neutra') }, removed: [] };
  const options = { repo, task, candidate, provider: 'codex', phase: 'toolkit', files: ['README.md'], probe: async () => ({ status: 'available' }) };
  const good = await dispatch({ ...options, runner: async () => ({ code: 0, stdout: JSON.stringify(review) }) });
  assert.equal(good.candidate_sha256, candidate.sha256);
  assert.equal(typeof good.package_sha256, 'string');
  const stale = await dispatch({ ...options, runner: async () => { writeFileSync(join(repo, 'README.md'), 'modified during review'); return { code: 0, stdout: JSON.stringify(review) }; } });
  assert.equal(stale.status, 'blocked');
  let called = false;
  const mismatched = await dispatch({ ...options, runner: async () => { called = true; return { code: 0, stdout: JSON.stringify(review) }; } });
  assert.equal(mismatched.status, 'blocked');
  assert.equal(called, false);
});

test('dispatcher: known secret patterns block package or task before provider invocation', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const syntheticToken = ['ghp', 'X'.repeat(36)].join('_');
  for (const location of ['file', 'task']) {
    const { repo, task } = fixture();
    if (location === 'file') writeFileSync(join(repo, 'README.md'), 'Neutral example ' + syntheticToken);
    else task.objective = 'Neutral example ' + syntheticToken;
    let calls = 0;
    const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
      probe: async () => { calls++; return { status: 'available' }; },
      runner: async () => { calls++; return { code: 0, stdout: '' }; } });
    assert.equal(result.status, 'blocked');
    assert.equal(calls, 0);
    assert.equal(JSON.stringify(result).includes(syntheticToken), false);
  }
});
test('dispatcher: known secret patterns in provider response do not persist a review', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { repo, task, review } = fixture();
  const syntheticToken = ['ghp', 'X'.repeat(36)].join('_');
  review.residual_risk = 'Neutral example ' + syntheticToken;
  const result = await dispatch({ repo, task, provider: 'codex', phase: 'toolkit', files: ['README.md'],
    probe: async () => ({ status: 'available' }), runner: async () => ({ code: 0, stdout: JSON.stringify(review) }) });
  assert.equal(result.status, 'blocked');
  assert.equal(result.output, undefined);
  assert.equal(JSON.stringify(result).includes(syntheticToken), false);
});

test('shared secret scanner has bounded practical scan time on a large neutral identifier', async () => {
  const { execFileSync } = await import('node:child_process');
  const scanModule = new URL('scripts/lib/secret-patterns.mjs', toolkit).href;
  const script = `import { scanText } from ${JSON.stringify(scanModule)}; console.log(JSON.stringify(scanText('a'.repeat(160000))));`;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding:'utf8', timeout:5000 });
  assert.deepEqual(JSON.parse(output), []);
  const { scanText } = await import(scanModule);
  const syntheticUrl = ['https://demo', ':fictitious', '@public.example.org'].join('');
  assert.deepEqual(scanText(syntheticUrl), ['credential_url']);
});

test('dispatcher: known secret patterns in canonical governance or skill block the entire prompt before provider probe', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const syntheticToken = ['ghp','X'.repeat(36)].join('_');
  for(const origin of ['governance.md','SKILL.md']){
    const {repo,task}=fixture();
    let calls=0;
    const result=await dispatch({repo,task,provider:'codex',phase:'toolkit',files:['README.md'],
      readCanonical:(path,encoding)=>readFileSync(path,encoding)+(String(path).endsWith(origin)?'\n'+syntheticToken:''),
      probe:async()=>{calls++;return{status:'available'};},runner:async()=>{calls++;return{code:0,stdout:''};}});
    assert.equal(result.status,'blocked');
    assert.equal(calls,0);
    assert.equal(JSON.stringify(result).includes(syntheticToken),false);
  }
});
