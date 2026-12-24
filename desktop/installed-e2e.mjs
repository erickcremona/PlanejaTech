import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {_electron,chromium,expect} from '../frontend/node_modules/@playwright/test/index.mjs';
import {ensureProfile} from '../frontend/tests/profile-fixture.mjs';
import {prepareHomologationBase} from '../packaging/homologacao/private-storage.mjs';
import {homologationDirectory,startHomologation} from '../packaging/homologacao/launcher.mjs';
import {acquireFrontendLease} from '../packaging/homologacao/session-lock.mjs';
import {DatabaseSync} from 'node:sqlite';
import {verifyPackageManifest} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {desktopRequired} from './policy.mjs';

const [exeArg,localArg,outArg]=process.argv.slice(2);
if(process.platform!=='win32'||!exeArg||!localArg||!outArg)throw Error('Windows and isolated fixture paths required');
const exe=resolve(exeArg),local=resolve(localArg),out=resolve(outArg);
await mkdir(local,{recursive:true});await mkdir(out,{recursive:true});
const root=join(resolve(exe,'..'),'resources','app');
assert.equal(verifyPackageManifest(root,desktopRequired),true);
const base=await prepareHomologationBase(local,async()=>true);assert.equal(base.status,'ready');
const data=homologationDirectory(base.dir),dbPath=join(data,'planejatech.sqlite3');
let desktop,web,lease,browser;const evidence=[];
function mark(s){evidence.push(s);console.log('PASS '+s)}
async function openDesktop(){
 desktop=await _electron.launch({executablePath:exe,args:['--offline'],env:{...process.env,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1'},timeout:120000});
 const page=await desktop.firstWindow({timeout:120000});page.setDefaultTimeout(30000);
 await expect(page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'}))).toBeVisible({timeout:90000});
 const p=await desktop.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0],pref=w.webContents.getLastWebPreferences();return {node:process.versions.node,electron:process.versions.electron,visible:w.isVisible(),sandbox:pref.sandbox,contextIsolation:pref.contextIsolation,nodeIntegration:pref.nodeIntegration,webSecurity:pref.webSecurity,webviewTag:pref.webviewTag}});
 assert.equal(p.electron,'45.8.2');assert.equal(p.sandbox,true);assert.equal(p.contextIsolation,true);assert.equal(p.nodeIntegration,false);assert.equal(p.webSecurity,true);assert.equal(p.webviewTag,false);
 await expect.poll(async()=>desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),{timeout:30000}).toBe(true);
 assert.equal(await page.evaluate(()=>typeof require), 'undefined');assert.equal(await page.evaluate(()=>typeof process),'undefined');
 assert.match(page.url(),/^http:\/\/127\.0\.0\.1:\d+\/$/);
 assert.throws(()=>acquireFrontendLease(base.dir),/session_in_use/);
 return page;
}
try{
 let page=await openDesktop();mark('installed native window, sandbox, renderer isolation, exclusive lease');
 await ensureProfile(page);
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');
 await page.getByLabel('Nome da turma').fill('Turma Desktop QA');
 await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await page.getByLabel('Periodicidade',{exact:true}).selectOption('bimestral');
 await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');
 await page.getByLabel('Objetivos do período').fill('Frações QA');await page.getByLabel('Conteúdos do período').fill('Partes QA');
 await page.getByRole('button',{name:'Salvar período'}).click();await page.getByRole('button',{name:'Planejar aula'}).click();
 await page.getByLabel('Título da aula').fill('Aula Desktop QA');await page.getByLabel('Data da aula').fill('2027-03-05');
 await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações QA');
 await page.getByLabel('Metodologia').fill('Discussão QA');await page.getByLabel('Atividades').fill('Exercícios QA');await page.getByLabel('Recursos',{exact:true}).fill('Papel');await page.getByLabel('Avaliação').fill('Observação');
 await page.getByRole('button',{name:'Salvar aula'}).click();await expect(page.getByRole('heading',{name:'Plano de aula salvo'})).toBeVisible();
 await page.screenshot({path:join(out,'desktop-aula.png')});mark('profile, class, period, lesson persisted through GUI');
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await page.getByLabel('Reduzir animações').check();await page.getByLabel('Componentes confortáveis').check();
 await expect(page.getByLabel('Componentes confortáveis')).toBeEnabled();
 await desktop.close();desktop=null;
 page=await openDesktop();await ensureProfile(page);
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await expect(page.getByLabel('Reduzir animações')).toBeChecked();await expect(page.getByLabel('Componentes confortáveis')).toBeChecked();
 await page.getByRole('button',{name:'Meus planos'}).click();await expect(page.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 mark('reopen, preferences and saved lesson');
 // Assert navigation cannot create a privileged/remote window.
 assert.equal(await page.evaluate(()=>window.open('https://example.invalid/','_blank')===null),true);
 assert.equal(desktop.windows().length,1);
 const origin=new URL(page.url()).origin;
 await page.evaluate(()=>{location.href='https://example.invalid/'});
 await expect(page.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 assert.equal(new URL(page.url()).origin,origin);mark('remote navigation and popup denied');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Relatórios',exact:true}).click();
 await page.getByLabel('Tipo de relatório').selectOption('plan');
 await page.getByLabel('Data inicial').fill('2027-01-01');await page.getByLabel('Data final').fill('2027-12-31');
 await page.getByRole('button',{name:'Atualizar prévia'}).click();await expect(page.locator('.report-paper')).toContainText('Frações QA');
 await page.getByLabel('Conferi o conteúdo do relatório').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();
 // Test-only selection of the Save As destination, after the real app policy.
 // No testing hook is present in the distributed main process.
 const csv=join(out,'relatorio-desktop.csv');
 await desktop.evaluate(({BrowserWindow},destination)=>{
  const ses=BrowserWindow.getAllWindows()[0].webContents.session;
  globalThis.__planejaDownload={status:'waiting'};
  ses.once('will-download',(_event,item)=>{
   const options=item.getSaveDialogOptions();
   globalThis.__planejaDownload={status:'started',dialog:options?.title==='Salvar documento do PlanejaTech'};
   item.setSavePath(destination);
   item.once('done',(_e,state)=>globalThis.__planejaDownload={...globalThis.__planejaDownload,status:state});
  });
 },csv);
 await page.getByRole('button',{name:'Baixar CSV'}).click();
 await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaDownload?.status),{timeout:30000}).toBe('completed');
 assert.equal(await desktop.evaluate(()=>globalThis.__planejaDownload?.dialog),true);
 assert.match(await readFile(csv,'utf8'),/Frações QA/);
 const pdf=await desktop.evaluate(async({BrowserWindow})=>{const p=await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:true});return p.toString('base64')});
 const bytes=Buffer.from(pdf,'base64');assert.equal(bytes.subarray(0,4).toString(),'%PDF');await writeFile(join(out,'relatorio-desktop.pdf'),bytes);
 mark('real CSV download and Electron A4 PDF; native Save As selection simulated by test');
 await desktop.close();desktop=null;
 // Same domain and same local database: reopen using actual web server and Chromium.
 lease=acquireFrontendLease(base.dir);web=await startHomologation(base.dir);browser=await chromium.launch({headless:true});
 const bp=await browser.newPage();await bp.goto(web.launchUrl);await ensureProfile(bp);
 await bp.getByRole('button',{name:'Meus planos'}).click();await expect(bp.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 await bp.screenshot({path:join(out,'web-mesma-base.png')});await browser.close();browser=null;await web.close();web=null;lease.close();lease=null;
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(db.prepare('SELECT count(*) n FROM lessons').get().n,1);assert.equal(db.prepare('PRAGMA user_version').get().user_version,15)}finally{db.close()}
 mark('web reads the same data; SQLite intact and one lesson');
 await writeFile(join(out,'desktop-e2e.json'),JSON.stringify({status:'passed',checks:evidence,clientWindows10_11:'not_run',nativePrintDialog:'not_run',nativeSaveDialogClick:'not_run',realProvider:'not_run',release:'blocked'},null,2));
}catch(error){await writeFile(join(out,'desktop-failure.json'),JSON.stringify({status:'failed',checks:evidence,error:String(error?.message??error).slice(0,2000)},null,2));throw error}
finally{await desktop?.close();await browser?.close();await web?.close();lease?.close()}
