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

const memory='/api/bussola/memory-voice';
const newDDL=`
CREATE TABLE lab_bussola_memory_voice(id TEXT PRIMARY KEY,class_id TEXT NOT NULL,subject_id TEXT NOT NULL,enrollment_id TEXT NOT NULL,cycle_id TEXT NOT NULL,kind TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL);
CREATE TABLE lab_bussola_memory_voice_history(id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL,PRIMARY KEY(id,revision));
CREATE TABLE lab_bussola_memory_voice_receipt(operation_id TEXT PRIMARY KEY,request_json TEXT NOT NULL,request_sha256 TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,result_sha256 TEXT NOT NULL);
`;
async function actualSession(t,inf=false){const f=await fixture(t,inf);db(f.h,d=>d.exec(newDDL));await ok(f,f.create());await ok(f,f.command('plan',1,{scheduled:days[1]}));await ok(f,f.command('start',2));await ok(f,f.command('session',3,{actualDate:days[2],checkin:'done',observation:'Sessão fictícia'}));const cycle=await ok(f,f.command('reassess',4,{evidenceRef:f.later}));return {...f,cycle,scope:{classId:f.a.classId,subjectId:f.a.subjectId,schoolYear:year,enrollmentId:f.x.enrollmentId,cycleId:f.cycleId}}}
const command=(f,action,recordId,expectedRevision,extra={})=>({action,...f.scope,recordId,expectedRevision,expectedCycleRevision:f.cycle.revision,authority:'local_teacher',confirmed:true,operationId:id(),...extra});
const memoryRead=(f,recordId)=>({action:'read',...f.scope,recordId});
const strategy={strategy:'pratica_guiada',strategyVersion:1,conditions:{ageBand:'6–10',durationMinutes:15,material:'Papel',context:'Turma fictícia'},confounders:['presence','interval','missing_data'],result:'Relato docente fictício',limitations:'Sem inferência causal'};
const voice={mode:'dictated',voluntary:true,consent:'declared_applicable_and_confirmed_by_teacher',content:'Reflexão fictícia',context:'Vivência local',date:days[2]};
async function denied(f,q,status=422){const before=snapshot(f.h),r=await f.r(memory,q);assert.equal(r.status,status,await r.text());assert.deepEqual(snapshot(f.h),before)}
import {createHash} from 'node:crypto';
const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;
const wire=x=>JSON.stringify(canon(x)),sha=x=>createHash('sha256').update(wire(x)).digest('hex');
test('missing exact teacher mutation receipt must block strategy read/list',async t=>{
 const f=await actualSession(t),recordId=id(),q=command(f,'recordStrategy',recordId,0,strategy);await good(f.r,memory,q);
 db(f.h,d=>d.prepare('DELETE FROM lab_bussola_memory_voice_receipt WHERE operation_id=?').run(q.operationId));const before=snapshot(f.h);
 const r=await f.r(memory,memoryRead(f,recordId));assert.equal(r.status,422,await r.text());const l=await f.r(memory,{action:'list',...f.scope,kind:'strategy'});assert.equal(l.status,422,await l.text());assert.deepEqual(snapshot(f.h),before);
});
test('coherent raw voice current/history tamper cannot approve preview or leak arbitrary stored field',async t=>{
 const f=await actualSession(t,true),recordId=id(),q=command(f,'recordVoice',recordId,0,voice);const first=await good(f.r,memory,q);
 const tampered={...first.record,data:{...first.record.data,reviewed:true,omitted:false,content:'FICTITIOUS_UNCONFIRMED_PRIVATE_SENTINEL',unknownStoredField:'FICTITIOUS_EXTRA_SENTINEL'}};
 db(f.h,d=>{for(const table of ['lab_bussola_memory_voice','lab_bussola_memory_voice_history'])d.prepare('UPDATE '+table+' SET payload_json=?,payload_sha256=? WHERE id=?').run(wire(tampered),sha(tampered),recordId)});const before=snapshot(f.h);
 const r=await f.r(memory,{action:'reportPreview',...f.scope,recordId,expectedRevision:1,selected:true,authority:'local_teacher',confirmed:true});const body=await r.text();assert.equal(r.status,422,body);assert.ok(!body.includes('SENTINEL'));const rr=await f.r(memory,memoryRead(f,recordId));assert.equal(rr.status,422,await rr.text());assert.deepEqual(snapshot(f.h),before);
});
test('AFTER final receipt trigger mutating accepted older history must abort new edit',async t=>{
 const f=await actualSession(t),recordId=id(),q=command(f,'recordStrategy',recordId,0,strategy),first=await good(f.r,memory,q);
 db(f.h,d=>d.exec("CREATE TRIGGER bad_older_history AFTER INSERT ON lab_bussola_memory_voice_receipt WHEN NEW.revision=2 BEGIN UPDATE lab_bussola_memory_voice_history SET payload_json='{}' WHERE id=NEW.id AND revision=1; END"));const before=snapshot(f.h);
 const r=await f.r(memory,command(f,'editStrategy',recordId,1,{...strategy,result:'Alteração fictícia'}));assert.equal(r.status,422,await r.text());assert.deepEqual(snapshot(f.h),before);
});
