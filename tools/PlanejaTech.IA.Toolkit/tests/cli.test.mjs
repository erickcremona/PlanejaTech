import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSyncWithFileFallback as spawnSync } from '../scripts/lib/process-fallback.mjs';
import { main } from '../scripts/toolkit.mjs';
import { inspectValidationHost } from '../scripts/lib/host-dependencies.mjs';
import { mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
test('CLI: erro de contexto não inclui seu conteúdo no diagnóstico', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'context-diagnostic-')), 'invalid.json');
  writeFileSync(file, '{"problem": "conteudo-privado"');
  await assert.rejects(main(['adopt-project', '--name', 'Projeto', '--context-file', file]), error => !error.message.includes('conteudo-privado') && error.message.includes('contexto inicial'));
});

test('CLI captura feedback local sem bloquear e exporta somente campos sanitizados', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-cli-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const input = join(repo, 'input.json');
  writeFileSync(input, JSON.stringify({ id: 'TF-cli-0000001', stage: 'onboarding', description: 'observação privada', evidence: { excerpt: 'privado' }, classification: 'ambiente', sanitized_description: 'Node funciona, launcher PowerShell é bloqueado.' }));
  assert.equal((await main(['feedback-add', '--repo', repo, '--file', input])).status, 'capturado');
  const output = await main(['feedback-export', '--repo', repo]);
  assert.equal(output.records[0].technical_description, 'Node funciona, launcher PowerShell é bloqueado.');
  assert.equal(JSON.stringify(output).includes('observação privada'), false);
  assert.ok((await main(['feedback-list', '--repo', repo])).records.length === 1);
});
test('CLI: rejeita opção desconhecida, duplicada, fase e provedor inválidos', async () => {
  for (const args of [['precheck', '--phase', 'unknown'], ['install', '--provider', 'unknown'], ['help', '--secret', 'x'], ['route', '--category', 'qa', '--category', 'worker'], ['dispatch', '--provider']])
    await assert.rejects(main(args));
  assert.equal((await main(['route', '--category', 'qa'])).name, 'qa-engineer');
  assert.ok((await main(['help'])).includes('resume'));
});

test('Windows diagnostic separates npm.ps1 policy from AppContainer/process permission failures', async () => {
  const policy = await main(['windows-diagnose', '--message', 'npm.ps1 cannot be loaded because running scripts is disabled by Execution Policy']);
  assert.equal(policy.cause, 'powershell_execution_policy');
  assert.equal(policy.administrator_required, false);
  assert.ok(policy.recovery.some(item => item.startsWith('npm.cmd')));
  const host = await main(['windows-diagnose', '--message', 'spawn node EPERM: operation not permitted in AppContainer']);
  assert.equal(host.cause, 'host_process_or_filesystem_restriction');
  assert.notEqual(host.cause, policy.cause);
});

test('CLI install reports a managed-file conflict without exposing file contents', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'install-cli-conflict-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  writeFileSync(join(repo, 'AGENTS.md'), 'private custom instructions');
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/toolkit.mjs', import.meta.url)), 'install', '--provider', 'both', '--target', repo, '--dry-run'], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 2);
  const output = `${result.stdout}\n${result.stderr}`;
  assert.match(output, /conflito: AGENTS\.md; arquivo preservado/);
  assert.doesNotMatch(output, /private custom instructions/);
});

test('CLI help enumerates every route, policy action, and contract schema', async () => {
  const help = await main(['help']);
  const { catalog } = await import('../scripts/lib/governance.mjs');
  const { policyConfig } = await import('../scripts/lib/policy.mjs');
  const contractsDirectory = new URL('../fabrica/team/contracts/', import.meta.url);
  const contracts = readdirSync(contractsDirectory).filter(name => name.endsWith('.schema.json')).map(name => name.replace(/\.schema\.json$/, ''));
  for (const route of Object.keys(catalog.routes)) assert.ok(help.includes(route), `help precisa listar a rota ${route}`);
  for (const action of Object.keys(policyConfig().actions)) assert.ok(help.includes(action), `help precisa listar a ação ${action}`);
  for (const kind of contracts) assert.ok(help.includes(kind), `help precisa listar o contrato ${kind}`);
});

test('CLI: tecnologia informa pesquisa pendente e valida recomendação sem gerar arquivos', async () => {
  const { context, decisionFor } = await import('./technology-fixture.mjs');
  const { mkdirSync, readdirSync } = await import('node:fs');
  const repo = mkdtempSync(join(tmpdir(), 'technology-cli-'));
  const contextFile = join(repo, 'context.json'), decisionFile = join(repo, 'decision.json');
  writeFileSync(contextFile, JSON.stringify(context));
  const help = await main(['help']);
  assert.doesNotMatch(help, /--presentation\b/);
  for (const command of ['create-project', 'adopt-project'])
    await assert.rejects(main([command, '--presentation', 'api']), /comando\/opção desconhecido/);
  const pending = await main(['technology-check', '--context-file', contextFile]);
  assert.equal(pending.status, 'needs_research');
  assert.match(pending.context_sha256, /^[a-f0-9]{64}$/);
  const decision = decisionFor();
  decision.approval.status = 'proposed'; decision.approval.source_reference = null;
  writeFileSync(decisionFile, JSON.stringify(decision));
  assert.equal((await main(['technology-check', '--repo', repo, '--context-file', contextFile, '--decision-file', decisionFile])).status, 'proposed');
  const target = join(repo, 'new-project');
  await assert.rejects(main(['create-project', '--name', 'Catalogo', '--target', target, '--context-file', contextFile, '--technology-file', decisionFile]), /aprova/i);
  assert.deepEqual(readdirSync(repo).sort(), ['context.json', 'decision.json']);
  decision.approval.status = 'approved'; decision.selected_option = 'static';
  mkdirSync(join(repo, 'references'));
  writeFileSync(join(repo, decision.approval.source_reference = 'references/aceite.md'), 'Aceite para aplicação estática.');
  writeFileSync(decisionFile, JSON.stringify(decision));
  const checked = await main(['technology-check', '--repo', repo, '--context-file', contextFile, '--decision-file', decisionFile]);
  assert.equal(checked.status, 'approved');
  assert.equal(checked.selection.stack, 'static-web');
});

test('CLI: system-design-assess recusa especificação vinculada a outro contexto', async () => {
  const { fingerprint } = await import('../scripts/lib/candidate.mjs');
  const repo = mkdtempSync(join(tmpdir(), 'system-design-cli-'));
  const contextFile = join(repo, 'context.json'), specificationFile = join(repo, 'specification.json');
  const context = { problem: 'Contexto atual' };
  writeFileSync(contextFile, JSON.stringify(context));
  writeFileSync(specificationFile, JSON.stringify({ schema_version: 1, context_sha256: fingerprint({ problem: 'Outro contexto' }), requirements: [{ id: 'req-1', description: 'Preservar o histórico.', scenarios: [{ id: 'scenario-1', given: 'Uma solicitação', when: 'É acompanhada', then: 'O histórico permanece disponível' }] }] }));
  await assert.rejects(main(['system-design-assess', '--context-file', contextFile, '--specification-file', specificationFile]), /contexto e especificação divergentes/i);
  await assert.rejects(main(['system-design-assess', '--context-file', contextFile]), /obrigatórios/i);
});
test('validation host reports blocked launch and keeps review and PSEC assurance unverified', async () => {
  const report = inspectValidationHost({
    repo: '.', runner: () => ({ available: false, error: 'EPERM' }),
    dependencies: () => ({ providers: [
      { id: 'codex', status: 'available', cli_probe: 'help_passed' },
      { id: 'claude', status: 'unverified', cli_probe: 'help_permission_denied' },
      { id: 'cursor', status: 'manual_confirmation', cli_probe: 'not_applicable' }
    ] })
  });
  assert.deepEqual(report.profiles[0], {
    id: 'node-tests-v1', status: 'blocked', reason_code: 'host_execution_unavailable',
    minimum_node_version:'24.14.0', inventory_limits:{file_bytes:2*1024*1024,total_bytes:32*1024*1024,file_count:2048},
    execution_mode: 'host_controlled', isolation: 'unverified'
  });
  assert.deepEqual(report.reviewers, [
    { id: 'codex', cli_status: 'available', cli_probe: 'help_passed', review_execution: 'unverified' },
    { id: 'claude', cli_status: 'unverified', cli_probe: 'help_permission_denied', review_execution: 'unverified' },
    { id: 'cursor', cli_status: 'manual_confirmation', cli_probe: 'not_applicable', review_execution: 'unverified' }
  ]);
  assert.equal(report.psec.status, 'unsupported');
  assert.equal(report.psec.disk_quota, 'not_enforced');
});

test('sondagem da CLI usa somente ajuda local e sanitiza a causa de falha', async () => {
  const { inspectHostDependencies } = await import('../scripts/lib/host-dependencies.mjs');
  const repo = fileURLToPath(new URL('../../../', import.meta.url));
  const codexHelp = '--sandbox --ask-for-approval --output-schema --output-last-message --ephemeral --skip-git-repo-check';
  for (const [probeResult, expected] of [
    [{ available: true, stdout: codexHelp }, 'help_passed'],
    [{ available: true, stdout: '' }, 'flags_missing'],
    [{ available: false, error: 'ENOENT' }, 'command_missing'],
    [{ available: false, error: 'EPERM' }, 'help_permission_denied'],
    [{ available: false, error: 'EACCES' }, 'help_permission_denied'],
    [{ available: false, error: 'ETIMEDOUT' }, 'help_timeout'],
    [{ available: false, error: 'EXIT_2' }, 'help_process_failed'],
    [{ available: false, error: 'privado@example.com' }, 'help_not_verified']
  ]) {
    const calls = [];
    const report = inspectHostDependencies({ repo, provider: 'codex',
      runner: () => ({ available: true, stdout: '1.0.0' }),
      providerRunner: (...args) => { calls.push(args); return probeResult; }
    });
    assert.deepEqual(calls, [['codex', ['exec', '--help']]]);
    assert.equal(report.providers[0].cli_probe, expected);
    assert.doesNotMatch(JSON.stringify(report.providers), /privado@example\.com/);
  }
});

test('dependencies distingue a prontidão das ferramentas da rota de pesquisa, sem expor valores de proxy', async t => {
  const { spawnSync } = await import('node:child_process');
  const repo = fileURLToPath(new URL('../../../', import.meta.url));
  const cli = fileURLToPath(new URL('../scripts/toolkit.mjs', import.meta.url));
  const directEnv = { ...process.env };
  for (const key of Object.keys(directEnv)) if (/^(https_proxy|all_proxy)$/i.test(key)) delete directEnv[key];
  // Value is opaque to the diagnosis, without needing to inspect or resolve the proxy host.
  const marker = 'fixture-route-private-value';
  for (const key of ['HTTPS_PROXY','https_proxy','ALL_PROXY','all_proxy',null]) {
    const env = {...directEnv, NO_PROXY:'public.example.org', ...(key ? {[key]: 'http://' + marker + '.invalid:8080'} : {})};
    const run = spawnSync(process.execPath, [cli, 'dependencies','--repo',repo,'--provider','cursor'], {env,encoding:'utf8'});
    if (['EPERM','EACCES'].includes(run.error?.code)) return t.skip('Host bloqueia subprocesso da CLI');
    assert.ok(run.stdout,run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.research_route.status, key ? 'blocked' : 'not_checked');
    assert.equal(report.research_route.reason_code, key ? 'research_proxy_unverified' : 'research_network_not_checked');
    assert.equal(report.research_route.network,'not_checked');
    assert.notEqual(report.status,'blocked');
    assert.doesNotMatch(JSON.stringify(report),new RegExp(marker));
    assert.doesNotMatch(report.limitations.join(' '),/WPF|após plano/i);
    assert.match(report.limitations.join(' '),/antes da materialização/i);
    if (key) assert.match(report.research_route.next_action,/executor autorizado.*DNS.*HTTPS direto/i);
  }
});

test('pesquisa: configuração de capacidades incoerente é barrada antes da rede e sem saída parcial', async t => {
  const {fullContext,preparationFor}=await import('./domain-fixture.mjs');
  const repo=mkdtempSync(join(tmpdir(),'research-preflight-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
  const context=join(repo,'context.json'),input=join(repo,'research.json'),output=join(repo,'collected.json');
  const p=preparationFor();
  p.capability_recommendations.categories[0].outcome='defer';
  writeFileSync(context,JSON.stringify(fullContext));writeFileSync(input,JSON.stringify(p));
  // Offline diagnosis must find the inconsistency without using transport.
  let calls=0;
  await assert.rejects(main(['research-diagnose','--context-file',context,'--preparation-file',input,'--offline'],{researchRequest:()=>{calls++;throw new Error('unexpected transport');}}),/Categoria plugins.*ausência/);
  await assert.rejects(main(['research-collect','--context-file',context,'--preparation-file',input,'--output',output],{researchRequest:()=>{calls++;throw new Error('unexpected transport');}}),/Categoria plugins.*ausência/);
  await assert.rejects(main(['specialist-check','--context-file',context,'--preparation-file',input],{researchRequest:()=>{calls++;throw new Error('unexpected transport');}}),/Categoria plugins.*ausência/);
  const {existsSync}=await import('node:fs');
  assert.equal(existsSync(output),false);
  assert.equal(calls,0);
});

test('pesquisa: diagnóstico distingue indisponibilidade e mudança de conteúdo sem fabricar comprovantes', async t => {
  const {fullContext,preparationFor}=await import('./domain-fixture.mjs');
  const {readFileSync}=await import('node:fs');
  const repo=mkdtempSync(join(tmpdir(),'research-diagnose-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
  const context=join(repo,'context.json'),input=join(repo,'research.json');
  const p=preparationFor();
  p.sources[0].url='https://learn.microsoft.com/fixture-private-detail';
  p.sources[0].receipt.final_url=p.sources[0].url;
  const bytes=JSON.stringify(p);writeFileSync(input,bytes);writeFileSync(context,JSON.stringify(fullContext));
  let calls=0;
  const report=await main(['research-diagnose','--context-file',context,'--preparation-file',input],{researchRequest:async url=>{
    calls++;if(url.includes('learn.microsoft.com'))throw new Error('private error body');
    return {status:200,body:Buffer.from('different source bytes')};
  }});
  assert.equal(calls,2);assert.equal(report.status,'blocked');assert.equal(report.approval,false);
  assert.deepEqual(report.sources.map(s=>[s.id,s.status]),[['technology','blocked'],['accessibility','changed']]);
  assert.ok(!JSON.stringify(report).includes('private error body'));
  assert.ok(!JSON.stringify(report).includes('fixture-private-detail'));
  assert.equal(readFileSync(input,'utf8'),bytes);
});

test('pesquisa: prévia offline sem recibos não autoriza adoção nem impede coleta legítima',async t=>{
  const {fullContext,preparationFor,researchRequest}=await import('./domain-fixture.mjs');
  const {readFileSync,existsSync}=await import('node:fs');
  const repo=mkdtempSync(join(tmpdir(),'research-offline-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
  const context=join(repo,'context.json'),input=join(repo,'research.json'),output=join(repo,'receipts.json');
  const p=preparationFor();
  for(const source of p.sources)delete source.receipt;
  const category=p.capability_recommendations.categories.find(c=>c.category==='tools');
  category.outcome='recommend';category.item_ids=['tool-access'];
  p.capability_recommendations.items.push({id:'tool-access',category:'tools',name:'Ferramenta de teste',decision:'recommend',scope:'developer_environment',rationale:'Validar interface com teste de acessibilidade',context_refs:['scope'],alternatives:['Revisão manual'],risks:[],source_ids:['accessibility']});
  writeFileSync(context,JSON.stringify(fullContext));writeFileSync(input,JSON.stringify(p));
  let calls=0;
  const report=await main(['research-diagnose','--context-file',context,'--preparation-file',input,'--offline'],{researchRequest:()=>{calls++;return researchRequest();}});
  assert.equal(report.status,'inputs_valid');assert.equal(report.approval,false);assert.equal(report.network,'not_checked');
  assert.deepEqual(report.sources.map(s=>s.status),['not_checked','not_checked']);assert.equal(calls,0);assert.equal(existsSync(output),false);
  const collected=await main(['research-collect','--context-file',context,'--preparation-file',input,'--output',output],{researchRequest:()=>{calls++;return researchRequest();}});
  assert.equal(collected.status,'collected');assert.equal(calls,2);
  const receipts=JSON.parse(readFileSync(output,'utf8'));assert.ok(receipts.sources.every(source=>source.receipt));
  assert.equal((await main(['specialist-check','--context-file',context,'--preparation-file',output],{researchRequest})).status,'ready');
});
