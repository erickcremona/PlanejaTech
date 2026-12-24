import {ensureProfile} from './profile-fixture.mjs';
import {test,expect} from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalApplication } from '../../src/runtime/local-app.mjs';
let app, dataDirectory;
test.beforeEach(async ({ page }) => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'planeja-browser-qa-'));
  app=await startLocalApplication({dataDirectory,port:0});
  await page.goto(app.launchUrl);await ensureProfile(page);
});
test.afterEach(async () => {
  if(app) await app.close();
  if(dataDirectory) await rm(dataDirectory,{recursive:true,force:true});
  app=null;dataDirectory=null;
});
test('primeira abertura e cadastro único de turma',async({page})=>{
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await expect(page.getByRole('heading',{name:'Turma e disciplina'})).toBeVisible();
 await page.getByLabel('Ano letivo').selectOption('2027');
 await page.getByLabel('Ano / série').selectOption('5');
 await page.getByLabel('Nome da turma').fill('5º ano A fictício');
 await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await expect(page.getByText('5º ano A fictício',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Turmas',exact:true}).click();
 await expect(page.getByText('5º ano A fictício',{exact:false})).toBeVisible();
});
test('conteúdo de nome é exibido literalmente, sem executar marcação ou carregar origem externa',async({page})=>{
 let external=0;
 const origin=new URL(app.launchUrl).origin;
 await page.route('**/*',r=>{const url=r.request().url();if(new URL(url).origin===origin||url.startsWith('data:'))return r.continue();external++;return r.abort();});
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await page.getByLabel('Ano letivo').selectOption('2027');
 await page.getByLabel('Ano / série').selectOption('5');
 const text='<img src=x onerror=window.qaExecuted=1>';
 await page.getByLabel('Nome da turma').fill(text);
 await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await expect(page.getByText(text,{exact:false})).toBeVisible();
 expect(await page.locator('img[onerror]').count()).toBe(0);
 expect(await page.evaluate(()=>window.qaExecuted)).toBeUndefined();
 expect(external).toBe(0);
});

async function fillClass(page,name='5º ano A fictício'){
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await page.getByLabel('Ano letivo').selectOption('2027');
 await page.getByLabel('Ano / série').selectOption('5');
 await page.getByLabel('Nome da turma').fill(name);
 await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
}
test('salva uma vez, reabre e reutiliza a turma sem solicitar novo cadastro',async({page})=>{
 await fillClass(page);
 await page.getByRole('button',{name:'Salvar e continuar'}).evaluate(button=>{button.click();button.click()});
 await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toBeVisible();
 await app.close();app=await startLocalApplication({dataDirectory,port:0});await page.goto(app.launchUrl);await ensureProfile(page);
 await expect(page.locator('.resume').getByText('5º ano A fictício',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Continuar planejamento'}).click();
 await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toBeVisible();
 await page.getByRole('button',{name:'Turmas',exact:true}).click();
 await expect(page.getByRole('listitem')).toHaveCount(1);
});
test('falha real de gravação retém valores e permite tentar novamente',async({page})=>{
 await fillClass(page,'5º ano B fictício');
 const {DatabaseSync}=await import('node:sqlite');
 const blocker=new DatabaseSync(join(dataDirectory,'planejatech.sqlite3'));
 try{
  blocker.exec('BEGIN IMMEDIATE');
  await page.getByRole('button',{name:'Salvar e continuar'}).click();
  await expect(page.getByRole('alert')).toContainText('Não foi possível confirmar a gravação');
  await expect(page.getByLabel('Nome da turma')).toHaveValue('5º ano B fictício');
  await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toHaveCount(0);
  blocker.exec('ROLLBACK');
  await page.getByRole('button',{name:'Salvar e continuar'}).click();
  await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toBeVisible();
 }finally{try{blocker.exec('ROLLBACK')}catch{}blocker.close();}
});
test('campo vazio explica correção em português e saída cancelada preserva formulário',async({page})=>{
 await fillClass(page,'');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await expect(page.getByRole('alert')).toContainText('Preencha nome da turma');
 await page.getByLabel('Nome da turma').fill('Turma fictícia');
 await page.getByRole('button',{name:'Voltar',exact:true}).click();
 await expect(page.getByRole('alertdialog')).toBeVisible();
 await page.getByRole('button',{name:'Cancelar'}).click();
 await expect(page.getByLabel('Nome da turma')).toHaveValue('Turma fictícia');
});
test('duas instâncias na mesma sessão do navegador permanecem autenticadas',async({page,context})=>{
 const otherDir=await mkdtemp(join(tmpdir(),'planeja-browser-second-'));
 let other,otherPage;
 try{
  other=await startLocalApplication({dataDirectory:otherDir,port:0});otherPage=await context.newPage();await otherPage.goto(other.launchUrl);await ensureProfile(otherPage);
  await expect(otherPage.getByRole('button',{name:'Começar planejamento'})).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeEnabled();
  await otherPage.reload();
  await expect(otherPage.getByRole('button',{name:'Começar planejamento'})).toBeEnabled();
 }finally{await otherPage?.close();await other?.close();await rm(otherDir,{recursive:true,force:true});}
});

test('enquadramento de outra origem loopback é recusado por CSP',async({page})=>{
 const {createServer}=await import('node:http');
 const outer=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Fixture de enquadramento</title><iframe title="Tentativa de enquadramento" src="'+app.address+'/"></iframe>')});
 await new Promise((resolve,reject)=>{outer.once('error',reject);outer.listen(0,'127.0.0.1',resolve)});
 const warnings=[];page.on('console',m=>warnings.push(m.text()));
 try{
  await page.goto('http://127.0.0.1:'+outer.address().port,{waitUntil:'load'});
  await expect.poll(()=>warnings.some(m=>/frame-ancestors|X-Frame-Options|refused to frame/i.test(m))).toBe(true);
  await expect(page.frameLocator('iframe').getByRole('heading',{name:'Olá, Docente QA!'})).toHaveCount(0);
 }finally{await page.goto('about:blank');await new Promise(resolve=>{outer.close(resolve);outer.closeAllConnections()});}
});
