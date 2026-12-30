import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {readFileSync,existsSync,cpSync,mkdirSync} from 'node:fs';
import {chromium} from '../../frontend/node_modules/playwright/index.mjs';
import {ensureProfile,ensureTerms} from '../../frontend/tests/profile-fixture.mjs';
const [install,localBase,baseline]=process.argv.slice(2);
assert.equal(process.platform,'win32');
assert.equal(process.version,'v24.24.0');
const {verifyPackageManifest}=await import(pathToFileURL(join(install,'packaging','homologacao','catalog-online-launcher.mjs')));assert.equal(verifyPackageManifest(install),true);
const {startHomologation,homologationDirectory}=await import(pathToFileURL(join(install,'packaging','homologacao','launcher.mjs')));
mkdirSync(localBase,{recursive:true});
const {prepareHomologationBase}=await import(pathToFileURL(join(install,'packaging','homologacao','private-storage.mjs')));
const prepared=await prepareHomologationBase(localBase,async()=>true);assert.equal(prepared.status,'ready');
const base=prepared.dir;
const db=join(homologationDirectory(base),'planejatech.sqlite3');
assert.equal(existsSync(db),false);
let legacy=null,legacyClasses=null,legacyInput=null,legacyLink=null,legacyBackup=null;
if(baseline){
 const {openCurriculumStore}=await import(pathToFileURL(join(baseline,'src/modules/curriculo/store.mjs')));
 const {openPlanningStore}=await import(pathToFileURL(join(baseline,'src/modules/planejamento/store.mjs')));
 const {appMigrations}=await import(pathToFileURL(join(baseline,'src/runtime/database.mjs')));
 const oldDir=homologationDirectory(base);
 const c=openCurriculumStore(oldDir,{migrations:appMigrations});
 legacyInput={schoolYear:2027,segment:'fundamental',grade:5,className:'5 A legado fictício',subjectName:'Matemática',operationId:randomUUID()};
 const link=c.saveClassAndSubject(legacyInput);legacyLink=link;legacyClasses=c.listClassesAndSubjects();c.close();
 const p=openPlanningStore(oldDir);try{
  const period=p.savePeriod({...link,id:randomUUID(),operationId:randomUUID(),expectedRevision:0,status:'saved',periodicity:'bimestral',startDate:'2027-03-01',endDate:'2027-04-30',objective:'Objetivo antigo',content:'Conteúdo antigo',skillId:null});
  const lesson={periodId:period.id,id:randomUUID(),operationId:randomUUID(),expectedRevision:0,status:'saved',title:'Aula antiga fictícia',date:'2027-03-05',duration:50,objective:'Objetivo antigo',content:'Conteúdo antigo',methodology:'Discussão',activities:'Exercício',resources:'Papel',assessment:'Observação'};
  p.saveLesson(lesson);p.saveLesson({...lesson,id:randomUUID(),operationId:randomUUID(),status:'draft'});legacy=p.listPlans();
 }finally{p.close()}
 legacyBackup=join(base,'rollback-fixture');cpSync(oldDir,legacyBackup,{recursive:true});
}
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
let app, outside=0;
await page.route('**/*',route=>{
 const u=new URL(route.request().url());
 return (app&&u.origin===app.address)||u.protocol==='data:'?route.continue():(outside++,route.abort());
});
let opened=false;
async function launch(){app=await startHomologation(base);await page.goto(app.launchUrl);await ensureTerms(page,{forbid:opened,timeout:90000});await ensureProfile(page);opened=true}
async function role(name){await page.getByRole('button',{name,exact:true}).click()}
try{
 await launch();
 await role('Começar planejamento');await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');await page.getByLabel('Nome da turma').fill('5 A fictício');await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');await role('Salvar e continuar');
 await page.getByLabel('Periodicidade',{exact:true}).selectOption('bimestral');await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');await page.getByLabel('Objetivos do período').fill('Frações');await page.getByLabel('Conteúdos do período').fill('Partes');await role('Salvar período');await role('Planejar aula');
 await page.getByLabel('Título da aula').fill('Frações fictícias');await page.getByLabel('Data da aula').fill('2027-03-05');await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações');await page.getByLabel('Metodologia').fill('Discussão');await page.getByLabel('Atividades').fill('Exercícios');await page.getByLabel('Recursos',{exact:true}).fill('Papel');await page.getByLabel('Avaliação').fill('Observação');await role('Salvar aula');await page.getByRole('heading',{name:'Plano de aula salvo'}).waitFor();assert.equal(existsSync(db),true);
 await app.close();app=null;await launch();await role('Meus planos');await page.getByText('Frações fictícias',{exact:false}).first().waitFor();await page.getByRole('button',{name:'Ver aula',exact:true}).last().click();await page.getByText('Comparar frações',{exact:true}).waitFor();
 async function newStage(stage,grade,name){await role('Início');await role('Começar planejamento');await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Segmento de ensino').selectOption(stage);await page.getByLabel(stage==='infantil'?'Grupo etário':'Ano / série').selectOption(grade);await page.getByLabel('Nome da turma').fill(name)}
 async function stagePlan(infantil,title){
  await role('Salvar e continuar');await page.getByLabel('Periodicidade',{exact:true}).selectOption(infantil?'semanal':'bimestral');await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-03-10');await page.getByLabel(infantil?'Objetivos de aprendizagem e desenvolvimento':'Objetivos do período').fill('Objetivo fictício');await page.getByLabel(infantil?'Propostas e rotina':'Conteúdos do período').fill('Proposta fictícia');await role('Salvar período');await role(infantil?'Planejar vivência':'Planejar aula');
  await page.getByLabel(infantil?'Título da vivência':'Título da aula').fill(title);await page.getByLabel(infantil?'Data da vivência':'Data da aula').fill('2027-03-05');if(!infantil)await page.getByLabel('Duração (minutos)').fill('50');
  for(const label of infantil?['Mediação','Interações e brincadeiras','Espaços e materiais','Observação e registro pedagógico']:['Metodologia','Atividades','Recursos','Avaliação'])await page.getByLabel(label,{exact:true}).fill('Registro fictício');
  await role(infantil?'Salvar vivência':'Salvar aula');await page.getByRole('heading',{name:infantil?'Plano de vivência salvo':'Plano de aula salvo'}).waitFor();
 }
 await newStage('infantil','2','Creche fictícia');await page.getByLabel('Campo de experiências',{exact:true}).selectOption('Campos de experiências integrados');await stagePlan(true,'Vivência fictícia');
 await newStage('medio','2','Médio fictício');await page.getByLabel('Tipo de planejamento').selectOption('fgb');await page.getByLabel('Área do conhecimento').selectOption('Ciências da Natureza');await page.getByLabel('Componente curricular',{exact:true}).selectOption('Física');await stagePlan(false,'Aula de Física fictícia');
 await newStage('medio','3','Itinerário fictício');await page.getByLabel('Tipo de planejamento').selectOption('ifa');await page.getByLabel('Área do conhecimento').selectOption('Ciências da Natureza');await stagePlan(false,'Projeto fictício');
 await app.close();app=null;await launch();await role('Meus planos');
 for(const title of ['Frações fictícias','Vivência fictícia','Aula de Física fictícia','Projeto fictício'])await page.getByText(title,{exact:true}).waitFor();
 assert.equal(outside,0);await app.close();app=null;
 if(legacy){const {openCurriculumStore}=await import(pathToFileURL(join(install,'src/modules/curriculo/store.mjs')));const {appMigrations}=await import(pathToFileURL(join(install,'src/runtime/database.mjs')));
  const c=openCurriculumStore(homologationDirectory(base),{migrations:appMigrations});try{assert.deepEqual(c.saveClassAndSubject(legacyInput),legacyLink);assert.deepEqual(c.listClassesAndSubjects().filter(x=>legacyClasses.some(y=>y.classId===x.classId)),legacyClasses)}finally{c.close()}
  const before=readFileSync(db);const {openPlanningStore:openLegacy}=await import(pathToFileURL(join(baseline,'src/modules/planejamento/store.mjs')));const restored=openLegacy(legacyBackup);try{assert.deepEqual(restored.listPlans(),legacy)}finally{restored.close()}assert.deepEqual(readFileSync(db),before);
  const {openPlanningStore}=await import(pathToFileURL(join(install,'src/modules/planejamento/store.mjs')));const p=openPlanningStore(homologationDirectory(base));try{const actual=p.listPlans();for(const k of ['periods','lessons'])assert.deepEqual(actual[k].filter(x=>legacy[k].some(y=>y.id===x.id)),legacy[k]);}finally{p.close()}}

 console.log(JSON.stringify({runtime:process.version,jornada:'passed',segmentos:['fundamental','infantil','medio'],legacy_preserved:legacy?'passed':'not_run',rollback_isolated_copy:legacy?'passed':'not_run',retomada:'passed',outbound_browser_requests:outside,database_bytes:readFileSync(db).length}));
}finally{await browser.close();await app?.close()}
