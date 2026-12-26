import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
const studio='/api/studio2',ai='/api/studio2/ai';
async function open(page){
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
 await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
 await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
 await page.getByLabel('Título do projeto',{exact:true}).fill('Projeto fictício EC06');
 await page.getByLabel('Tema',{exact:true}).fill('Papel e cores');
 await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
 await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
}
test('IA consultiva opcional: consentimento, proposta fictícia editável, alternativa, recusa, aceite e reabertura',async({page})=>{
 const h=await fixture(page),outbound=[],generations=[];
 page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname))outbound.push(r.url());
 if(u.pathname===ai&&r.method()==='POST'&&r.postDataJSON()?.action==='request')generations.push(r.postDataJSON());});
 await page.route('**/*',r=>{const u=new URL(r.request().url());return ['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)?r.abort():r.continue()});
 try{
  await open(page);const first=(await h.api(studio,{action:'list'}))[0],projectId=first.id,old=await h.api(studio,{action:'get',projectId});
  const assistant=page.getByRole('region',{name:'Assistente criativo',exact:true});
  await expect(assistant.getByText(/IA desativada/i)).toBeVisible();
  expect(generations).toHaveLength(0);expect(await h.api(studio,{action:'get',projectId})).toEqual(old);
  await h.api('/api/assistant-external',{action:'save',operationId:crypto.randomUUID(),revision:0,provider:'openai',model:'gpt-6.1-terra',enabled:true,budgetMicros:1000000000});
  await page.reload();await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();await page.getByRole('button',{name:/Abrir .*Projeto fictício EC06/}).click();
  await expect(assistant.getByText(/simula|demonstração|ensaio/i).first()).toBeVisible();
  await assistant.getByLabel('Tipo de proposta').selectOption('character');
  await assistant.getByLabel('Descreva sua ideia').fill('Capivara de papel turquesa com mochila laranja chamada Mira');
  await assistant.getByRole('button',{name:'Preparar consulta'}).click();
  const consent=page.getByRole('dialog',{name:'Autorizar consulta de IA'});
  await expect(consent).toBeVisible();await expect(consent.getByText(/custo|reserva/i).first()).toBeVisible();await expect(consent.getByText(/capivara/i).first()).toBeVisible();expect(generations).toHaveLength(0);
  await consent.getByRole('button',{name:'Cancelar'}).click();expect(generations).toHaveLength(0);
  await assistant.getByRole('button',{name:'Preparar consulta'}).click();await consent.getByRole('button',{name:'Autorizar consulta'}).click();
  const proposal=assistant.getByRole('region',{name:'Proposta de IA'});await expect(proposal).toBeVisible();
  const text=proposal.getByLabel('Descrição da proposta');await expect(text).toHaveValue(/capivara|Mira/i);const original=await text.inputValue();expect(generations).toHaveLength(1);
  expect(await h.api(studio,{action:'get',projectId})).toEqual(old);
  await proposal.getByRole('button',{name:'Outra proposta'}).click();await expect(consent).toBeVisible();expect(generations).toHaveLength(1);
  await consent.getByRole('button',{name:'Autorizar consulta'}).click();await expect(text).not.toHaveValue(original);
  await proposal.getByRole('button',{name:'Recusar proposta'}).click();await expect(proposal).toHaveCount(0);expect(await h.api(studio,{action:'get',projectId})).toEqual(old);
  await assistant.getByRole('button',{name:'Preparar consulta'}).click();await consent.getByRole('button',{name:'Autorizar consulta'}).click();await expect(proposal).toBeVisible();
  await text.fill('Mira, capivara turquesa e mochila verde, revisão docente fictícia');
  await proposal.getByRole('button',{name:'Usar proposta',exact:true}).click();
  // If product applies to editing buffer, explicit save must be required instead.
  const applied=await h.api(studio,{action:'get',projectId});
  expect(applied.reviewed).toBe(false);expect(applied.draft.characters.some(c=>c.description.includes('mochila verde'))).toBe(true);
  await h.reopen();
  // Reopen starts a new origin/server. Wait for the normal UI bootstrap and profile readiness.
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  const guards=await page.evaluate(async(path)=>{
   const token=sessionStorage.getItem('planejatech.session.v2');
   const headers={'Content-Type':'application/json'},body=JSON.stringify({action:'inspect'});
   const unauthenticated=await fetch(path,{method:'POST',headers,body,credentials:'omit'});
   const missingCsrf=await fetch(path,{method:'POST',headers:{...headers,Authorization:'Bearer '+token},body,credentials:'omit'});
   return {unauthenticated:[unauthenticated.status,(await unauthenticated.json()).error],missingCsrf:[missingCsrf.status,(await missingCsrf.json()).error]};
  },ai);
  expect(guards).toEqual({unauthenticated:[401,'session_required'],missingCsrf:[403,'forbidden']});
  expect((await h.api(ai,{action:'inspect'})).enabled).toBe(true);
  expect(await h.api(studio,{action:'get',projectId})).toEqual(applied);
  expect(outbound).toEqual([]);expect(generations).toHaveLength(3);
 }finally{await h.close()}
});
