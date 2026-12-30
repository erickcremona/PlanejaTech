import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../../src/runtime/database.mjs';

async function fixture(){
 const dir=await mkdtemp(join(tmpdir(),'planeja-catalog-entry-browser-'));let app;
 async function start(catalogOnly){await app?.close();app=await startLocalApplication({dataDirectory:dir,requireAssets:true,catalogOnly});return app}
 try{
  await start(false);
  const h={Origin:app.address,'Content-Type':'application/json'};
  const res=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  expect(res.status).toBe(200);const {sessionToken,csrfToken}=await res.json();
  const legal=await (await fetch(app.address+'/api/privacy',{headers:{Authorization:'Bearer '+sessionToken}})).json();
  const saved=await fetch(app.address+'/api/profile',{method:'POST',headers:{...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken},
   body:JSON.stringify({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}})});
  expect(saved.status).toBe(200);
 }catch(e){await app?.close();await rm(dir,{recursive:true,force:true});throw e}
 return {start,corrupt(){const db=openDatabase(dir,{migrations:studioMigrations});try{db.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run()}finally{db.close()}},close:async()=>{await app?.close();await rm(dir,{recursive:true,force:true})}};
}
for(const width of [390,1200])test('exclusive catalog hides all provider controls when accepted teacher profile is invalid — '+width,async({page})=>{
 const f=await fixture();const calls=[];
 try{
  f.corrupt();const app=await f.start(true);
  await page.setViewportSize({width,height:800});
  page.on('request',r=>{const u=new URL(r.url());if(u.origin===app.address&&['/api/chatgptplan','/api/modelcatalog'].includes(u.pathname))calls.push(r.method()+u.pathname)});
  await page.goto(app.launchUrl);
  const blocked=page.getByRole('heading',{name:'Seu perfil precisa de atenção'});
  await expect(blocked).toBeVisible();await expect(blocked).toBeFocused();
  await expect(page.getByRole('group',{name:'Forma de utilização da IA'})).toHaveCount(0);
  await expect(page.getByText(/Abra o PlanejaTech completo/)).toBeVisible();
  expect(calls).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
 }finally{await f.close()}
});
test('exclusive catalog 428 rechecks privacy without forbidden profile GET or repeating provider entry',async({page})=>{
 const f=await fixture();let wrongRoute=0,starts=0;
 try{
  const app=await f.start(true);
  page.on('request',r=>{const u=new URL(r.url());if(u.origin===app.address&&u.pathname==='/api/profile')wrongRoute++;
   if(u.origin===app.address&&u.pathname==='/api/chatgptplan'&&r.method()==='POST'&&r.postDataJSON()?.action==='start')starts++});
  await page.goto(app.launchUrl);
  await expect(page.getByRole('heading',{name:'Catálogo de IA — ensaio exclusivo'})).toBeVisible();
  const button=page.getByRole('button',{name:'Simular entrada com ChatGPT'});await expect(button).toBeEnabled();
  f.corrupt();
  await button.click();
  await expect(page.getByRole('heading',{name:'Seu perfil precisa de atenção'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Seu perfil precisa de atenção'})).toBeFocused();
  await expect(page.getByRole('group',{name:'Forma de utilização da IA'})).toHaveCount(0);
  expect(wrongRoute).toBe(0);expect(starts).toBe(1);
 }finally{await f.close()}
});
