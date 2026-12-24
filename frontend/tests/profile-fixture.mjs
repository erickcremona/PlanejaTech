import {expect} from '@playwright/test';
export async function ensureProfile(page){
 const heading=page.getByRole('heading',{name:'Cadastre seu perfil'});
 const ready=page.getByRole('button',{name:'Começar planejamento'});
 await expect(heading.or(ready)).toBeVisible();
 if(await heading.isVisible()){
  await page.getByLabel('Nome completo para os documentos').fill('Docente QA Fictício');
  await page.getByLabel('Como prefere ser chamado(a)').fill('Docente QA');
  await page.getByRole('button',{name:'Salvar perfil'}).click();
  await expect(ready).toBeEnabled();
 }
}
