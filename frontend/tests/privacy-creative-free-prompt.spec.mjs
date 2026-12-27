import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {openCreativeAssistant} from '../../src/modules/estudio2/ai-proposals.mjs';
import {ensureProfile} from './profile-fixture.mjs';
// UI integration with genuine domain handler and in-process fictitious plan
// transport. Route is test-only; not an attestation of native/live HTTP.
test('free text UI previews exact plan payload and requires both confirmations anew',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-free-prompt-ui-'));let app,assistantStore;const calls=[],requests=[];
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});
  assistantStore=openCreativeAssistant(dir,{connection:()=>({enabled:true,mode:'plan',provider:'openai',model:'fixture-plan-a',lifecycle:'active',capabilities:{text:true},credits:'available',generationAvailable:true}),transport:{async generate(model,input){calls.push({model,input});return {kind:'text',description:input.description,alternative:'Explore formas e cores.',input:10,output:20}}}});
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==app.address&&!['data:','blob:'].includes(url.protocol))return route.abort();
   if(url.pathname!=='/api/studio2/ai'||route.request().method()!=='POST')return route.continue();
   const body=route.request().postDataJSON();if(body.action==='request')requests.push(body);
   try{return route.fulfill({status:200,json:await assistantStore.handle(body)})}catch(err){return route.fulfill({status:422,json:{error:err.code??'validation_error',field:err.field}})}
  });
  await page.goto(app.launchUrl);await ensureProfile(page);
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('CANARIO LOCAL NÃO ANEXAR');await page.getByLabel('Tema',{exact:true}).fill('Papel e cores');await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const panel=page.getByRole('region',{name:'Assistente criativo',exact:true}),modal=page.getByRole('dialog',{name:'Autorizar consulta de IA'});
  await expect(panel.getByLabel('Como criar a proposta')).toHaveValue('free');
  await panel.getByLabel('Descreva sua ideia').fill('Capivara de papel chamada Estrela');await panel.getByLabel('Estilo',{exact:true}).fill('Colagem');
  await panel.getByRole('button',{name:'Preparar consulta'}).click();await expect(modal).toBeVisible();
  const expected={type:'character',description:'Capivara de papel chamada Estrela',style:'Colagem',variant:0};
  await expect(modal.locator('pre')).toHaveText(JSON.stringify(expected));expect(calls).toHaveLength(0);expect(requests).toHaveLength(0);
  const send=modal.getByRole('button',{name:'Autorizar consulta'}),privacy=modal.getByLabel(/Conferi o conteúdo/),credits=modal.getByLabel(/Conferi a franquia/);
  await expect(send).toBeDisabled();await privacy.check();await expect(send).toBeDisabled();await credits.check();await expect(send).toBeEnabled();
  await modal.getByRole('button',{name:'Cancelar'}).click();expect(calls).toHaveLength(0);
  await panel.getByRole('button',{name:'Preparar consulta'}).click();await expect(privacy).not.toBeChecked();await expect(credits).not.toBeChecked();await privacy.check();await credits.check();await send.click();
  const proposal=panel.getByRole('region',{name:'Proposta de IA'});await expect(proposal).toBeVisible();expect(calls).toEqual([{model:{provider:'openai',id:'fixture-plan-a'},input:expected}]);expect(requests).toHaveLength(1);
  await proposal.getByRole('button',{name:'Outra proposta'}).click();await expect(privacy).not.toBeChecked();await expect(send).toBeDisabled();await privacy.check();await credits.check();await send.click();await expect(proposal).toBeVisible();expect(calls).toHaveLength(2);
  await proposal.getByRole('button',{name:'Recusar proposta'}).click();await expect(proposal).toHaveCount(0);
  await panel.getByLabel('Como criar a proposta').selectOption('catalog');await expect(panel.getByLabel('Tema neutro para consulta online')).toBeVisible();
  expect(JSON.stringify(calls)).not.toContain('CANARIO LOCAL');
 }finally{assistantStore?.close();await app?.close();await rm(dir,{recursive:true,force:true})}
});
