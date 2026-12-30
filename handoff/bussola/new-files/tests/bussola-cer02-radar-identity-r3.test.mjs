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

const radar='/api/bussola/radar-preview';
const policy={version:1,status:'UNAPPROVED_SYNTHETIC_HYPOTHESIS',min_results:3,min_days:3,span_days:14,window_days:60,delta_pp:5,goal:70,fifth_label:true,oscillation:'opposing_steps_at_least_delta'};
async function radarSeed(t){const h=await setup(t);await h.profile();const a=await h.cls('Radar turma QA'),b=await h.cls('Radar fora QA'),ei=await h.cls('Radar infantil QA','infantil'),members=[];for(let i=0;i<6;i++)members.push(await h.student(a,'Pessoa fictícia '+String.fromCharCode(65+i),i+1));const outside=await h.student(b,'Pessoa fora QA',1),inf=await h.student(ei,'Criança fictícia QA',1);const inst=(await good(h.r,'/api/options')).find(o=>o.group==='instruments');withDb(h,d=>d.exec(ddl));const o=obj(a);await good(h.r,ep,o);const r=rub(a,o,inst,{maxScoreUnits:100});await good(h.r,ep,r);
 const columns=[[40,80,40,40,null,55],[42,81,65,50,null,null],[41,79,45,65,null,null]],dates=['2027-03-01','2027-03-12','2027-03-22'],ps=[];
 for(let i=0;i<3;i++){const results=members.map((m,j)=>({enrollmentId:m.enrollmentId,status:columns[i][j]===null?(j===4?'absent':'pending'):'recorded',value:columns[i][j]}));const p=await assessment(h,a,inst,results,{date:dates[i],maxScoreUnits:100});await good(h.r,ep,link(a,p,o,r));ps.push(p)}
 return {h,a,b,ei,members,outside,inf,inst,o,r,ps,columns};}
const query=(f,extra={})=>({...sc(f.a),asOf:'2027-03-28',objectiveId:f.o.objectiveId,objectiveVersion:1,rubricId:f.r.rubricId,rubricVersion:1,policy,confirmed:true,...extra});
const labels=(v)=>v.students.map(x=>x.label);

test('raw distinct concurrent enrollment of same stable pupil blocks preview, no write or ID leak',async t=>{
 const f=await radarSeed(t),pupil=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.members[0].enrollmentId).student_id),duplicate=id();
 withDb(f.h,d=>d.prepare('INSERT INTO class_enrollment(id,student_id,class_id,roll_no,valid_from,valid_to,revision) VALUES(?,?,?,?,?,?,?)').run(duplicate,pupil,f.a.classId,99,'2027-02-01',null,1));
 const before=snapshot(f.h),out=await f.h.r(radar,query(f)),body=await out.text();assert.equal(out.status,422,body);assert.ok(!body.includes(pupil)&&!body.includes(duplicate));assert.deepEqual(snapshot(f.h),before);
});
test('silent SQL stable pupil rebind without enrollment revision invalidates historic authority and excludes old points',async t=>{
 const f=await radarSeed(t),eid=f.members[0].enrollmentId,before=await good(f.h.r,radar,query(f)),old=withDb(f.h,d=>d.prepare('SELECT student_id,revision FROM class_enrollment WHERE id=?').get(eid)),next=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.outside.enrollmentId).student_id);
 assert.notEqual(old.student_id,next);withDb(f.h,d=>d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(next,eid));assert.equal(withDb(f.h,d=>d.prepare('SELECT revision FROM class_enrollment WHERE id=?').get(eid).revision),old.revision);
 const after=snapshot(f.h),inspectResult=await good(f.h.r,ep,inspect(f.a,f.ps[0]));assert.equal(inspectResult.linkStatus,'stale');assert.equal(inspectResult.reason,'source_integrity_changed');assert.deepEqual(inspectResult.evidence,[]);
 const r=await good(f.h.r,radar,query(f));assert.equal(r.assessment_exclusions.stale_source_integrity_changed,3);assert.equal(r.valid_evidence,0);assert.equal(r.insufficient,6);assert.notEqual(r.digest,before.digest);assert.ok(!JSON.stringify(r).includes(old.student_id)&&!JSON.stringify(r).includes(next));assert.deepEqual(snapshot(f.h),after);
});
test('unknown unlinked or stale sources expose reason counts, never assessment identifiers or dates',async t=>{
 const f=await radarSeed(t),results=f.members.map(m=>({enrollmentId:m.enrollmentId,status:'recorded',value:90})),unlinked=await assessment(f.h,f.a,f.inst,results,{date:'2027-03-25',maxScoreUnits:100});
 withDb(f.h,d=>{d.exec('PRAGMA foreign_keys=OFF');const l=d.prepare('SELECT authority_op FROM lab_bussola_link WHERE assessment_id=?').get(f.ps[0].id);d.prepare('DELETE FROM lab_bussola_mutation WHERE id=?').run(l.authority_op)});
 const before=snapshot(f.h),v=await good(f.h.r,radar,query(f));
 assert.equal(v.assessment_exclusions.unlinked,1);assert.equal(v.assessment_exclusions.stale_authority_receipt_missing_or_changed,1);assert.ok(!JSON.stringify(v).includes(unlinked.id));assert.ok(!JSON.stringify(v).includes(f.ps[0].id));assert.ok(!Object.hasOwn(v,'excluded_sources'));assert.deepEqual(snapshot(f.h),before);
});
test('source with two historical enrollments bound to same pupil refuses a new confirmed link atomically',async t=>{
 const f=await radarSeed(t),results=f.members.map(m=>({enrollmentId:m.enrollmentId,status:'recorded',value:90})),p=await assessment(f.h,f.a,f.inst,results,{date:'2027-03-25',maxScoreUnits:100});
 const first=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.members[0].enrollmentId).student_id);
 withDb(f.h,d=>d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(first,f.members[1].enrollmentId));
 const before=snapshot(f.h),response=await f.h.r(ep,link(f.a,p,f.o,f.r)),body=await response.text();assert.equal(response.status,422,body);assert.ok(!body.includes(first));assert.deepEqual(snapshot(f.h),before);
});
test('unobserved current roster member identity change still changes internal freshness digest without exposing student id',async t=>{
 const f=await radarSeed(t),added=await f.h.student(f.a,'Pessoa fictícia sem observação',7,'2027-03-25'),old=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(added.enrollmentId).student_id),replacement=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.outside.enrollmentId).student_id);
 const before=await good(f.h.r,radar,query(f));assert.equal(before.eligible,7);assert.equal(before.valid_evidence,13);assert.equal(before.students.find(x=>x.enrollmentId===added.enrollmentId).points.length,0);
 withDb(f.h,d=>d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(replacement,added.enrollmentId));
 const snap=snapshot(f.h),after=await good(f.h.r,radar,query(f));assert.notEqual(after.digest,before.digest);assert.deepEqual(after.students,before.students);assert.equal(after.valid_evidence,before.valid_evidence);assert.ok(!JSON.stringify(after).includes(old)&&!JSON.stringify(after).includes(replacement));assert.deepEqual(snapshot(f.h),snap);
});
test('stable identity missing referenced pupil fails closed rather than silently excluding or exposing name',async t=>{
 const f=await radarSeed(t),fake=id(),eid=f.members[0].enrollmentId;
 withDb(f.h,d=>{d.exec('PRAGMA foreign_keys=OFF');d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(fake,eid)});
 const before=snapshot(f.h),out=await f.h.r(radar,query(f)),body=await out.text();assert.equal(out.status,422,body);assert.ok(!body.includes(fake));const inspectResult=await good(f.h.r,ep,inspect(f.a,f.ps[0]));assert.equal(inspectResult.linkStatus,'stale');assert.deepEqual(inspectResult.evidence,[]);assert.deepEqual(snapshot(f.h),before);
});
