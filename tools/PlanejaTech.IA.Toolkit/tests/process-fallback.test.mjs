import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync } from "node:fs";
import { spawnSync as nativeSpawnSync } from 'node:child_process';
import { spawnSyncWithFileFallback, execFileSyncWithFileFallback } from '../scripts/lib/process-fallback.mjs';

test('EPERM de pipes refaz comando com entrada e saídas por arquivos temporários', () => {
  let calls = 0;
  const runner = (...args) => {
    calls++;
    if (calls === 1) return { status: null, error: Object.assign(new Error('denied'), { code: 'EPERM' }) };
    return nativeSpawnSync(...args);
  };
  const result = spawnSyncWithFileFallback(process.execPath,
    ['-e', 'process.stdin.on("data",d=>process.stdout.write(d.toString().toUpperCase()));console.error("internal")'],
    { input: 'fallback-fixture', encoding: 'utf8' }, runner);
  assert.equal(calls, 2);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'FALLBACK-FIXTURE');
  assert.equal(result.stderr, 'internal\n');
});

test('não repete subprocesso quando EPERM persiste ou o comando falha por outra causa', () => {
  let calls = 0;
  const denied = spawnSyncWithFileFallback(process.execPath, ['--version'], {}, () => {
    calls++; return { status: null, error: Object.assign(new Error('denied'), { code: 'EACCES' }) };
  });
  assert.equal(denied.error.code, 'EACCES');
  assert.equal(calls, 1);
});

test('execFileSync compatível preserva texto capturado no caminho alternativo', () => {
  let calls = 0;
  const result = spawnSyncWithFileFallback(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' }, (...args) => {
    calls++;
    return calls === 1
      ? { status: null, error: Object.assign(new Error('denied'), { code: 'EPERM' }) }
      : nativeSpawnSync(...args);
  });
  assert.equal(result.stdout, 'ok');
  assert.equal(execFileSyncWithFileFallback(process.execPath, ['-e', 'process.stdout.write("ok")'], { encoding: 'utf8' }), 'ok');
});

test('EPERM after a PID or exit status is observed is never replayed',()=>{
 for(const observation of [{status:null,pid:12345},{status:1},{status:null,signal:'SIGTERM'}]){
  let calls=0;
  const result=spawnSyncWithFileFallback(process.execPath,['--version'],{},()=>{calls++;return {...observation,error:Object.assign(new Error('fixture'),{code:'EPERM'})};});
  assert.equal(result.error.code,'EPERM');assert.equal(calls,1);
 }
});

test('capture failure after file-handle fallback preserves the second attempt evidence',()=>{
 let calls=0;
 const result=spawnSyncWithFileFallback(process.execPath,['--version'],{},(_cmd,_args,options)=>{
  calls++;if(calls===1)return{status:null,pid:0,error:Object.assign(new Error('fixture EPERM'),{code:'EPERM'})};
  closeSync(options.stdio[1]);return {status:0,pid:12345,signal:null};
 });
 assert.equal(calls,2);
 assert.equal(result.pid,12345);
 assert.equal(result.error.code,'PROCESS_FALLBACK_CAPTURE_FAILED');
});
