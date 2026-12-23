import assert from 'node:assert/strict';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {readFileSync,existsSync,writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {chromium} from '../../frontend/node_modules/playwright/index.mjs';
const [activate,aumid]=process.argv.slice(2);
assert.equal(process.platform,'win32');
const base=join(homedir(),'PlanejaTech-MSIX-CI-fixture'),ready=join(base,'ready.json'),stop=join(base,'stop');
const db=join(base,'PlanejaTech-MSIX-Homologacao','data','planejatech.sqlite3');
assert.equal(existsSync(db),false);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
let origin,pid,outside=0,stage='launch';
await page.route('**/*',route=>{
 const u=new URL(route.request().url());
 return u.origin===origin||u.protocol==='data:'?route.continue():(outside++,route.abort());
});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function launch(){
 assert.equal(existsSync(ready),false);assert.equal(existsSync(stop),false);
 const result=spawnSync(activate,[aumid],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0);pid=Number(result.stdout.trim());assert.ok(Number.isSafeInteger(pid)&&pid>0);
 const deadline=Date.now()+30000;
 while(!existsSync(ready)&&Date.now()<deadline)await delay(100);
 assert.equal(existsSync(ready),true);
 const r=JSON.parse(readFileSync(ready,'utf8'));unlinkSync(ready);
 const url=new URL(r.url);assert.match(url.origin,/^http:\/\/127\.0\.0\.1:\d+$/);assert.equal(r.origin,url.origin);assert.ok(url.hash.length>1);origin=r.origin;
 await page.goto(r.url);
}
async function close(){
 if(!pid)return;
 writeFileSync(stop,'stop',{flag:'wx'});
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH'){pid=undefined;unlinkSync(stop);return}throw e}
  await delay(100);
 }
 throw Error('QA process did not close');
}
async function role(name){await page.getByRole('button',{name,exact:true}).click()}
try{
 await launch();stage='create fake lesson';
 await role('Começar planejamento');await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('5 A fictício');await page.getByLabel('Disciplina').selectOption('Matemática');await role('Salvar e continuar');
 await page.getByLabel('Periodicidade').selectOption('bimestral');await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');await page.getByLabel('Objetivos do período').fill('Frações');await page.getByLabel('Conteúdos do período').fill('Partes');await role('Salvar período');await role('Planejar aula');
 await page.getByLabel('Título da aula').fill('Frações fictícias');await page.getByLabel('Data da aula').fill('2027-03-05');await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações');await page.getByLabel('Metodologia').fill('Discussão');await page.getByLabel('Atividades').fill('Exercícios');await page.getByLabel('Recursos').fill('Papel');await page.getByLabel('Avaliação').fill('Observação');await role('Salvar aula');await page.getByRole('heading',{name:'Plano de aula salvo'}).waitFor();assert.equal(existsSync(db),true);
 stage='close and reopen';await close();await launch();await role('Meus planos');await page.getByText('Frações fictícias',{exact:false}).first().waitFor();await role('Ver aula');await page.getByText('Comparar frações',{exact:true}).waitFor();assert.equal(outside,0);await close();
 console.log(JSON.stringify({journey:'passed',reopen:'passed',outbound_browser_requests:outside,database_bytes:readFileSync(db).length}));
}catch{throw Error('MSIX QA failed at '+stage)}finally{await browser.close();if(pid&&!existsSync(stop))writeFileSync(stop,'stop',{flag:'wx'});}
