import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';

test('Ateliê de ideias: criação livre, alternativas independentes, revisão e biblioteca',async({page})=>{
 const h=await fixture(page);
 try{
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Explorar ideias criativas'}).click();
  await page.getByRole('button',{name:/Teatro de personagens/}).click();
  await page.getByLabel('Faixa etária',{exact:true}).selectOption('infantil-2');
  await page.getByLabel('Tema da criação').fill('Bosque fictício QA');
  await page.getByRole('button',{name:'Começar do zero',exact:true}).click();
  const title=page.getByLabel('Título da criação'),body=page.getByLabel('Conteúdo da criação');
  await expect(title).toHaveValue('');await expect(body).toHaveValue('');
  await title.fill('Minha criação fictícia');await body.fill('Roteiro livre QA, com gestos.');
  await page.getByRole('button',{name:'Receber proposta offline',exact:true}).click();
  const suggestion=page.getByLabel('Conteúdo da proposta');
  const first=await suggestion.inputValue();
  await page.getByRole('button',{name:'Pedir nova proposta',exact:true}).click();
  await expect(suggestion).not.toHaveValue(first);
  await expect(body).toHaveValue('Roteiro livre QA, com gestos.');
  await page.getByRole('button',{name:'Recusar proposta',exact:true}).click();
  await expect(suggestion).toHaveCount(0);
  await expect(title).toHaveValue('Minha criação fictícia');
  await page.getByRole('button',{name:'Salvar rascunho',exact:true}).click();
  await expect(page.getByText('Rascunho guardado na biblioteca.',{exact:true})).toBeVisible();
  // A new material from a proposal does not overwrite our saved draft.
  await page.getByRole('button',{name:'Receber proposta offline',exact:true}).click();
  await page.getByLabel('Título da proposta').fill('Outra criação fictícia');
  await page.getByLabel('Conteúdo da proposta').fill('Outro roteiro revisado QA.');
  await page.getByRole('button',{name:'Usar proposta revisada',exact:true}).click();
  await expect(title).toHaveValue('Outra criação fictícia');
  await expect(body).toHaveValue('Outro roteiro revisado QA.');
  await expect(page.getByRole('button',{name:'Confirmar revisão e salvar'})).toBeDisabled();
  await page.getByLabel('Conferi e adaptei este material para uso pedagógico.').check();
  await page.getByRole('button',{name:'Confirmar revisão e salvar'}).click();
  await expect(page.getByText('Material revisado e guardado na biblioteca.',{exact:true})).toBeVisible();
  const library=await h.api('/api/creative',{action:'list'});
  expect(library).toHaveLength(2);
  expect(library.find(x=>x.draft.items[0].title==='Minha criação fictícia')?.reviewed).toBe(false);
  expect(library.find(x=>x.draft.items[0].title==='Outra criação fictícia')?.reviewed).toBe(true);
  await page.setViewportSize({width:320,height:700});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole('button',{name:'Abrir minha biblioteca',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Minha biblioteca',exact:true})).toBeVisible();
  await h.reopen();
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  const restarted=await h.api('/api/creative',{action:'list'});
  expect(restarted).toEqual(library);
 }finally{await h.close()}
});

test('Ateliê de ideias: IA simulada pede nova proposta, não substitui e só acrescenta se aceito',async({page})=>{
 const h=await fixture(page);
 try{
  await page.setViewportSize({width:1280,height:900});
  const nav=page.getByRole('navigation',{name:'Menu principal'});
  await nav.getByRole('button',{name:'Assistente de IA',exact:true}).click();
  await page.getByRole('button',{name:'Configurar IA'}).click();
  await page.getByLabel('Ativar IA simulada').check();
  await page.getByLabel('Provedor de exemplo').selectOption('openai-demo');
  await page.getByLabel('Modelo de exemplo').selectOption('gpt-demo');
  await page.getByLabel('Limite fictício em reais').fill('10');
  await page.getByRole('button',{name:'Confirmar configuração simulada'}).click();
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Explorar ideias criativas'}).click();
  // Hold application-scheduled animation frames while this creation opens. A
  // delayed focus request must not steal focus from an already active editor.
  await page.evaluate(()=>{
   const original=window.requestAnimationFrame, pending=[];
   window.requestAnimationFrame=callback=>{pending.push(callback);return -pending.length};
   window.flushCreativeFocus=()=>{window.requestAnimationFrame=original;delete window.flushCreativeFocus;for(const callback of pending)callback(performance.now())};
  });
  await page.getByRole('button',{name:'Começar do zero',exact:true}).click();
  await page.getByLabel('Título da criação').fill('História QA');
  const body=page.getByLabel('Conteúdo da criação');
  await body.focus();
  await page.evaluate(()=>window.flushCreativeFocus());
  await expect(body).toBeFocused();
  await body.fill('Conteúdo independente QA.');
  await expect(body).toHaveValue('Conteúdo independente QA.');
  await page.getByRole('button',{name:'Ajuda de IA para minha criação pedagógica'}).click();
  await page.getByRole('button',{name:'Gerar exemplo contextual'}).click();
  const suggestion=page.getByLabel('Sugestão contextual para minha criação pedagógica');
  await expect(suggestion).toBeVisible();
  await expect(body).toHaveValue('Conteúdo independente QA.');
  await page.getByRole('button',{name:'Pedir nova proposta de IA',exact:true}).click();
  await expect(suggestion).toHaveCount(0);
  await expect(body).toHaveValue('Conteúdo independente QA.');
  await page.getByRole('button',{name:'Gerar exemplo contextual'}).click();
  await expect(suggestion).toBeVisible();
  await suggestion.fill('Sugestão QA editada pelo professor.');
  await page.getByRole('button',{name:'Acrescentar sugestão revisada',exact:true}).click();
  await expect(body).toHaveValue('Conteúdo independente QA.\n\nSugestão QA editada pelo professor.');
  const library=await h.api('/api/creative',{action:'list'});
  expect(library).toEqual([]);
 }finally{await h.close()}
});
