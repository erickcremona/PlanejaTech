import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {ensureProfile} from './profile-fixture.mjs';
const id=()=>crypto.randomUUID();
test('Radar R3 rejects corrupt narrative and missing result, removes stale evidence and never exposes sentinel',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-bussola-r3-ui-'));let app;const external=[];
 const mutate=fn=>{const db=new DatabaseSync(join(dir,'planejatech.sqlite3'));try{return fn(db)}finally{db.close()}};
 const snapshot=()=>mutate(db=>JSON.stringify(Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]))));
 try{
  app=await startLocalApplication({dataDirectory:dir,requireAssets:true});
  await page.route('**/*',r=>{const u=new URL(r.request().url());if(['http:','https:'].includes(u.protocol)&&!['localhost','127.0.0.1'].includes(u.hostname)){external.push(u.origin);return r.abort()}return r.continue()});
  await page.goto(app.launchUrl);await ensureProfile(page);
  const api=(path,data)=>page.evaluate(async({path,data})=>{const t=sessionStorage.getItem('planejatech.session.v2'),h={Authorization:'Bearer '+t},s=await(await fetch('/session',{headers:h})).json(),res=await fetch(path,data===null?{headers:h}:{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(data)});if(!res.ok)throw Error('Fixture '+res.status);return res.json()},{path,data});
  const a=await api('/api/classes',{operationId:id(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma QA',subjectName:'Matemática'}),b=await api('/api/classes',{operationId:id(),schoolYear:2027,segment:'infantil',grade:2,className:'Turma Infantil QA',subjectName:'Campos de experiências integrados'});
  const student=(scope,name)=>api('/api/students',{action:'save',...scope,operationId:id(),enrollmentId:id(),studentId:id(),expectedRevision:0,name,rollNo:1,validFrom:'2027-02-01',validTo:null});
  const x=await student(a,'Aluno QA'),y=await student(b,'Criança QA'),opts=await api('/api/options',null),assessment=await api('/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Avaliação fictícia',date:'2027-03-05',instrumentId:opts.find(o=>o.group==='instruments').id,kind:'numeric',maxScoreUnits:1000,results:[{enrollmentId:x.enrollmentId,status:'recorded',value:0}]}),obs=await api('/api/followup',{action:'saveObservation',...b,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:y.enrollmentId,date:'2027-03-05',categoryId:opts.find(o=>o.group==='observationKinds').id,content:'Explorou materiais fictícios'});
  await page.reload();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Bússola',exact:true}).click();
  const scope=page.getByLabel('Turma e componente',{exact:true}),button=page.getByRole('button',{name:'Consultar registros',exact:true});
  async function query(status){const before=snapshot(),response=page.waitForResponse(r=>r.url().endsWith('/api/bussola/evidence'));await button.focus();await page.keyboard.press('Enter');const r=await response;expect(r.status()).toBe(status);const body=await r.text();expect(body).not.toContain('PRIVATE_SENTINEL');if(status===422)expect(JSON.parse(body)).toEqual({error:'validation_error',field:'sourceEvidence'});expect(snapshot()).toBe(before)}
  await scope.selectOption(a.classId+'|'+a.subjectId);await query(200);await page.getByRole('button',{name:'Conferir evidências de origem',exact:true}).click();await expect(page.getByText('Lançado: 0 de 10',{exact:true})).toBeVisible();
  await scope.selectOption(b.classId+'|'+b.subjectId);await expect(page.getByText('Lançado: 0 de 10',{exact:true})).toHaveCount(0);await query(200);await expect(page.getByText('Explorou materiais fictícios')).toBeVisible();
  mutate(db=>db.prepare("UPDATE student_observations SET content='PRIVATE_SENTINEL' WHERE id=?").run(obs.id));
  await page.setViewportSize({width:390,height:844});await query(422);await expect(page.getByRole('alert')).toHaveText('Não foi possível conferir este recorte. Nenhum registro foi alterado.');await expect(page.getByText('Explorou materiais fictícios')).toHaveCount(0);await expect(page.locator('body')).not.toContainText('PRIVATE_SENTINEL');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:process.env.PLANEJA_BROWSER_RESULTS+'/radar-r3-corrupt-mobile.png',fullPage:true});
  mutate(db=>db.prepare('DELETE FROM assessment_results WHERE assessment_id=?').run(assessment.id));
  await scope.selectOption(a.classId+'|'+a.subjectId);await expect(page.getByRole('alert')).toHaveCount(0);await query(422);await expect(page.getByRole('alert')).toHaveText('Não foi possível conferir este recorte. Nenhum registro foi alterado.');await expect(page.getByText('Registros legados',{exact:true})).toHaveCount(0);await expect(page.getByText('Lançado: 0 de 10',{exact:true})).toHaveCount(0);await expect(page.locator('body')).not.toContainText('PRIVATE_SENTINEL');expect(external).toEqual([]);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true})}
});
