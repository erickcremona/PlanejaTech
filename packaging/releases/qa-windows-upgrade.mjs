import {ensureTerms} from '../../frontend/tests/profile-fixture.mjs';
// Test actual published legacy Windows package, then current candidate with
// identical simulated user storage. No real profile, AI request or destructive operation.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {_electron,chromium,expect} from '../../frontend/node_modules/@playwright/test/index.mjs';
import {releaseVersion} from './version.mjs';
const [kind,action,locationArg,localArg,outArg]=process.argv.slice(2);
assert.equal(process.platform,'win32');assert.ok(['web','desktop'].includes(kind));assert.ok(['seed','verify'].includes(action));
const location=resolve(locationArg),local=resolve(localArg),out=resolve(outArg);
assert.ok(local.startsWith(resolve(process.env.RUNNER_TEMP)+ '\\'),'only runner fixture data');
await mkdir(local,{recursive:true});await mkdir(out,{recursive:true});
let desktop,browser,app,page,outside=0;
async function openApplication(){
 if(kind==='desktop'){
  // Like the established installed desktop E2E, explicitly prepare the
  // disposable teacher storage through the installed package's own helper.
  // First launch otherwise waits on a native preparation dialog, not a BrowserWindow.
  const installedRoot=join(resolve(location,'..'),'resources','app');
  const {verifyPackageManifest}=await import(pathToFileURL(join(installedRoot,'packaging','homologacao','catalog-online-launcher.mjs')).href);
  const {desktopRequired}=await import(pathToFileURL(join(installedRoot,'desktop','policy.mjs')).href);
  assert.equal(verifyPackageManifest(installedRoot,desktopRequired),true,'installed package is not a clean, sealed release');
  const {prepareHomologationBase}=await import(pathToFileURL(join(installedRoot,'packaging','homologacao','private-storage.mjs')).href);
  const prepared=await prepareHomologationBase(local,async()=>true);
  assert.equal(prepared.status,'ready','isolated desktop data preparation not ready');
  desktop=await _electron.launch({executablePath:location,args:['--offline'],env:{...process.env,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1'},timeout:120000});
  page=await desktop.firstWindow({timeout:120000});
 }else{
  const url=p=>pathToFileURL(join(location,'packaging','homologacao',p)).href;
  const {prepareHomologationBase}=await import(url('private-storage.mjs'));
  const prepared=await prepareHomologationBase(local,async()=>true);assert.equal(prepared.status,'ready');
  const {startHomologation}=await import(url('launcher.mjs'));
  app=await startHomologation(prepared.dir);browser=await chromium.launch({headless:true});page=await browser.newPage();
  await page.route('**/*',route=>new URL(route.request().url()).origin===app.address||route.request().url().startsWith('data:')?route.continue():(outside++,route.abort()));
  await page.goto(app.launchUrl);
 }
 page.setDefaultTimeout(30000);
}
async function closeApplication(){
 try{await desktop?.close()}finally{desktop=null;try{await browser?.close()}finally{browser=null;try{await app?.close()}finally{app=null;page=null}}}
}
try{
 await openApplication();
 let sameVersionReopened=false;
 const heading=page.getByRole('heading',{name:'Cadastre seu perfil'}),ready=page.getByRole('button',{name:'Começar planejamento'});
 const termsReaccepted=await ensureTerms(page,{required:action==='verify',versionName:action==='verify'?releaseVersion(process.env.GITHUB_RUN_NUMBER).name:null,exerciseRefusal:action==='verify',timeout:90000});
 await expect(heading.or(ready)).toBeVisible({timeout:90000});
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 if(action==='seed'){
  await expect(heading).toBeVisible();
  await page.getByLabel('Nome completo para os documentos').fill('Docente Atualizacao QA');await page.getByLabel('Como prefere ser chamado(a)').fill('Atualizacao QA');await click('Salvar perfil');await expect(ready).toBeEnabled();
  await click('Começar planejamento');await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('Turma Atualizacao QA');await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');await click('Salvar e continuar');
  await page.getByLabel('Periodicidade',{exact:true}).selectOption('bimestral');await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');await page.getByLabel('Objetivos do período').fill('Objetivo de atualização QA');await page.getByLabel('Conteúdos do período').fill('Conteúdo anterior QA');await click('Salvar período');await click('Planejar aula');await page.getByLabel('Título da aula').fill('Aula anterior QA');await page.getByLabel('Data da aula').fill('2027-03-05');await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações QA');await page.getByLabel('Metodologia').fill('Discussão');await page.getByLabel('Atividades').fill('Exercícios');await page.getByLabel('Recursos',{exact:true}).fill('Papel');await page.getByLabel('Avaliação').fill('Observação');await click('Salvar aula');await expect(page.getByRole('heading',{name:'Plano de aula salvo'})).toBeVisible();
  await click('Configurações');await page.getByLabel('Reduzir animações').check();await page.getByLabel('Componentes confortáveis').check();await expect(page.getByLabel('Componentes confortáveis')).toBeEnabled();
 }else{
  await expect(heading).not.toBeVisible();await expect(page.getByRole('heading',{name:'Olá, Atualizacao QA!'})).toBeVisible();
  await expect(page.getByTestId('app-version')).toHaveText('Versão '+releaseVersion(process.env.GITHUB_RUN_NUMBER).name);
  await click('Configurações');await expect(page.getByText('Versão do aplicativo:',{exact:false})).toContainText(releaseVersion(process.env.GITHUB_RUN_NUMBER).name);await expect(page.getByLabel('Reduzir animações')).toBeChecked();await expect(page.getByLabel('Componentes confortáveis')).toBeChecked();
  await click('Meus planos');await expect(page.getByText('Aula anterior QA',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Ver aula',exact:true}).last().click();await expect(page.getByText('Comparar frações QA',{exact:true})).toBeVisible();await expect(page.getByText('Discussão',{exact:true})).toBeVisible();await expect(page.getByText('Exercícios',{exact:true})).toBeVisible();
  await page.screenshot({path:join(out,'windows-upgrade-before-reopen.png')});
  await closeApplication();
  await openApplication();
  await ensureTerms(page,{forbid:true,timeout:90000});
  await expect(page.getByRole('heading',{name:'Olá, Atualizacao QA!'})).toBeVisible();
  await expect(page.getByTestId('app-version')).toHaveText('Versão '+releaseVersion(process.env.GITHUB_RUN_NUMBER).name);
  sameVersionReopened=true;
 }
 assert.equal(outside,0,'external browser request attempted');
 await page.screenshot({path:join(out,'windows-upgrade-'+action+'.png')});
 await writeFile(join(out,'windows-upgrade-'+action+'.json'),JSON.stringify({status:'passed',action,kind,profile:'preserved',plan:'preserved',preferences:'preserved',termsReaccepted:action==='verify'?termsReaccepted:null,sameVersionReopened:action==='verify'?sameVersionReopened:null,version:action==='verify'?releaseVersion(process.env.GITHUB_RUN_NUMBER).name:null},null,2));
}finally{await closeApplication();}
