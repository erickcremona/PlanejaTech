import { adoptProject as preparedAdopt } from './generation-fixture.mjs';
import { fullContext } from './domain-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import {symlinkTest} from './host-capability-fixture.mjs';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const prefix = 'tools/PlanejaTech.IA.Toolkit/';
const model = JSON.parse(readFileSync(join(root, 'project.json'), 'utf8')).is_model;
const options = { skip: !model };
const canonicalName = ['Integra', 'Tech'].join('');
async function fixture({ git = false, canonical = false } = {}) {
  const module = await import('../scripts/lib/project-adoption.mjs');
  const repo = mkdtempSync(join(tmpdir(), 'model-adoption-'));
  const baseline = JSON.parse(readFileSync(join(root, prefix, 'fabrica/template-baseline.json'), 'utf8'));
  for (const path of [...Object.keys(baseline.files), prefix + 'fabrica/template-baseline.json']) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), readFileSync(join(root, path)));
  }
  writeFileSync(join(repo, 'personal.txt'), 'Meu arquivo pessoal');
  let gitExecFileSync;
  if (git) {
    mkdirSync(join(repo, '.git'));
    writeFileSync(join(repo, '.git/config'), `[remote "origin"]\n\turl = ${canonical ? baseline.canonical_repository : 'https://github.com/example/MeuProjeto.git'}\n`);
    gitExecFileSync = (_command, args) => args.includes('--get-regexp') ? `remote.origin.url ${canonical ? baseline.canonical_repository : 'https://github.com/example/MeuProjeto.git'}\n` : '';
  }
  return { repo, baseline, gitExecFileSync, ...module, rawAdoptProject: module.adoptProject, adoptProject: args => preparedAdopt({ gitExecFileSync, ...args }) };
}

test('adoption preflight needs no context or research and reports conflicts together', options, async () => {
  const f = await fixture();
  try {
    const preflight = async () => await f.rawAdoptProject({ repo: f.repo, inspectOnly: true });
    assert.ok((await preflight()).blockers.some(item => item.id === 'model_verification'));
    assert.equal(existsSync(join(f.repo, '.scratch')), false);
    writeFileSync(join(f.repo, 'README.md'), 'personalização 1');
    writeFileSync(join(f.repo, 'SOLUTION_CONTEXT.md'), 'personalização 2');
    await assert.rejects(preflight(), error => error.message.startsWith('conflito:')
      && error.message.includes('README.md') && error.message.includes('SOLUTION_CONTEXT.md'));
  } finally { rmSync(f.repo, { recursive: true, force: true }); }
});
test('adoção: progresso por etapa distingue simulação de aplicação', options, async t => {
  for (const dryRun of [true, false]) {
    const f = await fixture();
    t.after(() => rmSync(f.repo, { recursive: true, force: true }));
    const events = [];
    const result = await f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'ProdutoProgresso',
      context: 'Campo secreto da fixture que não aparece no progresso.', dryRun, onProgress: event => events.push(event) });
    assert.equal(result.status, dryRun ? 'planned' : 'adopted');
    assert.deepEqual(events.map(e => [e.stage, e.status]), [
      ['preflight', 'started'], ['verification', 'started'], ['preview', 'started'],
      ...(dryRun ? [] : [['apply', 'started']]), ['finish', 'completed']
    ]);
    assert.doesNotMatch(JSON.stringify(events), /Campo secreto|ProdutoProgresso/);
    if (dryRun) assert.equal(existsSync(join(f.repo, '.scratch')), false);
  }
});
test('pré-checagem: --progress preserva o JSON e fica silencioso sem terminal', options, async t => {
  const f = await fixture();
  t.after(() => rmSync(f.repo, { recursive: true, force: true }));
  const cli = join(root, prefix, 'scripts/toolkit.mjs');
  const args = [cli, 'adoption-preflight', '--repo', f.repo, '--provider', 'codex'];
  const run = flags => spawnSync(process.execPath, [...args, ...flags], { encoding: 'utf8' });
  const quiet = run([]);
  if (['EPERM', 'EACCES'].includes(quiet.error?.code)) return t.skip('Host bloqueia captura de stdout/stderr do processo filho');
  assert.equal(quiet.status, 2, quiet.stderr);
  assert.equal(JSON.parse(quiet.stdout).status, 'blocked');
  assert.doesNotMatch(quiet.stderr, /\[adoção\]/);
  const verbose = run(['--progress']);
  assert.equal(verbose.status, 2, verbose.stderr);
  assert.deepEqual(JSON.parse(verbose.stdout), JSON.parse(quiet.stdout));
  assert.match(verbose.stderr, /\[adoção\] .*Pré-checagem/);
  assert.match(verbose.stderr, /\[adoção\] .*bloqueada/);
});
test('adoção mínima: prepara e retoma sem pesquisa, sem identidade adotada e sem aprovar arquitetura', options, async t => {
  const f = await fixture();
  t.after(() => rmSync(f.repo, { recursive: true, force: true }));
  const { main } = await import('../scripts/toolkit.mjs');
  const args = ['adoption-start', '--repo', f.repo, '--name', 'ProdutoPiloto', '--problem', 'Organizar atendimento.', '--provider', 'codex'];
  const neverInspect = () => { throw new Error('A preparação mínima não deve consultar dependências do produto.'); };
  const cli = flags => main([...args, ...flags], { hostDependencies: neverInspect, researchRequest: neverInspect });
  const preview = await cli(['--dry-run']);
  assert.equal(preview.status, 'planned');
  await assert.rejects(main([...args.slice(0, -3), 'api_key=fixture-only', ...args.slice(-2)]), /possível segredo/);
  assert.equal(existsSync(join(f.repo, '.scratch')), false);
  const result = await cli([]);
  assert.equal(result.status, 'prepared_for_discovery');
  assert.equal(result.architecture.status, 'not_assessed');
  assert.equal(result.architecture.starting_profile, 'simple-application');
  assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
  assert.equal(existsSync(join(f.repo, 'references/architecture-decision.json')), false);
  const path = join(f.repo, result.intent_path);
  const saved = readFileSync(path, 'utf8');
  assert.ok(Buffer.byteLength(saved) < 1024);
  assert.deepEqual(await cli([]), result);
  assert.equal(readFileSync(path, 'utf8'), saved);
  const resumed = f.onboarding({ repo: f.repo });
  assert.equal(resumed.status, 'prepared_for_discovery');
  assert.equal(resumed.name, 'ProdutoPiloto');
  assert.equal(resumed.problem, 'Organizar atendimento.');
  const {generationOptions} = await import('./generation-fixture.mjs');
  await assert.rejects(f.rawAdoptProject(generationOptions({
    repo: f.repo, name: 'ProdutoPiloto', context: 'Organizar atendimento.', presentation: 'worker'
  })), /npm run verify/);
});
test('retomada CLI usa provedor salvo sem exigir nova escolha e mantém intenção intacta', options, async t => {
  const f = await fixture();
  t.after(() => rmSync(f.repo, { recursive: true, force: true }));
  const {main} = await import('../scripts/toolkit.mjs');
  const args = ['adoption-start','--repo',f.repo,'--name','ProdutoRetomada','--problem','Organizar atendimento.'];
  const intent = await main([...args,'--provider','codex']);
  const file = join(f.repo,intent.intent_path);
  const before = readFileSync(file);
  const status = await main(['product-status','--repo',f.repo]);
  assert.equal(status.provider,'codex');
  const preflight = await main(['adoption-preflight','--repo',f.repo]);
  assert.equal(preflight.provider,'codex');
  assert.deepEqual(preflight.reviewers.map(item => item.id),['codex']);
  assert.deepEqual(await main(args),intent);
  const diagnostic = await main(['adoption-preflight','--repo',f.repo,'--provider','claude']);
  assert.equal(diagnostic.provider,'claude');
  assert.equal((await main(['product-status','--repo',f.repo])).provider,'codex');
  assert.deepEqual(readFileSync(file),before);
  assert.equal(JSON.parse(readFileSync(join(f.repo,'project.json'))).is_model,true);
  await assert.rejects(main([...args,'--provider','claude']),/intenção|conflito/i);
  assert.deepEqual(readFileSync(file),before);
  // The approved adoption fixture must materialize the selected provider even
  // without passing it a second time. This is not a real business approval.
  const adopted = await f.adoptProject({repo:f.repo,name:'ProdutoRetomada',context:'Organizar atendimento.',presentation:'worker'});
  assert.equal(adopted.status,'adopted');
  assert.equal(JSON.parse(readFileSync(join(f.repo,'project.json'))).provider,'codex');
});
test('adoção mínima: protege origem, arquivos modificados e intenção existente', options, async t => {
  const {main} = await import('../scripts/toolkit.mjs');
  for (const kind of ['canonical','modified','collision','invalid-name']) {
    const f = await fixture({git:kind==='canonical',canonical:kind==='canonical'});
    t.after(() => rmSync(f.repo, { recursive: true, force: true }));
    const launch = (problem = 'Organizar atendimento.') => main([
      'adoption-start','--repo',f.repo,'--name',kind==='invalid-name'?'CON':'ProjetoProtegido','--provider','codex','--problem',problem
    ], { adoptionGitExec: f.gitExecFileSync });
    if (kind==='modified') writeFileSync(join(f.repo,'README.md'),'arquivo preservado');
    if (kind==='collision') {
      const result = await launch();
      const file = join(f.repo,result.intent_path);
      const previous = readFileSync(file,'utf8');
      await assert.rejects(launch('Outro projeto.'), /intenção|conflito/i);
      assert.equal(readFileSync(file,'utf8'),previous);
    } else {
      await assert.rejects(launch(), kind==='canonical'?/canônico/:kind==='modified'?/conflito/:/nome inválido/);
      assert.equal(existsSync(join(f.repo,'.scratch')),false);
    }
    assert.equal(JSON.parse(readFileSync(join(f.repo,'project.json'))).is_model,true);
  }
});
test('pré-checagem orienta reaproveitar evidência exata e pedir nova conferência se ela divergir', options, async t => {
  const f = await fixture();
  t.after(() => rmSync(f.repo, { recursive: true, force: true }));
  const {toolkitSourceFingerprint} = await import('../scripts/lib/toolkit-audit.mjs');
  const {generationOptions} = await import('./generation-fixture.mjs');
  const {hostDependencies} = generationOptions({repo: f.repo});
  const file = join(f.repo, '.scratch/toolkit-verification.json');
  mkdirSync(dirname(file), { recursive: true });
  const evidence = {status: 'passed', source_sha256: toolkitSourceFingerprint(f.repo), completed_at: 'fixture-only', checks: [{check: 'fixture', status: 'passed'}]};
  const inspect = () => f.rawAdoptProject({repo: f.repo, inspectOnly: true, hostDependencies});
  writeFileSync(file, JSON.stringify(evidence));
  const current = await inspect();
  assert.equal(current.status, 'ready_for_preparation');
  assert.equal(current.model_verification.status, 'current');
  assert.match(current.next_step, /não repita/i);
  writeFileSync(file, JSON.stringify({...evidence, source_sha256: '0'.repeat(64)}));
  const stale = await inspect();
  assert.equal(stale.status, 'blocked');
  assert.equal(stale.model_verification.status, 'verification_required');
  assert.ok(stale.blockers.some(item => item.id === 'model_verification'));
  assert.doesNotMatch(stale.next_step, /não repita/i);
});

test('pré-checagem orienta resolver a varredura bloqueada sem repetir a suíte',options,async t=>{
  const f=await fixture();
  t.after(()=>rmSync(f.repo,{recursive:true,force:true}));
  const {toolkitSourceFingerprint}=await import('../scripts/lib/toolkit-audit.mjs');
  const {generationOptions}=await import('./generation-fixture.mjs');
  const {hostDependencies}=generationOptions({repo:f.repo});
  const file=join(f.repo,'.scratch/toolkit-verification.json');
  mkdirSync(dirname(file),{recursive:true});
  const evidence={status:'blocked',source_sha256:toolkitSourceFingerprint(f.repo),checks:[{check:'secret_patterns',status:'blocked',findings_count:1,detail:'private fixture'}]};
  writeFileSync(file,JSON.stringify(evidence));
  const inspect=()=>f.rawAdoptProject({repo:f.repo,inspectOnly:true,hostDependencies});
  const previous=await inspect();
  assert.equal(previous.model_verification.reason_code,'secret_scan_blocked');
  assert.match(previous.blockers.find(item=>item.id==='model_verification').reason,/secret-scan/);
  assert.doesNotMatch(JSON.stringify(previous),/private fixture/);
  writeFileSync(file,JSON.stringify({...evidence,source_sha256:'0'.repeat(64)}));
  assert.equal((await inspect()).model_verification.reason_code,undefined);
});

test('modelo publicado com três adaptadores materializa Cursor, both e all sem colisão',options,async t=>{
  const cursorPath='.cursor/skills/ponytail/SKILL.md';
  for(const provider of ['cursor','both','all'])await t.test(provider,async st=>{
    const f=await fixture();
    st.after(()=>rmSync(f.repo,{recursive:true,force:true}));
    // O ZIP publicado contém os adaptadores nativos de todos os provedores,
    // inclusive os que não estavam na baseline quando o modelo usava both.
    mkdirSync(dirname(join(f.repo,cursorPath)),{recursive:true});
    writeFileSync(join(f.repo,cursorPath),readFileSync(join(root,cursorPath)));
    const args={repo:f.repo,presentation:'worker',name:'AgendaFacil',context:{problem:'Evitar duplicidade no calendário fictício.'},provider};
    assert.equal((await f.adoptProject({...args,dryRun:true})).status,'planned');
    assert.equal((await f.adoptProject(args)).status,'adopted');
    const identity=JSON.parse(readFileSync(join(f.repo,'project.json'),'utf8'));
    assert.equal(identity.provider,provider);
    assert.equal(identity.is_model,false);
    assert.equal(existsSync(join(f.repo,cursorPath)),provider!=='both');
  });
});
test('pré-checagem bloqueia alterações no adaptador canônico Cursor antes de preparar',options,async t=>{
  const f=await fixture();
  t.after(()=>rmSync(f.repo,{recursive:true,force:true}));
  const file='.cursor/skills/ponytail/SKILL.md';
  mkdirSync(dirname(join(f.repo,file)),{recursive:true});
  const local='personalização fictícia que deve ser preservada';
  writeFileSync(join(f.repo,file),local);
  await assert.rejects(f.rawAdoptProject({repo:f.repo,provider:'cursor',inspectOnly:true}),/arquivo do modelo alterado: \.cursor\/skills\/ponytail\/SKILL\.md/i);
  assert.equal(readFileSync(join(f.repo,file),'utf8'),local);
});

test('adoção: simula sem escrita e converte nome/contexto na mesma pasta', options, async () => {
  const f = await fixture({ git: true });
  const gitConfig = readFileSync(join(f.repo, '.git/config'));
  const args = { repo: f.repo, presentation: 'worker', name: 'EditoraTech', context: { problem: 'Contexto sintético da fixture.' } };
assert.equal((await f.adoptProject({ ...args, dryRun: true })).status, 'planned');
  assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
  assert.equal(existsSync(join(f.repo, '.scratch')), false);
  const result = await f.adoptProject(args);
  assert.equal(result.status, 'adopted');
  assert.equal(existsSync(join(f.repo, 'EditoraTech.sln')), false);
  assert.equal(existsSync(join(f.repo, 'PlanejaTech.sln')), false);
  const identity = JSON.parse(readFileSync(join(f.repo, 'project.json')));
  assert.equal(identity.is_model, false);
  assert.equal(Object.hasOwn(identity, 'presentation'), false);
  assert.ok(readFileSync(join(f.repo,'README.md'),'utf8').includes(args.context.problem));
  assert.match(readFileSync(join(f.repo,'README.md'),'utf8'), /Ferramenta-base criada por/);
  const [productReadme, provenance] = readFileSync(join(f.repo, 'README.md'), 'utf8').split('\n## Autoria da ferramenta\n');
  assert.doesNotMatch(productReadme, new RegExp(canonicalName));
  assert.ok(provenance?.includes(`https://github.com/erickcremona/${canonicalName}`));
  assert.ok(readFileSync(join(f.repo,'SOLUTION_CONTEXT.md'),'utf8').includes(args.context.problem));
  assert.ok(readFileSync(join(f.repo,'references/README.md'),'utf8').includes(args.context.problem));
  assert.ok(!readFileSync(join(f.repo,'AGENTS.md'),'utf8').includes('Se is_model=true'));
  assert.equal(identity.adoption.status, 'adopted');
  const context = JSON.parse(readFileSync(join(f.repo, 'references/business-context.json')));
  assert.equal(context.problem, args.context.problem);
  assert.deepEqual(context.stakeholders, fullContext.stakeholders);
  assert.equal(readFileSync(join(f.repo, 'personal.txt'), 'utf8'), 'Meu arquivo pessoal');
  assert.deepEqual(readFileSync(join(f.repo, '.git/config')), gitConfig);
  const { main } = await import(pathToFileURL(join(f.repo, 'tools/EditoraTech.IA.Toolkit/scripts/toolkit.mjs')));
  assert.equal((await main(['validate'])).status, 'valid');
  assert.equal(existsSync(join(f.repo, 'tools/EditoraTech.IA.Toolkit/scripts/lib/task-loop.mjs')), true);
  assert.equal(existsSync(join(f.repo, 'tools/EditoraTech.IA.Toolkit/scripts/lib/verify-report.mjs')), true);
  const copiedToolkit = await import(pathToFileURL(join(f.repo, 'tools/EditoraTech.IA.Toolkit/scripts/lib/installer.mjs')));
  const generatedAdapters = copiedToolkit.expectedFiles('all');
  assert.ok(generatedAdapters.has('.cursor/rules/editoratech.mdc'));
  assert.ok(generatedAdapters.has('tools/EditoraTech.IA.Toolkit/scripts/lib/installer.mjs'));
  assert.equal([...generatedAdapters.keys()].some(path => path.startsWith(`tools/${canonicalName}.IA.Toolkit/`)), false);
  assert.doesNotMatch(generatedAdapters.get('AGENTS.md'), new RegExp(`tools/${canonicalName}\\.IA\\.Toolkit|github\\.com/erickcremona/${canonicalName}`));
  const { auditToolkit } = await import(pathToFileURL(join(f.repo, 'tools/EditoraTech.IA.Toolkit/scripts/lib/toolkit-audit.mjs')));
  assert.equal(auditToolkit(f.repo).structural_status, 'passed');
  copiedToolkit.install(f.repo, 'all');
  assert.deepEqual(copiedToolkit.validateInstalled(f.repo, 'all'), []);
  assert.equal(existsSync(join(f.repo, '.editoratech-toolkit.json')), true);
  const adoptedProjectPath = join(f.repo, 'project.json');
  const adoptedProject = readFileSync(adoptedProjectPath, 'utf8');
  writeFileSync(adoptedProjectPath, JSON.stringify({ ...identity, name: '../PlanejaTech' }));
  assert.throws(() => copiedToolkit.expectedFiles('all'), /nome de fábrica inválido/);
  writeFileSync(adoptedProjectPath, adoptedProject);
  assert.equal((await main(['precheck', '--phase', 'business'])).status, 'blocked');
  await assert.rejects(f.adoptProject(args), /real|adotado/i);
});
test('adoção: resume a saída e preserva os relatórios sem duplicá-los', options, async () => {
  const f = await fixture();
  try {
    const result = await f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'ProdutoRelatorio', context: 'Organizar atendimento.' });
    assert.equal(result.readiness_report.status, 'ready');
    assert.equal(result.readiness_report.generation_status, 'generated');
    assert.equal(Object.hasOwn(result.readiness_report, 'content'), false);
    assert.equal(Object.hasOwn(result.capability_recommendations, 'content'), false);
    const summary = readFileSync(join(f.repo, result.readiness_report.path), 'utf8');
    assert.match(summary, /Relatório de prontidão do toolkit/);
    assert.match(summary, /fixture-only/);
    assert.doesNotMatch(summary, /Propósito declarado|Comandos CLI:/);
    assert.ok(readFileSync(join(f.repo, result.capability_recommendations.path), 'utf8').length > 0);
    assert.ok(readFileSync(join(f.repo, 'README.md'), 'utf8').includes('toolkit-readiness.md'));
  } finally { rmSync(f.repo, { recursive: true, force: true }); }
});
test('adoção: detalhes explícitos mantêm o inventário sem alterar a prontidão', options, async () => {
  const f = await fixture();
  try {
    const result = await f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'ProdutoDetalhado', context: 'Organizar atendimento.', details: true });
    assert.equal(result.readiness_report.status, 'ready');
    assert.match(result.readiness_report.content, /Propósito declarado/);
    assert.match(result.readiness_report.content, /Comandos CLI:/);
    assert.equal(result.readiness_report.content, readFileSync(join(f.repo, result.readiness_report.path), 'utf8'));
  } finally { rmSync(f.repo, { recursive: true, force: true }); }
});
test('adoção: fingerprint do snapshot validado equivale à leitura direta, inclusive em CRLF', options, async () => {
  const f = await fixture();
  try {
    const { fingerprintToolkitFiles, toolkitSourceFingerprint } = await import('../scripts/lib/toolkit-audit.mjs');
    const baselineText = readFileSync(join(f.repo, prefix, 'fabrica/template-baseline.json'), 'utf8');
    const files = new Map(Object.keys(f.baseline.files).map(path => [path, readFileSync(join(f.repo, path))]));
    const original = toolkitSourceFingerprint(f.repo);
    assert.equal(fingerprintToolkitFiles(baselineText, path => files.get(path)), original);
    files.set('README.md', Buffer.from(files.get('README.md').toString('utf8').replace(/\r?\n/g, '\r\n')));
    assert.equal(fingerprintToolkitFiles(baselineText, path => files.get(path)), original);
    files.delete('README.md');
    assert.throws(() => fingerprintToolkitFiles(baselineText, path => files.get(path)));
  } finally { rmSync(f.repo, { recursive: true, force: true }); }
});
test('adoção: exige verificação aprovada vinculada ao conteúdo atual', options, async () => {
  const f = await fixture();
  const { generationOptions } = await import('./generation-fixture.mjs');
  const args = generationOptions({ repo: f.repo, presentation: 'worker', name: 'ProdutoSemVerificacao', context: 'Organizar atendimento.' });
  await assert.rejects(f.rawAdoptProject(args), /npm run verify/);
  assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
  assert.equal(existsSync(join(f.repo, '.scratch/adoptions')), false);
});
test('adoção: bloqueia origem canônica, alterações locais e colisões antes de escrever', options, async () => {
  for (const kind of ['canonical', 'modified', 'collision', 'missing-problem']) {
    const f = await fixture({ git: kind === 'canonical', canonical: kind === 'canonical' });
    if (kind === 'modified') writeFileSync(join(f.repo, 'README.md'), 'alteração pessoal');
    if (kind === 'collision') writeFileSync(join(f.repo, 'references/technology-decision.json'), 'registro pessoal');
    await assert.rejects(f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'MensagensCliente', context: { problem: kind === 'missing-problem' ? '' : 'Organizar mensagens dos atendentes.' } }), undefined, `case: ${kind}`);
    assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
    assert.equal(existsSync(join(f.repo, '.scratch')), false);
  }
});
test('adoção: restaura snapshot preservando arquivos pessoais e recusa trabalho posterior', options, async () => {
  const f = await fixture();
  const result = await f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'NovoProduto', context: 'O atendimento precisa de acompanhamento.' });
  const { restoreAdoption } = await import('../scripts/lib/adoption-recovery.mjs');
  writeFileSync(join(f.repo, 'project.json'), 'trabalho posterior');
  assert.throws(() => restoreAdoption(result.journal), /alterad|conflit/i);
  const staged = join(dirname(result.journal), 'after/project.json');
  writeFileSync(join(f.repo, 'project.json'), readFileSync(staged));
  assert.equal(restoreAdoption(result.journal).status, 'restored');
  assert.ok(existsSync(join(f.repo, 'README.md')));
  assert.equal(existsSync(join(f.repo, 'PlanejaTech.sln')), false);
  assert.equal(existsSync(join(f.repo, 'NovoProduto.sln')), false);
  assert.equal(readFileSync(join(f.repo, 'personal.txt'), 'utf8'), 'Meu arquivo pessoal');
});
test('adoção: perguntas apenas para dados ausentes e projeto real não reinicia', options, async () => {
  const f = await fixture();
  assert.ok(f.onboarding({ repo: f.repo }).questions.length >= 7);
  assert.ok(f.onboarding({ repo: f.repo, name: 'MeuNegocio' }).questions.length >= 6);
  assert.deepEqual(f.onboarding({ repo: f.repo, presentation: 'worker', context: fullContext }).questions, ['Qual será o nome do projeto?']);
  assert.deepEqual(f.onboarding({ repo: f.repo, presentation: 'worker', name: 'MeuNegocio', context: fullContext }).questions, []);
  await f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'MeuNegocio', context: 'Organizar atendimento.' });
  assert.equal(f.onboarding({ repo: f.repo }).status, 'project_real');
});
test('adoção: falha de substituição restaura os arquivos já alterados', options, async () => {
  const f = await fixture();
  const fs = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const original = fs.default.renameSync;
  let mutations = 0;
  fs.default.renameSync = (path, target, ...args) => {
    if (String(target).startsWith(f.repo) && !String(target).includes('.scratch')) {
      mutations++;
      if (mutations === 3) throw new Error('falha de substituição simulada');
    }
    return original(path, target, ...args);
  };
  syncBuiltinESMExports();
  const events = [];
  try { await assert.rejects(f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'FalhaRecuperavel', context: 'Organizar atendimento.', onProgress: event => events.push(event) }), /falha de substituição/); }
  finally { fs.default.renameSync = original; syncBuiltinESMExports(); }
  assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
  for (const [path, digest] of Object.entries(f.baseline.files)) assert.equal(f.baselineHash(readFileSync(join(f.repo, path))), digest, path);
  assert.equal(readFileSync(join(f.repo, 'personal.txt'), 'utf8'), 'Meu arquivo pessoal');
  assert.deepEqual(events.slice(-3).map(e => [e.stage, e.status]), [['recovery', 'started'], ['recovery', 'completed'], ['finish', 'blocked']]);
});
test('adoção: escrita parcial em preparação não trunca o arquivo de destino', options, async () => {
  const { atomicFileWrite } = await import('../scripts/lib/adoption-recovery.mjs');
  const fs = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const repo = mkdtempSync(join(tmpdir(), 'adoption-partial-'));
  const file = join(repo, 'controlled.txt');
  writeFileSync(file, 'conteúdo original íntegro');
  const original = fs.default.writeFileSync;
  let injected = false;
  fs.default.writeFileSync = (path, data, ...args) => {
    if (!injected) { injected = true; original(path, 'parcial'); throw new Error('falha após escrita parcial'); }
    return original(path, data, ...args);
  };
  syncBuiltinESMExports();
  try { assert.throws(() => atomicFileWrite(file, 'conteúdo final preparado'), /escrita parcial/); }
  finally { fs.default.writeFileSync = original; syncBuiltinESMExports(); }
  assert.equal(readFileSync(file, 'utf8'), 'conteúdo original íntegro');
});
test('atomic exclusive write refuses collisions and preserves existing bytes',async t=>{
 const {atomicFileWrite}=await import('../scripts/lib/adoption-recovery.mjs');const dir=mkdtempSync(join(tmpdir(),'atomic-collision-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'artifact.json');writeFileSync(file,'existing bytes');
 assert.throws(()=>atomicFileWrite(file,'replacement',{exclusive:true}),error=>error.code==='EEXIST');
 assert.equal(readFileSync(file,'utf8'),'existing bytes');assert.deepEqual(readdirSync(dir),['artifact.json']);
});
test('atomic exclusive write cleans its temporary after a permission failure and preserves destination',async t=>{
 const {atomicFileWrite}=await import('../scripts/lib/adoption-recovery.mjs');const fs=await import('node:fs');const {syncBuiltinESMExports}=await import('node:module');const dir=mkdtempSync(join(tmpdir(),'atomic-eperm-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'artifact.json');writeFileSync(file,'existing bytes');const original=fs.default.linkSync;fs.default.linkSync=()=>{throw Object.assign(new Error('private host detail'),{code:'EPERM'});};syncBuiltinESMExports();
 try{assert.throws(()=>atomicFileWrite(file,'replacement',{exclusive:true}),error=>error.code==='EPERM');}
 finally{fs.default.linkSync=original;syncBuiltinESMExports();}
 assert.equal(readFileSync(file,'utf8'),'existing bytes');assert.deepEqual(readdirSync(dir),['artifact.json']);
});
symlinkTest(test,'adoção: recovery independente e links não contornam a proteção', options, async t => {
  const f = await fixture();
  const { symlinkSync, unlinkSync } = await import('node:fs');
  const original = readFileSync(join(f.repo, 'README.md'));
  const outside = mkdtempSync(join(tmpdir(), 'adoption-link-'));
  writeFileSync(join(outside, 'props'), original);
  unlinkSync(join(f.repo, 'README.md'));
  // Directory junction works without elevated symbolic-file privileges on Windows.
  symlinkSync(outside, join(f.repo, 'linked'), 'junction');
  await assert.rejects(f.adoptProject({ repo: join(f.repo, 'linked'), name: 'NovoNome', context: 'Organizar atendimento.' }), /link/i);
  writeFileSync(join(f.repo, 'README.md'), original);
  const result = await f.adoptProject({ repo: f.repo, presentation: 'worker', name: 'NovoNome', context: 'Organizar atendimento.' });
  try {
    const preview = JSON.parse(execFileSync(process.execPath, [result.recovery, '--dry-run'], { encoding: 'utf8' }));
    assert.equal(preview.status, 'planned');
    const restored = JSON.parse(execFileSync(process.execPath, [result.recovery], { encoding: 'utf8' }));
    assert.equal(restored.status, 'restored');
  } catch (error) {
    if (error.code !== 'EPERM') throw error;
    t.diagnostic('Processo Node filho bloqueado por EPERM; executando o mesmo recovery no processo de teste.');
    const { restoreAdoption } = await import('../scripts/lib/adoption-recovery.mjs');
    assert.equal(restoreAdoption(result.journal, { dryRun: true }).status, 'planned');
    assert.equal(restoreAdoption(result.journal).status, 'restored');
  }
});

test('adoção: exige decisão tecnológica aprovada', options, async () => {
  const f = await fixture();
  await assert.rejects(f.adoptProject({ repo: f.repo, name: 'Catalogo', context: 'Publicar catálogo.' }), /decisão tecnológica/i);
  assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
  assert.equal(existsSync(join(f.repo, '.scratch')), false);
  assert.equal(f.onboarding({ repo: f.repo, name: 'Catalogo', context: fullContext }).status, 'needs_domain_research');
});
test('adoção: preserva arquivo controlado modificado e bloqueia a conversão', options, async () => {
  const f = await fixture();
  const controlled = join(f.repo, 'README.md');
  writeFileSync(controlled, 'personalização local');
  await assert.rejects(f.adoptProject({ repo: f.repo, name: 'Catalogo', context: fullContext, presentation: 'worker' }), /alterado/);
  assert.equal(existsSync(join(f.repo, '.scratch')), false);
  assert.equal(JSON.parse(readFileSync(join(f.repo, 'project.json'))).is_model, true);
  assert.equal(readFileSync(controlled, 'utf8'), 'personalização local');
});
test('adoção neutra remove exemplo controlado e preserva arquivos desconhecidos', options, async () => {
  const { context, decisionFor } = await import('./technology-fixture.mjs');
  const f = await fixture();
  const decision = decisionFor();
  decision.selected_option = 'static';
  decision.options[1].presentation = 'Catálogo estático publicado na web';
  const example = 'src/PlanejaTech.Apresentacao/PlanejaTech.Apresentacao.Worker/IntegrationWorker.cs';
  const personalSource = join(f.repo, 'src/Customizado/minhas-notas.txt');
  mkdirSync(dirname(personalSource), { recursive: true });
  writeFileSync(personalSource, 'Preservar anotações locais');
  const args = { repo: f.repo, name: 'CatalogoNeutro', context, technologyDecision: decision };
  const preview = await f.adoptProject({ ...args, dryRun: true });
  assert.equal(preview.operations.some(op => op.path === example), false);
  assert.equal(existsSync(join(f.repo, example)), false);
  const result = await f.adoptProject(args);
  assert.equal(result.status, 'adopted');
  const identity = JSON.parse(readFileSync(join(f.repo, 'project.json'), 'utf8'));
  assert.equal(Object.hasOwn(identity, 'presentation'), false);
  assert.equal(existsSync(join(f.repo, example)), false);
  for (const path of Object.keys(f.baseline.files).filter(path => path.endsWith('.csproj')))
    assert.equal(existsSync(join(f.repo, path)), false, path);
  for (const path of ['PlanejaTech.sln', 'CatalogoNeutro.sln', 'global.json', 'Directory.Build.props'])
    assert.equal(existsSync(join(f.repo, path)), false, path);
  assert.equal(readFileSync(personalSource, 'utf8'), 'Preservar anotações locais');
  assert.equal(readFileSync(join(f.repo, 'personal.txt'), 'utf8'), 'Meu arquivo pessoal');
  const saved = JSON.parse(readFileSync(join(f.repo, 'references/technology-decision.json'), 'utf8'));
  assert.deepEqual(saved, { ...decision, approval: { ...decision.approval, source_reference: 'references/technology-approval.md' } });
  assert.doesNotMatch(readFileSync(join(f.repo, 'README.md'), 'utf8'), /\bdotnet\s+(?:build|run|test)\b/);
  const { restoreAdoption } = await import('../scripts/lib/adoption-recovery.mjs');
  assert.equal(restoreAdoption(result.journal).status, 'restored');
  assert.equal(existsSync(join(f.repo, example)), false);
  assert.equal(readFileSync(personalSource, 'utf8'), 'Preservar anotações locais');
});

test('adoção registra bloqueio de ambiente automaticamente, sem duplicar e sem gravar na prévia', options, async t => {
  const f = await fixture();
  t.after(() => rmSync(f.repo, { recursive: true, force: true }));
  const {generationOptions} = await import('./generation-fixture.mjs');
  const args = generationOptions({repo:f.repo, name:'ProdutoPiloto', context:'Organizar atendimento.', presentation:'worker'});
  const path = join(f.repo, 'references/toolkit-feedback.jsonl');
  await f.rawAdoptProject({...args,inspectOnly:true});
  assert.equal(existsSync(path), false);
  const hostDependencies = () => ({ ...args.hostDependencies, status:'verification_required', unverified_required:[],
    checks:[{id:'npm', required:true, status:'unverified', reason:'PRIVATE raw diagnostic'}] });
  for (let i=0;i<2;i++) await assert.rejects(f.rawAdoptProject({...args,hostDependencies}), /Adoção bloqueada/);
  assert.equal(existsSync(path), true, 'bloqueio da execução deve entrar no registro sem solicitação do usuário');
  const before = readFileSync(path, 'utf8');
  const events = before.trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(events.length, 1);
  assert.doesNotMatch(before, /ProdutoPiloto|Organizar atendimento|PRIVATE raw diagnostic/);
  const result = await f.adoptProject(args);
  assert.equal(result.status,'adopted');
  assert.equal(result.feedback.count,1);
  const { main } = await import(pathToFileURL(join(f.repo, 'tools/ProdutoPiloto.IA.Toolkit/scripts/toolkit.mjs')));
  const handoff = await main(['feedback-close', '--repo', f.repo]);
  assert.match(handoff.next_step, /responsável pelo repositório-modelo de origem/);
  assert.doesNotMatch(handoff.next_step, /ProdutoPiloto|PlanejaTech/);

  assert.equal(readFileSync(path,'utf8'),before);
  assert.equal(JSON.parse(readFileSync(join(f.repo,result.feedback.path),'utf8')).records.length,1);
});

test('pré-checagem avisa cedo sobre proxy sem bloquear descoberta nem escrever arquivos', options, async t => {
  const f = await fixture();
  t.after(() => rmSync(f.repo, { recursive: true, force: true }));
  const cli = join(root, prefix, 'scripts/toolkit.mjs');
  const marker = 'fixture-route-private-value';
  const env = {...process.env, HTTPS_PROXY:'http://'+marker+'.invalid:8080', NO_PROXY:'public.example.org'};
  for (const key of Object.keys(env)) if (/^(https_proxy|all_proxy)$/i.test(key) && key!=='HTTPS_PROXY') delete env[key];
  const result = spawnSync(process.execPath, [cli,'adoption-preflight','--repo',f.repo,'--provider','cursor'], { env, encoding:'utf8' });
  if (['EPERM','EACCES'].includes(result.error?.code)) return t.skip('Host bloqueia subprocesso da CLI');
  assert.equal(result.status,2,result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.research_route.status,'blocked');
  assert.equal(report.discovery_allowed,true);
  assert.ok(report.blockers.some(item => item.id==='research_route' && item.reason_code==='research_proxy_unverified'));
  assert.match(report.next_step,/continue a descoberta/i);
  assert.doesNotMatch(result.stdout+result.stderr,new RegExp(marker));
  assert.equal(existsSync(join(f.repo,'.scratch')),false);
  assert.equal(JSON.parse(readFileSync(join(f.repo,'project.json'),'utf8')).is_model,true);
});

test('adoção: a suíte de fallback de subprocessos funciona com o nome real do produto',options,async t=>{
  const f=await fixture();
  t.after(()=>rmSync(f.repo,{recursive:true,force:true}));
  const name='ProjetoAdocaoReal';
  assert.equal((await f.adoptProject({repo:f.repo,name,presentation:'worker',context:'Organizar planejamentos fictícios.'})).status,'adopted');
  const {spawnSyncWithFileFallback}=await import('../scripts/lib/process-fallback.mjs');
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const result=spawnSyncWithFileFallback(process.execPath,['--test','--test-isolation=none','--test-reporter=tap',join(f.repo,'tools',name+'.IA.Toolkit','tests','process-fallback.test.mjs')],{env,encoding:'utf8',timeout:20000});
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
  assert.match(result.stdout,/# pass 5/);
});

test('adoção: recomendações internas usam a skill realmente existente no produto',options,async t=>{
 const {preparationFor}=await import('./domain-fixture.mjs');
 const f=await fixture();t.after(()=>rmSync(f.repo,{recursive:true,force:true}));
 const name='ProjetoCapacidades',preparation=preparationFor(fullContext);
 const category=preparation.capability_recommendations.categories.find(c=>c.category==='skills');
 category.outcome='recommend';category.item_ids=['planning-skill'];
 const originalSkill=JSON.parse(readFileSync(join(f.repo,'project.json'))).slug+'-planejamento';
 preparation.capability_recommendations.items.push({id:'planning-skill',category:'skills',name:originalSkill,decision:'recommend',scope:'toolkit_builtin',rationale:'Orientar a descoberta do produto',context_refs:['scope'],alternatives:['Condução sequencial'],risks:[],source_ids:[]});
 assert.equal((await f.adoptProject({repo:f.repo,name,provider:'codex',presentation:'worker',context:fullContext,preparation})).status,'adopted');
 const adopted=JSON.parse(readFileSync(join(f.repo,'references/domain-preparation.json')));
 assert.deepEqual(adopted.sources,preparation.sources);
 assert.equal(preparation.capability_recommendations.items[0].name,originalSkill);
 const actualName=name.toLowerCase()+'-planejamento';
 assert.equal(adopted.capability_recommendations.items[0].name,actualName);
 assert.ok(existsSync(join(f.repo,'tools',name+'.IA.Toolkit','fabrica','skills',actualName,'SKILL.md')));
 const {inspectCapabilityRecommendations}=await import(pathToFileURL(join(f.repo,'tools',name+'.IA.Toolkit','scripts/lib/capability-recommendations.mjs')));
 assert.equal(inspectCapabilityRecommendations({repo:f.repo,preparation:adopted}).items[0].name,actualName);
 assert.match(readFileSync(join(f.repo,'references/capability-recommendations.md'),'utf8'),new RegExp(actualName));
});

test('adoção: preserva a suíte completa e o CI de perfil opcional no toolkit renomeado',options,async t=>{
 const f=await fixture();t.after(()=>rmSync(f.repo,{recursive:true,force:true}));
 const name='ProjetoCiCompleto',target=join(f.repo,'tools',name+'.IA.Toolkit');
 const originalTests=readdirSync(join(root,prefix,'tests')).filter(p=>p.endsWith('.test.mjs')).sort();
 assert.equal((await f.adoptProject({repo:f.repo,name,provider:'codex',presentation:'worker',context:'Organizar planejamento de trabalho.'})).status,'adopted');
 assert.deepEqual(readdirSync(join(target,'tests')).filter(p=>p.endsWith('.test.mjs')).sort(),originalTests);
 const ci=readFileSync(join(f.repo,'.github/workflows/dotnet-offline-fixture.yml'),'utf8');
 assert.match(ci,new RegExp('tools/'+name+'\\.IA\\.Toolkit/tests/fixtures/dotnet-offline/verify\\.mjs'));
 assert.ok(!ci.includes('tools/'+canonicalName+'.IA.Toolkit/'));
 for(const file of ['verify.mjs','tests/Architecture.Fixture/Architecture.Fixture.csproj','tests/Architecture.Fixture/Program.cs','tests/deep/Atendimento.Tests/Atendimento.Tests.csproj','tests/deep/Atendimento.Tests/AtendimentoTests.cs']){
  assert.ok(existsSync(join(target,'tests/fixtures/dotnet-offline',file)),file);
 }
 assert.equal(existsSync(join(f.repo,'src')),false);
});
