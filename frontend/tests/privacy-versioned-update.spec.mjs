import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../../src/runtime/database.mjs';

const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
for(const width of [390,1200])test('new fixture version requires acceptance even with same terms — '+width,async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-update-terms-browser-'));let app;
 const launch=async code=>{await app?.close();app=await startLocalApplication({dataDirectory:dir,requireAssets:true,versionedTermsFixture:release(code)});await page.goto(app.launchUrl)};
 const receipts=()=>{const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare('SELECT version_code FROM release_terms_acceptances ORDER BY seq').all().map(x=>x.version_code)}finally{db.close()}};
 try{
  await page.setViewportSize({width,height:800});
  await launch(100042);await expect(page.getByRole('heading',{name:'Antes de começar'})).toBeVisible();await expect(page.getByText('6.5.100042-fixture',{exact:true})).toBeVisible();
  const checkbox=page.getByRole('checkbox',{name:/Li e aceito/});await expect(checkbox).not.toBeChecked();await checkbox.check();
  await page.getByRole('button',{name:'Aceitar e cadastrar meu perfil'}).click();
  await page.getByLabel('Nome completo para os documentos').fill('Docente Fictício QA');
  await page.getByLabel('Como prefere ser chamado(a)').fill('QA');
  await page.getByRole('button',{name:'Salvar perfil'}).click();await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();expect(receipts()).toEqual([100042]);
  await launch(100042);await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();expect(receipts()).toEqual([100042]);
  await launch(100043);await expect(page.getByRole('heading',{name:'Antes de continuar'})).toBeVisible();
  await expect(page.getByText('6.5.100043-fixture',{exact:true})).toBeVisible();await expect(checkbox).not.toBeChecked();
  await expect(page.getByRole('button',{name:'Aceitar e voltar ao meu Estúdio'})).toBeDisabled();
  await expect(page.getByRole('navigation',{name:'Menu principal'})).toHaveCount(0);
  await page.getByRole('button',{name:'Não aceito — sair'}).click();await expect(page.getByRole('heading',{name:'Você escolheu não aceitar'})).toBeVisible();expect(receipts()).toEqual([100042]);
  await launch(100043);await expect(page.getByRole('heading',{name:'Antes de continuar'})).toBeVisible();await expect(checkbox).not.toBeChecked();
  await checkbox.check();await page.getByRole('button',{name:'Aceitar e voltar ao meu Estúdio'}).click();
  await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();expect(receipts()).toEqual([100042,100043]);
  await launch(100043);await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
  await expect(page.getByTestId('app-version')).toHaveText('Versão 6.5.100043-fixture');
  expect(receipts()).toEqual([100042,100043]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 }finally{await app?.close();await rm(dir,{recursive:true,force:true})}
});
