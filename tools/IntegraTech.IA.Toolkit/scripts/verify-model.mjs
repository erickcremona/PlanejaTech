import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { repoRoot } from './lib/installer.mjs';
import { evaluateLocal } from './lib/evaluations.mjs';
import { scanRepository } from './lib/secret-scan.mjs';
import { MINIMUM_NODE_VERSION, nodeVersionSupported } from './lib/isolated-validation.mjs';
import { main } from './toolkit.mjs';
import { runProcess } from './lib/providers.mjs';
import { failureCode, testSuiteOutcome } from './lib/verify-report.mjs';
import { toolkitSourceFingerprint } from './lib/toolkit-audit.mjs';
import { symlinkCapability } from './lib/host-capabilities.mjs';
import { templateBaseline } from './update-template-baseline.mjs';
import { atomicFileWrite } from './lib/adoption-recovery.mjs';
const results = [];

async function checkTestHost() {
  const args = ['--version'];
  const result = await runProcess({ command: process.execPath, args, cwd: repoRoot, timeoutMs: 5000 });
  if (result.code === 0 && !result.error && !result.timedOut && !result.overflow) return;
  const reason = failureCode(result);
  const permissionDenied = ['EPERM', 'EACCES'].includes(reason);
  const noPipes = permissionDenied && spawnSync(process.execPath, args, {
    cwd: repoRoot, stdio: 'ignore', timeout: 5000, windowsHide: true
  }).status === 0;
  results.push({ check: 'test_host', status: 'blocked', reason_code: reason,
    ...(noPipes ? { cause: 'subprocess_pipes_denied' } : {}) });
  throw new Error(noPipes
    ? 'O Node inicia, mas a sessão nega os pipes de saída necessários à suíte. Execute a verificação em um host que permita esses pipes.'
    : `A sessão não conseguiu iniciar o processo de teste (${reason}).`);
}
async function toolkitTests(label, root, name, hostSymlink) {
  const directory = join(root, `tools/${name}.IA.Toolkit/tests`);
  const tests = readdirSync(directory).filter(file => file.endsWith('.test.mjs')).map(file => join(directory, file));
  mkdirSync(join(root, '.scratch'), { recursive: true });
  const started = Date.now();
  const reports = [];
  const tapPath = join(root, '.scratch/toolkit-tests.tap');
  writeFileSync(tapPath, '');
  let result = { code: 0, stdout: '' };
  let failedFile;
  // Keep each test file in its own Node process while asking Node's test runner
  // not to create a second child process for that file. This preserves file
  // isolation and works on hosts that deny nested anonymous pipes.
  for (const file of tests) {
    console.log(JSON.stringify({ check: label, test_file: file.split(/[\\/]/).at(-1), status: 'running', index: reports.length + 1, total: tests.length }));
    result = await runProcess({ command: process.execPath,
      args: ['--test', '--test-isolation=none', '--test-concurrency=1', '--test-reporter=tap', file],
      cwd: root, timeoutMs: Math.max(1, 60 * 60 * 1000 - (Date.now() - started)) });
    if (result.error) { failedFile = file; break; }
    reports.push(result.stdout ?? '');
    writeFileSync(tapPath, reports.join('\n'));
    if (result.code !== 0 || result.timedOut || result.overflow) { failedFile = file; break; }
  }
  const output = reports.join('\n');
  if (result.code === 0 && reports.length !== tests.length) result = { ...result, code: 1 };
  const outcome=testSuiteOutcome({result,report:output,symlinkStatus:hostSymlink.status});
  results.push({check:label,...outcome,test_files_executed:reports.length,test_files_total:tests.length,...(failedFile?{failed_file:failedFile.split(/[\\/]/).at(-1)}:{})});
  console.log(JSON.stringify(results.at(-1)));
  if (outcome.status==='failed') throw new Error(`${label}: falhou (${failureCode(result)}) em ${failedFile?.split(/[\\/]/).at(-1)??'arquivo desconhecido'}; veja .scratch/toolkit-tests.tap.`);
  return outcome;
}
let identity, verificationSourceHash;
try {
  if(!nodeVersionSupported(process.version)){
    results.push({check:'node_runtime',status:'blocked',reason_code:'node_runtime_incompatible',minimum_version:MINIMUM_NODE_VERSION});
    throw new Error('O toolkit precisa de Node.js '+MINIMUM_NODE_VERSION+' ou superior. Atualize e confira a versão antes de executar a suíte.');
  }
  identity = JSON.parse(readFileSync(join(repoRoot, 'project.json'), 'utf8'));
  if (identity.is_model) {
    const baseline = templateBaseline();
    results.push({ check: 'template_baseline', status: baseline.status === 'valid' ? 'passed' : 'failed' });
    if (baseline.status !== 'valid') throw new Error('Baseline desatualizado. Revise a diferença antes de regenerá-lo.');
  }
  verificationSourceHash = identity.is_model ? toolkitSourceFingerprint(repoRoot) : null;
  if(identity.is_model){
    mkdirSync(join(repoRoot,'.scratch'),{recursive:true});
    atomicFileWrite(join(repoRoot,'.scratch/toolkit-verification.json'),JSON.stringify({status:'running',started_at:new Date().toISOString(),source_sha256:verificationSourceHash},null,2)+'\n');
  }
  await checkTestHost();
  // The suite includes neutral creation/adoption regressions; no product runtime is assumed here.
  const hostSymlink=symlinkCapability();
  results.push({check:'host_symlink_capability',status:hostSymlink.status==='available'?'passed':'blocked',directory:hostSymlink.directory?.status,file:hostSymlink.file?.status,...(hostSymlink.status==='unavailable'?{reason_code:hostSymlink.reason_code,error_code:hostSymlink.error_code}: {})});
  await toolkitTests('toolkit_tests_and_neutral_materialization', repoRoot, identity.name,hostSymlink);
  if ((await main(['validate'])).status !== 'valid') throw new Error('Consistência dos adaptadores falhou.');
  if (identity.is_model && (await main(['validate', '--provider', 'all'])).status !== 'valid') throw new Error('Consistência de todos os adaptadores falhou.');
  const evals = evaluateLocal();
  if (evals.failed) throw new Error('Avaliações locais falharam.');
  results.push({ check: 'local_evals', status: 'passed', cases: evals.passed, proves_model_behavior: false });
  const secrets = scanRepository(repoRoot);
  results.push({ check: 'secret_patterns', status: secrets.status, scope: secrets.scope,
    scanned: secrets.scanned, binary_skipped: secrets.binary_skipped, findings_count: secrets.findings.length });
  if(secrets.status!=='passed')throw new Error('A varredura de arquivos bloqueou a verificação. Consulte secret-scan nesta mesma cópia e corrija o problema apontado antes de repetir.');
  if (identity.is_model) {
    const sourceHash = toolkitSourceFingerprint(repoRoot);
    if (sourceHash !== verificationSourceHash) throw new Error('O toolkit mudou durante a verificação; nenhuma evidência de aprovação foi emitida. Execute novamente.');
    mkdirSync(join(repoRoot, '.scratch'), { recursive: true });
    atomicFileWrite(join(repoRoot, '.scratch/toolkit-verification.json'), JSON.stringify({ status: results.some(item=>item.status==='blocked')?'blocked':'passed', completed_at: new Date().toISOString(), checks: results, source_sha256: sourceHash }, null, 2) + '\n');
  }
  const status=results.some(item=>item.status==='blocked')?'blocked':'passed';
  console.log(JSON.stringify({ status, results, live_model_evals: 'not_executed' }, null, 2));
  if(status==='blocked')process.exitCode=1;
} catch (error) {
  console.error(error.message);
  const status=results.some(item=>item.status==='failed')?'failed':results.some(item=>item.status==='blocked')?'blocked':'failed';
  if(identity?.is_model&&verificationSourceHash){
    try { atomicFileWrite(join(repoRoot,'.scratch/toolkit-verification.json'),JSON.stringify({status,completed_at:new Date().toISOString(),reason_code:status==='failed'?failureCode({code:1}):'verification_blocked',checks:results,source_sha256:verificationSourceHash},null,2)+'\n'); } catch {}
  }
  console.log(JSON.stringify({ status, results })); process.exitCode = 1;
}
