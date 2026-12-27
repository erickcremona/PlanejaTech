import {expect} from '@playwright/test';
// QA only, through the same controls exposed to the teacher.
export async function ensureTerms(page,{required=false,forbid=false,versionName=null,exerciseRefusal=false,timeout=90000}={}){
 if(required&&forbid)throw Error('contradictory QA entry expectation');
 const gate=page.getByRole('heading',{name:/^Antes de (começar|continuar)$/});
 const heading=page.getByRole('heading',{name:'Cadastre seu perfil'}),ready=page.getByRole('button',{name:'Começar planejamento'});
 await expect(gate.or(heading).or(ready)).toBeVisible({timeout});
 if(forbid){await expect(gate).toHaveCount(0);await expect(heading).toHaveCount(0);await expect(ready).toBeVisible({timeout});return false;}
 if(required)await expect(gate).toBeVisible({timeout});
 if(!await gate.isVisible())return false;
 if(versionName)await expect(page.getByText(versionName,{exact:true})).toBeVisible({timeout});
 const consent=page.getByRole('checkbox',{name:/Li e aceito/});
 const accept=page.getByRole('button',{name:/^Aceitar e (cadastrar meu perfil|reparar meu perfil|voltar ao meu Estúdio)$/});
 await expect(consent).not.toBeChecked();await expect(accept).toBeDisabled();
 if(exerciseRefusal){
  await page.getByRole('button',{name:'Não aceito — sair'}).click();
  await expect(page.getByRole('heading',{name:'Você escolheu não aceitar'})).toBeVisible();
  await expect(ready).toHaveCount(0);
  await page.getByRole('button',{name:'Voltar aos Termos de uso'}).click();
  await expect(consent).not.toBeChecked();
 }
 await consent.check();await accept.click();
 await expect(heading.or(ready)).toBeVisible({timeout});return true;
}
export async function ensureProfile(page){
 await ensureTerms(page);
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
