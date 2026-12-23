import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { runProcess } from '../scripts/lib/providers.mjs';

test('processo real: stdin e argumentos preservam espaços sem shell', async t => {
  const result = await runProcess({ command: process.execPath, args: ['-e', 'process.stdin.on("data", d => process.stdout.write(d));', 'argumento com espaço'], input: 'entrada comum', timeoutMs: 5000 });
  if (result.error === 'EPERM') return t.skip('ambiente bloqueia a criação de processos filhos');
  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'entrada comum');
});
test('processo real: timeout encerra e erro mantém código de saída', async t => {
  const timeout = await runProcess({ command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], timeoutMs: 200 });
  if (timeout.error === 'EPERM') return t.skip('ambiente bloqueia a criação de processos filhos');
  assert.equal(timeout.timedOut, true);
  assert.equal(timeout.termination_status, 'unconfirmed');
  const failed = await runProcess({ command: process.execPath, args: ['-e', 'process.exit(7)'], timeoutMs: 5000 });
  assert.equal(failed.code, 7);
});
test('processo: taskkill não zero encerra o filho direto e deixa limpeza da árvore explícita', async t => {
  let taskkillAttempted = false;
  const spawnProcess = (command, args, options) => {
    if (command !== 'taskkill.exe') return spawn(command, args, options);
    taskkillAttempted = true;
    const child = new EventEmitter();
    setImmediate(() => child.emit('close', 1));
    return child;
  };
  const result = await runProcess({ command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], timeoutMs: 200, platform: 'win32', spawnProcess });
  if (result.error === 'EPERM') return t.skip('ambiente bloqueia a criação de processos filhos');
  assert.equal(taskkillAttempted, true);
  assert.equal(result.timedOut, true);
  assert.equal(result.termination_status, 'unconfirmed');
});
test('processo: descendente que mantém streams abertos não ultrapassa limite após fallback', { timeout: 5000 }, async () => {
  let taskkillAttempted = false, directChildKilled = false;
  class ChildWithDescendantStreams extends EventEmitter {
    constructor() {
      super();
      this.pid = 456;
      this.exitCode = null;
      this.signalCode = null;
      this.stdin = new PassThrough();
      this.stdout = new PassThrough();
      this.stderr = new PassThrough();
    }
    kill() {
      directChildKilled = true;
      this.signalCode = 'SIGTERM';
      this.emit('exit', null, 'SIGTERM');
      return true;
    }
  }
  const directChild = new ChildWithDescendantStreams();
  const spawnProcess = (command, args, options) => {
    if (command === 'taskkill.exe') {
      taskkillAttempted = true;
      const child = new EventEmitter();
      child.kill = () => true;
      setImmediate(() => child.emit('close', 1));
      return child;
    }
    return directChild;
  };
  const startedAt = Date.now();
  const result = await runProcess({ command: 'fixture-child', args: [], timeoutMs: 40, platform: 'win32', spawnProcess });
  const elapsed = Date.now() - startedAt;
  assert.equal(taskkillAttempted, true);
  assert.equal(directChildKilled, true);
  assert.equal(result.timedOut, true);
  assert.equal(result.termination_status, 'unconfirmed');
  assert.ok(elapsed >= 1400 && elapsed < 3000, 'a espera por EOF mantido por descendente deve ter prazo limitado');
});
test('processo real: limita saída e não inclui stderr', async t => {
  const large = await runProcess({ command: process.execPath, args: ['-e', 'process.stdout.write("x".repeat(3 * 1024 * 1024))'], timeoutMs: 5000 });
  if (large.error === 'EPERM') return t.skip('ambiente bloqueia a criação de processos filhos');
  assert.equal(large.overflow, true);
  const failed = await runProcess({ command: process.execPath, args: ['-e', 'process.stderr.write("not-for-evidence");process.exit(1)'], timeoutMs: 5000 });
  assert.ok(!JSON.stringify(failed).includes('not-for-evidence'));
});
test('processo real: preserva UTF-8 entre chunks', async t => {
  const result = await runProcess({ command: process.execPath,
    args: ['-e', 'const b = Buffer.from("ação");process.stdout.write(b.subarray(0, 2));setTimeout(() => process.stdout.write(b.subarray(2)), 150);'], timeoutMs: 5000 });
  if (result.error === 'EPERM') return t.skip('ambiente bloqueia a criação de processos filhos');
  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'ação');
});
