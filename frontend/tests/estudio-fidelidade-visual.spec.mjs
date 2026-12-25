import {test,expect} from '@playwright/test';import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import {writeFile} from 'node:fs/promises';
const screens=[['students','Alunos','01-alunos'],['diary','Diário de classe','07-diario-chamada'],['reports','Relatórios','10-relatorios'],['agenda','Agenda','11-agenda'],['materials','Materiais','12-materiais']];
const sizes=[[1333,646],[1280,720],[1024,768],[390,844]];
const measure=(page,ref)=>page.evaluate(reference=>{const get=q=>{const e=document.querySelector(q);if(!e)return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return {x:r.x,w:r.width,h:r.height,font:c.fontSize,bg:c.backgroundColor,radius:c.borderRadius}};return {canvas:get('html'),sidebar:get(reference?'.sidebar':'.studio-sidebar'),heading:get('h1'),panel:get('.panel'),input:get('.field input'),scroll:document.documentElement.scrollWidth,width:innerWidth}},ref);
test('telas Estúdio: referência v5, geometria, capturas pareadas, axe, reflow e reduzir movimento',async({page,browser},info)=>{
 test.setTimeout(180000);const h=await fixture(page),referenceCtx=await browser.newContext({offline:true,locale:'pt-BR'}),ref=await referenceCtx.newPage();const proof=[];let external=0;
 try{
  await ref.goto(pathToFileURL(resolve('../references/propostas/estudio-acompanhamento-v1/visual/Estudio-v5-aprovado.html')).href);
  const cls=await h.api('/api/classes',{operationId:crypto.randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'5º ano A',subjectName:'Matemática'});
  for(let i=1;i<=6;i++)await h.student(cls,'Estudante fictício '+String(i).padStart(2,'0'),i);
  await page.reload();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  const origin=new URL(page.url()).origin;page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)external++});
  const nav=page.getByRole('navigation',{name:'Menu principal'}),act=async a=>{await ref.locator('[data-action="'+a+'"]').first().click();await ref.waitForTimeout(130)};
  const chooseNav=async label=>{if(!await nav.isVisible())await page.getByRole('button',{name:'Menu de navegação'}).click();await nav.getByRole('button',{name:label,exact:true}).click()};
  for(const comfort of [false,true]){
   await chooseNav('Configurações');await page.getByLabel('Componentes confortáveis').setChecked(comfort);await page.getByLabel('Reduzir animações').check();await act('settings');const refComfort=ref.locator('#comfort');await refComfort.setChecked(comfort);
   for(const [action,label,name] of screens){
    await chooseNav(label);await act(action);
    const selection=page.getByLabel('Turma',{exact:true});if(await selection.count())await selection.selectOption(cls.classId+'|'+cls.subjectId);
    if(action==='diary'){await page.getByLabel('Data da aula').fill('2027-02-10');if(!comfort)await page.getByRole('button',{name:'Iniciar chamada',exact:true}).click();await expect(page.getByText('Estudante fictício 01',{exact:true})).toBeVisible();await expect(page.getByLabel('Ocorrência do dia')).toBeVisible()}
    await page.waitForTimeout(170);
    for(const [width,height] of sizes){await page.setViewportSize({width,height});await ref.setViewportSize({width,height});
     await page.evaluate(()=>scrollTo(0,0));await ref.evaluate(()=>scrollTo(0,0));
     const [a,b]=await Promise.all([measure(page,false),measure(ref,true)]);
     expect(a.scroll).toBeLessThanOrEqual(width+1);expect(a.canvas.bg).toBe(b.canvas.bg);expect(a.sidebar.bg).toBe(b.sidebar.bg);expect(Math.abs(a.sidebar.w-b.sidebar.w)).toBeLessThanOrEqual(1);expect(Math.abs(a.heading.x-b.heading.x)).toBeLessThanOrEqual(2);expect(Math.abs(a.panel.x-b.panel.x)).toBeLessThanOrEqual(2);expect(a.panel.bg).toBe(b.panel.bg);expect(a.panel.radius).toBe(b.panel.radius);
     if(action==='students'||action==='diary'){const y=await page.locator('.acomp-filter .field input,.acomp-filter .field select').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().top));if(width>780&&y.length>=2)expect(Math.abs(y[0]-y[1])).toBeLessThanOrEqual(1)}
     const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze(),violations=axe.violations.map(x=>({id:x.id,nodes:x.nodes.map(n=>n.target)}));
     proof.push({name,width,height,comfort,actual:a,reference:b,violations});expect(violations).toEqual([]);
     if(!comfort&&(width===1280||width===390)){await page.screenshot({path:info.outputPath(name+'-actual-'+width+'.png'),fullPage:true,animations:'disabled'});await ref.screenshot({path:info.outputPath(name+'-reference-'+width+'.png'),fullPage:true,animations:'disabled'});}
    }
   }
  }
  await page.setViewportSize({width:1280,height:720});await nav.getByRole('button',{name:'Alunos',exact:true}).click();await page.getByLabel('Turma',{exact:true}).selectOption(cls.classId+'|'+cls.subjectId);await page.getByRole('button',{name:'Ver ficha de Estudante fictício 01'}).click();await page.getByRole('heading',{name:'Ficha individual'}).waitFor();await page.screenshot({path:info.outputPath('ficha-actual-1280.png'),fullPage:true,animations:'disabled'});await act('students');await act('d:student-history:100');await ref.setViewportSize({width:1280,height:720});await ref.screenshot({path:info.outputPath('ficha-reference-1280.png'),fullPage:true,animations:'disabled'});
  for(const tab of ['Visão geral','Frequência','Avaliações','Acompanhamento','Relatório institucional']){await page.getByRole('button',{name:tab,exact:true}).click();const a=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();expect(a.violations.map(x=>({id:x.id,nodes:x.nodes.map(n=>n.target)}))).toEqual([])}
  expect(external).toBe(0);
 }finally{await writeFile(info.outputPath('visual-measurements.json'),JSON.stringify(proof,null,2));await referenceCtx.close();await h.close()}
});
