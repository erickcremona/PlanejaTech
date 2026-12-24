import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
test('escola e turno opcionais: cadastro contextual, gravação e edição sem perder a turma',async({page})=>{const h=await fixture(page);try{
 await page.getByRole('button',{name:'Começar planejamento'}).click();await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('Turma Escola QA');await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
 await page.getByRole('button',{name:'Buscar / adicionar Escola',exact:true}).click({timeout:3000});const dialog=page.getByRole('dialog');await dialog.getByLabel('Adicionar opção personalizada').fill('Escola QA');await dialog.getByRole('button',{name:'Adicionar e selecionar'}).click();await expect(dialog).not.toBeVisible();
 await page.getByLabel('Turno (opcional)',{exact:true}).selectOption({label:'Manhã'});
 await page.getByRole('button',{name:'Salvar e continuar'}).click();await expect(page.getByText(/Turma Escola QA.*Escola QA.*Manhã/).first()).toBeVisible();
 await h.reopen();await page.getByRole('button',{name:'Turmas',exact:true}).click();const item=page.getByRole('listitem').filter({hasText:'Turma Escola QA'});await expect(item).toContainText('Escola QA');await item.getByRole('button',{name:'Editar escola e turno'}).click();
 await page.getByLabel('Turno (opcional)',{exact:true}).selectOption({label:'Tarde'});await page.getByRole('button',{name:'Salvar escola e turno'}).click();await expect(item).toContainText('Tarde');await expect(item).toContainText('Escola QA');
 await h.reopen();await page.getByRole('button',{name:'Turmas',exact:true}).click();await expect(page.getByRole('listitem').filter({hasText:'Turma Escola QA'})).toContainText('Tarde');
}finally{await h.close()}});
test('preferências de movimento e densidade sobrevivem à troca de porta e sessão',async({page})=>{const h=await fixture(page);try{
 await page.getByRole('button',{name:'Configurações',exact:true}).click();await page.getByLabel('Reduzir animações').check();await page.getByLabel('Componentes confortáveis').check();await expect(page.getByLabel('Componentes confortáveis')).toBeEnabled();await h.reopen();await page.getByRole('button',{name:'Configurações',exact:true}).click();await expect(page.getByLabel('Reduzir animações')).toBeChecked();await expect(page.getByLabel('Componentes confortáveis')).toBeChecked();await expect(page.locator('html')).toHaveAttribute('data-motion','reduce');await expect(page.locator('html')).toHaveAttribute('data-density','comfort');
}finally{await h.close()}});
