import {test,expect} from '@playwright/test';
import {createHash,randomUUID as id} from 'node:crypto';
import {fixture} from './acomp-fixture.mjs';

// Two distinct, validated 1x1 RGBA PNGs, generated locally for QA.
const pngA=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082','hex');
const pngB=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082','hex');
const sha=b=>createHash('sha256').update(b).digest('hex'),uri=b=>'data:image/png;base64,'+b.toString('base64');
const e='/api/studio2',a='/api/studio2/assets';
const attach=async(page,name,observation)=>{await test.info().attach(name,{body:JSON.stringify(observation),contentType:'application/json'});await test.info().attach(name+'-screen',{body:await page.screenshot({fullPage:true}),contentType:'image/png'});};
async function setup(page){
 const h=await fixture(page);
 try{
  let p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'QA imagens atrasadas',age:'infantil-3',kind:'kit',theme:'Fictício',objectives:'Imaginar',scenes:[],slides:[],tracks:[],characters:[]}});
  const original=async(bytes,provenance)=>{let r=await h.api(a,{action:'begin',operationId:id(),projectId:p.id,kind:'image',mime:'image/png',bytes:bytes.length,sha256:sha(bytes),authorization:'own',provenance});await h.api(a,{action:'append',assetId:r.id,offset:0,data:bytes.toString('base64')});return h.api(a,{action:'complete',assetId:r.id});};
  const old=await original(pngA,'Original A'),replacement=await original(pngB,'Original B');
  const character={id:id(),name:'Personagem QA',description:'Descrição fictícia',style:'Aquarela infantil',revision:1,approvedAssetId:old.id};
  p=await h.api(e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,characters:[character]}});
  const click=name=>page.getByRole('button',{name,exact:true}).click(),label=name=>page.getByLabel(name,{exact:true}),edit=()=>page.getByRole('combobox',{name:'Editar uma versão guardada',exact:true}),img=()=>page.getByRole('img',{name:'Desenho original autorizado para revisão'});
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir QA imagens atrasadas');
  return {h,p,old,replacement,character,click,label,edit,img};
 }catch(error){await h.close();throw error;}
}
async function delayedOld(page,old,{fail=false}={}){
 let entered,release,finished;
 const start=new Promise(r=>entered=r),hold=new Promise(r=>release=r),settled=new Promise(r=>finished=r);
 const handler=async route=>{const payload=route.request().postDataJSON();if(payload?.action==='read'&&payload?.assetId===old.id){entered();await hold;try{if(fail)await route.abort('failed');else await route.continue();}finally{finished();}return;}await route.continue();};
 await page.route('**/api/studio2/assets',handler);
 return {start,release,settled,done:()=>page.unroute('**/api/studio2/assets',handler)};
}
// Release the actual delayed local request, wait for its response and allow
// the browser to process the hash/React update. No synthetic successful data.
async function finishOld(page,delay,old,{fail=false}={}){
 const finished=fail?page.waitForEvent('requestfailed',{predicate:r=>r.postDataJSON()?.action==='read'&&r.postDataJSON()?.assetId===old.id}):page.waitForResponse(r=>r.request().postDataJSON()?.action==='read'&&r.request().postDataJSON()?.assetId===old.id);
 delay.release();const result=await finished;await delay.settled;
 if(!fail)await result.finished();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 // Give the one-pixel digest promise time to settle before an independent
 // explicit save; the persisted ID below is also an oracle.
 await page.waitForTimeout(350);
}
async function chooseReplacement(page){
 await page.getByText('Originais guardados (2)',{exact:true}).click();
 await page.getByRole('group',{name:'Original guardado Original B',exact:true}).getByRole('button',{name:'Usar original guardado',exact:true}).click();
}

test('última imagem escolhida vence a leitura anterior atrasada, inclusive ao guardar e reabrir',async({page})=>{
 const {h,p,old,replacement,character,click,label,edit,img}=await setup(page);const delay=await delayedOld(page,old);
 try{
  await expect(edit()).toBeEnabled();await edit().selectOption(character.id);await expect(label('Nome do personagem')).toHaveValue(character.name);await delay.start;
  await chooseReplacement(page);await expect(img()).toHaveAttribute('src',uri(pngB));
  await finishOld(page,delay,old);const observed=await img().getAttribute('src');
  await click('Criar proposta de personagem');await click('Usar personagem');await click('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const saved=await h.api(e,{action:'get',projectId:p.id}),latest=saved.draft.characters.at(-1);
  await attach(page,'ordem-imagem',{old:old.id,replacement:replacement.id,observedPreview:observed,approvedAssetId:latest.approvedAssetId});
  expect(saved.draft.characters[0]).toEqual(p.draft.characters[0]);expect(latest.id).not.toBe(character.id);expect(latest.revision).toBe(2);
  expect.soft(observed).toBe(uri(pngB));expect.soft(latest.approvedAssetId).toBe(replacement.id);
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();expect((await h.api(e,{action:'get',projectId:p.id})).draft.characters.at(-1).approvedAssetId).toBe(replacement.id);
 }finally{delay.release();await delay.done();await h.close();}
});

test('novo projeto não herda seleção, imagem, proposta e dados de origem de projeto anterior',async({page})=>{
 const {h,p,old,character,click,label,edit,img}=await setup(page);const delay=await delayedOld(page,old);
 try{
  await expect(edit()).toBeEnabled();await edit().selectOption(character.id);await expect(label('Nome do personagem')).toHaveValue(character.name);await delay.start;
  await label('Autorização da imagem').selectOption('own');await label('Proveniência da imagem').fill('Origem projeto anterior QA');
  await click('Criar proposta de personagem');await click('Criação rápida');await label('Título do projeto').fill('Projeto novo QA');await label('Tema').fill('Outro tema');
  await finishOld(page,delay,old);
  const observed={image:await img().count(),name:await label('Nome do personagem').inputValue(),proposal:await page.getByRole('region',{name:'Prévia para aprovação'}).count(),authorization:await label('Autorização da imagem').inputValue(),provenance:await label('Proveniência da imagem').inputValue()};
  await attach(page,'contexto-projeto',observed);
  expect.soft(observed).toEqual({image:0,name:'',proposal:0,authorization:'',provenance:''});expect(await h.api(e,{action:'get',projectId:p.id})).toEqual(p);
 }finally{delay.release();await delay.done();await h.close();}
});

test('falha tardia de leitura anterior não substitui imagem nem aviso da escolha posterior',async({page})=>{
 const {h,p,old,replacement,character,click,label,edit,img}=await setup(page);const delay=await delayedOld(page,old,{fail:true});
 try{
  await expect(edit()).toBeEnabled();await edit().selectOption(character.id);await expect(label('Nome do personagem')).toHaveValue(character.name);await delay.start;
  await chooseReplacement(page);await expect(img()).toHaveAttribute('src',uri(pngB));
  await finishOld(page,delay,old,{fail:true});await expect(img()).toHaveAttribute('src',uri(pngB));
  const errors=await page.getByRole('region',{name:'Seu personagem',exact:true}).getByRole('alert').allTextContents();
  await attach(page,'erro-obsoleto',{errors,currentPreview:await img().getAttribute('src')});expect(errors).toEqual([]);
  await click('Criar proposta de personagem');await click('Usar personagem');await click('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  expect((await h.api(e,{action:'get',projectId:p.id})).draft.characters.at(-1).approvedAssetId).toBe(replacement.id);
 }finally{delay.release();await delay.done();await h.close();}
});

test('uma referência ainda não lida ou falha não é aplicada implicitamente à nova versão',async({page})=>{
 const {h,p,old,character,click,label,edit}=await setup(page);const delay=await delayedOld(page,old,{fail:true});
 try{
  await expect(edit()).toBeEnabled();await edit().selectOption(character.id);await expect(label('Nome do personagem')).toHaveValue(character.name);await delay.start;
  // A solução pode permitir preparar o texto enquanto carrega, mas não
  // aplicar uma referência não conferida nem usar fallback silencioso.
  const proposal=page.getByRole('button',{name:'Criar proposta de personagem',exact:true});
  if(await proposal.isEnabled())await proposal.click();
  const use=page.getByRole('button',{name:'Usar personagem',exact:true});
  const applicableDuring=(await use.count())>0&&await use.isEnabled();
  await finishOld(page,delay,old,{fail:true});
  if(!await use.count()&&await proposal.isEnabled())await proposal.click();
  const applicableFailed=(await use.count())>0&&await use.isEnabled();
  await attach(page,'referencia-nao-conferida',{applicableDuring,applicableFailed});
  expect.soft(applicableDuring).toBe(false);expect.soft(applicableFailed).toBe(false);
  expect(await h.api(e,{action:'get',projectId:p.id})).toEqual(p);
 }finally{delay.release();await delay.done();await h.close();}
});

test('aplicar proposta preserva notas e materiais escritos manualmente e permite conferir conteúdo integral',async({page})=>{
 const {h,p,click,label}=await setup(page);
 try{
  await label('Notas do projeto').fill('Nota manual a preservar');await click('Adicionar material');await label('Título do material 1').fill('Material manual a preservar');await label('Texto do material 1').fill('Conteúdo manual a preservar');
  await click('Criar proposta offline');const proposal=page.getByRole('region',{name:'Proposta offline',exact:true});await expect(proposal).toBeVisible();
  // A proposta offline é apenas texto e deve expor a redação, não só o título.
  const preview=await proposal.innerText();expect.soft(preview).toContain('Crie uma pequena história');
  await proposal.getByRole('button',{name:'Usar proposta',exact:true}).click();
  const observed={notes:await label('Notas do projeto').inputValue(),materials:await page.getByRole('textbox',{name:/^Texto do material/}).evaluateAll(nodes=>nodes.map(n=>n.value))};
  await attach(page,'proposta-preserva-manual',observed);
  expect.soft(observed.notes).toContain('Nota manual a preservar');expect.soft(observed.materials).toContain('Conteúdo manual a preservar');
  await click('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const saved=await h.api(e,{action:'get',projectId:p.id});expect.soft(saved.draft.notes).toContain('Nota manual a preservar');expect(saved.draft.materials.some(m=>m.text==='Conteúdo manual a preservar')).toBe(true);
 }finally{await h.close();}
});

test('alterar contexto invalida proposta antiga do projeto e do personagem',async({page})=>{
 const {h,click,label}=await setup(page);
 try{
  await click('Criar proposta offline');const proposal=page.getByRole('region',{name:'Proposta offline',exact:true});await expect(proposal).toBeVisible();
  await label('Tema').fill('Tema novo QA');const use=proposal.getByRole('button',{name:'Usar proposta',exact:true});const oldProjectApplicable=(await use.count())>0&&await use.isEnabled();
  await label('Nome do personagem').fill('Personagem de antes');await label('Como você imagina o personagem?').fill('Criação fictícia');await click('Criar proposta de personagem');const char=page.getByRole('region',{name:'Prévia para aprovação',exact:true});await expect(char).toBeVisible();await label('Nome do personagem').fill('Personagem de agora');
  const cu=char.getByRole('button',{name:'Usar personagem',exact:true}),oldCharacterApplicable=(await cu.count())>0&&await cu.isEnabled();
  await attach(page,'contexto-proposta',{oldProjectApplicable,oldCharacterApplicable});expect.soft(oldProjectApplicable).toBe(false);expect(oldCharacterApplicable).toBe(false);
 }finally{await h.close();}
});

test('rótulos de versões distinguem o personagem mesmo quando nomes ou números coincidem e guardam UUIDs',async({page})=>{
 const {h,p,character,click,label}=await setup(page);
 try{
  const another={...character,id:id(),revision:2,description:'Versão atualizada fictícia'},sameNumber={...character,id:id(),description:'Outro personagem fictício com nome igual'};
  await h.api(e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,characters:[character,another,sameNumber]}});
  await click('Biblioteca de projetos');await click('Abrir QA imagens atrasadas');await click('Adicionar cena');await click('Adicionar slide');
  const opts=async name=>label(name).locator('option').evaluateAll(nodes=>nodes.filter(n=>n.value).map(n=>({value:n.value,text:n.textContent})));
  const scene=await opts('Personagem da cena 1'),slide=await opts('Personagem do slide 1');
  await label('Personagem da cena 1').selectOption(another.id);await label('Personagem do slide 1').selectOption(sameNumber.id);
  await attach(page,'versoes-distintas',{scene,slide});
  for(const list of [scene,slide]){expect.soft(new Set(list.map(o=>o.text)).size).toBe(3);expect.soft(list.find(o=>o.value===another.id).text).toContain('versão 2');}
  await click('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const saved=await h.api(e,{action:'get',projectId:p.id});expect(saved.draft.scenes[0].characterVersionId).toBe(another.id);expect(saved.draft.slides[0].characterVersionId).toBe(sameNumber.id);
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();expect(await h.api(e,{action:'get',projectId:p.id})).toEqual(saved);
 }finally{await h.close();}
});

test('galeria expressa abre o tipo real e atalhos da tela pequena preservam o rascunho e foco',async({page})=>{
 const h=await fixture(page);
 try{
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
  const gallery=page.getByRole('region',{name:'Criações disponíveis',exact:true});
  // Evidence of visible, callable choices, not decorative/disabled cards.
  expect.soft(await gallery.count()).toBe(1);
  if(await gallery.count()){
   for(const type of ['Kit pedagógico','Vídeo','Slides'])await expect(gallery.getByRole('button',{name:type,exact:true})).toBeEnabled();
   await gallery.getByRole('button',{name:'Slides',exact:true}).click();
   await expect(page.getByLabel('Tipo de projeto',{exact:true})).toHaveValue('slides');
  }else await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('QA atalhos e foco');await page.getByLabel('Tema',{exact:true}).fill('Fictício');
  await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
  const jump=page.getByRole('navigation',{name:'Seções do projeto',exact:true});
  await attach(page,'galeria-e-atalhos-mobile',{gallery:await gallery.count(),sections:await jump.count()});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(await jump.count()).toBe(1);
  const characters=jump.getByRole('button',{name:'Personagens',exact:true}),review=jump.getByRole('button',{name:'Revisão',exact:true});
  await characters.focus();await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:/Seu personagem/})).toBeFocused();
  await review.focus();await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:'Revisão',exact:true})).toBeFocused();
  await expect(page.getByLabel('Título do projeto',{exact:true})).toHaveValue('QA atalhos e foco');
  await expect(page.getByLabel('Tema',{exact:true})).toHaveValue('Fictício');
  await expect(page.getByRole('button',{name:'Guardar rascunho',exact:true})).toBeEnabled();
 }finally{await h.close();}
});
