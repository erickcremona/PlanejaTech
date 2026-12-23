import test from 'node:test';
import assert from 'node:assert/strict';
const moduleUrl = new URL('../scripts/lib/providers.mjs', import.meta.url);
test('provedores: argumentos separados e capacidades de leitura', async () => {
  const { buildInvocation } = await import(moduleUrl);
  const opts = { workspace: 'C:/com espaço', schemaPath: 'C:/schema.json', outputPath: 'C:/out.json' };
  const codex = buildInvocation('codex', opts);
  assert.equal(codex.command, 'codex');
  assert.ok(codex.args.includes('read-only'));
  assert.ok(codex.args.includes('never'));
  assert.ok(codex.args.includes('C:/com espaço'));
  assert.ok(!codex.args.some(arg => arg.includes('bypass')));
  const claude = buildInvocation('claude', opts);
  assert.equal(claude.command, 'claude');
  assert.equal(claude.args[claude.args.indexOf('--tools') + 1], '');
  assert.ok(claude.args.includes('--bare'));
  assert.ok(claude.args.includes('--strict-mcp-config'));
  assert.ok(!claude.args.some(arg => arg.includes('bypass')));
  assert.throws(() => buildInvocation('other', opts));
});
test('provedores: capacidade ausente bloqueia sem fallback', async () => {
  const { checkProvider } = await import(moduleUrl);
  const absent = await checkProvider('claude', async () => ({ code: null, error: 'ENOENT', stdout: '' }));
  assert.equal(absent.status, 'unavailable');
  const old = await checkProvider('claude', async () => ({ code: 0, stdout: '--tools --json-schema' }));
  assert.equal(old.status, 'incompatible');
});

test('provedores: EPERM com PID observado não despacha novamente', async () => {
  const { runProcess } = await import(moduleUrl);
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  let launches = 0;
  const result = await runProcess({
    command:'fixture',args:[],platform:'linux',timeoutMs:2000,
    spawnProcess() {
      const i = ++launches;
      const child = new EventEmitter();
      child.pid = i; child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
      child.exitCode = null; child.signalCode = null; child.kill = () => {};
      queueMicrotask(() => i === 1 ? child.emit('error', Object.assign(new Error('simulated EPERM'), {code:'EPERM'})) : child.emit('close',0));
      return child;
    }
  });
  assert.equal(launches,1);
  assert.equal(result.code,null);
  assert.equal(result.error,'EPERM');
});

test('provedores: EPERM antes do spawn preserva fallback único e sem shell', async () => {
  const { runProcess } = await import(moduleUrl);
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  let launches = 0;
  const result = await runProcess({
    command:'fixture',args:[],platform:'linux',timeoutMs:2000,
    spawnProcess(_command, _args, options) {
      const i=++launches;
      assert.equal(options.shell,false);
      const child=new EventEmitter();
      child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
      child.exitCode=null;child.signalCode=null;child.kill=()=>{};
      if(i>1) child.pid=i;
      queueMicrotask(()=>i===1?child.emit('error',Object.assign(new Error('simulated pre-start EPERM'),{code:'EPERM'})):child.emit('close',0));
      return child;
    }
  });
  assert.equal(launches,2);
  assert.equal(result.code,0);
});
test('provedores: EPERM durante encerramento não inicia fallback tardio', async () => {
  const { runProcess } = await import(moduleUrl);
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  let launches=0;
  const result=await runProcess({command:'fixture',args:[],platform:'linux',timeoutMs:10,spawnProcess(){
    const i=++launches;
    const child=new EventEmitter();child.pid=i;child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
    child.exitCode=null;child.signalCode=null;
    child.kill=()=>{child.emit('error',Object.assign(new Error('simulated late EPERM'),{code:'EPERM'}));queueMicrotask(()=>child.emit('close',null));};
    if(i>1)queueMicrotask(()=>child.emit('close',0));
    return child;
  }});
  assert.equal(launches,1);
  assert.equal(result.timedOut,true);
  assert.equal(result.error,'EPERM');
});
