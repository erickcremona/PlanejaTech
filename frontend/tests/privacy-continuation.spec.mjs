import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase,studioMigrations} from '../../src/runtime/database.mjs';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
async function appFixture(testInfo,{legacy=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'planeja-privacy-flow-'));
 if(legacy){const db=openDatabase(dir,{migrations:studioMigrations.slice(0,25)});try{db.exec("INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,1,'Docente Fictício','QA','Docente','',0)");}finally{db.close();}}
 let app;try{app=await startLocalApplication({dataDirectory:dir,requireAssets:true})}catch(e){await rm(dir,{recursive:true,force:true});throw e;}
 async function receipts(){const db=openDatabase(dir,{migrations:studioMigrations});try{return db.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n}finally{db.close()}}
 return {app,receipts,close:async()=>{await app.close();await rm(dir,{recursive:true,force:true})}};
}
for(const width of [390,1200])test('consent-to-profile keyboard focus and return to Terms — '+width,async({page},testInfo)=>{
 const f=await appFixture(testInfo);
 try{
  await page.setViewportSize({width,height:800});await page.goto(f.app.launchUrl);
  await page.getByRole('checkbox',{name:/Li e aceito/}).check();await page.getByRole('button',{name:'Aceitar e cadastrar meu perfil'}).click();
  await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeFocused();
  await page.keyboard.press('Tab');await expect(page.getByLabel('Nome completo para os documentos')).toBeFocused();
  await page.getByRole('button',{name:'Voltar aos Termos'}).click();
  await expect(page.getByRole('heading',{name:'Antes de começar'})).toBeFocused();
  await expect(page.getByRole('checkbox',{name:/Li e aceito/})).not.toBeChecked();expect(await f.receipts()).toBe(0);
 }finally{await f.close()}
});
test('legacy acceptance confirmed despite later load failure; retry does not send again',async({page},testInfo)=>{
 const f=await appFixture(testInfo,{legacy:true});let posts=0,blocked=0;
 try{
  page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/privacy/accept')posts++});
  await page.route('**/api/classes',async route=>{if(blocked++===0){await route.fulfill({status:503,contentType:'application/json',body:'{"error":"storage_unavailable"}'})}else await route.continue()});
  await page.goto(f.app.launchUrl);await page.getByRole('checkbox',{name:/Li e aceito/}).check();await page.getByRole('button',{name:'Aceitar e voltar ao meu Estúdio'}).click();
  await expect(page.getByRole('alert')).toContainText('Seu aceite foi registrado');expect(await f.receipts()).toBe(1);
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toHaveCount(0);
  await page.getByRole('button',{name:'Tentar abrir sem novo aceite'}).click();await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
  expect(posts).toBe(1);expect(await f.receipts()).toBe(1);
 }finally{await f.close()}
});
