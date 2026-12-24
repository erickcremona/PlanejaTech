import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {ensureProfile} from './profile-fixture.mjs';
test('lista gerenciável alimenta seleção real, inativação preserva histórico',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-estudio-cat-ui-'));let app;
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);await ensureProfile(page);
  await page.getByRole('button',{name:'Cadastros',exact:true}).click();
  await expect(page.getByText('Matemática',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Adicionar opção'}).click();
  await page.getByLabel('Nome da opção').fill('Projeto QA');await page.getByRole('button',{name:'Salvar opção'}).click();
  await expect(page.getByText('Projeto QA',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Início',exact:true}).click();await page.getByRole('button',{name:'Começar planejamento'}).click();
  await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('Turma QA');await page.getByLabel('Disciplina',{exact:true}).selectOption('Projeto QA');
  await page.getByRole('button',{name:'Salvar e continuar'}).click();await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toBeVisible();
  await page.getByRole('button',{name:'Cadastros',exact:true}).click();await page.getByRole('button',{name:'Inativar Projeto QA'}).click();await expect(page.getByRole('button',{name:'Reativar Projeto QA'})).toBeVisible();
  await app.close();app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await page.getByRole('button',{name:'Turmas',exact:true}).click();await expect(page.getByText(/Turma QA · Projeto QA/)).toBeVisible();
  await page.getByRole('button',{name:'Cadastrar turma'}).click();await expect(page.getByLabel('Disciplina',{exact:true}).locator('option',{hasText:'Projeto QA'})).toHaveCount(0);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
test('referência histórica não inicia novo período sem escolher componente ativo',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-estudio-cat-history-'));let app;
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);await ensureProfile(page);
  await page.getByRole('button',{name:'Começar planejamento'}).click();await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('Turma histórica QA');await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');await page.getByRole('button',{name:'Salvar e continuar'}).click();
  await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toBeVisible();await page.getByRole('button',{name:'Cadastros',exact:true}).click();await page.getByRole('button',{name:'Inativar Matemática',exact:true}).click();await expect(page.getByRole('button',{name:'Reativar Matemática',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Turmas',exact:true}).click();
  await expect(page.getByText('Referência histórica: escolha um componente ativo para novo planejamento.')).toBeVisible();
  await page.getByRole('button',{name:'Selecionar componente atual'}).click();await expect(page.getByLabel('Nome da turma')).toHaveValue('Turma histórica QA');await expect(page.getByLabel('Disciplina',{exact:true})).toHaveValue('');await expect(page.getByLabel('Disciplina',{exact:true}).locator('option',{hasText:'Matemática'})).toHaveCount(0);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
