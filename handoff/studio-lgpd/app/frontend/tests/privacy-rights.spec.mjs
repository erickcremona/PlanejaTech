import {test,expect} from '@playwright/test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../../src/runtime/database.mjs';

test('direitos e preservação no reaceite recusado: perfil, CSV e cópia privada, sem liberar produto',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-privacidade-browser-'));let app;
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await page.getByRole('checkbox',{name:/Li e aceito/}).check();await page.getByRole('button',{name:'Aceitar e cadastrar meu perfil'}).click();
  await page.getByLabel('Nome completo para os documentos').fill('Docente Fictício LG04');await page.getByLabel('Como prefere ser chamado(a)').fill('QA');await page.getByRole('button',{name:'Salvar perfil'}).click();await expect(page.getByText('Olá, QA!',{exact:true})).toBeVisible();
  await app.close();const db=openDatabase(dir,{migrations:studioMigrations});try{db.prepare('UPDATE terms_acceptances SET document_version=?').run('0.0');}finally{db.close()}
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);
  await page.getByRole('button',{name:'Não aceito — sair'}).click();await expect(page.getByRole('heading',{name:'Você escolheu não aceitar'})).toBeVisible();
  await page.getByRole('button',{name:'Direitos e contato'}).click();
  const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Consultar meus dados'})).toBeDisabled();await dialog.getByRole('checkbox',{name:/Sou o titular deste perfil local/}).check();await dialog.getByRole('button',{name:'Consultar meus dados'}).click();await expect(dialog.getByText('Docente Fictício LG04',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Corrigir meus dados'}).click();await dialog.getByLabel('Nome completo',{exact:true}).fill('Docente Fictício Corrigido');await dialog.getByRole('checkbox',{name:/Revisei os dados/}).check();await dialog.getByRole('button',{name:'Confirmar correção'}).click();
  await expect(dialog.getByText('Docente Fictício Corrigido',{exact:true})).toBeVisible();
  const download=page.waitForEvent('download');await dialog.getByRole('button',{name:'Baixar meus dados (CSV)'}).click();expect((await download).suggestedFilename()).toBe('planejatech-privacidade-perfil.csv');
  await dialog.getByRole('checkbox',{name:/Sou autorizado pelo responsável/}).check();await dialog.getByRole('button',{name:'Criar cópia privada'}).click();await expect(dialog.getByText(/Cópia privada verificada neste dispositivo/)).toBeVisible();
  await dialog.getByRole('button',{name:'Preparar restauração isolada'}).click();await dialog.getByRole('checkbox',{name:/Confirmo criar uma cópia de restauração separada/}).check();await dialog.getByRole('button',{name:'Criar restauração isolada'}).click();await expect(dialog.getByText(/Cópia de restauração isolada verificada/)).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.getByRole('heading',{name:'Você escolheu não aceitar'})).toBeVisible();await expect(page.getByRole('button',{name:'Começar planejamento'})).toHaveCount(0);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true})}
});
