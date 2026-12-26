// PROPOSTA RED EC05; no browser mocks, labels reconciled before freeze.
import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';
const id=()=>crypto.randomUUID(),e='/api/studio2';
async function visibleFocus(control){await control.focus();await expect(control).toBeFocused();const box=await control.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,top=document.elementFromPoint(x,y);return {width:r.width,height:r.height,inside:x>=0&&x<innerWidth&&y>=0&&y<innerHeight,clear:top===el||el.contains(top)}});expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);expect(box.inside).toBe(true);expect(box.clear).toBe(true);}
test('modo aula acessível: teclado, foco real, tela reduzida, 200% e sair sem áudio ativo',async({page})=>{
 const h=await fixture(page);
 try{
  const p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Slides acessíveis QA',kind:'slides',age:'infantil-3',theme:'História fictícia',objectives:'Imaginação',scenes:[],slides:['Primeiro slide acessível','Segundo slide acessível'].map((title,i)=>({id:id(),title,text:'Texto fictício claro',imageAssetId:null,characterVersionId:null,videoAssetId:null,audioAssetId:null,transition:i?'fade':'none',duration:60,question:''})),tracks:[],characters:[],materials:[]}});
  await h.api(e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});
  await page.setViewportSize({width:1440,height:900});await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();const entry=page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true});await entry.focus();await page.keyboard.press('Enter');await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();await page.getByRole('button',{name:'Abrir Slides acessíveis QA',exact:true}).click();
  const tab=page.getByRole('button',{name:'Apresentação',exact:true});await tab.focus();await page.keyboard.press('Enter');const panel=page.getByRole('region',{name:'Apresentação de slides',exact:true});
  const enter=panel.getByRole('button',{name:'Iniciar apresentação',exact:true});await enter.focus();await page.keyboard.press('Enter');
  const mode=page.getByRole('region',{name:'Modo aula',exact:true});await expect(mode).toBeVisible();await expect(mode.getByRole('heading',{name:'Primeiro slide acessível',exact:true})).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});expect(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const next=mode.getByRole('button',{name:'Próximo slide',exact:true}),back=mode.getByRole('button',{name:'Slide anterior',exact:true}),exit=mode.getByRole('button',{name:'Encerrar apresentação',exact:true});
  await next.focus();await page.keyboard.press('Enter');await expect(mode.getByRole('heading',{name:'Segundo slide acessível',exact:true})).toBeVisible();
  for(const [width,height,font] of [[1440,900,'100%'],[1280,800,'100%'],[390,844,'100%'],[320,700,'100%'],[568,250,'100%'],[390,844,'200%'],[320,700,'200%'],[568,250,'200%']]){
   await page.setViewportSize({width,height});await page.evaluate(v=>document.documentElement.style.fontSize=v,font);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await visibleFocus(back);await visibleFocus(exit);
  }
  await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));await page.setViewportSize({width:390,height:844});
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();await test.info().attach('axe-modo-aula',{body:JSON.stringify(audit),contentType:'application/json'});expect(audit.passes.length).toBeGreaterThan(0);expect(audit.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await test.info().attach('slides-mobile',{body:await page.screenshot(),contentType:'image/png'});
  const full=mode.getByRole('button',{name:'Tela cheia',exact:true});
  if(await page.evaluate(()=>document.fullscreenEnabled)){
   await full.focus();await page.keyboard.press('Enter');await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
   await mode.getByRole('button',{name:'Sair da tela cheia',exact:true}).click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(false);
  }else{
   await expect(full).toBeDisabled();await expect(mode.getByText(/tela cheia indisponível/i)).toBeVisible();
  }
  await back.focus();await page.keyboard.press('Enter');await expect(mode.getByRole('heading',{name:'Primeiro slide acessível',exact:true})).toBeVisible();
  await exit.focus();await page.keyboard.press('Enter');await expect(mode).toHaveCount(0);await expect(enter).toBeFocused();expect(await page.locator('audio[autoplay],video[autoplay]').count()).toBe(0);
 }finally{await h.close();}
});
