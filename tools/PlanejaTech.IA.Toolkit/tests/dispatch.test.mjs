import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const toolkit = new URL('../', import.meta.url);
function fixture() {
  const repo = mkdtempSync(join(tmpdir(), 'planejatech-dispatch-'));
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

test('dispatcher only accepts explicitly permitted review types; architecture never falls back to code', async () => {
  const { dispatch } = await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const { inspectRun } = await import(new URL('scripts/lib/runs.mjs', toolkit));
  const { repo, task, review } = fixture();
  for (const provider of ['codex', 'claude']) {
    const opts = { repo, task, provider, phase: 'toolkit', files: ['README.md'], reviewType: 'architecture',
      probe: async () => ({ status: 'available' }) };
    const envelope = report => provider === 'claude' ? { type: 'result', is_error: false, structured_output: report } : report;
    const accepted = await dispatch({ ...opts, runner: async ({ input }) => {
      assert.match(input, /review_type architecture\.\nGOVERNANÇA/);
      return { code: 0, stdout: JSON.stringify(envelope({ ...review, review_type: 'architecture' })) };
    } });
    assert.equal(accepted.status, 'completed');
    assert.equal(inspectRun(repo, accepted.run_id).review_type, 'architecture');
    const wrongType = await dispatch({ ...opts, runner: async () => ({ code: 0, stdout: JSON.stringify(envelope(review)) }) });
    assert.equal(wrongType.status, 'blocked');
    assert.equal(wrongType.reason_code, 'identity_role_mismatch');
    assert.equal('output' in wrongType, false);

    for (const [agent, requested] of [['code-reviewer', 'security'], ['security-reviewer', 'architecture'], ['data-migration-reviewer', 'code'], ['ux-accessibility-reviewer', 'data'], ['code-reviewer', 'invented']]) {
      let reachedProvider = false;
      const blocked = await dispatch({ ...opts, task: { ...task, assigned_agent: agent }, reviewType: requested,
        probe: async () => { reachedProvider = true; return { status: 'available' }; },
        runner: async () => { reachedProvider = true; return { code: 0, stdout: '' }; } });
      assert.equal(blocked.status, 'blocked');
      assert.equal(reachedProvider, false);
      assert.equal('output' in blocked, false);
    }
  }
});

const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC', 'base64');
const sha = async bytes => (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex');
async function imageFixture(provider='codex') {
  const {repo,task} = fixture();
  task.assigned_agent = 'ux-accessibility-reviewer';
  const image = 'visual/mockup.png';
  mkdirSync(join(repo,'visual'));
  writeFileSync(join(repo,image), ONE_PIXEL_PNG);
  const candidate={sha256:await sha('candidate'),hashes:{[image]:await sha(ONE_PIXEL_PNG)},removed:[]};
  let calls=0;
  const options={repo,task,provider,candidate,phase:'toolkit',files:[image],
    probe:async()=>{calls++;return{status:'available',visual_transport:'supported'}},
    runner:async()=>{calls++;return{code:0,stdout:'{}'}}};
  return {repo,image,candidate,options,calls:()=>calls};
}

test('visual review explicitly blocks without sending even a hash-bound raster; reports inventory only', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs', toolkit));
  const f=await imageFixture();
  const result=await dispatch(f.options);
  assert.equal(result.status,'blocked');
  assert.equal(result.reason_code,'review_visual_transport_unavailable');
  assert.equal(f.calls(),0);
  assert.equal(result.visual_manifest.status,'inventory_only');
  assert.equal(result.visual_manifest.provider,'codex');
  assert.equal(result.visual_manifest.candidate_sha256,f.candidate.sha256);
  assert.deepEqual(result.visual_manifest.images,[{path:f.image,sha256:f.candidate.hashes[f.image],bytes:ONE_PIXEL_PNG.length,type_hint:'png'}]);
  assert.match(result.visual_manifest.manifest_sha256,/^[0-9a-f]{64}$/);
  assert.equal(result.visual_manifest.sanitized,false);
  assert.equal(result.visual_manifest.visual_inspection,'not_performed');
  assert.equal(result.visual_manifest.transmission,'not_started');
  assert.equal(result.visual_manifest.provider_capability,'not_checked');
  assert.equal(result.output,undefined);
  assert.equal(result.run_id,undefined);
  assert.equal(JSON.stringify(result).includes(ONE_PIXEL_PNG.toString('base64')),false);
});

test('visual review must bind the candidate; a caller-asserted image approval does not enable transmission', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  const absent=await dispatch({...f.options,candidate:undefined});
  assert.equal(absent.reason_code,'review_visual_candidate_required');
  assert.equal(absent.visual_manifest,undefined);
  const forged=await dispatch({...f.options,imageAuthorization:{approved:true,sanitized:true,provider:'codex'}});
  assert.equal(forged.reason_code,'review_visual_transport_unavailable');
  assert.equal(f.calls(),0);
});

test('visual review identifies provider limitation without probing or omitting image', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture('claude');
  const result=await dispatch(f.options);
  assert.equal(result.reason_code,'review_visual_provider_unsupported');
  assert.equal(result.visual_manifest.provider_capability,'unsupported');
  assert.equal(f.calls(),0);
});

test('visual review rejects bytes diverging from candidate hash', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  writeFileSync(join(f.repo,f.image), Buffer.concat([ONE_PIXEL_PNG,Buffer.from('synthetic')]));
  const result=await dispatch(f.options);
  assert.equal(result.reason_code,'review_visual_input_invalid');
  assert.equal(result.visual_manifest,undefined);
  assert.equal(f.calls(),0);
});

test('visual review rejects invalid image signature and bytes above strict cap',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  for(const data of [Buffer.from('not an image'), Buffer.concat([ONE_PIXEL_PNG,Buffer.alloc(4*1024*1024)])]){
    const f=await imageFixture();
    writeFileSync(join(f.repo,f.image),data);
    f.candidate.hashes[f.image]=await sha(data);
    const result=await dispatch(f.options);
    assert.equal(result.reason_code,'review_visual_input_invalid');
    assert.equal(result.visual_manifest,undefined);
    assert.equal(f.calls(),0);
  }
});

test('visual review rejects hardlinked inputs and forbidden or non-owned paths before provider',async t=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {linkSync}=await import('node:fs');
  const f=await imageFixture();
  const outside=await dispatch({...f.options,task:{...f.options.task,file_ownership:{read:['README.md'],write:[]}}});
  assert.equal(outside.status,'blocked');
  assert.equal(outside.visual_manifest,undefined);
  const hidden='.hidden.png';
  writeFileSync(join(f.repo,hidden),ONE_PIXEL_PNG);
  f.candidate.hashes[hidden]=await sha(ONE_PIXEL_PNG);
  assert.equal((await dispatch({...f.options,files:[hidden]})).reason_code,'review_visual_input_invalid');
  const hard='visual/hard.png';
  try {linkSync(join(f.repo,f.image),join(f.repo,hard));} catch(error) {if(['EPERM','ENOSYS','EOPNOTSUPP'].includes(error.code)){t.skip('hardlink capability unavailable');return;}throw error;}
  f.candidate.hashes[hard]=await sha(ONE_PIXEL_PNG);
  assert.equal((await dispatch({...f.options,files:[hard]})).reason_code,'review_visual_input_invalid');
  assert.equal(f.calls(),0);
});

test('visual review rejects symbolic links, package duplicates and excessive raster counts',async t=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const {symlinkSync}=await import('node:fs');
  const f=await imageFixture();
  const duplicate=await dispatch({...f.options,files:[f.image,f.image]});
  assert.equal(duplicate.reason_code,'review_visual_input_invalid');
  const files=[];
  for(let i=0;i<9;i++){
    const image='visual/'+i+'.png';
    writeFileSync(join(f.repo,image),ONE_PIXEL_PNG);
    f.candidate.hashes[image]=await sha(ONE_PIXEL_PNG);
    files.push(image);
  }
  assert.equal((await dispatch({...f.options,files})).reason_code,'review_visual_input_invalid');
  const symlink='visual/link.png';
  try {symlinkSync(join(f.repo,f.image),join(f.repo,symlink),'file');} catch(error) {if(['EPERM','ENOSYS','EOPNOTSUPP'].includes(error.code)){t.skip('symlink capability unavailable');return;}throw error;}
  f.candidate.hashes[symlink]=await sha(ONE_PIXEL_PNG);
  const linked=await dispatch({...f.options,files:[symlink]});
  assert.equal(linked.status,'blocked');
  assert.equal(linked.visual_manifest,undefined);
  assert.equal(f.calls(),0);
});

test('JPEG header and raw digest can be inventoried without claiming decode or metadata safety',async()=>{
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==','base64');
  const image='visual/sample.JPG';
  writeFileSync(join(f.repo,image),jpeg);
  f.candidate.hashes[image]=await sha(jpeg);
  const result=await dispatch({...f.options,files:[image]});
  assert.equal(result.reason_code,'review_visual_transport_unavailable');
  assert.deepEqual(result.visual_manifest.images,[{path:image,sha256:await sha(jpeg),bytes:jpeg.length,type_hint:'jpeg'}]);
  const syntheticContent=Buffer.from('synthetic hidden metadata marker');
  const appended=Buffer.concat([jpeg,syntheticContent]);
  writeFileSync(join(f.repo,image),appended);
  f.candidate.hashes[image]=await sha(appended);
  const second=await dispatch({...f.options,files:[image]});
  assert.equal(second.status,'blocked');
  assert.equal(second.visual_manifest.sanitized,false);
  assert.notEqual(second.visual_manifest.manifest_sha256,result.visual_manifest.manifest_sha256);
  assert.equal(JSON.stringify(second).includes(syntheticContent.toString()),false);
  assert.equal(f.calls(),0);
});

test('visual inventory bounds aggregate bytes and deterministically binds the ordered image listing', async () => {
  const {dispatch}=await import(new URL('scripts/lib/dispatcher.mjs',toolkit));
  const f=await imageFixture();
  const second='visual/another.png';
  writeFileSync(join(f.repo,second),ONE_PIXEL_PNG);
  f.candidate.hashes[second]=await sha(ONE_PIXEL_PNG);
  const one=await dispatch({...f.options,files:[f.image,second]});
  const two=await dispatch({...f.options,files:[second,f.image]});
  assert.equal(one.visual_manifest.manifest_sha256,two.visual_manifest.manifest_sha256);
  assert.deepEqual(one.visual_manifest.images.map(i=>i.path),[second,f.image]);
  const large=Buffer.concat([ONE_PIXEL_PNG,Buffer.alloc((4*1024*1024)-ONE_PIXEL_PNG.length)]);
  const paths=[];
  for(let i=0;i<4;i++){
    const image='visual/large-'+i+'.png';
    writeFileSync(join(f.repo,image),large);
    f.candidate.hashes[image]=await sha(large);
    paths.push(image);
  }
  assert.equal((await dispatch({...f.options,files:paths})).reason_code,'review_visual_input_invalid');
  assert.equal(f.calls(),0);
});
