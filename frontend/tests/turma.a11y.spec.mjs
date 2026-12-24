import {ensureProfile} from './profile-fixture.mjs';
import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startLocalApplication } from '../../src/runtime/local-app.mjs';
let app, dataDirectory;
test.beforeEach(async ({ page }) => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'planeja-browser-qa-'));
  app=await startLocalApplication({dataDirectory,port:0});
  await page.goto(app.launchUrl);await ensureProfile(page);
});
test.afterEach(async () => {
  if(app) await app.close();
  if(dataDirectory) await rm(dataDirectory,{recursive:true,force:true});
  app=null;dataDirectory=null;
});
test('cadastro turma navegável por teclado e sem violações axe observadas',async({page})=>{
 await page.setViewportSize({width:768,height:620});await page.getByRole('button',{name:'Começar planejamento'}).click();
 const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 await test.info().attach('axe-results',{body:JSON.stringify(results),contentType:'application/json'});expect(results.violations).toEqual([]);expect(results.passes.length).toBeGreaterThan(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByLabel('Nome da turma').focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Buscar / adicionar Disciplina',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(page.getByLabel('Disciplina',{exact:true})).toBeFocused();
});

test('largura equivalente a 200% de zoom mantém leitura e navegação por teclado',async({page})=>{
 // Reflow em CSS pixels, não alegação de zoom real do navegador instalado.
 await page.setViewportSize({width:384,height:620});
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await expect(page.getByRole('heading',{name:'Turma e disciplina'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByLabel('Nome da turma').focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Buscar / adicionar Disciplina',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(page.getByLabel('Disciplina',{exact:true})).toBeFocused();
 const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 await test.info().attach('axe-results',{body:JSON.stringify(results),contentType:'application/json'});
 expect(results.violations).toEqual([]);expect(results.passes.length).toBeGreaterThan(0);
});
