import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const scripts=fileURLToPath(new URL('../scripts/',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

test('etapa zero diagnostica antes de Node, sem instalar nem gravar', t=>{
  if(process.platform==='win32') {t.skip('teste de shell POSIX; PowerShell tem cenário próprio');return;}
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-empty-'));
  try{
    const result=spawnSync('/bin/sh',[join(scripts,'bootstrap.sh'),'--check'],{encoding:'utf8',env:{...process.env,PATH:dir,HOME:dir}});
    assert.equal(result.status,2,result.stderr);
    assert.match(result.stdout,/node=missing/);
    assert.match(result.stdout,/curl=missing/);
    assert.match(result.stdout,/status=installation_required/);
    assert.equal(existsSync(join(dir,'.cache')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('etapa zero não baixa nada sem autorização de instalação', t=>{
  if(process.platform==='win32') {t.skip('teste POSIX');return;}
  const result=spawnSync('/bin/sh',[join(scripts,'bootstrap.sh'),'--install','node'],{encoding:'utf8'});
  assert.equal(result.status,2);
  assert.match(result.stderr,/autoriz/i);
});
test('reparo usa fonte íntegra da mesma versão, repõe apenas arquivos ausentes', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-repair-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'target'),source=join(dir,'source'),base='tools/IntegraTech.IA.Toolkit/fabrica/';
  const files={[base+'skills/example/SKILL.md']:hash('canônico\n'),[base+'governance.md']:hash('preservado\n')};
  for(const d of [root,source]){
    mkdirSync(join(d,base,'skills/example'),{recursive:true});
    writeFileSync(join(d,'project.json'),JSON.stringify({name:'IntegraTech',is_model:true}));
    writeFileSync(join(d,base,'template-baseline.json'),JSON.stringify({version:1,canonical_repository:'erickcremona/IntegraTech',files}));
  }
  writeFileSync(join(source,base,'skills/example/SKILL.md'),'canônico\n');
  writeFileSync(join(root,base,'governance.md'),'personalizado');
  writeFileSync(join(source,base,'governance.md'),'preservado\n');
  const {repairCore}=await import('../scripts/repair-core.mjs');
  const preview=repairCore({repo:root,source});
  assert.equal(preview.status,'planned'); assert.equal(preview.missing.length,1);
  assert.equal(existsSync(join(root,base,'skills/example/SKILL.md')),false);
  const repaired=repairCore({repo:root,source,apply:true});
  assert.equal(repaired.status,'repaired');
  assert.equal(readFileSync(join(root,base,'skills/example/SKILL.md'),'utf8'),'canônico\n');
  assert.equal(readFileSync(join(root,base,'governance.md'),'utf8'),'personalizado');
  rmSync(join(root,base,'skills/example/SKILL.md'));
  writeFileSync(join(source,base,'skills/example/SKILL.md'),'conteúdo errado');
  assert.throws(()=>repairCore({repo:root,source,apply:true}),/hash|integridade/i);
  assert.equal(existsSync(join(root,base,'skills/example/SKILL.md')),false);
});

test('instalador não anuncia reparo quando arquivo do núcleo que deveria copiar falta',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-inventory-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const prefix='tools/IntegraTech.IA.Toolkit/';
  const file=prefix+'scripts/lib/example.mjs';
  mkdirSync(join(dir,prefix,'fabrica'),{recursive:true});
  writeFileSync(join(dir,'project.json'),JSON.stringify({name:'IntegraTech',is_model:true}));
  writeFileSync(join(dir,prefix,'fabrica/project-template.json'),JSON.stringify({files:[file]}));
  const {assertCoreInventory}=await import('../scripts/lib/installer.mjs');
  assert.throws(()=>assertCoreInventory(dir),/núcleo.*ausent/i);
  mkdirSync(join(dir,prefix,'scripts/lib'),{recursive:true});
  writeFileSync(join(dir,file),'export {};');
  assert.doesNotThrow(()=>assertCoreInventory(dir));
});

test('ferramentas do produto selecionado têm diagnóstico explícito, sem executar comando arbitrário',async()=>{
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  assert.equal(inspectProductTools({}).status,'requirements_missing');
  assert.equal(inspectProductTools({required_tools:[]}).status,'ready');
  const absent=inspectProductTools({required_tools:[{id:'node',minimum_version:'99.0.0',reason:'Fixture'}]});
  assert.equal(absent.status,'blocked');
  assert.equal(absent.checks[0].status,'incompatible');
  const unknown=inspectProductTools({required_tools:[{id:'arbitrary-tool',minimum_version:'1.0.0',reason:'Fixture'}]});
  assert.equal(unknown.status,'blocked');
  assert.equal(unknown.checks[0].status,'unsupported');
});
test('criação não materializa produto quando ferramenta da opção aprovada está bloqueada',async t=>{
  const {createProject,generationOptions}=await import('./generation-fixture.mjs');
  const {decisionFor,context}=await import('./technology-fixture.mjs');
  const target=mkdtempSync(join(tmpdir(),'bootstrap-product-gate-'));
  t.after(()=>rmSync(target,{recursive:true,force:true}));
  const decision=decisionFor();
  decision.options[0].required_tools=[{id:'node',minimum_version:'99.0.0',reason:'Fixture de runtime indisponível'}];
  const args=generationOptions({name:'ProdutoGate',target,context,technologyDecision:decision});
  await assert.rejects(createProject(args),/ferramentas.*adoção|ferramentas.*bloquead/i);
  assert.equal(existsSync(join(target,'project.json')),false);
});

test('reparo online só aceita commit exato com baseline e arquivos conferidos',async t=>{
  const root=mkdtempSync(join(tmpdir(),'bootstrap-online-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const base='tools/IntegraTech.IA.Toolkit/fabrica/',file=base+'governance.md';
  mkdirSync(join(root,base),{recursive:true});
  writeFileSync(join(root,'project.json'),JSON.stringify({name:'IntegraTech',is_model:true}));
  const baseline=JSON.stringify({version:1,canonical_repository:'https://github.com/erickcremona/IntegraTech',files:{[file]:hash('núcleo\n')}});
  writeFileSync(join(root,base,'template-baseline.json'),baseline);
  const {repairCoreFromRelease}=await import('../scripts/repair-core.mjs');
  const calls=[];
  const fake=async(url,options)=>{
    calls.push(String(url));assert.equal(options.redirect,'error');
    return new Response(String(url).endsWith('template-baseline.json')?baseline:'núcleo\n');
  };
  await assert.rejects(repairCoreFromRelease({repo:root,ref:'main',fetcher:fake}),/commit/i);
  assert.equal(calls.length,0);
  const ref='a'.repeat(40);
  assert.equal((await repairCoreFromRelease({repo:root,ref,fetcher:fake})).status,'planned');
  assert.equal(existsSync(join(root,file)),false);
  assert.equal((await repairCoreFromRelease({repo:root,ref,fetcher:fake,apply:true})).restored,1);
  assert.equal(readFileSync(join(root,file),'utf8'),'núcleo\n');
  assert.ok(calls.every(url=>url.startsWith('https://raw.githubusercontent.com/erickcremona/IntegraTech/'+ref+'/')));
});

test('PowerShell: instalação é recusada sem autorização explícita',t=>{
  if(process.platform!=='win32'){t.skip('PowerShell Windows será exercitado no CI Windows');return;}
  const exe=join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const r=spawnSync(exe,['-NoProfile','-File',join(scripts,'bootstrap.ps1'),'-Mode','Install','-Dependency','node'],{encoding:'utf8',windowsHide:true});
  assert.equal(r.status,2,r.stderr);
  assert.match(r.stderr,/autoriz/i);
});

test('etapa zero diferencia falha de execução de ausência',t=>{
  if(process.platform==='win32'){t.skip('POSIX');return;}
  const dir=mkdtempSync(join(tmpdir(),'bootstrap-denied-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'node'),'#!/bin/sh\nexit 126\n',{mode:0o700});
  const r=spawnSync('/bin/sh',[join(scripts,'bootstrap.sh'),'--install','node','--approve'],{encoding:'utf8',env:{...process.env,PATH:dir,HOME:dir}});
  assert.equal(r.status,2);
  assert.match(r.stderr,/execução não foi verificada/);
  assert.equal(existsSync(join(dir,'.cache')),false);
});
test('sondagem de npm reconhece a instalação disponível em sistemas que a possuem',async()=>{
  const {inspectHostDependencies}=await import('../scripts/lib/host-dependencies.mjs');
  const {inspectProductTools}=await import('../scripts/lib/product-tools.mjs');
  const repo=fileURLToPath(new URL('../../../',import.meta.url));
  const d=inspectHostDependencies({repo,provider:'codex'}).checks.find(c=>c.id==='npm');
  if(d.status!=='available')return;
  const p=inspectProductTools({required_tools:[{id:'npm',minimum_version:'1.0.0',reason:'Fixture de sondagem'}]},{repo});
  assert.equal(p.status,'ready',JSON.stringify(p));
});
