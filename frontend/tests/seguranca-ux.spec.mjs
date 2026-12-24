import {ensureProfile} from './profile-fixture.mjs';
import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
test('sessão recarrega na origem, não cria cookie e professor recebe orientações de etapa e datas',async({page,context})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-hardening-'));const app=await startLocalApplication({dataDirectory:dir,port:0});
 try{await page.goto(app.launchUrl);await ensureProfile(page);await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeEnabled();
 assertNoCookie(await context.cookies());
 await page.reload();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeEnabled();
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 const year=new Date().getFullYear();const next=year+1;await page.getByLabel('Ano letivo').selectOption(String(year));await page.getByLabel('Segmento de ensino').selectOption('infantil');await page.getByLabel('Grupo etário').selectOption('2');
 await expect(page.getByText(/1 ano e 7 meses a 3 anos e 11 meses/)).toBeVisible();
 await page.getByLabel('Nome da turma').fill('Creche fictícia');await page.getByLabel('Campo de experiências',{exact:true}).selectOption('Campos de experiências integrados');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();await page.getByLabel('Periodicidade',{exact:true}).selectOption('semanal');await page.getByLabel('Data inicial').fill(next+'-03-01');await page.getByLabel('Data final').fill(next+'-03-10');
 await expect(page.getByText(new RegExp('datas.*ano letivo '+year,'i'))).toBeVisible();await expect(page.getByText('Data selecionada: 01/03/'+next)).toBeVisible();
 await page.getByLabel('Objetivos de aprendizagem e desenvolvimento').fill('Objetivo fictício');await page.getByLabel('Propostas e rotina').fill('Conteúdo fictício');await page.getByRole('button',{name:'Salvar período'}).click();await page.getByRole('button',{name:'Planejar vivência'}).click();
 await expect(page.getByText(/duração flexível/i)).toBeVisible();await expect(page.getByText(/sem nomes/i)).toBeVisible();
 }finally{await app.close();await rm(dir,{recursive:true,force:true})}
});
function assertNoCookie(cookies){expect(cookies.filter(c=>c.name.startsWith('planejatech_session'))).toEqual([])}
