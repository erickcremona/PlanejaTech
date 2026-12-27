import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../../src/runtime/database.mjs';

for(const width of [390,1200])test('entrada legal explícita, recusa, releitura e cadastro — '+width,async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-lg02-browser-'));let app;
 try{
  await page.setViewportSize({width,height:800});app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await expect(page.getByRole('heading',{name:'Antes de começar'})).toBeVisible();
  const check=page.getByRole('checkbox',{name:/Li e aceito os Termos/}),next=page.getByRole('button',{name:'Aceitar e cadastrar meu perfil'});
  await expect(check).not.toBeChecked();await expect(next).toBeDisabled();
  await page.getByRole('button',{name:/Termos de uso ·/}).click();await expect(page.getByRole('dialog')).toContainText('MINUTA');await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:/Termos de uso ·/})).toBeFocused();
  await page.getByRole('button',{name:'Não aceito — sair'}).click();
  await expect(page.getByRole('heading',{name:'Você escolheu não aceitar'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toHaveCount(0);
  await page.getByRole('button',{name:'Direitos e contato'}).click();await expect(page.getByRole('dialog')).toContainText('canal');await page.keyboard.press('Escape');
  await page.reload();await expect(check).not.toBeChecked();await expect(next).toBeDisabled();
  await check.check();await next.click();await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();
  await page.getByLabel('Nome completo para os documentos').fill('Docente QA Fictício');await page.getByLabel('Como prefere ser chamado(a)').fill('QA');await page.getByRole('button',{name:'Salvar perfil'}).click();
  await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
test('perfil legado reaceita sem editar dados',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-lg02-legacy-browser-'));let app;
 try{
  const db=openDatabase(dir,{migrations:studioMigrations.slice(0,25)});
  db.exec("INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,1,'Docente Fictício','QA','Docente','',0)");db.close();
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await expect(page.getByText('Seus dados continuam no dispositivo.')).toBeVisible();
  await page.getByRole('checkbox',{name:/Li e aceito/}).check();await page.getByRole('button',{name:'Aceitar e voltar ao meu Estúdio'}).click();
  await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
