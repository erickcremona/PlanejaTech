// DRAFT RED-only. Proposed labels bind to real new controls once EC03 begins.
// Axe output is attached, not a stub. No permission/network/mic is requested.
import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';

test('Estúdio áudio: teclado, diálogo de consentimento, foco, reflow e movimento reduzido',async({page})=>{
 await page.addInitScript(()=>{
  window.audioPermissionRequests=0;
  if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{window.audioPermissionRequests++;throw new DOMException('QA deny','NotAllowedError')}});
 });
 const h=await fixture(page);
 try{
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  const entry=page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true});await entry.focus();await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('Áudio acessível QA');
  await page.getByLabel('Tema',{exact:true}).fill('Experiência fictícia');
  await page.getByLabel('Tipo de projeto',{exact:true}).selectOption('video');
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  const audioTab=page.getByRole('button',{name:'Áudio',exact:true});await audioTab.focus();await page.keyboard.press('Enter');
  const panel=page.getByRole('region',{name:'Áudio do projeto',exact:true});await expect(panel).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});
  expect(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  for(const [width,height] of [[1440,900],[1280,800],[390,844],[320,700],[568,250]]){
   await page.setViewportSize({width,height});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
   for(const label of ['Gravar minha voz']){const control=panel.getByRole('button',{name:label,exact:true});await expect(control).toBeVisible();const rect=await control.boundingBox();expect(rect.height).toBeGreaterThanOrEqual(44);expect(rect.width).toBeGreaterThanOrEqual(44);}
   await expect(panel.getByLabel('Importar WAV autorizado',{exact:true})).toBeEnabled();
  }
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
  const record=panel.getByRole('button',{name:'Gravar minha voz',exact:true});
  await record.focus();await page.keyboard.press('Enter');
  const consent=panel.getByRole('dialog',{name:'Permitir gravação de voz',exact:true});
  await expect(consent).toBeVisible();expect(await page.evaluate(()=>window.audioPermissionRequests)).toBe(0);
  expect(await consent.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  for(let i=0;i<6;i++){await page.keyboard.press('Tab');expect(await consent.evaluate(el=>el.contains(document.activeElement))).toBe(true);}
  await page.keyboard.press('Shift+Tab');expect(await consent.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  const modalAxe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  await test.info().attach('axe-audio-consent',{body:JSON.stringify(modalAxe),contentType:'application/json'});
  expect(modalAxe.passes.length).toBeGreaterThan(0);expect(modalAxe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await page.keyboard.press('Escape');await expect(consent).toHaveCount(0);await expect(record).toBeFocused();
  expect(await page.evaluate(()=>window.audioPermissionRequests)).toBe(0);
  expect(await panel.locator('audio[autoplay]').count()).toBe(0);
  const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  await test.info().attach('axe-audio-editor',{body:JSON.stringify(axe),contentType:'application/json'});
  expect(axe.passes.length).toBeGreaterThan(0);expect(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await test.info().attach('audio-mobile',{body:await page.screenshot(),contentType:'image/png'});
 }finally{await h.close()}
});
