import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';import {ensureProfile} from './profile-fixture.mjs';
const sizes=[[1333,646],[1280,720],[1024,768],[390,844]];
async function inspect(page,controls,desktop){
 const measured=await page.evaluate(ids=>{
  const rects=ids.map(id=>{const e=document.getElementById(id);if(!e)return null;const {top,left,right,bottom}=e.getBoundingClientRect();return {top,left,right,bottom}});
  return {width:innerWidth,scroll:document.documentElement.scrollWidth,rects};
 },controls);
 expect(measured.scroll).toBeLessThanOrEqual(measured.width+1);
 expect(measured.rects.every(Boolean)).toBe(true);
 if(desktop&&measured.rects.length>1)expect(Math.max(...measured.rects.map(r=>r.top))-Math.min(...measured.rects.map(r=>r.top))).toBeLessThanOrEqual(1);
 if(!desktop&&measured.rects.length>1)expect(measured.rects[1].top).toBeGreaterThanOrEqual(measured.rects[0].bottom);
 const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
 expect(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
 // Attach the first real axe output for the isolated validator; all viewports
 // still execute and assert zero violations.
 if(!test.info().attachments.some(item=>item.name==='axe-results'))await test.info().attach('axe-results',{body:JSON.stringify(axe),contentType:'application/json'});
}
test('perfil, painel e catálogos: reflow, alinhamento, teclado e axe em 4 larguras',async({page},testInfo)=>{
 test.setTimeout(120000);const dir=await mkdtemp(join(tmpdir(),'planeja-estudio-a11y-'));let app;
 try{app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();
  for(const [width,height] of sizes){await page.setViewportSize({width,height});await inspect(page,['profile-display','profile-role'],width>780);await page.screenshot({path:testInfo.outputPath('perfil-'+width+'.png'),fullPage:true,animations:'disabled'});}
  await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement?.tagName)).not.toBe('BODY');
  const nav=page.getByRole('navigation',{name:'Menu principal'});const chooseNav=async label=>{if(!await nav.isVisible())await page.getByRole('button',{name:'Menu de navegação'}).click();await nav.getByRole('button',{name:label,exact:true}).click()};
  await ensureProfile(page);await chooseNav('Configurações');await page.getByLabel('Reduzir animações').check();
  for(const comfortable of [false,true]){
   await chooseNav('Configurações');await page.getByLabel('Componentes confortáveis').setChecked(comfortable);
   await chooseNav('Início');
   for(const [width,height] of sizes){await page.setViewportSize({width,height});await inspect(page,[],width>780);if(width>1120){const heights=await page.locator('.dashboard-columns').evaluateAll(rows=>rows.map(r=>[...r.children].map(c=>c.getBoundingClientRect().height)));for(const row of heights)expect(Math.max(...row)-Math.min(...row)).toBeLessThanOrEqual(1)}if(!comfortable)await page.screenshot({path:testInfo.outputPath('painel-'+width+'.png'),fullPage:true,animations:'disabled'});}
   await chooseNav('Cadastros');
   for(const [width,height] of sizes){await page.setViewportSize({width,height});await inspect(page,['catalog-group','catalog-search'],width>780);if(!comfortable)await page.screenshot({path:testInfo.outputPath('cadastros-'+width+'.png'),fullPage:true,animations:'disabled'});}
  }
  // Verify actual teacher form labels have aligned controls at the requested window sizes.
  await chooseNav('Início');await page.getByRole('button',{name:'Começar planejamento'}).click();
  for(const [width,height] of sizes){await page.setViewportSize({width,height});await inspect(page,['schoolYear','segment','grade'],width>780);}
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
