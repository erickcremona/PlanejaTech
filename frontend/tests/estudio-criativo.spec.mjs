import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
test('Estúdio: kit offline, prévia, revisão, biblioteca e retorno',async({page})=>{
 const h=await fixture(page);try{
  const nav=page.getByRole('navigation',{name:'Menu principal'});
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Histórias ilustradas',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Criar kit pedagógico',exact:true}).click();
  await page.getByLabel('Tema',{exact:true}).fill('Animais da floresta QA');
  await page.getByRole('button',{name:'Preparar kit offline'}).click();
  await expect(page.getByRole('heading',{name:'Kit pedagógico: Animais da floresta QA'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeDisabled();
  await page.getByRole('button',{name:'Trocar ilustração'}).click();
  await page.getByRole('group',{name:'Escolher ilustração local'}).getByRole('button',{name:'Capivara'}).click();
  await page.getByRole('button',{name:'Fechar ilustrações'}).click();
  await page.getByRole('button',{name:'Editar texto'}).click();
  await page.getByLabel('Texto do material').fill('História revisada QA.');
  await page.getByRole('button',{name:'Salvar na biblioteca'}).click();
  await expect(page.locator('.creative-export [role=status]')).toContainText('Kit guardado');
  await page.getByLabel('Conferi os materiais para uso pedagógico').check();
  await page.getByRole('button',{name:'Confirmar revisão'}).click();
  await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeEnabled();
  await page.getByLabel('Econômico em tinta').check();
  await expect(page.locator('.creative-print')).toHaveClass(/ink-saving/);
  await page.emulateMedia({media:'print'});
  await expect(page.locator('.creative-print')).toBeVisible();
  await expect(page.locator('.creative-print .creative-sheet')).toHaveCount(6);
  await expect(page.locator('.studio-sidebar')).toBeHidden();
  await page.emulateMedia({media:'screen'});
  await page.getByRole('button',{name:'Minha biblioteca'}).click();
  await expect(page.getByText('Animais da floresta QA',{exact:true})).toBeVisible();
  await page.reload();await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Minha biblioteca'}).click();
  await page.getByRole('button',{name:'Abrir Animais da floresta QA'}).click();
  await expect(page.locator('.creative-print')).toContainText('História revisada QA.');
  await expect(page.locator('.creative-print-preview .creative-art-3')).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeEnabled();
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 }finally{await h.close()}
});
test('rotina visual: mudar ordem e texto, salvar, reabrir e revisar',async({page})=>{
 const h=await fixture(page);try{
  const nav=page.getByRole('navigation',{name:'Menu principal'});
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Rotina visual',exact:true}).click();
  await page.getByLabel('Tema',{exact:true}).fill('Rotina QA');
  await page.getByRole('button',{name:'Preparar kit offline'}).click();
  await expect(page.getByLabel('Nome do cartão 1')).toHaveValue('Acolhimento');
  await page.getByRole('button',{name:'Mover cartão 1 para baixo'}).click();
  await expect(page.getByLabel('Nome do cartão 1')).toHaveValue('Roda de conversa');
  await page.getByLabel('Nome do cartão 1').fill('Roda de boas-vindas');
  await page.getByRole('button',{name:'Remover cartão 8'}).click();
  await page.getByRole('button',{name:'Adicionar cartão'}).click();
  await page.getByLabel('Nome do cartão 8').fill('Despedida QA');
  await page.getByRole('button',{name:'Salvar na biblioteca'}).click();
  await expect(page.locator('.creative-export [role=status]')).toContainText('Kit guardado');
  await page.getByLabel('Conferi os materiais para uso pedagógico').check();
  await page.getByRole('button',{name:'Confirmar revisão'}).click();
  await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeEnabled();
  await page.getByRole('button',{name:'Minha biblioteca'}).click();
  await page.getByRole('button',{name:'Abrir Rotina QA'}).click();
  await expect(page.getByLabel('Nome do cartão 1')).toHaveValue('Roda de boas-vindas');
  await expect(page.locator('.creative-print-preview .creative-routine-cards')).toContainText('Despedida QA');
  await page.getByLabel('Nome do cartão 1').fill('Roda editada');
  await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeDisabled();
 }finally{await h.close()}
});
test('portfólio: registrar produção da criança, preparar relatório e comunicado local',async({page})=>{
 const h=await fixture(page);try{
  await h.student(h.b,'Criança portfólio QA',1);
  await h.student(h.b,'Outra criança QA',2);
  const nav=page.getByRole('navigation',{name:'Menu principal'});
  await nav.getByRole('button',{name:'Alunos',exact:true}).click();
  await page.getByLabel('Turma',{exact:true}).selectOption(h.b.classId+'|'+h.b.subjectId);
  await page.getByRole('button',{name:'Ver ficha de Criança portfólio QA'}).click();
  await page.getByRole('button',{name:'Portfólio',exact:true}).click();
  await page.getByLabel('Data da experiência').fill('2027-03-05');
  await page.getByLabel('Tipo de registro').selectOption({label:'Produção e criação'});
  await page.getByLabel('Descrição observada').fill('Desenhou com papel e cores QA.');
  await page.getByRole('button',{name:'Guardar no portfólio'}).click();
  await expect(page.getByText('Desenhou com papel e cores QA.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Preparar portfólio'}).click();
  await page.getByRole('button',{name:'Atualizar prévia'}).click();
  await expect(page.locator('.report-paper')).toContainText('Desenhou com papel e cores QA.');
  await expect(page.locator('.report-paper')).not.toContainText('Outra criança QA');
  await page.getByLabel('Conferi o conteúdo do relatório').check();
  await page.getByRole('button',{name:'Confirmar revisão'}).click();
  await expect(page.getByRole('button',{name:'Baixar DOCX'})).toBeEnabled();
  await page.getByRole('button',{name:'Portfólio',exact:true}).click();
  await page.getByRole('button',{name:'Preparar comunicado à família'}).click();
  await page.getByRole('button',{name:'Atualizar prévia'}).click();
  await expect(page.locator('.report-paper')).toContainText('Prezada família');
  await expect(page.locator('.report-paper')).toContainText('Desenhou com papel e cores QA.');
 }finally{await h.close()}
});
