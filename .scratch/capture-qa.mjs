import {chromium} from 'playwright';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const dir=await mkdtemp(join(tmpdir(),'planeja-ux-diagnostic-'));
let app,browser;
try{
 app=await startLocalApplication({dataDirectory:dir,port:0});
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1100,height:780},locale:'pt-BR'});
 const page=await context.newPage(),origin=new URL(app.launchUrl).origin;
 await page.route('**/*',r=>{if(new URL(r.request().url()).origin===origin||r.request().url().startsWith('data:'))return r.continue();return r.abort()});
 const out=resolve(process.argv[2]);
 await page.goto(app.launchUrl);await page.getByRole('button',{name:'Começar planejamento'}).waitFor();
 await page.screenshot({path:join(out,'01-inicio.png'),fullPage:true});
 await page.getByRole('button',{name:'Começar planejamento'}).click();await page.getByRole('heading',{name:'Turma e disciplina'}).waitFor();
 await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');
 await page.getByLabel('Nome da turma').fill('5º ano A fictício');await page.getByLabel('Disciplina').selectOption('Matemática');
 await page.screenshot({path:join(out,'02-formulario.png'),fullPage:true});
 await page.getByRole('button',{name:'Salvar e continuar'}).click();await page.getByRole('heading',{name:'Turma e disciplina salvas'}).waitFor();
 await page.screenshot({path:join(out,'03-salva.png'),fullPage:true});
 await page.setViewportSize({width:768,height:620});await page.screenshot({path:join(out,'04-compacta.png'),fullPage:true});
 console.log('Observed actual candidate UI, four diagnostic screenshots, no real data; not formal test receipt.');
}finally{await browser?.close();await app?.close();await rm(dir,{recursive:true,force:true})}
