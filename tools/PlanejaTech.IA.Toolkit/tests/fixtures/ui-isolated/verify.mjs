// Public synthetic backend fixture, no product/teacher data or model calls.
// --prepare materializes fresh source only; --verify invokes the real validator.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,cpSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventory,fingerprint} from '../../../scripts/lib/candidate.mjs';
import {validateIsolated} from '../../../scripts/lib/isolated-validation.mjs';
import {recordUiSources,authorizeUiSource,pendingUiDockerJournal} from '../../../scripts/lib/ui-isolated-linux.mjs';
const [, ,action,folder]=process.argv;
assert.ok(['--prepare','--record-source','--verify'].includes(action)&&folder);
const repo=resolve(folder);
const tests=['tests/domain.test.mjs','frontend/tests/journey.spec.mjs','frontend/tests/journey.a11y.spec.mjs'];
if(action==='--prepare'){
 assert.equal(existsSync(repo),false);
 mkdirSync(join(repo,'frontend/tests'),{recursive:true});mkdirSync(join(repo,'tests'));
 const fixture=fileURLToPath(new URL('../../../fabrica/ui/react-vite/',import.meta.url));
 for(const file of ['package.json','package-lock.json','index.html','tsconfig.json'])cpSync(join(fixture,file),join(repo,'frontend',file));
 cpSync(join(fixture,'src'),join(repo,'frontend/src'),{recursive:true});
 writeFileSync(join(repo,tests[0]),"import test from 'node:test';import assert from 'node:assert/strict';test('synthetic domain',()=>assert.equal(2+2,4));");
 const helper=`import {test,expect} from '@playwright/test';
import {preview} from 'vite';
let server;
test.beforeAll(async()=>{server=await preview({preview:{host:'127.0.0.1',port:0,open:false}});});
test.afterAll(async()=>{await new Promise((resolve,reject)=>server.httpServer.close(err=>err?reject(err):resolve()));});
const url=()=> 'http://127.0.0.1:'+server.httpServer.address().port;
`;
 writeFileSync(join(repo,tests[1]),helper+`test('real neutral reference interaction',async({page})=>{
 await page.goto(url());await expect(page.getByRole('heading',{level:1})).toHaveText('Um ponto de partida para a interface.');
 await page.keyboard.press('Tab');await expect(page.getByRole('link',{name:'Ir para o conteúdo'})).toBeFocused();
 await page.getByRole('radio',{name:'Erro',exact:true}).check();
 await page.getByRole('button',{name:'Tentar novamente'}).click();
 await expect(page.getByRole('heading',{name:'Demonstração concluída',exact:true})).toBeVisible();
});`);
 writeFileSync(join(repo,tests[2]),helper+`import AxeBuilder from '@axe-core/playwright';
test('actual axe on the local Chrome rendered page',async({page})=>{
 await page.goto(url());const axe=await new AxeBuilder({page}).analyze();
 expect(axe.violations).toHaveLength(0);expect(axe.passes.length).toBeGreaterThan(0);
 await test.info().attach('axe-results',{body:JSON.stringify(axe),contentType:'application/json'});
});`);
 console.log('Synthetic fixture materialized; no model or real data.');
}else if(action==='--record-source'){
 const measured=await recordUiSources(repo);
 const root=join(repo,'qa-artifacts/ui-executor');mkdirSync(join(root,'evidence'));
 writeFileSync(join(root,'evidence/synthetic.json'),JSON.stringify({manifest_sha256:measured.sha256,scope:'synthetic_fixture',source_type:'synthetic_fixture_ci',reference:'Synthetic GitHub CI fixture only; not approval of product source.'}));
 console.log(JSON.stringify(authorizeUiSource({repo,manifestSha256:measured.sha256,sourceReference:'evidence/synthetic.json',approvedBy:'CI synthetic fixture',scope:'synthetic_fixture'})));
}else{
 const files=Object.fromEntries(inventory(repo).map(x=>[x.path,x.sha256]));
 const oracles={root:repo,files:Object.fromEntries(tests.map(path=>[path,files[path]]))};
 const journalRoot=join(repo,'qa-artifacts/ui-executor/fixture-journal');mkdirSync(journalRoot,{recursive:true});
 const uiJournal={root:journalRoot,run_id:'synthetic-fixture',candidate_sha256:fingerprint(inventory(repo))};
 const result=await validateIsolated({repo,files,uiJournal,profile:'node-tests-v1',oracles,requestedTests:tests,requiredUiChecks:['ui_build','ui_browser','ui_accessibility'],uiFramework:'react-vite',allowSyntheticFixture:true,timeoutMs:120000});
 console.log(JSON.stringify(result,null,2));
 assert.equal(result.status,'passed',result.reason_code);
 assert.equal(pendingUiDockerJournal(journalRoot),false);
 assert.equal(result.execution_mode,'isolated');assert.equal(result.isolation,'verified');
 assert.equal(result.ui_execution.backend,'linux-docker-network-none-v1');assert.equal(result.ui_execution.isolation,'verified');
 assert.equal(result.ui_execution.image_id,readFileSync(join(repo,'qa-artifacts/ui-executor/docker-image-id'),'utf8').trim());
 assert.ok(['inventory','frozen_oracles','host_controls','node-tests-v1','ui_build','ui_browser','ui_accessibility'].every(id=>result.checks.some(check=>check.id===id&&check.code===0)));
 assert.ok(tests.every(path=>result.test_files.some(f=>f.path===path&&f.sha256===files[path]&&Number.isSafeInteger(f.test_count)&&f.test_count>0)));
 assert.equal(result.ui_execution.frozen_test_files.length,2);assert.equal(result.ui_execution.candidate_test_files.length,2);
 assert.deepEqual(Object.fromEntries(inventory(repo).map(x=>[x.path,x.sha256])),files);
 // Adversarial preflight checks on this synthetic fixture only; do not start
 // any candidate process with absent oracles or substituted source identity.
 const options={repo,files,uiJournal,profile:'node-tests-v1',requestedTests:tests,requiredUiChecks:['ui_build','ui_browser','ui_accessibility'],uiFramework:'react-vite',allowSyntheticFixture:true,timeoutMs:120000};
 const missing=await validateIsolated({...options,oracles:{root:repo,files:{[tests[0]]:files[tests[0]]}}});
 assert.equal(missing.status,'blocked');assert.equal(missing.reason_code,'ui_frozen_oracles_missing');assert.equal(missing.execution_started,false);
 const root=join(repo,'qa-artifacts/ui-executor'),manifestPath=join(root,'source-manifest.json'),manifest=readFileSync(manifestPath);
 try{
  writeFileSync(manifestPath,manifest.toString()+' ');
  const altered=await validateIsolated({...options,oracles});
  assert.equal(altered.status,'blocked');assert.equal(altered.reason_code,'ui_source_approval_required');assert.equal(altered.execution_started,false);
 }finally{writeFileSync(manifestPath,manifest);}
 const imagePath=join(root,'docker-image-id'),image=readFileSync(imagePath);
 try{
  writeFileSync(imagePath,'sha256:'+'0'.repeat(64)+'\n');
  const unknown=await validateIsolated({...options,oracles});
  assert.equal(unknown.status,'blocked');assert.equal(unknown.execution_started,false);
 }finally{writeFileSync(imagePath,image);}
 console.log('Synthetic negative preflight cases: frozen oracles, source manifest mutation, unknown Docker image all blocked before execution.');

}
