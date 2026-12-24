import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
test('primeira abertura obriga perfil e retoma saudação após reinício',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-perfil-browser-'));let app;
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toHaveCount(0);
  await page.getByRole('button',{name:'Salvar perfil'}).click();
  await expect(page.getByRole('alert')).toContainText('nome');
  await page.getByLabel('Nome completo para os documentos').fill('Docente Fictício');
  await page.getByLabel('Como prefere ser chamado(a)').fill('QA');
  await page.getByLabel('Tratamento nos documentos').selectOption('Docente');
  await page.getByRole('button',{name:'Salvar perfil'}).click();
  await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
  await app.close();app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Meu perfil'}).click();
  await expect(page.getByLabel('Nome completo para os documentos')).toHaveValue('Docente Fictício');
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
