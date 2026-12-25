import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';

const menu = page => page.getByRole('button',{name:'Menu de navegação'});
const nav = page => page.getByRole('navigation',{name:'Menu principal'});
async function openPage(page,label){
  if(!await nav(page).isVisible()) await menu(page).click();
  await nav(page).getByRole('button',{name:label,exact:true}).click();
  await expect(page.locator('main h1').first()).toBeVisible();
}
async function assertReflowAndTargets(page,info){
  const result=await page.evaluate(()=>{
    const width=document.documentElement.clientWidth;
    const small=width<=780;
    const controls=[...document.querySelectorAll('main button,.studio-sidebar button,main select,main input:not([type=checkbox]):not([type=radio]):not([type=hidden]),main textarea,.catalog-picker button,.catalog-picker input,.catalog-picker select,.catalog-picker textarea')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
    return {
      width,screen:document.querySelector('main h1')?.textContent||'',scroll:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),
      clipped:controls.filter(e=>{const r=e.getBoundingClientRect();return r.left < -1 || r.right>width+1}).map(e=>e.id||e.getAttribute('aria-label')||e.textContent.trim().slice(0,40)),
      tiny:small?controls.filter(e=>{const r=e.getBoundingClientRect();return r.width<43.5||r.height<43.5}).map(e=>({name:e.id||e.getAttribute('aria-label')||e.textContent.trim().slice(0,40),w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})):[],
      masked:[document.documentElement,document.body].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))
    };
  });
  await info.attach('reflow-'+result.width+'-'+Date.now(),{body:JSON.stringify(result),contentType:'application/json'});
  expect.soft(result.masked,result.screen+' '+result.width+': root overflow not hidden').toBe(false);
  expect.soft(result.scroll,result.screen+' '+result.width+': horizontal reflow').toBeLessThanOrEqual(result.width+1);
  expect.soft(result.clipped,result.screen+' '+result.width+': controls fit').toEqual([]);
  expect.soft(result.tiny,result.screen+' '+result.width+': touch targets').toEqual([]);
}
test('mobile: menu acessível, retorno, teclado e cabeçalho compacto',async({page},info)=>{
  test.setTimeout(90000);
  await page.setViewportSize({width:320,height:600});
  const h=await fixture(page);
  try {
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).toHaveAttribute('aria-expanded','false');
    await expect(nav(page)).toBeHidden();
    await menu(page).focus(); await page.keyboard.press('Enter');
    await expect(menu(page)).toHaveAttribute('aria-expanded','true');
    await expect(nav(page)).toBeVisible();
    // A landscape window can be short. Always keep the toggle reachable.
    await page.setViewportSize({width:568,height:320});
    await assertReflowAndTargets(page,info);
    const header=await page.locator('.studio-sidebar').boundingBox();
    expect(header.height).toBeLessThanOrEqual(320*.60);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveAttribute('aria-expanded','false');
    await expect(menu(page)).toBeFocused();
    await openPage(page,'Configurações');
    await expect(menu(page)).toHaveAttribute('aria-expanded','false');
    await page.getByLabel('Reduzir animações').check();
    await page.getByLabel('Componentes confortáveis').check();
    await expect(page.locator('html')).toHaveAttribute('data-motion','reduce');
    await expect(page.locator('html')).toHaveAttribute('data-density','comfort');
    await openPage(page,'Início');
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
    expect((await menu(page).boundingBox()).y).toBeGreaterThanOrEqual(0);
    await expect(menu(page)).toBeInViewport();
    await page.setViewportSize({width:1280,height:720});
    await expect(nav(page)).toBeVisible();
    await expect(menu(page)).toBeHidden();
  }finally{await h.close()}
});

test('mobile: reflow de páginas principais, formulários e conteúdo ampliado',async({page},info)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:390,height:844});
  const h=await fixture(page);
  try {
    const longName='Estudante Fictício '+ 'Sobrenome'.repeat(10);
    const student=await h.student(h.a,longName,1);
    for (const size of [{width:320,height:640},{width:360,height:640},{width:390,height:844},{width:412,height:915},{width:600,height:420},{width:780,height:390},{width:1024,height:768},{width:1280,height:720}]){
      await page.setViewportSize(size);
      for(const name of ['Início','Meus planos','Agenda','Turmas','Alunos','Diário de classe','Materiais','Estúdio Criativo','Relatórios','Assistente de IA','Cadastros','Configurações']){
        await openPage(page,name);
        if(['Alunos','Diário de classe','Relatórios'].includes(name)){
          const turma=page.getByLabel('Turma',{exact:true});
          if(await turma.count()) await turma.selectOption(h.a.classId+'|'+h.a.subjectId);
          if(name==='Alunos')await expect(page.getByText(longName,{exact:true})).toBeVisible();
          if(name==='Diário de classe'){
            await page.getByLabel('Data da aula').fill('2027-02-10');
            await expect(page.getByText(longName,{exact:true})).toBeVisible();
          }
        }
        await assertReflowAndTargets(page,info);
        if([320,390].includes(size.width)&&['Início','Agenda','Estúdio Criativo'].includes(name))await page.screenshot({path:info.outputPath(name.replaceAll(' ','-')+'-'+size.width+'.png'),animations:'disabled',fullPage:true});
      }
    }
    await page.setViewportSize({width:320,height:640});
    await openPage(page,'Turmas');
    await page.getByRole('button',{name:'Cadastrar turma'}).click();
    await page.getByLabel('Nome da turma').fill('Turma fictícia');
    await page.getByLabel('Nome da turma').focus();
    await assertReflowAndTargets(page,info);
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    await assertReflowAndTargets(page,info);
    await page.setViewportSize({width:568,height:250});
    await expect(page.getByLabel('Nome da turma')).toBeVisible();
    await assertReflowAndTargets(page,info);
    await page.getByRole('button',{name:'Buscar / adicionar Disciplina'}).click();
    const picker=page.getByRole('dialog');
    await expect(picker.getByLabel('Pesquisar na lista')).toBeFocused();
    await picker.getByLabel('Pesquisar na lista').fill('Matemática');
    await expect(picker.getByRole('button',{name:'Matemática',exact:true})).toBeVisible();
    await assertReflowAndTargets(page,info);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(page.getByRole('button',{name:'Buscar / adicionar Disciplina'})).toBeFocused();

    // A teacher's entered data must survive cancelling the leave dialog.
    if(!await nav(page).isVisible()) await menu(page).click();
    await nav(page).getByRole('button',{name:'Início',exact:true}).click();
    const dialog=page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button',{name:'Cancelar'}).click();
    await expect(page.getByLabel('Nome da turma')).toHaveValue('Turma fictícia');
    await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
    await openPage(page,'Relatórios');
    await dialog.getByRole('button',{name:'Confirmar saída'}).click();
    await page.getByLabel('Turma',{exact:true}).selectOption(h.a.classId+'|'+h.a.subjectId);
    await page.getByLabel('Tipo de relatório').selectOption('individual');
    await page.getByLabel('Aluno',{exact:true}).selectOption(student.enrollmentId);
    await page.getByRole('button',{name:'Atualizar prévia'}).click();
    await expect(page.locator('.report-paper')).toContainText(longName);
    await page.setViewportSize({width:320,height:640});
    await assertReflowAndTargets(page,info);
    await page.emulateMedia({media:'print'});
    await expect(page.locator('.studio-sidebar')).toBeHidden();
    await expect(page.locator('.report-paper')).toBeVisible();
    const pdf=await page.pdf({path:info.outputPath('relatorio-mobile.pdf'),format:'A4',printBackground:true,preferCSSPageSize:true});
    expect(pdf.subarray(0,4).toString()).toBe('%PDF');
    await page.emulateMedia({media:'screen'});
  }finally{await h.close()}
});
