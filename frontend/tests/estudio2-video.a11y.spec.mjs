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

// EC04 accessible progress and cancel state on actual local composition.
// No encoder replacement, fake completion, or UVD navigation-label changes.
test('vídeo: progresso sem roubar foco, cancelar por teclado e preservar revisão sem cópia parcial',async({page})=>{
 test.setTimeout(90000);const h=await fixture(page);
 try{
  const p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Composição acessível QA',age:'infantil-3',kind:'video',theme:'História fictícia',objectives:'Explorar',scenes:[{id:id(),text:'Cena fictícia',duration:8,background:'forest',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]}});
  await h.api(e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision});
  const accepted=await h.api(e,{action:'get',projectId:p.id});
  await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
  // At 390 px the actual navigation starts collapsed. Open and select it by
  // keyboard, as a teacher would, without forcing visibility or bypassing UI.
  const menu=page.getByRole('button',{name:'Menu de navegação'}),nav=page.getByRole('navigation',{name:'Menu principal'});
  await expect(menu).toBeVisible();await expect(menu).toHaveAttribute('aria-expanded','false');await expect(nav).toBeHidden();
  await visibility(menu);await page.keyboard.press('Enter');await expect(menu).toHaveAttribute('aria-expanded','true');await expect(nav).toBeVisible();
  const studioEntry=nav.getByRole('button',{name:'Estúdio Criativo',exact:true});await studioEntry.focus();await expect(studioEntry).toBeFocused();await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('aria-expanded','false');await expect(nav).toBeHidden();
  await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
  await page.getByRole('button',{name:'Abrir Composição acessível QA',exact:true}).click();await page.getByRole('button',{name:'Vídeo',exact:true}).click();
  const panel=page.getByRole('region',{name:'Vídeo do projeto',exact:true}),format=panel.getByLabel('Formato do vídeo',{exact:true});
  const available=await format.locator('option').evaluateAll(os=>os.filter(o=>!o.disabled).map(o=>o.value));
  const selected=available.includes('mp4-avc-aac')?'mp4-avc-aac':'webm-vp8-opus';expect(available).toContain(selected);await format.selectOption(selected);
  const compose=panel.getByRole('button',{name:'Compor vídeo',exact:true});await visibility(compose);await page.keyboard.press('Enter');
  const cancel=panel.getByRole('button',{name:'Cancelar composição',exact:true});await expect(cancel).toBeVisible();
  await expect(panel.getByRole('progressbar',{name:'Progresso da composição'})).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('Compondo');
  await visibility(cancel);await expect.poll(()=>panel.getByRole('progressbar',{name:'Progresso da composição'}).evaluate(el=>Number(el.value))).toBeGreaterThan(0);
  await expect(cancel).toBeFocused();await page.keyboard.press('Enter');
  await expect(panel.getByRole('status')).toContainText('Composição cancelada');
  await expect(panel.getByRole('progressbar')).toHaveCount(0);
  await expect(panel.getByRole('button',{name:'Salvar cópia',exact:true})).toHaveCount(0);
  const resume=panel.getByRole('button',{name:'Retomar composição',exact:true});await expect(resume).toBeVisible();await visibility(resume);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(await h.api(e,{action:'get',projectId:p.id})).toEqual(accepted);
  const jobs=await h.api(e,{action:'jobs',projectId:p.id,limit:10});expect(jobs).toHaveLength(1);expect(jobs[0].status).toBe('cancelled');expect(jobs[0].result).toBeNull();
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(audit.passes.length).toBeGreaterThan(0);expect(audit.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await test.info().attach('video-cancel-mobile',{body:await page.screenshot(),contentType:'image/png'});
 }finally{await h.close();}
});
