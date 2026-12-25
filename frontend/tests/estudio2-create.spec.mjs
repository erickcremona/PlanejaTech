import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {fixture} from './acomp-fixture.mjs';
// Known static one-pixel RGBA PNG with no ancillary metadata (fictitious).
const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082','hex');
const sha=b=>createHash('sha256').update(b).digest('hex');

test('Estúdio 2.2: criação rápida e personagem livre offline, recusa, referência PNG e reabertura real',async({page})=>{
 const h=await fixture(page),external=[],ai=[];
 page.on('request',r=>{let u;try{u=new URL(r.url())}catch{return}if(!['http:','https:'].includes(u.protocol))return;if(u.hostname!=='127.0.0.1'&&u.hostname!=='localhost')external.push(r.url());if(['/api/assistant','/api/assistant-external','/api/chatgptplan'].includes(u.pathname)&&r.method()==='POST'&&r.postDataJSON()?.action!=='inspect')ai.push(u.pathname);});
 await page.route('**/*',route=>{const u=new URL(route.request().url());return ['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)?route.abort():route.continue();});
 try{
  await page.setViewportSize({width:1280,height:900});
  const nav=page.getByRole('navigation',{name:'Menu principal'});
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
  await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('Projeto fictício EC02');
  await page.getByLabel('Tema',{exact:true}).fill('Bosque fictício');
  await page.getByLabel('Faixa etária',{exact:true}).selectOption('infantil-3');
  await page.getByLabel('Objetivos pedagógicos',{exact:true}).fill('Cooperação e imaginação');
  await page.getByLabel('Tipo de projeto',{exact:true}).selectOption('kit');
  await page.getByRole('button',{name:'Criar proposta offline',exact:true}).click();
  const proposal=page.getByRole('region',{name:'Proposta offline',exact:true});await expect(proposal).toBeVisible();
  const first=await proposal.innerText();
  await proposal.getByRole('button',{name:'Outra proposta',exact:true}).click();
  await expect(proposal).not.toHaveText(first);
  await proposal.getByRole('button',{name:'Recusar proposta',exact:true}).click();
  await expect(proposal).toHaveCount(0);assertNoSaved(await h.api('/api/studio2',{action:'list'}));
  await page.getByRole('button',{name:'Criar proposta offline',exact:true}).click();
  await proposal.getByRole('button',{name:'Usar proposta',exact:true}).click();
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  let list=await h.api('/api/studio2',{action:'list'});expect(list).toHaveLength(1);
  const projectId=list[0].id,project=await h.api('/api/studio2',{action:'get',projectId});
  expect(project.reviewed).toBe(false);expect(project.draft.materials.length).toBeGreaterThanOrEqual(3);
  await page.getByLabel('Nome do personagem',{exact:true}).fill('Luna fictícia');
  await page.getByLabel('Como você imagina o personagem?',{exact:true}).fill('Raposa laranja, laço roxo e curiosa');
  await page.getByLabel('Estilo visual',{exact:true}).selectOption({label:'Aquarela infantil'});
  await page.getByRole('button',{name:'Criar proposta de personagem',exact:true}).click();
  const character=page.getByRole('region',{name:'Prévia para aprovação',exact:true});await expect(character).toBeVisible();
  const firstChar=await character.innerText();
  await character.getByRole('button',{name:'Outra proposta',exact:true}).click();await expect(character).not.toHaveText(firstChar);
  await character.getByRole('button',{name:'Recusar proposta',exact:true}).click();await expect(character).toHaveCount(0);
  expect(await h.api('/api/studio2',{action:'get',projectId})).toEqual(project);
  await page.getByRole('button',{name:'Criar proposta de personagem',exact:true}).click();
  await page.getByLabel('Autorização da imagem',{exact:true}).selectOption('own');
  await page.getByLabel('Proveniência da imagem',{exact:true}).fill('Desenho próprio fictício');
  await page.getByLabel('Importar desenho de referência',{exact:true}).setInputFiles({name:'referencia.png',mimeType:'image/png',buffer:png});
  await expect(page.getByText('Imagem pronta para revisão',{exact:true})).toBeVisible();
  const assets=await h.api('/api/studio2/assets',{action:'list',projectId});
  expect(assets).toHaveLength(1);expect(assets[0].sha256).toBe(sha(png));expect(assets[0].status).toBe('ready');
  await character.getByRole('button',{name:'Usar personagem',exact:true}).click();
  await page.getByRole('button',{name:'Adicionar cena',exact:true}).click();
  await page.getByLabel('Personagem da cena 1',{exact:true}).selectOption({label:'Luna fictícia'});
  await page.getByRole('button',{name:'Adicionar slide',exact:true}).click();
  await page.getByLabel('Personagem do slide 1',{exact:true}).selectOption({label:'Luna fictícia'});
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  const saved=await h.api('/api/studio2',{action:'get',projectId}),c=saved.draft.characters[0];
  expect(c.approvedAssetId).toBe(assets[0].id);expect(saved.draft.scenes[0].characterVersionId).toBe(c.id);expect(saved.draft.slides[0].characterVersionId).toBe(c.id);expect(saved.reviewed).toBe(false);
  expect(external).toEqual([]);expect(ai).toEqual([]);
  await test.info().attach('desktop-studio2',{body:await page.screenshot(),contentType:'image/png'});
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
  await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
  await page.getByRole('button',{name:/Abrir .*Bosque fictício|Abrir .*Projeto fictício EC02/}).click();
  expect(await h.api('/api/studio2',{action:'get',projectId})).toEqual(saved);
  await expect(page.getByLabel('Personagem da cena 1',{exact:true})).toHaveValue(c.id);
  await expect(page.getByLabel('Personagem do slide 1',{exact:true})).toHaveValue(c.id);
  await page.getByRole('button',{name:'Voltar ao Estúdio',exact:true}).click();
  await expect(page.getByRole('button',{name:'Vídeos animados',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Explorar ideias criativas',exact:true})).toBeVisible();
 }finally{await h.close();}
});
function assertNoSaved(list){expect(list).toEqual([])}

test('gravação e aceite atrasados bloqueiam todos os controles mutantes até a revisão confirmada',async({page})=>{
 const h=await fixture(page);let release,arrived;
 try{
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  const click=name=>page.getByRole('button',{name,exact:true}).click(),label=name=>page.getByLabel(name,{exact:true});
  await click('Estúdio Criativo 2.2');await click('Criação rápida');await label('Título do projeto').fill('QA gravação lenta');await label('Tema').fill('Tema fictício');await label('Objetivos pedagógicos').fill('Objetivo');await click('Adicionar material');await label('Texto do material 1').fill('Texto preservado');await click('Adicionar cena');await label('Texto da cena 1').fill('Cena preservada');await click('Adicionar slide');await label('Título do slide 1').fill('Slide preservado');
  await label('Nome do personagem').fill('QA');await label('Como você imagina o personagem?').fill('Descrição fictícia');await click('Criar proposta de personagem');await click('Criar proposta offline');
  const holdAction=async(action,clickName,inspect)=>{
   let signal,continued,matched=false;arrived=new Promise(r=>signal=r);const hold=new Promise(r=>release=r),resumed=new Promise(r=>continued=r);
   const handler=async route=>{if(route.request().postDataJSON()?.action!==action){await route.continue();return;}matched=true;signal();await hold;try{await route.continue();}finally{continued();}};
   await page.route('**/api/studio2',handler);
   try{await click(clickName);await arrived;await inspect();}finally{release();if(matched)await resumed;await page.unroute('**/api/studio2',handler);release=null;}
  };
  await holdAction('save','Guardar rascunho',async()=>{
   for(const name of ['Título do projeto','Texto do material 1','Texto da cena 1','Personagem da cena 1','Título do slide 1','Personagem do slide 1','Nome na proposta','Descrição na proposta'])await expect(label(name)).toBeDisabled();
   for(const name of ['Guardar rascunho','Adicionar material','Adicionar cena','Adicionar slide','Voltar ao Estúdio','Biblioteca de projetos'])await expect(page.getByRole('button',{name,exact:true})).toBeDisabled();
   const proposal=page.getByRole('region',{name:'Proposta offline',exact:true});for(const name of ['Outra proposta','Recusar proposta','Usar proposta'])await expect(proposal.getByRole('button',{name,exact:true})).toBeDisabled();
   await test.info().attach('pending-save-controls',{body:await page.screenshot(),contentType:'image/png'});
  });
  await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const summary=(await h.api('/api/studio2',{action:'list'}))[0],saved=await h.api('/api/studio2',{action:'get',projectId:summary.id});expect(saved.draft.materials[0].text).toBe('Texto preservado');
  expect(saved.draft.scenes[0].text).toBe('Cena preservada');expect(saved.draft.slides[0].title).toBe('Slide preservado');
  await expect(label('Texto do material 1')).toBeEnabled();await label('Conferi o projeto para uso pedagógico').check();
  await holdAction('approve','Confirmar revisão',async()=>{
    await expect(label('Texto do material 1')).toBeDisabled();await expect(label('Personagem da cena 1')).toBeDisabled();await expect(label('Conferi o projeto para uso pedagógico')).toBeDisabled();
    await test.info().attach('pending-approval-controls',{body:await page.screenshot(),contentType:'image/png'});
  });
  await expect(page.getByText('Revisão confirmada.',{exact:true})).toBeVisible();
  const approved=await h.api('/api/studio2',{action:'get',projectId:summary.id});expect(approved.reviewed).toBe(true);expect(approved.draft).toEqual(saved.draft);
 }finally{release?.();await h.close();}
});
