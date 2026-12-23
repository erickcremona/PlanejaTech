import { spawnSync as nativeSpawnSync } from 'node:child_process';
import { mkdtempSync, openSync, closeSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Some managed Windows hosts deny anonymous child-process pipes while allowing
// inherited file handles. Retry only that specific host failure with private,
// short-lived files; ordinary command errors keep their original behavior.
export function spawnSyncWithFileFallback(command, args = [], options = {}, spawnSync = nativeSpawnSync) {
  const first = spawnSync(command, args, options);
  if (first.error?.code !== 'EPERM' || first.status !== null || first.signal || Number(first.pid) > 0) return first;

  const requested = options.stdio ?? 'pipe';
  const stdio = Array.isArray(requested) ? [...requested] : [requested, requested, requested];
  while (stdio.length < 3) stdio.push('pipe');
  if (stdio.includes('ipc')) return first;

  let directory, fallbackResult, attemptedFallback=false;
  const descriptors = [];
  try {
    directory = mkdtempSync(join(tmpdir(), 'planejatech-process-'));
    const files = [join(directory, 'stdin'), join(directory, 'stdout'), join(directory, 'stderr')];
    const effective = [...stdio];
    if (effective[0] === 'pipe' || effective[0] === 'overlapped') {
      writeFileSync(files[0], options.input ?? Buffer.alloc(0));
      effective[0] = openSync(files[0], 'r'); descriptors.push(effective[0]);
    }
    for (const index of [1, 2]) {
      if (effective[index] === 'pipe' || effective[index] === 'overlapped') {
        effective[index] = openSync(files[index], 'w'); descriptors.push(effective[index]);
      }
    }
    const fallbackOptions = { ...options, stdio: effective };
    delete fallbackOptions.input;
    attemptedFallback=true;
    const result = fallbackResult=spawnSync(command, args, fallbackOptions);
    while(descriptors.length)closeSync(descriptors.shift());

    const decode = value => {
      if (options.encoding === 'buffer' || options.encoding == null) return value;
      return value.toString(options.encoding);
    };
    const output = [null, null, null];
    for (const index of [1, 2]) {
      if (typeof stdio[index] === 'string' && ['pipe', 'overlapped'].includes(stdio[index])) {
        const path = files[index];
        const limit = options.maxBuffer ?? 1024 * 1024;
        if (statSync(path).size > limit) {
          result.error = Object.assign(new Error('child process output exceeded maxBuffer'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
          break;
        }
        output[index] = decode(readFileSync(path));
      }
    }
    result.stdout = output[1]; result.stderr = output[2]; result.output = output;
    return result;
  } catch {
    if(!attemptedFallback)return first;
    // A second invocation may already have executed. Never replace its receipt
    // with the original non-start EPERM when capture/cleanup throws.
    return {...fallbackResult,status:fallbackResult?.status??null,error:Object.assign(new Error('File-handle fallback capture failed'),{code:'PROCESS_FALLBACK_CAPTURE_FAILED'}),stdout:null,stderr:null,output:[null,null,null]};
  } finally {
    for (const descriptor of descriptors) { try { closeSync(descriptor); } catch {} }
    if (directory) { try { rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} }
  }
}

export function execFileSyncWithFileFallback(command, args = [], options = {}) {
  const result = spawnSyncWithFileFallback(command, args, { ...options, encoding: options.encoding ?? 'buffer' });
  if (result.error || result.status !== 0) {
    const error = result.error ?? Object.assign(new Error(`Command failed: ${command}`), { status: result.status, signal: result.signal });
    error.status ??= result.status;
    error.stdout ??= result.stdout;
    error.stderr ??= result.stderr;
    throw error;
  }
  return result.stdout;
}
