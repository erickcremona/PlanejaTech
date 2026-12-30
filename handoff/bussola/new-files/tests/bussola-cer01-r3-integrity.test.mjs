// Prospective lab: actual HTTP/SQLite historical integrity and bounded projection.
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';import {setup,good,id} from './acomp-fixture.mjs';
const ep='/api/bussola/evidence',scope=a=>({classId:a.classId,subjectId:a.subjectId,schoolYear:2027,from:'2027-03-01',to:'2027-03-31'});
function sql(h,op){const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{return op(db)}finally{db.close()}}
function snapshot(h){return sql(h,db=>Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()])))}
async function obs(t){const h=await setup(t);await h.profile();const a=await h.cls('Infantil fictícia','infantil'),x=await h.student(a,'Criança fictícia'),cat=(await good(h.r,'/api/options',undefined)).find(o=>o.group==='observationKinds'),input={action:'saveObservation',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:x.enrollmentId,date:'2027-03-05',categoryId:cat.id,content:'Explorou material fictício'};const v=await good(h.r,'/api/followup',input);return {h,a,v,input}}
async function grade(t){const h=await setup(t);await h.profile();const a=await h.cls('Turma fictícia'),x=await h.student(a,'Aluno fictício'),instrument=(await good(h.r,'/api/options',undefined)).find(o=>o.group==='instruments'),r=await good(h.r,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Avaliação QA',date:'2027-03-05',instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results:[{enrollmentId:x.enrollmentId,status:'recorded',value:0}]});return {h,a,x,r}}
async function deny(h,a){const before=snapshot(h),res=await h.r(ep,scope(a)),body=await res.text();assert.equal(res.status,422,body.slice(0,500));assert.ok(body.length<256);assert.ok(!body.includes('PRIVATE_SENTINEL'));assert.deepEqual(snapshot(h),before)}
for(const fault of ['content','revision'])test('Infantil malformed historical '+fault+' rejected, genuine revision accepted',async t=>{
 const {h,a,v,input}=await obs(t);sql(h,db=>db.exec(fault==='content'?"UPDATE student_observations SET content='PRIVATE_SENTINEL'":"UPDATE student_observations SET revision=2"));await deny(h,a);
 sql(h,db=>db.prepare('UPDATE student_observations SET content=?,revision=? WHERE id=?').run(v.content,v.revision,v.id));
 const next=await good(h.r,'/api/followup',{...input,operationId:id(),expectedRevision:v.revision,content:'Nova observação fictícia'});const before=snapshot(h),r=await good(h.r,ep,scope(a));assert.equal(r.narratives[0].content,next.content);assert.equal(r.narratives[0].revision,2);assert.deepEqual(snapshot(h),before);
});
test('missing entire current assessment result cannot silently look like no evidence',async t=>{const {h,a,r}=await grade(t);sql(h,db=>db.prepare('DELETE FROM assessment_results WHERE assessment_id=?').run(r.id));await deny(h,a)});
test('oversized numeric raw value/history and narrative reject without disclosure',async t=>{
 const {h,a,r}=await grade(t);sql(h,db=>db.prepare('UPDATE assessment_results SET value_json=? WHERE assessment_id=?').run(JSON.stringify('PRIVATE_SENTINEL'.repeat(80000)),r.id));await deny(h,a);
 sql(h,db=>{db.prepare('UPDATE assessment_results SET value_json=? WHERE assessment_id=?').run('0',r.id);db.prepare('UPDATE assessment_history SET results_json=? WHERE assessment_id=?').run(JSON.stringify('PRIVATE_SENTINEL'.repeat(80000)),r.id)});await deny(h,a);
});
test('well-formed over-limit narrative from exact current+historical rows reaches response cap, not integrity error',async t=>{
 const {h,a,v}=await obs(t);sql(h,db=>{
 const current=db.prepare('SELECT * FROM student_observations WHERE id=?').get(v.id),original=JSON.parse(db.prepare('SELECT record_json FROM observation_history WHERE record_id=?').get(v.id).record_json),keys=Object.keys(current),insert=db.prepare('INSERT INTO student_observations('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')'),history=db.prepare('INSERT INTO observation_history VALUES(?,?,?)'),content='VIVENCIA_FICTICIA '.repeat(160).trim();
 db.exec('BEGIN IMMEDIATE');for(let i=0;i<401;i++){const record={...current,id:id(),content};insert.run(...keys.map(k=>record[k]));history.run(record.id,record.revision,JSON.stringify({...original,id:record.id,content}));}db.exec('COMMIT');
 });const before=snapshot(h),res=await h.r(ep,scope(a));assert.equal(res.status,422);assert.deepEqual(await res.json(),{error:'validation_error',field:'periodTooBroad'});assert.deepEqual(snapshot(h),before);
});
test('legitimate zero-enrollment assessment has exact empty history and no false evidence',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Turma sem matrícula'),instrument=(await good(h.r,'/api/options',undefined)).find(o=>o.group==='instruments');await good(h.r,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Avaliação QA',date:'2027-03-05',instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results:[]});const before=snapshot(h),r=await good(h.r,ep,scope(a));assert.deepEqual(r.evidence,[]);assert.deepEqual(r.eligibleEnrollments,[]);assert.deepEqual(snapshot(h),before);
});
