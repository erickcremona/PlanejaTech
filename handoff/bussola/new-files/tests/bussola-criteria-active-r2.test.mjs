// Disposable test-only SQLite tables; no production migration or user_version change.
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';import {setup,good,id} from './acomp-fixture.mjs';
const ep='/api/bussola/linkage',assess='/api/assessments';
const ddl=`
CREATE TABLE lab_bussola_objective(id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),class_id TEXT NOT NULL,subject_id TEXT NOT NULL,school_year INTEGER NOT NULL,description TEXT NOT NULL,authority_op TEXT NOT NULL UNIQUE REFERENCES lab_bussola_mutation(id) DEFERRABLE INITIALLY DEFERRED,PRIMARY KEY(id,version),FOREIGN KEY(class_id,subject_id) REFERENCES class_subjects(class_id,subject_id));
CREATE TABLE lab_bussola_rubric(id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),objective_id TEXT NOT NULL,objective_version INTEGER NOT NULL,instrument_id TEXT NOT NULL REFERENCES essential_options(id),max_score_units INTEGER NOT NULL CHECK(max_score_units BETWEEN 1 AND 1000000),criterion TEXT NOT NULL,authority_op TEXT NOT NULL UNIQUE REFERENCES lab_bussola_mutation(id) DEFERRABLE INITIALLY DEFERRED,PRIMARY KEY(id,version),FOREIGN KEY(objective_id,objective_version) REFERENCES lab_bussola_objective(id,version));
CREATE TABLE lab_bussola_link(assessment_id TEXT NOT NULL,assessment_revision INTEGER NOT NULL,objective_id TEXT NOT NULL,objective_version INTEGER NOT NULL,rubric_id TEXT NOT NULL,rubric_version INTEGER NOT NULL,source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64),policy_sha256 TEXT NOT NULL CHECK(length(policy_sha256)=64),authority_op TEXT NOT NULL UNIQUE REFERENCES lab_bussola_mutation(id) DEFERRABLE INITIALLY DEFERRED,PRIMARY KEY(assessment_id,assessment_revision),FOREIGN KEY(assessment_id,assessment_revision) REFERENCES assessment_history(assessment_id,revision),FOREIGN KEY(objective_id,objective_version) REFERENCES lab_bussola_objective(id,version),FOREIGN KEY(rubric_id,rubric_version) REFERENCES lab_bussola_rubric(id,version));
CREATE TABLE lab_bussola_mutation(id TEXT PRIMARY KEY,action TEXT NOT NULL,payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),result_json TEXT NOT NULL);
`;
function withDb(h,work,readOnly=false){const d=new DatabaseSync(join(h.dir,'planejatech.sqlite3'),{readOnly});try{d.exec('PRAGMA foreign_keys=ON');return work(d)}finally{d.close()}}
function snapshot(h){return withDb(h,d=>({version:d.prepare('PRAGMA user_version').get().user_version,tables:Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]))}),true)}
const sc=a=>({classId:a.classId,subjectId:a.subjectId,schoolYear:2027});
async function fixture(t){const h=await setup(t);await h.profile();const a=await h.cls('Turma de ligação QA'),b=await h.cls('Outra turma QA'),ei=await h.cls('Infantil QA','infantil'),x=await h.student(a,'Estudante fictício 0',1),y=await h.student(a,'Estudante fictício pendente',2),xx=await h.student(b,'Estudante isolado',1);const inst=(await good(h.r,'/api/options')).find(o=>o.group==='instruments'),concept=(await good(h.r,'/api/options')).find(o=>o.group==='concepts');withDb(h,d=>d.exec(ddl));return {h,a,b,ei,x,y,xx,inst,concept}}
async function assessment(h,a,inst,results,extra={}){return good(h.r,assess,{action:'save',...sc(a),schoolYear:undefined,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Mesmo título fictício',date:'2027-03-05',instrumentId:inst.id,kind:'numeric',maxScoreUnits:1000,results,...extra})}
const obj=(a,extra={})=>({action:'defineObjective',...sc(a),objectiveId:id(),expectedVersion:0,description:'Explicar a adição com material concreto',operationId:id(),confirmed:true,...extra});
const rub=(a,o,inst,extra={})=>({action:'defineRubric',...sc(a),objectiveId:o.objectiveId,objectiveVersion:o.expectedVersion+1,rubricId:id(),expectedVersion:0,instrumentId:inst.id,maxScoreUnits:1000,criterion:'Representação e explicação verificáveis',operationId:id(),confirmed:true,...extra});
const link=(a,p,o,r,extra={})=>({action:'linkAssessment',...sc(a),assessmentId:p.id,assessmentRevision:p.revision,objectiveId:o.objectiveId,objectiveVersion:o.expectedVersion+1,rubricId:r.rubricId,rubricVersion:r.expectedVersion+1,operationId:id(),confirmed:true,...extra});
const inspect=(a,p)=>({action:'inspectAssessment',...sc(a),assessmentId:p.id,assessmentRevision:p.revision});
async function deny(h,q,status){const r=await h.r(ep,q);assert.equal(r.status,status,JSON.stringify(await r.json()));}
const counts=s=>Object.fromEntries(Object.entries(s.tables).filter(([k])=>k.startsWith('lab_bussola_')).map(([k,v])=>[k,v.length]));



const preview='/api/bussola/radar-preview';
const policy={version:1,status:'UNAPPROVED_SYNTHETIC_HYPOTHESIS',min_results:3,min_days:3,span_days:14,window_days:60,delta_pp:5,goal:70,fifth_label:true,oscillation:'opposing_steps_at_least_delta'};
test('deactivation after selection blocks current preview and new link but preserves historical exact record',async t=>{
 const f=await fixture(t),o=obj(f.a),r=rub(f.a,o,f.inst);await good(f.h.r,ep,o);await good(f.h.r,ep,r);
 const v=[{enrollmentId:f.x.enrollmentId,status:'recorded',value:0},{enrollmentId:f.y.enrollmentId,status:'pending',value:null}];
 const a=await assessment(f.h,f.a,f.inst,v),b=await assessment(f.h,f.a,f.inst,v);await good(f.h.r,ep,link(f.a,a,o,r));
 assert.equal((await good(f.h.r,'/api/bussola/criteria',sc(f.a))).objectives[0].criteria.length,1);
 const selected={...sc(f.a),objectiveId:o.objectiveId,objectiveVersion:1,rubricId:r.rubricId,rubricVersion:1,asOf:'2027-03-28',policy,confirmed:true};
 assert.equal((await good(f.h.r,preview,selected)).valid_evidence,1);
 withDb(f.h,d=>d.prepare('UPDATE essential_options SET active=0 WHERE id=?').run(f.inst.id));
 const before=snapshot(f.h),cat=await good(f.h.r,'/api/bussola/criteria',sc(f.a));assert.equal(cat.objectives[0].criteria.length,0);assert.equal(cat.objectives[0].inactiveCriteria,1);
 const cached=await f.h.r(preview,selected);assert.equal(cached.status,422);assert.equal((await cached.json()).field,'instrumentId');
 const newLink=await f.h.r(ep,link(f.a,b,o,r));assert.equal(newLink.status,422);assert.equal((await newLink.json()).field,'instrumentId');
 // Past explicit link/assessment is historical authority, not retroactive deletion.
 const old=await good(f.h.r,ep,inspect(f.a,a));assert.equal(old.linkStatus,'current');assert.equal(old.evidence.find(x=>x.enrollmentId===f.x.enrollmentId).observedValue,0);assert.deepEqual(snapshot(f.h),before);
});
