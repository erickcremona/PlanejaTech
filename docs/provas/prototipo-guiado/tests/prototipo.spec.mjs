import{test,expect}from'@playwright/test';
import AxeBuilder from '@axe-core/playwright';
test('jornada renderizada: turma, periodo, aula e confirmacao',async({page})=>{
 const external=[];await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1'){external.push(u.hostname);return r.abort()}return r.continue()});await page.goto('/');
 await page.getByRole('button',{name:'Preencher exemplo'}).click();
 await expect(page.getByRole('heading',{name:'Turma e disciplina',exact:true})).toBeVisible();
 await page.screenshot({path:'shots/01-turma.png',fullPage:true});
 for(let step=1;step<=3;step++){
   const report=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
   expect(report.violations.map(v=>({id:v.id,impact:v.impact}))).toEqual([]);
   if(step===1)await page.getByRole('button',{name:'Salvar e continuar'}).click();
   if(step===2){await expect(page.getByText('1 de março de 2027',{exact:true})).toBeVisible();await expect(page.getByText('30 de abril de 2027',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Salvar e planejar aulas'}).click();}
   if(step===3)await page.getByRole('button',{name:'Salvar plano de aula'}).click();
   await page.screenshot({path:'shots/0'+(step+1)+'-etapa.png',fullPage:true});
 }
 await expect(page.getByRole('heading',{name:'Plano de aula salvo'})).toBeVisible();
 const successAxe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 expect(successAxe.violations.map(v=>({id:v.id,impact:v.impact}))).toEqual([]);
 await page.getByRole('button',{name:'Ver plano de aula'}).click();
 await expect(page.getByText('Reconhecer frações em situações do cotidiano.',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Voltar à confirmação'}).click();
 await page.setViewportSize({width:768,height:620});
 await page.screenshot({path:'shots/05-estreita.png',fullPage:true});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.keyboard.press('Tab');
 expect(await page.evaluate(()=>document.activeElement!==document.body)).toBe(true);
 expect(external).toEqual([]);
});
test('falha explicada sem confirmar salvamento',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'Preencher exemplo'}).click();
 await page.getByLabel('Simular falha').check();
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await expect(page.getByRole('alert')).toContainText('não foi possível salvar');
 await expect(page.getByLabel('Nome da turma')).toHaveValue('5º ano A');
 const errorAxe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 expect(errorAxe.violations.map(v=>({id:v.id,impact:v.impact}))).toEqual([]);
 await page.screenshot({path:'shots/06-erro.png',fullPage:true});
});
