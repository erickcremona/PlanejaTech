import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,existsSync} from 'node:fs';
import {chromium} from '../../frontend/node_modules/playwright/index.mjs';
const [install,base]=process.argv.slice(2);
assert.equal(process.platform,'win32');
assert.equal(process.version,'v24.24.0');
const {startHomologation,homologationDirectory}=await import(pathToFileURL(join(install,'packaging','homologacao','launcher.mjs')));
const db=join(homologationDirectory(base),'planejatech.sqlite3');
assert.equal(existsSync(db),false);
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
let app, outside=0;
await page.route('**/*',route=>{
 const u=new URL(route.request().url());
 return (app&&u.origin===app.address)||u.protocol==='data:'?route.continue():(outside++,route.abort());
});
async function launch(){app=await startHomologation(base);await page.goto(app.launchUrl)}
async function role(name){await page.getByRole('button',{name,exact:true}).click()}
try{
 await launch();
 await role('Começar planejamento');await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('5 A fictício');await page.getByLabel('Disciplina').selectOption('Matemática');await role('Salvar e continuar');
 await page.getByLabel('Periodicidade').selectOption('bimestral');await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');await page.getByLabel('Objetivos do período').fill('Frações');await page.getByLabel('Conteúdos do período').fill('Partes');await role('Salvar período');await role('Planejar aula');
 await page.getByLabel('Título da aula').fill('Frações fictícias');await page.getByLabel('Data da aula').fill('2027-03-05');await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações');await page.getByLabel('Metodologia').fill('Discussão');await page.getByLabel('Atividades').fill('Exercícios');await page.getByLabel('Recursos').fill('Papel');await page.getByLabel('Avaliação').fill('Observação');await role('Salvar aula');await page.getByRole('heading',{name:'Plano de aula salvo'}).waitFor();assert.equal(existsSync(db),true);
 await app.close();app=null;await launch();await role('Meus planos');await page.getByText('Frações fictícias',{exact:false}).first().waitFor();await role('Ver aula');await page.getByText('Comparar frações',{exact:true}).waitFor();assert.equal(outside,0);
 console.log(JSON.stringify({runtime:process.version,jornada:'passed',retomada:'passed',outbound_browser_requests:outside,database_bytes:readFileSync(db).length}));
}finally{await browser.close();await app?.close()}
