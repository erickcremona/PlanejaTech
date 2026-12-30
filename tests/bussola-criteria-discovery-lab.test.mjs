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


const request=a=>({action:'listCriteria',...sc(a)});
test('read only latest confirmed criteria per exact scope, no student data or other scope',async t=>{
 const f=await fixture(t),o=obj(f.a),r=rub(f.a,o,f.inst),foreign=obj(f.b,{description:'FOREIGN_SENTINEL'}),pending=obj(f.a,{description:'Objetivo sem rubrica'});await good(f.h.r,ep,o);await good(f.h.r,ep,r);await good(f.h.r,ep,foreign);await good(f.h.r,ep,rub(f.b,foreign,f.inst));await good(f.h.r,ep,pending);
 const before=snapshot(f.h),out=await good(f.h.r,ep,request(f.a));
 assert.deepEqual(out.scope,sc(f.a));assert.equal(out.kind,'criteria_catalog_preview');assert.equal(out.policyStatus,'unapproved_hypothesis');assert.equal(out.objectives.length,2);assert.equal(out.objectives.find(x=>x.objectiveId===pending.objectiveId).criteria.length,0);
 const actual=out.objectives.find(x=>x.objectiveId===o.objectiveId);assert.equal(actual.objectiveVersion,1);assert.equal(actual.description,o.description);assert.equal(actual.criteria.length,1);assert.deepEqual(Object.keys(actual.criteria[0]).sort(),['criterion','instrumentId','maxScoreUnits','policySha256','rubricId','rubricVersion'].sort());assert.equal(actual.criteria[0].rubricId,r.rubricId);assert.equal(actual.criteria[0].criterion,r.criterion);assert.match(actual.criteria[0].policySha256,/^[a-f0-9]{64}$/);
 const body=JSON.stringify(out);assert.ok(!body.includes('FOREIGN_SENTINEL')&&!body.includes(f.b.classId)&&!body.includes(f.x.enrollmentId)&&!body.includes(f.x.studentId));assert.deepEqual(snapshot(f.h),before);
});
test('old objective/rubric versions cannot be selected, missing new rubric explicitly empty',async t=>{
 const f=await fixture(t),o=obj(f.a),r=rub(f.a,o,f.inst);await good(f.h.r,ep,o);await good(f.h.r,ep,r);
 const o2=obj(f.a,{objectiveId:o.objectiveId,expectedVersion:1,description:'Objetivo revisado'});await good(f.h.r,ep,o2);
 const before=snapshot(f.h),out=await good(f.h.r,ep,request(f.a));assert.equal(out.objectives[0].objectiveVersion,2);assert.deepEqual(out.objectives[0].criteria,[]);assert.deepEqual(snapshot(f.h),before);
 const r2=rub(f.a,o2,f.inst,{rubricId:r.rubricId,expectedVersion:1,criterion:'Critério revisado'});await good(f.h.r,ep,r2);
 const after=await good(f.h.r,ep,request(f.a));assert.equal(after.objectives[0].criteria.length,1);assert.equal(after.objectives[0].criteria[0].rubricVersion,2);assert.equal(after.objectives[0].criteria[0].criterion,'Critério revisado');
});
test('invalid authority, scope and inactive instrument stay closed without leaking corrupted content',async t=>{
 const f=await fixture(t),o=obj(f.a),r=rub(f.a,o,f.inst);await good(f.h.r,ep,o);await good(f.h.r,ep,r);
 // inactive catalog item is unavailable, not silently selected
 withDb(f.h,d=>d.prepare('UPDATE essential_options SET active=0 WHERE id=?').run(f.inst.id));
 const before=snapshot(f.h),out=await good(f.h.r,ep,request(f.a));assert.equal(out.objectives[0].criteria.length,0);assert.equal(out.objectives[0].inactiveCriteria,1);assert.deepEqual(snapshot(f.h),before);
 const infant=await f.h.r(ep,request(f.ei));assert.equal(infant.status,422);const wrong=await f.h.r(ep,{...request(f.a),subjectId:id()});assert.equal(wrong.status,422);
 withDb(f.h,d=>d.prepare("UPDATE lab_bussola_objective SET description='CORRUPT_SENTINEL' WHERE id=?").run(o.objectiveId));
 const tampered=snapshot(f.h),bad=await f.h.r(ep,request(f.a));assert.equal(bad.status,422);assert.ok(!(await bad.text()).includes('CORRUPT_SENTINEL'));assert.deepEqual(snapshot(f.h),tampered);
});
test('catalog authority receipt deletion and malformed id fail closed, no writes or raw IDs',async t=>{
 const f=await fixture(t),o=obj(f.a),r=rub(f.a,o,f.inst);await good(f.h.r,ep,o);await good(f.h.r,ep,r);
 assert.equal((await good(f.h.r,ep,request(f.a))).objectives[0].criteria.length,1);withDb(f.h,d=>{d.exec('PRAGMA foreign_keys=OFF');d.prepare('DELETE FROM lab_bussola_mutation WHERE id=?').run(r.operationId)});const before=snapshot(f.h),bad=await f.h.r(ep,request(f.a));assert.equal(bad.status,422);const err=await bad.json();assert.equal(err.field,'authorityReceipt');assert.ok(!JSON.stringify(err).includes(r.rubricId));assert.deepEqual(snapshot(f.h),before);
});

test('dedicated criteria route accepts exact scope only and cannot authorize mutation',async t=>{
 const f=await fixture(t),o=obj(f.a),r=rub(f.a,o,f.inst);await good(f.h.r,ep,o);await good(f.h.r,ep,r);const before=snapshot(f.h);
 const out=await good(f.h.r,'/api/bussola/criteria',sc(f.a));assert.equal(out.objectives[0].criteria.length,1);
 const deny=await f.h.r('/api/bussola/criteria',obj(f.a));assert.equal(deny.status,422);assert.deepEqual(snapshot(f.h),before);
});
