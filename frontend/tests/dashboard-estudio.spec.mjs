import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';import {ensureProfile} from './profile-fixture.mjs';
test('painel usa registros locais, semana e filtro de turma sem dados fictícios',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-estudio-dashboard-'));let app;
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);await ensureProfile(page);
  await expect(page.getByRole('heading',{name:'Planejamento da semana'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Turmas 0/})).toBeVisible();
  await expect(page.getByRole('button',{name:/Aulas da semana 0/})).toBeVisible();
  await expect(page.getByText('Não há aulas registradas para este dia.')).toBeVisible();
  await page.getByRole('button',{name:'Começar planejamento'}).click();await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('Turma dashboard QA');await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');await page.getByRole('button',{name:'Salvar e continuar'}).click();
  await expect(page.getByRole('heading',{name:'Turma e disciplina salvas'})).toBeVisible();
  const today=new Date(),date=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
  await page.getByLabel('Periodicidade',{exact:true}).selectOption('mensal');await page.getByLabel('Data inicial').fill(date);await page.getByLabel('Data final').fill(date);await page.getByLabel('Objetivos do período').fill('Objetivo QA');await page.getByLabel('Conteúdos do período').fill('Conteúdo QA');await page.getByRole('button',{name:'Salvar período'}).click();await page.getByRole('button',{name:'Planejar aula'}).click();
  await page.getByLabel('Título da aula').fill('Aula dashboard QA');await page.getByLabel('Data da aula').fill(date);await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Metodologia').fill('Metodologia QA');await page.getByLabel('Atividades').fill('Atividades QA');await page.getByLabel('Recursos',{exact:true}).fill('Recursos QA');await page.getByLabel('Avaliação').fill('Avaliação QA');await page.getByRole('button',{name:'Salvar aula'}).click();await expect(page.getByRole('heading',{name:'Plano de aula salvo'})).toBeVisible();
  await page.getByRole('button',{name:'Início',exact:true}).click();
  await expect(page.getByRole('button',{name:/Aulas da semana 1/})).toBeVisible();await expect(page.getByText('Aula dashboard QA',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Turmas 1/})).toBeVisible();await page.getByLabel('Visualizar turma').selectOption({label:'Turma dashboard QA'});
  await page.getByRole('button',{name:'Próxima semana'}).click();await expect(page.getByRole('button',{name:'Semana atual'})).toBeVisible();await page.getByRole('button',{name:'Semana atual'}).click();
  await expect(page.getByRole('button',{name:/Aulas da semana 1/})).toBeVisible();
  await page.getByRole('button',{name:'Configurações'}).click();await page.getByLabel('Reduzir animações').check();await page.getByLabel('Componentes confortáveis').check();await page.reload();await expect(page.locator('html')).toHaveAttribute('data-motion','reduce');await expect(page.locator('html')).toHaveAttribute('data-density','comfort');
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
