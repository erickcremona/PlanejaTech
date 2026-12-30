import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';import {setup,good,id} from './acomp-fixture.mjs';
const ddl=`
CREATE TABLE lab_bussola_objective(id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),class_id TEXT NOT NULL,subject_id TEXT NOT NULL,school_year INTEGER NOT NULL,description TEXT NOT NULL,authority_op TEXT NOT NULL UNIQUE REFERENCES lab_bussola_mutation(id) DEFERRABLE INITIALLY DEFERRED,PRIMARY KEY(id,version),FOREIGN KEY(class_id,subject_id) REFERENCES class_subjects(class_id,subject_id));
CREATE TABLE lab_bussola_rubric(id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),objective_id TEXT NOT NULL,objective_version INTEGER NOT NULL,instrument_id TEXT NOT NULL REFERENCES essential_options(id),max_score_units INTEGER NOT NULL CHECK(max_score_units BETWEEN 1 AND 1000000),criterion TEXT NOT NULL,authority_op TEXT NOT NULL UNIQUE REFERENCES lab_bussola_mutation(id) DEFERRABLE INITIALLY DEFERRED,PRIMARY KEY(id,version),FOREIGN KEY(objective_id,objective_version) REFERENCES lab_bussola_objective(id,version));
CREATE TABLE lab_bussola_link(assessment_id TEXT NOT NULL,assessment_revision INTEGER NOT NULL,objective_id TEXT NOT NULL,objective_version INTEGER NOT NULL,rubric_id TEXT NOT NULL,rubric_version INTEGER NOT NULL,source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64),policy_sha256 TEXT NOT NULL CHECK(length(policy_sha256)=64),authority_op TEXT NOT NULL UNIQUE REFERENCES lab_bussola_mutation(id) DEFERRABLE INITIALLY DEFERRED,PRIMARY KEY(assessment_id,assessment_revision),FOREIGN KEY(assessment_id,assessment_revision) REFERENCES assessment_history(assessment_id,revision),FOREIGN KEY(objective_id,objective_version) REFERENCES lab_bussola_objective(id,version),FOREIGN KEY(rubric_id,rubric_version) REFERENCES lab_bussola_rubric(id,version));
CREATE TABLE lab_bussola_mutation(id TEXT PRIMARY KEY,action TEXT NOT NULL,payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),result_json TEXT NOT NULL);
`;
const missionDDL=`
CREATE TABLE lab_bussola_cycle(id TEXT PRIMARY KEY,class_id TEXT NOT NULL,subject_id TEXT NOT NULL,enrollment_id TEXT NOT NULL,teacher_revision INTEGER NOT NULL,revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL,previous_id TEXT UNIQUE REFERENCES lab_bussola_cycle(id));
CREATE TABLE lab_bussola_cycle_history(cycle_id TEXT NOT NULL REFERENCES lab_bussola_cycle(id),revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL,PRIMARY KEY(cycle_id,revision));
CREATE TABLE lab_bussola_cycle_receipt(operation_id TEXT PRIMARY KEY,payload_sha256 TEXT NOT NULL,cycle_id TEXT NOT NULL,revision INTEGER NOT NULL,result_sha256 TEXT NOT NULL,action TEXT NOT NULL,target_cycle_id TEXT NOT NULL,payload_json TEXT NOT NULL,scope_json TEXT NOT NULL,FOREIGN KEY(cycle_id,revision) REFERENCES lab_bussola_cycle_history(cycle_id,revision));
`;
const ep='/api/bussola/intervention',link='/api/bussola/linkage',year=Number(new Date().toISOString().slice(0,4)),days=[year+'-03-01',year+'-03-02',year+'-03-03',year+'-03-04',year+'-03-05'];
function db(h,fn){const d=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{d.exec('PRAGMA foreign_keys=ON');return fn(d)}finally{d.close()}}
function snapshot(h){return db(h,d=>Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()])))}
async function fixture(t,inf=false){const h=await setup(t);await h.profile();const r=h.r,make=(name,segment)=>good(r,'/api/classes',{operationId:id(),schoolYear:year,segment,grade:segment==='infantil'?2:5,className:name,subjectName:segment==='infantil'?'Campos de experiências integrados':'Matemática'},201),a=await make('Turma A QA',inf?'infantil':'fundamental'),b=await make('Turma B QA','fundamental'),x=await h.student(a,'Aluno fictício',1,year+'-02-01'),y=await h.student(b,'Outro fictício',1,year+'-02-01'),opts=await good(r,'/api/options'),inst=opts.find(o=>o.group==='instruments'),category=opts.find(o=>o.group==='observationKinds');db(h,d=>d.exec(ddl+missionDDL));
 const sc={...a,schoolYear:year,enrollmentId:x.enrollmentId},ls={...a,schoolYear:year};let criterion=null;
 async function evidence(date,recordId=id(),revision=0){if(inf){const o=await good(r,'/api/followup',{action:'saveObservation',...a,operationId:id(),recordId,expectedRevision:revision,enrollmentId:x.enrollmentId,date,categoryId:category.id,content:'Vivência fictícia '+date});return {kind:'observation',id:o.id,revision:o.revision}}
  const p=await good(r,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:recordId,expectedRevision:revision,title:'Avaliação fictícia',date,instrumentId:inst.id,kind:'numeric',maxScoreUnits:1000,results:[{enrollmentId:x.enrollmentId,status:'recorded',value:0}]});await good(r,link,{action:'linkAssessment',...ls,assessmentId:p.id,assessmentRevision:p.revision,objectiveId:criterion.objectiveId,objectiveVersion:1,rubricId:criterion.rubricId,rubricVersion:1,operationId:id(),confirmed:true});return {kind:'assessment',id:p.id,revision:p.revision}}
 if(!inf){const o=id(),rub=id();await good(r,link,{action:'defineObjective',...ls,objectiveId:o,expectedVersion:0,description:'Explicação fictícia',operationId:id(),confirmed:true});await good(r,link,{action:'defineRubric',...ls,objectiveId:o,objectiveVersion:1,rubricId:rub,expectedVersion:0,instrumentId:inst.id,maxScoreUnits:1000,criterion:'Critério fictício',operationId:id(),confirmed:true});criterion={objectiveId:o,objectiveVersion:1,rubricId:rub,rubricVersion:1}}
 const baseline=await evidence(days[0]),later=await evidence(days[4]),cycleId=id();
 const command=(action,expectedRevision,extra={})=>({action,...sc,authority:'local_teacher',confirmed:true,operationId:id(),cycleId,expectedRevision,...extra});
 const create=()=>command('create',0,{baselineRefs:[baseline],objectiveText:'Objetivo docente fictício',goal:'Meta docente fictícia',plan:'Plano manual fictício'});
 const read=()=>({action:'read',...sc,cycleId});return {h,r,a,b,x,y,baseline,later,criterion,cycleId,command,create,read,evidence}
}
async function ok(f,c){return good(f.r,ep,c)}async function deny(f,c,status=422){const before=snapshot(f.h),r=await f.r(ep,c);assert.equal(r.status,status,await r.text());assert.deepEqual(snapshot(f.h),before)}
const NOTE='PRIVATE_INTERVENTION_SENTINEL_FICTICIO';
function pupil(f,e){return db(f.h,d=>d.prepare('SELECT student_id,revision FROM class_enrollment WHERE id=?').get(e.enrollmentId))}
function drift(f,kind){
 const old=pupil(f,f.x),other=pupil(f,f.y);assert.notEqual(old.student_id,other.student_id);
 db(f.h,d=>{if(kind==='rebind')d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(other.student_id,f.x.enrollmentId);
 else d.prepare('INSERT INTO class_enrollment(id,student_id,class_id,roll_no,valid_from,valid_to,revision) VALUES(?,?,?,?,?,?,?)').run(id(),old.student_id,f.a.classId,99,year+'-02-01',null,1)});
 assert.equal(pupil(f,f.x).revision,old.revision);
 return [old.student_id,other.student_id];
}
async function deniedNoLeak(f,requests,ids){
 const before=snapshot(f.h);
 for(const q of requests){const r=await f.r(ep,q),body=await r.text();assert.ok([409,422].includes(r.status),'unexpected '+r.status);assert.ok(!body.includes(NOTE)&&ids.every(x=>!body.includes(x)));assert.deepEqual(snapshot(f.h),before);}
}

function trigger(f,sql){db(f.h,d=>d.exec('CREATE TRIGGER cross_source_drift AFTER INSERT ON lab_bussola_cycle_receipt BEGIN '+sql+'; END'))}
async function rollbackNoLeak(f,q,ids){const before=snapshot(f.h),r=await f.r(ep,q),body=await r.text();assert.equal(r.status,422,'stale source accepted: '+r.status);assert.ok(!body.includes(NOTE)&&ids.every(x=>!body.includes(x)));assert.deepEqual(snapshot(f.h),before)}
async function throughSession(f){const create={...f.create(),goal:NOTE};await ok(f,create);await ok(f,f.command('plan',1,{scheduled:days[1]}));await ok(f,f.command('start',2));const session=f.command('session',3,{actualDate:days[2],checkin:'done',observation:NOTE});await ok(f,session);return {create,session}}
const quoted=v=>"'"+v.replaceAll("'","''")+"'";
for(const infant of [false,true])test('R2 after-final-receipt rebind without duplicate roster rolls back '+(infant?'Infantil':'fundamental')+' creation',async t=>{
 const f=await fixture(t,infant),ids=[pupil(f,f.x).student_id,pupil(f,f.y).student_id],q={...f.create(),goal:NOTE};assert.notEqual(...ids);
 trigger(f,'UPDATE class_enrollment SET student_id='+quoted(ids[1])+' WHERE id='+quoted(f.x.enrollmentId));
 await rollbackNoLeak(f,q,ids);db(f.h,d=>d.exec('DROP TRIGGER cross_source_drift'));assert.equal((await ok(f,q)).revision,1);
});
test('R2 final receipt trigger changes exact numeric baseline after plan; rollback leaves prior journal untouched',async t=>{
 const f=await fixture(t),ids=[pupil(f,f.x).student_id,pupil(f,f.y).student_id];await ok(f,{...f.create(),goal:NOTE});
 trigger(f,'UPDATE assessments SET revision=revision+1 WHERE id='+quoted(f.baseline.id));
 const q=f.command('plan',1,{scheduled:days[1]});await rollbackNoLeak(f,q,ids);db(f.h,d=>d.exec('DROP TRIGGER cross_source_drift'));assert.equal((await ok(f,q)).state,'planned');
});
test('R2 final receipt trigger changes exact Infantil observation after plan; rollback leaves prior journal untouched',async t=>{
 const f=await fixture(t,true),ids=[pupil(f,f.x).student_id,pupil(f,f.y).student_id];await ok(f,{...f.create(),goal:NOTE});
 trigger(f,"UPDATE student_observations SET content='Alterado em trigger' WHERE id="+quoted(f.baseline.id));
 const q=f.command('plan',1,{scheduled:days[1]});await rollbackNoLeak(f,q,ids);db(f.h,d=>d.exec('DROP TRIGGER cross_source_drift'));assert.equal((await ok(f,q)).state,'planned');
});
for(const infant of [false,true])test('R2 reassessment source drift after final review receipt rolls back result '+(infant?'Infantil':'fundamental'),async t=>{
 const f=await fixture(t,infant),ids=[pupil(f,f.x).student_id,pupil(f,f.y).student_id];await throughSession(f);await ok(f,f.command('reassess',4,{evidenceRef:f.later}));
 const sql=infant?"UPDATE student_observations SET content='Alterado em trigger' WHERE id=":"UPDATE assessments SET revision=revision+1 WHERE id=";
 trigger(f,sql+quoted(f.later.id));const q=f.command('review',5,{decision:'closed',result:'Resultado humano',reason:'Justificativa',nextStep:'Próximo'});
 await rollbackNoLeak(f,q,ids);db(f.h,d=>d.exec('DROP TRIGGER cross_source_drift'));assert.equal((await ok(f,q)).teacherReview.result,'Resultado humano');
});
for(const infant of [false,true])test('R2 ordinary corrected baseline makes existing read and old receipt replay stale '+(infant?'Infantil':'fundamental'),async t=>{
 const f=await fixture(t,infant),ids=[pupil(f,f.x).student_id,pupil(f,f.y).student_id],q={...f.create(),goal:NOTE};await ok(f,q);
 await f.evidence(days[0],f.baseline.id,1);await deniedNoLeak(f,[f.read(),q,f.command('plan',1,{scheduled:days[1]})],ids);
});
for(const infant of [false,true])test('R2 corrected reassessment never relabels terminal history as current '+(infant?'Infantil':'fundamental'),async t=>{
 const f=await fixture(t,infant),ids=[pupil(f,f.x).student_id,pupil(f,f.y).student_id];const {create,session}=await throughSession(f),reassess=f.command('reassess',4,{evidenceRef:f.later});await ok(f,reassess);
 const review=f.command('review',5,{decision:'closed',result:NOTE,reason:'Justificativa',nextStep:'Próximo'});const old=await ok(f,review);
 await f.evidence(days[4],f.later.id,1);await deniedNoLeak(f,[f.read(),create,session,reassess,review],ids);
 assert.equal(db(f.h,d=>JSON.parse(d.prepare('SELECT snapshot_json FROM lab_bussola_cycle_history WHERE cycle_id=? AND revision=?').get(old.id,old.revision).snapshot_json)).teacherReview.result,NOTE);
});
