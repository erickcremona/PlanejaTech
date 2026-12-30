import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';

test('Estúdio 2.2: teclado, axe real, tamanhos de tela e foco com proposta livre',async({page})=>{
 const h=await fixture(page);
 try{
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  const entry=page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true});await entry.focus();await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  const title=page.getByLabel('Título do projeto',{exact:true});await title.fill('Projeto QA acessível');
  await page.getByLabel('Tema',{exact:true}).fill('Bosque fictício');
  await page.getByLabel('Objetivos pedagógicos',{exact:true}).fill('Brincar e imaginar');
  await page.getByRole('button',{name:'Criar proposta offline',exact:true}).click();
  const proposal=page.getByRole('region',{name:'Proposta offline',exact:true});await expect(proposal).toBeVisible();
  for(const [width,height] of [[1280,900],[390,844],[320,700],[568,250]]){
   await page.setViewportSize({width,height});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
   await expect(proposal.getByRole('button',{name:'Recusar proposta',exact:true})).toBeVisible();
  }
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  await test.info().attach('axe-results',{body:JSON.stringify(axe),contentType:'application/json'});
  expect(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  expect(axe.passes.length).toBeGreaterThan(0);
  const reject=proposal.getByRole('button',{name:'Recusar proposta',exact:true});await reject.focus();
  const rect=await reject.boundingBox();expect(rect.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');await expect(proposal).toHaveCount(0);
  expect(await page.evaluate(()=>document.activeElement?.tagName)).not.toBe('BODY');
  await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement?.tagName)).not.toBe('BODY');
  await test.info().attach('mobile-studio2',{body:await page.screenshot(),contentType:'image/png'});
 }finally{await h.close();}
});
