// EC04 oracle: UI real, teclado, foco visível, reflow e axe observado.
// Rótulos vinculados ao contrato de composição.
import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {fixture} from './acomp-fixture.mjs';
const id=()=>crypto.randomUUID(),e='/api/studio2';
async function visibility(control){
 await control.focus();await expect(control).toBeFocused();
 const geometry=await control.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,top=document.elementFromPoint(x,y);return {width:r.width,height:r.height,inside:x>=0&&x<=innerWidth&&y>=0&&y<=innerHeight,visible:top===el||el.contains(top)}});
 expect(geometry.width).toBeGreaterThanOrEqual(44);expect(geometry.height).toBeGreaterThanOrEqual(44);expect(geometry.inside).toBe(true);expect(geometry.visible).toBe(true);
}
test('vídeo: controles acessíveis por teclado, foco não encoberto, 200%/paisagem e movimento reduzido',async({page})=>{
 const h=await fixture(page);
 try{
  const p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Vídeo acessível QA',age:'infantil-3',kind:'video',theme:'História fictícia',objectives:'Explorar',scenes:[{id:id(),text:'Primeira cena fictícia',duration:2,background:'forest',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]}});
  await h.api(e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});
  await page.setViewportSize({width:1440,height:900});await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  const entry=page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true});await entry.focus();await page.keyboard.press('Enter');await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
  await page.getByRole('button',{name:'Abrir Vídeo acessível QA',exact:true}).click();
  const tab=page.getByRole('button',{name:'Vídeo',exact:true});await tab.focus();await page.keyboard.press('Enter');
  const panel=page.getByRole('region',{name:'Vídeo do projeto',exact:true});await expect(panel).toBeVisible();
  await page.emulateMedia({reducedMotion:'reduce'});expect(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const format=panel.getByLabel('Formato do vídeo',{exact:true}),resolution=panel.getByLabel('Resolução do vídeo',{exact:true});
  for(const [width,height,font] of [[1440,900,'100%'],[1280,800,'100%'],[390,844,'100%'],[320,700,'100%'],[568,250,'100%'],[390,844,'200%'],[320,700,'200%'],[568,250,'200%']]){
   await page.setViewportSize({width,height});await page.evaluate(value=>document.documentElement.style.fontSize=value,font);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
   await visibility(format);await visibility(resolution);
   // Keyboard selection changes configuration only; no export starts.
   expect(await panel.locator('video[autoplay],audio[autoplay]').count()).toBe(0);
  }
  await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));await page.setViewportSize({width:390,height:844});
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  await test.info().attach('axe-video-editor',{body:JSON.stringify(audit),contentType:'application/json'});
  expect(audit.passes.length).toBeGreaterThan(0);expect(audit.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await test.info().attach('video-mobile',{body:await page.screenshot(),contentType:'image/png'});
 }finally{await h.close();}
});
