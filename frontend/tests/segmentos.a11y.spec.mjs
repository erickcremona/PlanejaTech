import {test,expect} from '@playwright/test';import AxeBuilder from '@axe-core/playwright';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {startLocalApplication} from '../../src/runtime/local-app.mjs';
for(const stage of ['infantil','medio'])test('etapa '+stage+' em janela estreita e axe',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-seg-a11y-'));const app=await startLocalApplication({dataDirectory:dir,port:0});
 try{await page.setViewportSize({width:390,height:700});await page.goto(app.launchUrl);await page.getByRole('button',{name:'Começar planejamento'}).click();await page.getByLabel('Segmento de ensino').selectOption(stage);
 const label=stage==='infantil'?'Grupo etário':'Ano / série';await page.getByLabel(label).focus();await expect(page.getByLabel(label)).toBeFocused();
 const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();await test.info().attach('axe-results',{body:JSON.stringify(result),contentType:'application/json'});expect(result.violations).toEqual([]);expect(result.passes.length).toBeGreaterThan(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 }finally{await app.close();await rm(dir,{recursive:true,force:true})}
});
