import { spawn } from 'node:child_process';
import { readFileSync, existsSync, statSync, mkdtempSync, writeFileSync, openSync, closeSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSchema } from './contracts.mjs';

const capabilities = Object.fromEntries(['codex', 'claude'].map(name => [name,
  JSON.parse(readFileSync(new URL(`../../fabrica/providers/${name}.json`, import.meta.url), 'utf8')).required_flags]));
export function buildInvocation(provider, { workspace, schemaPath, outputPath, jsonSchema }) {
  if (provider === 'cursor') throw new Error('Automação Cursor ainda não suportada; use a sessão nativa do editor.');
  if (!Object.hasOwn(capabilities, provider)) throw new Error('provedor inválido');
  const args = provider === 'codex'
    ? ['--ask-for-approval', 'never', 'exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral',
      '-c', 'mcp_servers={}', '-c', 'features.shell_tool=false', '-c', 'features.apps=false',
      '-c', 'features.plugins=false', '-c', 'features.memories=false', '-c', 'features.request_permissions_tool=false',
      '-c', 'agents.enabled=false', '-c', 'skills.bundled.enabled=false', '-c', 'web_search="disabled"',
      '--cd', workspace, '--output-schema', schemaPath, '--output-last-message', outputPath, '-']
    : ['-p', '--bare', '--tools', '', '--disallowedTools', 'mcp__*', '--strict-mcp-config',
      '--mcp-config', '{"mcpServers":{}}', '--no-session-persistence', '--permission-mode', 'plan',
      '--output-format', 'json', '--json-schema', JSON.stringify(jsonSchema ?? loadSchema('review'))];
  return { command: provider, args, cwd: workspace, shell: false, outputPath: provider === 'codex' ? outputPath : undefined };
}
export function runProcess({ command, args, cwd, input = '', outputPath, timeoutMs = 120000, platform = process.platform, spawnProcess = spawn }) {
  return new Promise(resolve => {
    let child, killer, fallbackTimer, finalizeTimer, fileMonitor, captureDirectory, capturePaths, fileMode = false;
    let stdout = '', stderr = '', timedOut = false, overflow = false, settled = false, stopping = false, receivedBytes = 0;
    let terminationStatus = 'not_requested', terminalError;
    const spawned = new WeakSet();
    const hasStarted = current => !!current && (spawned.has(current) || Number.isInteger(current.pid) && current.pid > 0);
    const mayFallback = current => !fileMode && !settled && !stopping && !timedOut && !hasStarted(current);
    const cleanupFiles = () => { if (captureDirectory) { try { rmSync(captureDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} captureDirectory = null; } };
    const finish = value => { if (!settled) { settled = true; clearTimeout(timer); clearTimeout(fallbackTimer); clearTimeout(finalizeTimer); clearInterval(fileMonitor); cleanupFiles(); resolve(value); } };
    const stop = () => {
      if (stopping) return;
      stopping = true;
      terminationStatus = 'unconfirmed';
      finalizeTimer = setTimeout(() => {
        if (settled) return;
        clearTimeout(fallbackTimer);
        if (child && child.exitCode === null && child.signalCode === null) child.kill();
        killer?.kill();
        child?.stdin?.destroy?.();
        child?.stdout?.destroy();
        child?.stderr?.destroy();
        finish({ code: child?.exitCode ?? null, stdout, timedOut, overflow, termination_status: 'unconfirmed', ...(terminalError ? { error: terminalError } : {}) });
      }, 1500);
      if (platform === 'win32' && child?.pid) {
        let fallbackTriggered = false;
        const fallback = () => {
          if (fallbackTriggered) return;
          fallbackTriggered = true;
          clearTimeout(fallbackTimer);
          if (child && child.exitCode === null && child.signalCode === null) child.kill();
        };
        // Kill the process tree first, but never leave the direct child alive if
        // taskkill is unavailable, denied, or returns a nonzero exit code.
        fallbackTimer = setTimeout(fallback, 1000);
        try {
          killer = spawnProcess('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' });
          killer.on('error', fallback);
          killer.on('close', code => { if (code !== 0) fallback(); });
        } catch { fallback(); }
      } else child?.kill('SIGKILL');
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    const startFileMode = () => {
      const descriptors = [];
      try {
        captureDirectory = mkdtempSync(join(tmpdir(), 'integratech-process-'));
        capturePaths = { input: join(captureDirectory, 'stdin'), stdout: join(captureDirectory, 'stdout'), stderr: join(captureDirectory, 'stderr') };
        writeFileSync(capturePaths.input, input, 'utf8');
        const fds = [openSync(capturePaths.input, 'r'), openSync(capturePaths.stdout, 'w'), openSync(capturePaths.stderr, 'w')];
        descriptors.push(...fds);
        fileMode = true;
        child = spawnProcess(command, args, { cwd, shell: false, windowsHide: true, stdio: fds });
      } catch (error) {
        finish({ code: null, error: error.code ?? 'SPAWN_FAILED', stdout: '' });
        return;
      } finally { for (const fd of descriptors) { try { closeSync(fd); } catch {} } }
      attach(child);
      fileMonitor = setInterval(() => {
        try { if (statSync(capturePaths.stdout).size + statSync(capturePaths.stderr).size > 2 * 1024 * 1024) { overflow = true; stop(); } }
        catch { /* Child may still be opening its inherited handles. */ }
      }, 100);
    };
    const attach = current => {
      current.on('spawn', () => spawned.add(current));
      current.on('error', error => {
        if (settled) return;
        if (error.code === 'EPERM' && mayFallback(current)) {
          current.removeAllListeners('close');
          startFileMode();
          return;
        }
        if (hasStarted(current) || stopping) {
          terminalError = error.code ?? 'PROCESS_FAILED';
          stop();
          return;
        }
        finish({ code: null, error: error.code, stdout: '' });
      });
      if (!fileMode) {
        current.stdin.on('error', () => {});
        current.stdout.setEncoding('utf8');
        current.stderr.setEncoding('utf8');
        const collect = stream => data => {
          receivedBytes += Buffer.byteLength(data);
          if (receivedBytes > 2 * 1024 * 1024) { overflow = true; stop(); return; }
          if (stream === 'stdout') stdout += data; else stderr += data;
        };
        current.stdout.on('data', collect('stdout'));
        current.stderr.on('data', collect('stderr'));
      }
      current.on('close', code => {
        clearInterval(fileMonitor);
        if (fileMode && capturePaths) {
          try {
            const outSize = statSync(capturePaths.stdout).size, errSize = statSync(capturePaths.stderr).size;
            if (outSize + errSize > 2 * 1024 * 1024) overflow = true;
            else stdout = readFileSync(capturePaths.stdout, 'utf8');
          } catch {}
        }
        if (code === 0 && outputPath && existsSync(outputPath)) {
          if (statSync(outputPath).size <= 2 * 1024 * 1024) stdout = readFileSync(outputPath, 'utf8'); else overflow = true;
        }
        // Raw stderr is intentionally not propagated to persisted reports.
        finish({ code, stdout, timedOut, overflow, termination_status: terminationStatus, ...(terminalError ? { error: terminalError } : {}) });
      });
    };
    try {
      child = spawnProcess(command, args, { cwd, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      attach(child);
      child.stdin?.end?.(input, 'utf8');
    } catch (error) {
      if (error.code === 'EPERM' && mayFallback(child)) startFileMode();
      else if (hasStarted(child) || stopping) { terminalError = error.code ?? 'PROCESS_FAILED'; stop(); }
      else finish({ code: null, error: error.code ?? 'SPAWN_FAILED', stdout: '' });
    }
  });
}
export async function checkProvider(provider, runner = runProcess, { timeoutMs = 15000 } = {}) {
  if (provider === 'cursor') return { provider, status: 'unsupported', native_editor: 'supported', automated_review: false, reason_code: 'cursor_automation_not_supported' };
  if (!Object.hasOwn(capabilities, provider)) throw new Error('provedor inválido');
  const result = await runner({ command: provider, args: provider === 'codex' ? ['exec', '--help'] : ['--help'], timeoutMs });
  if (result.code !== 0 || result.timedOut || result.overflow) return { provider, status: 'unavailable' };
  const missing = capabilities[provider].filter(flag => !result.stdout.includes(flag));
  return { provider, status: missing.length ? 'incompatible' : 'available', missing };
}
export async function diagnoseProviders(runner = runProcess) {
  const result = [];
  for (const provider of ['codex', 'claude', 'cursor']) {
    const capability = await checkProvider(provider, runner);
    const version = capability.status === 'available' ? await runner({ command: provider, args: ['--version'], timeoutMs: 10000 }) : null;
    result.push({ ...capability, cli_version: version?.code === 0 ? version.stdout.match(/\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9]+)*/)?.[0] ?? null : null,
      authentication: 'not_checked', effective_isolation: 'not_verified', model: null });
  }
  return result;
}
