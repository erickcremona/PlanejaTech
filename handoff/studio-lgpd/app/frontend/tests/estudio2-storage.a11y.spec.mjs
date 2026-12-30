import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';
test('aplicativo com acervo novo preserva navegação, foco e acessibilidade do estúdio legado',async({page})=>{
 const h=await fixture(page);
 try{
  expect(await h.api('/api/studio2',{action:'list'})).toEqual([]);
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  await test.info().attach('axe-results',{body:JSON.stringify(result),contentType:'application/json'});
  expect(result.violations.map(x=>({id:x.id,nodes:x.nodes.map(n=>n.target)}))).toEqual([]);
  expect(result.passes.length).toBeGreaterThan(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(()=>document.activeElement?.tagName)).not.toBe('BODY');
 }finally{await h.close()}
});
