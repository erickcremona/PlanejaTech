import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
test('Estúdio: kit offline, prévia, revisão, biblioteca e retorno',async({page})=>{
 const h=await fixture(page);try{
  const nav=page.getByRole('navigation',{name:'Menu principal'});
  await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Histórias ilustradas',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Criar kit pedagógico'}).click();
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
