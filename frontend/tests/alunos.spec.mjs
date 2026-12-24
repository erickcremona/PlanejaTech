import {test,expect} from '@playwright/test';import {fixture} from './acomp-fixture.mjs';
test('cadastro e ficha por turma, busca e reabertura offline',async({page})=>{const h=await fixture(page);try{
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Alunos',exact:true}).click();await expect(page.getByRole('heading',{name:'Alunos da turma'})).toBeVisible();
 await page.getByLabel('Turma',{exact:true}).selectOption(h.a.classId+'|'+h.a.subjectId);
 await page.getByLabel('Nome do aluno').fill('Estudante QA 01');await page.getByLabel('Número de chamada').fill('1');await page.getByLabel('Ingresso na turma').fill('2027-02-01');await page.getByRole('button',{name:'Salvar aluno'}).click();await expect(page.getByText('Estudante QA 01',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Ver ficha de Estudante QA 01'}).click();await expect(page.getByRole('heading',{name:'Ficha individual'})).toBeVisible();await expect(page.getByRole('heading',{name:'Estudante QA 01'})).toBeVisible();
 await page.getByRole('button',{name:'Voltar aos alunos'}).click();await page.getByLabel('Turma',{exact:true}).selectOption(h.b.classId+'|'+h.b.subjectId);await expect(page.getByText('Estudante QA 01',{exact:true})).toHaveCount(0);
 await h.reopen();await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Alunos',exact:true}).click();await page.getByLabel('Turma',{exact:true}).selectOption(h.a.classId+'|'+h.a.subjectId);await expect(page.getByText('Estudante QA 01',{exact:true})).toBeVisible();
}finally{await h.close()}});
