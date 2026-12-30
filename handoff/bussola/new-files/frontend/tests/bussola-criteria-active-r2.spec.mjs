import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {ensureProfile} from './profile-fixture.mjs';
import {ddl} from './bussola-preview-fixture-ddl.mjs';
const id=()=>crypto.randomUUID();
test('CER02 selected instrument deactivated: no cached preview or historical corruption',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-cer02-preview-'));let app;const external=[];
 const sql=fn=>{const db=new DatabaseSync(join(dir,'planejatech.sqlite3'));try{return fn(db)}finally{db.close()}};
 const snapshot=()=>sql(db=>JSON.stringify(Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]))));
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});
  await page.route('**/*',r=>{const u=new URL(r.request().url());if(['http:','https:'].includes(u.protocol)&&!['localhost','127.0.0.1'].includes(u.hostname)){external.push(u.origin);return r.abort()}return r.continue()});
  await page.goto(app.launchUrl);await ensureProfile(page);
  const api=(path,data)=>page.evaluate(async({path,data})=>{const t=sessionStorage.getItem('planejatech.session.v2'),h={Authorization:'Bearer '+t},s=await(await fetch('/session',{headers:h})).json(),res=await fetch(path,data===null?{headers:h}:{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(data)});if(!res.ok)throw Error('Fixture '+res.status+' '+await res.text());return res.json()},{path,data});
  const cls=(name,segment,subjectName,grade)=>api('/api/classes',{operationId:id(),schoolYear:2027,segment,grade,className:name,subjectName});
  const a=await cls('Turma QA','fundamental','Matemática',5),b=await cls('Outra turma QA','fundamental','História',5),inf=await cls('Infantil QA','infantil','Campos de experiências integrados',2);
  const members=[];for(let i=0;i<6;i++)members.push(await api('/api/students',{action:'save',...a,operationId:id(),enrollmentId:id(),studentId:id(),expectedRevision:0,name:'PRIVATE_STUDENT_'+i,rollNo:i+1,validFrom:'2027-02-01',validTo:null}));
  const child=await api('/api/students',{action:'save',...inf,operationId:id(),enrollmentId:id(),studentId:id(),expectedRevision:0,name:'PRIVATE_CHILD',rollNo:1,validFrom:'2027-02-01',validTo:null});
  const opts=await api('/api/options',null),inst=opts.find(o=>o.group==='instruments'),cat=opts.find(o=>o.group==='observationKinds');await api('/api/followup',{action:'saveObservation',...inf,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:child.enrollmentId,date:'2027-03-05',categoryId:cat.id,content:'Vivência fictícia de brincar'});
  sql(db=>db.exec(ddl));const scope={classId:a.classId,subjectId:a.subjectId,schoolYear:2027},linkage='/api/bussola/linkage',objectiveId=id(),rubricId=id();
  const o=await api(linkage,{action:'defineObjective',...scope,objectiveId,expectedVersion:0,description:'Explicar a adição com material concreto',operationId:id(),confirmed:true});
  const rubric=await api(linkage,{action:'defineRubric',...scope,objectiveId,objectiveVersion:1,rubricId,expectedVersion:0,instrumentId:inst.id,maxScoreUnits:100,criterion:'Representação e explicação verificáveis',operationId:id(),confirmed:true});
  const cols=[[40,80,40,40,null,55],[42,81,65,50,null,null],[41,79,45,65,null,null]],dates=['2027-03-01','2027-03-12','2027-03-22'],ps=[];let l;
  for(let i=0;i<3;i++){const p=await api('/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Avaliação fictícia',date:dates[i],instrumentId:inst.id,kind:'numeric',maxScoreUnits:100,results:members.map((m,j)=>({enrollmentId:m.enrollmentId,status:cols[i][j]===null?(j===4?'absent':'pending'):'recorded',value:cols[i][j]}))});ps.push(p);l=await api(linkage,{action:'linkAssessment',...scope,assessmentId:p.id,assessmentRevision:p.revision,objectiveId,objectiveVersion:1,rubricId,rubricVersion:1,operationId:id(),confirmed:true});}
  const excluded=await api('/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Registro sem vínculo',date:'2027-03-25',instrumentId:inst.id,kind:'numeric',maxScoreUnits:100,results:members.map(m=>({enrollmentId:m.enrollmentId,status:'recorded',value:99}))});
  const policy={version:1,status:'UNAPPROVED_SYNTHETIC_HYPOTHESIS',min_results:3,min_days:3,span_days:14,window_days:60,delta_pp:5,goal:70,fifth_label:true,oscillation:'opposing_steps_at_least_delta'},bound={scope,criterion:{objectiveId,objectiveVersion:1,rubricId,rubricVersion:1,instrumentId:inst.id,maxScoreUnits:100,policySha256:l.policySha256},policy,asOf:'2027-03-28'};
  // No global fixture injection. Catalog selection comes from exact local receipts.
  await page.reload();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Bússola',exact:true}).click();
  const select=page.getByLabel('Turma e componente',{exact:true}),pane=page.getByRole('region',{name:'Prévia fictícia de indicadores'}),button=page.getByRole('button',{name:'Conferir indicadores da prévia'});
  await select.selectOption(a.classId+'|'+a.subjectId);
  await page.getByLabel('Data inicial',{exact:true}).fill('2027-01-27');await page.getByLabel('Data final',{exact:true}).fill('2027-03-28');
  await page.getByRole('button',{name:'Consultar critérios confirmados',exact:true}).click();
  const picker=page.getByLabel('Objetivo e critério confirmados',{exact:true});
  await expect(picker.getByRole('option',{name:'Explicar a adição com material concreto — Representação e explicação verificáveis'})).toHaveCount(1,{timeout:3000});
  await picker.selectOption({label:'Explicar a adição com material concreto — Representação e explicação verificáveis'});
  await page.getByLabel('Mínimo de resultados',{exact:true}).fill('3');
  await page.getByLabel('Mínimo de dias distintos',{exact:true}).fill('3');
  await page.getByLabel('Intervalo mínimo em dias',{exact:true}).fill('14');
  await page.getByLabel('Variação em pontos percentuais',{exact:true}).fill('5');
  await page.getByLabel('Referência percentual',{exact:true}).fill('70');
  await page.getByLabel('Exibir progresso observado nesta hipótese',{exact:true}).check();
  await page.getByRole('button',{name:'Preparar prévia fictícia',exact:true}).click();
  await expect(pane).toBeVisible();
  expect(await page.evaluate(()=>Object.hasOwn(window,'__planejaFictionalCer02Preview'))).toBe(false);
  async function consult(status){const before=snapshot(),response=page.waitForResponse(r=>r.url().endsWith('/api/bussola/radar-preview'));await button.focus();await page.keyboard.press('Enter');const res=await response;expect(res.status()).toBe(status);const body=await res.text();expect(body).not.toContain(excluded.id);expect(body).not.toContain('PRIVATE_STUDENT');expect(snapshot()).toBe(before);return JSON.parse(body)}
  const observed=await consult(200);expect(observed.categories).toEqual({vale_conferir:1,sem_sinal:1,inconclusivo:1,progresso_observado:1,dados_insuficientes:2});for(const [k,n] of Object.entries(observed.categories))await expect(pane.getByTestId('category-'+k)).toHaveText(String(n));await expect(pane.getByTestId('pending')).toHaveText('2');await expect(pane.getByTestId('excluded-assessments')).toHaveText('1');
  await expect(page.locator('body')).not.toContainText('PRIVATE_STUDENT');await expect(page.locator('body')).not.toContainText(excluded.id);for(const m of members)await expect(pane).not.toContainText(m.enrollmentId);
  await page.screenshot({path:process.env.PLANEJA_BROWSER_RESULTS+'/preview-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:process.env.PLANEJA_BROWSER_RESULTS+'/preview-mobile.png',fullPage:true});
  // Current catalog deactivation after teacher selects must deny cached preview.
  sql(db=>db.prepare('UPDATE essential_options SET active=0 WHERE id=?').run(inst.id));
  const inactive=await consult(422);expect(inactive.field).toBe('instrumentId');await expect(pane.getByRole('alert')).toBeVisible();await expect(pane.getByTestId('category-dados_insuficientes')).toHaveCount(0);
  sql(db=>db.prepare('UPDATE essential_options SET active=1 WHERE id=?').run(inst.id));await consult(200);await expect(pane.getByTestId('category-progresso_observado')).toHaveText('1');
  // Actual roster identity rebind without incrementing revision -> source stale.
  sql(db=>db.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(child.studentId,members[0].enrollmentId));
  const stale=await consult(200);expect(stale.insufficient).toBe(6);expect(stale.assessment_exclusions.stale_source_integrity_changed).toBe(3);await expect(pane.getByTestId('category-dados_insuficientes')).toHaveText('6');await expect(pane.getByTestId('excluded-assessments')).toHaveText('4');
  // Actual cross-scope response tampering, not a stand-in for DB identity proof.
  await page.route('**/api/bussola/radar-preview',async r=>{const res=await r.fetch(),body=await res.json();body.scope.subjectId=b.subjectId;await r.fulfill({response:res,json:body})});
  await button.click();await expect(pane.getByRole('alert')).toBeVisible();await expect(pane.getByTestId('category-dados_insuficientes')).toHaveCount(0);await page.unroute('**/api/bussola/radar-preview');
  await page.route('**/api/bussola/criteria',async route=>{const res=await route.fetch(),data=await res.json();data.scope.classId=b.classId;await route.fulfill({response:res,json:data})});
  await page.getByRole('button',{name:'Atualizar critérios',exact:true}).click();
  await expect(page.getByRole('region',{name:'Critérios do recorte'}).getByRole('alert')).toBeVisible();await expect(pane).toHaveCount(0);await expect(picker).toHaveCount(0);await page.unroute('**/api/bussola/criteria');
  await page.getByRole('button',{name:'Atualizar critérios',exact:true}).click();await expect(picker).toBeVisible();await expect(picker).toHaveValue('');
  await select.selectOption(b.classId+'|'+b.subjectId);await expect(pane).toHaveCount(0);
  await select.selectOption(inf.classId+'|'+inf.subjectId);await expect(pane).toHaveCount(0);await page.getByRole('button',{name:'Consultar registros',exact:true}).click();await expect(page.getByText('Vivência fictícia de brincar')).toBeVisible();await expect(page.getByRole('heading',{name:'Mapa de Descobertas'})).toBeVisible();await expect(page.getByText('Progresso observado',{exact:true})).toHaveCount(0);expect(external).toEqual([]);
  await page.screenshot({path:process.env.PLANEJA_BROWSER_RESULTS+'/preview-infant-mobile.png',fullPage:true});
 }finally{await app?.close();await rm(dir,{recursive:true,force:true})}
});
