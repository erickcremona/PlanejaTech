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
const workshop='/api/bussola/workshop';
const workshopDDL=`
CREATE TABLE lab_bussola_workshop(id TEXT PRIMARY KEY,cycle_id TEXT NOT NULL REFERENCES lab_bussola_cycle(id),revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL);
CREATE TABLE lab_bussola_workshop_history(workshop_id TEXT NOT NULL REFERENCES lab_bussola_workshop(id),revision INTEGER NOT NULL,snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL,PRIMARY KEY(workshop_id,revision));
CREATE TABLE lab_bussola_workshop_receipt(operation_id TEXT PRIMARY KEY,workshop_id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL,result_sha256 TEXT NOT NULL,scope_json TEXT NOT NULL,FOREIGN KEY(workshop_id,revision) REFERENCES lab_bussola_workshop_history(workshop_id,revision));
`;
async function workFixture(t,inf=false){const f=await fixture(t,inf);await ok(f,f.create());db(f.h,d=>d.exec(workshopDDL));const workshopId=id(),scope={...f.a,schoolYear:year,enrollmentId:f.x.enrollmentId,cycleId:f.cycleId,workshopId},cmd=(action,expectedRevision,extra={})=>({action,...scope,operationId:id(),expectedRevision,authority:'local_teacher',confirmed:true,...extra}),propose=(rev=0,extra={})=>cmd(rev?'requestNew':'propose',rev,{cycleRevision:1,family:inf?'narrative-play':'representation',minutes:15,materials:['paper','pencil'],access:['visual'],...extra}),read=()=>({action:'read',...scope}),w=q=>good(f.r,workshop,q);return {...f,scope,cmd,propose,read,w}}
async function wdeny(f,q,status=422){const before=snapshot(f.h),r=await f.r(workshop,q);assert.equal(r.status,status,await r.text());assert.deepEqual(snapshot(f.h),before)}
const edit={title:'Escolha docente editada',steps:['Fazer adaptação'],check:'Observar explicação',material:null};

const memory='/api/bussola/memory-voice';
const newDDL=`
CREATE TABLE lab_bussola_memory_voice(id TEXT PRIMARY KEY,class_id TEXT NOT NULL,subject_id TEXT NOT NULL,enrollment_id TEXT NOT NULL,cycle_id TEXT NOT NULL,kind TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL);
CREATE TABLE lab_bussola_memory_voice_history(id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL,PRIMARY KEY(id,revision));
CREATE TABLE lab_bussola_memory_voice_receipt(operation_id TEXT PRIMARY KEY,request_json TEXT NOT NULL,request_sha256 TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,result_sha256 TEXT NOT NULL);
`;
const command=(f,action,recordId,expectedRevision,extra={})=>({action,...f.scope,recordId,expectedRevision,expectedCycleRevision:f.cycle.revision,authority:'local_teacher',confirmed:true,operationId:id(),...extra});
const memoryRead=(f,recordId)=>({action:'read',...f.scope,recordId});
const strategy={strategy:'pratica_guiada',strategyVersion:1,conditions:{ageBand:'6–10',durationMinutes:15,material:'Papel',context:'Turma fictícia'},confounders:['presence','interval','missing_data'],result:'Relato docente fictício',limitations:'Sem inferência causal'};
const voice={mode:'dictated',voluntary:true,consent:'declared_applicable_and_confirmed_by_teacher',content:'Reflexão fictícia',context:'Vivência local',date:days[2]};
const discoveryDDL=`
CREATE TABLE lab_bussola_discovery(id TEXT PRIMARY KEY,class_id TEXT NOT NULL,subject_id TEXT NOT NULL,enrollment_id TEXT NOT NULL REFERENCES class_enrollment(id),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 128),snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL CHECK(length(snapshot_sha256)=64),FOREIGN KEY(class_id,subject_id) REFERENCES class_subjects(class_id,subject_id));
CREATE TABLE lab_bussola_discovery_history(record_id TEXT NOT NULL REFERENCES lab_bussola_discovery(id),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 128),snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL CHECK(length(snapshot_sha256)=64),PRIMARY KEY(record_id,revision));
CREATE TABLE lab_bussola_discovery_receipt(operation_id TEXT PRIMARY KEY,record_id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),result_sha256 TEXT NOT NULL CHECK(length(result_sha256)=64),UNIQUE(record_id,revision),FOREIGN KEY(record_id,revision) REFERENCES lab_bussola_discovery_history(record_id,revision));
`;

const map='/api/bussola/discovery',WNOTE='FICT_WORKSHOP_NOTE',VNOTE='FICT_VOICE_NOTE',MNOTE='FICT_MAP_NOTE',FAMILY='FICT_PRIVATE_FAMILY';
const quoted=v=>"'"+v.replaceAll("'","''")+"'";
function pupil(f,e){return db(f.h,d=>d.prepare('SELECT student_id,revision FROM class_enrollment WHERE id=?').get(e.enrollmentId))}
function tables(f,prefix){const snap=snapshot(f.h);return Object.fromEntries(Object.entries(snap).filter(([k])=>k.startsWith(prefix)))}
async function combined(t){const f=await workFixture(t,true);db(f.h,d=>d.exec(newDDL+discoveryDDL));const field=(await good(f.r,'/api/options')).find(x=>x.group==='infantil'&&x.label.includes('sons'));assert.ok(field);const ms={classId:f.a.classId,subjectId:f.a.subjectId,schoolYear:year,enrollmentId:f.x.enrollmentId},mapQ={action:'save',...ms,operationId:id(),recordId:id(),expectedRevision:0,authority:'local_teacher',confirmed:true,date:days[2],fieldId:field.id,fieldRevision:field.revision,intention:'Explorar sons',context:'Vivência fictícia',play:'Descrever exploração',narrative:MNOTE,nextExploration:'Continuar explorando',familyContext:FAMILY};
 const p=await f.w(f.propose()),wq=f.cmd('accept',1,{origin:p.options[0].id,edit:{...edit,title:WNOTE}}),choice=await f.w(wq);const wBefore=tables(f,'lab_bussola_workshop');
 const mapRecord=await good(f.r,map,mapQ),mapBefore=tables(f,'lab_bussola_discovery');assert.deepEqual(tables(f,'lab_bussola_workshop'),wBefore);
 await ok(f,f.command('plan',1,{scheduled:days[1]}));await ok(f,f.command('start',2));await ok(f,f.command('session',3,{actualDate:days[2],checkin:'done',observation:'Sessão fictícia'}));const cycle=await ok(f,f.command('reassess',4,{evidenceRef:f.later}));assert.deepEqual(tables(f,'lab_bussola_workshop'),wBefore);assert.deepEqual(tables(f,'lab_bussola_discovery'),mapBefore);
 const mc={...f,cycle,scope:{...ms,cycleId:f.cycleId}},vq=command(mc,'recordVoice',id(),0,{...voice,content:VNOTE}),sq=command(mc,'recordStrategy',id(),0,strategy);
 const cycleBefore=tables(f,'lab_bussola_cycle');const vr=await good(f.r,memory,vq),sr=await good(f.r,memory,sq),rv=command(mc,'reviewVoice',vr.record.id,1,{include:true}),reviewed=await good(f.r,memory,rv);
 assert.equal(reviewed.record.data.omitted,false);assert.deepEqual(tables(f,'lab_bussola_workshop'),wBefore);assert.deepEqual(tables(f,'lab_bussola_discovery'),mapBefore);assert.deepEqual(tables(f,'lab_bussola_cycle'),cycleBefore);
 return {...f,mc,ms,mapQ,mapRecord,choice,wq,vq,sq,rv,reviewed,sr,cycle,mapBefore,wBefore,cycleBefore};
}
const mapRead=f=>({action:'read',...f.ms,recordId:f.mapRecord.id}), mapPreview=f=>({action:'preview',...f.ms,authority:'local_teacher',confirmed:true,selections:[{id:f.mapRecord.id,revision:f.mapRecord.revision,sha256:f.mapRecord.sha256}],synthesis:'Síntese fictícia'});
const voicePreview=f=>({action:'reportPreview',...f.mc.scope,recordId:f.reviewed.record.id,expectedRevision:f.reviewed.record.revision,selected:true,authority:'local_teacher',confirmed:true});

const report='/api/bussola/report-preview-lab';
function request(f,s){return {action:'preview',...f.ms,selection:{id:s.id,revision:s.revision,sha256:s.sha256},authority:'local_teacher',confirmed:true,summary:'Síntese de relatório fictícia',nextStep:'Próxima vivência fictícia'}}
test('BAP13 coexists with real reviewed voice, strategy, Map, and Oficina without automatic inclusion',async t=>{
 const f=await combined(t),before=snapshot(f.h),sources=await good(f.r,report,{action:'sources',...f.ms});assert.equal(sources.sources.length,1);const q=request(f,sources.sources[0]),draft=await good(f.r,report,q);assert.equal(draft.reflectionIncluded,false);assert.equal(draft.portfolioIncluded,false);const checked=await good(f.r,report,{...q,action:'review',previewDigest:draft.digest});assert.equal(checked.reviewed,true);assert.equal(checked.exported,false);assert.ok([WNOTE,VNOTE,MNOTE,FAMILY].every(x=>!JSON.stringify(checked).includes(x)));assert.equal((await good(f.r,memory,voicePreview(f))).selectedReflection.content,VNOTE);assert.ok(JSON.stringify(await good(f.r,map,mapPreview(f))).includes(MNOTE));
 for(const extra of [{voiceSelection:{id:f.reviewed.record.id,revision:f.reviewed.record.revision}},{portfolioSelection:{id:f.mapRecord.id,revision:f.mapRecord.revision,sha256:f.mapRecord.sha256}}]){const r=await f.r(report,{...q,...extra});assert.equal(r.status,422,await r.text())}assert.deepEqual(snapshot(f.h),before);
});
test('BAP13 exact reviewed source binds live enrollment authority even with same saved cycle revision',async t=>{
 const f=await combined(t),s=(await good(f.r,report,{action:'sources',...f.ms})).sources[0],q=request(f,s),draft=await good(f.r,report,q);db(f.h,d=>d.prepare('UPDATE class_enrollment SET revision=revision+1 WHERE id=?').run(f.x.enrollmentId));const before=snapshot(f.h),fresh=(await good(f.r,report,{action:'sources',...f.ms})).sources[0];assert.equal(fresh.revision,s.revision);assert.notEqual(fresh.sha256,s.sha256);const denied=await f.r(report,{...q,action:'review',previewDigest:draft.digest});assert.equal(denied.status,409,await denied.text());assert.deepEqual(snapshot(f.h),before);
});

test('BAP13 refuses a source with missing teacher mutation receipt even if current/history hashes remain valid',async t=>{
 const f=await combined(t),s=(await good(f.r,report,{action:'sources',...f.ms})).sources[0],q=request(f,s),draft=await good(f.r,report,q);
 db(f.h,d=>d.prepare('DELETE FROM lab_bussola_cycle_receipt WHERE cycle_id=? AND revision=?').run(f.cycleId,4));
 const before=snapshot(f.h),response=await f.r(report,{...q,action:'review',previewDigest:draft.digest});assert.equal(response.status,422,await response.text());assert.deepEqual(snapshot(f.h),before);
});
