import {test,expect} from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalApplication } from '../../src/runtime/local-app.mjs';
let app, dataDirectory;
test.beforeEach(async ({ page }) => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'planeja-browser-qa-'));
  app=await startLocalApplication({dataDirectory,port:0});
  await page.goto(app.launchUrl);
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
 await page.getByLabel('Disciplina').selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await expect(page.getByText('5º ano A fictício',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Turmas',exact:true}).click();
 await expect(page.getByText('5º ano A fictício',{exact:false})).toBeVisible();
});
test('conteúdo de nome é exibido literalmente, sem executar marcação ou carregar origem externa',async({page})=>{
 let external=0;
 const origin=new URL(app.launchUrl).origin;
 page.on('request',r=>{if(new URL(r.url()).origin!==origin&&!r.url().startsWith('data:'))external++});
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await page.getByLabel('Ano letivo').selectOption('2027');
 await page.getByLabel('Ano / série').selectOption('5');
 const text='<img src=x onerror=window.qaExecuted=1>';
 await page.getByLabel('Nome da turma').fill(text);
 await page.getByLabel('Disciplina').selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await expect(page.getByText(text,{exact:false})).toBeVisible();
 expect(await page.locator('img[onerror]').count()).toBe(0);
 expect(await page.evaluate(()=>window.qaExecuted)).toBeUndefined();
 expect(external).toBe(0);
});
