import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';
test('assistente criativo em mobile estreito, teclado, foco e movimento reduzido',async({page})=>{
 const h=await fixture(page);
 try{
  await page.setViewportSize({width:360,height:740});await page.emulateMedia({reducedMotion:'reduce'});
  await h.api('/api/assistant-external',{action:'save',operationId:crypto.randomUUID(),revision:0,provider:'openai',model:'gpt-6.1-terra',enabled:true,budgetMicros:1000000000});
  await page.reload();
  const menu=page.getByRole('navigation',{name:'Menu principal'}),button=menu.getByRole('button',{name:'Estúdio Criativo',exact:true});
  if(!await button.isVisible())await page.getByRole('button',{name:"Menu de navegação"}).click();
  await button.click();await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('EC06 A11y fictício');await page.getByLabel('Tema',{exact:true}).fill('Papel');
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const a=page.getByRole('region',{name:'Assistente criativo',exact:true});await expect(a).toBeVisible();
  await a.getByLabel('Tipo de proposta').selectOption('character');await a.getByLabel('Descreva sua ideia').fill('Girafa de papel fictícia');
  const invoke=a.getByRole('button',{name:'Preparar consulta'});await invoke.focus();await page.keyboard.press('Enter');
  const d=page.getByRole('dialog',{name:'Autorizar consulta de IA'});await expect(d).toBeVisible();
  const controls=d.getByRole('button');for(let i=0;i<await controls.count();i++){const b=await controls.nth(i).boundingBox();expect(b.width).toBeGreaterThanOrEqual(44);expect(b.height).toBeGreaterThanOrEqual(44);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  await test.info().attach('ec06-axe',{body:JSON.stringify(results),contentType:'application/json'});expect(results.violations).toEqual([]);
  await page.keyboard.press('Escape');await expect(d).toHaveCount(0);await expect(invoke).toBeFocused();
  await page.setViewportSize({width:568,height:250});await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  await expect(invoke).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }finally{await h.close()}
});
