import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
import {openPlanningStore} from '../src/modules/planejamento/store.mjs';
import {appMigrations} from '../src/runtime/database.mjs';
const input=(segment,grade,subjectName)=>({schoolYear:2027,segment,grade,className:'Turma fictícia',subjectName,operationId:randomUUID()});
const period=(link,extra={})=>({...link,id:randomUUID(),operationId:randomUUID(),expectedRevision:0,status:'saved',periodicity:'bimestral',startDate:'2027-03-01',endDate:'2027-03-10',objective:'Objetivo fictício',content:'Proposta fictícia',skillId:null,...extra});
const lesson=(p,extra={})=>({id:randomUUID(),periodId:p.id,operationId:randomUUID(),expectedRevision:0,status:'saved',title:'Experiência fictícia',date:'2027-03-05',duration:50,objective:'Objetivo',content:'Rotina',methodology:'Mediação',activities:'Brincadeira',resources:'Materiais',assessment:'Observação coletiva',...extra});
function setup(t){const dir=mkdtempSync(join(tmpdir(),'planeja-segmentos-'));const c=openCurriculumStore(dir,{migrations:appMigrations}),p=openPlanningStore(dir);t.after(()=>{p.close();c.close();rmSync(dir,{recursive:true,force:true})});return {dir,c,p}}
test('segmentos canônicos e regras de grupo, série e referência',t=>{const {c}=setup(t);
 for(const x of [input('infantil',1,'O eu, o outro e o nós'),input('infantil',3,'Campos de experiências integrados'),input('medio',2,'Física'),input('medio',3,'Itinerário de aprofundamento · Ciências da Natureza')]){const a=c.saveClassAndSubject(x);assert.deepEqual(c.saveClassAndSubject(x),a)}
 for(const x of [input('infantil',4,'Campos de experiências integrados'),input('infantil',1,'Matemática'),input('medio',4,'Física'),input('medio',1,'Campos de experiências integrados'),input('medio',2,'Itinerário de aprofundamento · Não existe'),input('outro',1,'Arte')])assert.throws(()=>c.saveClassAndSubject(x),{code:'validation_error'});
 assert.equal(c.listClassesAndSubjects().length,4)
});
test('semana e duração flexível são específicas de Infantil e preservam planos anteriores',t=>{
 const {c,p,dir}=setup(t);
 const f=c.saveClassAndSubject(input('fundamental',5,'Matemática')),fp=p.savePeriod(period(f)),fl=p.saveLesson(lesson(fp));
 const oldDraft=p.saveLesson(lesson(fp,{title:'Rascunho fundamental',status:'draft',duration:null}));
 const i=c.saveClassAndSubject(input('infantil',2,'Campos de experiências integrados')),ip=p.savePeriod(period(i,{periodicity:'semanal'})),draft=p.saveLesson(lesson(ip,{status:'draft',duration:null}));
 const save=lesson(ip,{id:draft.id,expectedRevision:1,duration:null}),il=p.saveLesson(save);assert.deepEqual(p.saveLesson(save),il);
 assert.throws(()=>p.savePeriod(period(f,{periodicity:'semanal'})),{code:'validation_error',field:'periodicity'});
 assert.throws(()=>p.saveLesson(lesson(fp,{duration:null})),{code:'validation_error',field:'duration'});
 const m=c.saveClassAndSubject(input('medio',2,'Física')),mp=p.savePeriod(period(m));assert.throws(()=>p.saveLesson(lesson(mp,{duration:null})),{code:'validation_error',field:'duration'});const ml=p.saveLesson(lesson(mp));
 const reopen=openPlanningStore(dir);try{const actual=reopen.listPlans();assert.deepEqual(actual.periods,[fp,ip,mp]);assert.deepEqual(actual.lessons,[fl,oldDraft,il,ml]);assert.equal(il.duration,null);assert.equal(ip.periodicity,'semanal')}finally{reopen.close()}
});
test('referência canônica do Médio não altera o nome de disciplina livre legado',t=>{
 const {c}=setup(t);
 const old=c.saveClassAndSubject(input('fundamental',5,'física'));
 const next=c.saveClassAndSubject(input('medio',2,'Física'));
 const records=c.listClassesAndSubjects();
 assert.equal(records.find(x=>x.classId===old.classId).subjectName,'física');
 assert.equal(records.find(x=>x.classId===next.classId).subjectName,'Física');
});
