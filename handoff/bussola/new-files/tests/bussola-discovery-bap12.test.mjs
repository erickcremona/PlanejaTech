// Prospective lab fixtures only, no app migration or user_version reservation.
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';import {setup,good,id} from './acomp-fixture.mjs';
const ep='/api/bussola/discovery';
const ddl=`
CREATE TABLE lab_bussola_discovery(id TEXT PRIMARY KEY,class_id TEXT NOT NULL,subject_id TEXT NOT NULL,enrollment_id TEXT NOT NULL REFERENCES class_enrollment(id),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 128),snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL CHECK(length(snapshot_sha256)=64),FOREIGN KEY(class_id,subject_id) REFERENCES class_subjects(class_id,subject_id));
CREATE TABLE lab_bussola_discovery_history(record_id TEXT NOT NULL REFERENCES lab_bussola_discovery(id),revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 128),snapshot_json TEXT NOT NULL,snapshot_sha256 TEXT NOT NULL CHECK(length(snapshot_sha256)=64),PRIMARY KEY(record_id,revision));
CREATE TABLE lab_bussola_discovery_receipt(operation_id TEXT PRIMARY KEY,record_id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64),result_sha256 TEXT NOT NULL CHECK(length(result_sha256)=64),UNIQUE(record_id,revision),FOREIGN KEY(record_id,revision) REFERENCES lab_bussola_discovery_history(record_id,revision));
`;
const now=new Date();const year=now.getFullYear(),today=now.toISOString().slice(0,10),from=year+'-01-01';
function withDb(h,fn,ro=false){const d=new DatabaseSync(join(h.dir,'planejatech.sqlite3'),{readOnly:ro});try{d.exec('PRAGMA foreign_keys=ON');return fn(d)}finally{d.close()}}
const snapshot=h=>withDb(h,d=>({version:d.prepare('PRAGMA user_version').get().user_version,tables:Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()]))}),true);
async function cls(h,name,segment='infantil'){return good(h.r,'/api/classes',{operationId:id(),schoolYear:year,segment,grade:segment==='infantil'?2:5,className:name,subjectName:segment==='infantil'?'Campos de experiências integrados':'Matemática'},201)}
async function seed(t,{schema=true,profile=true}={}){const h=await setup(t);if(!profile)return {h};await h.profile();const a=await cls(h,'Infantil QA'),b=await cls(h,'Infantil outra QA'),f=await cls(h,'Fundamental QA','fundamental'),x=await h.student(a,'Criança fictícia A',1,from),y=await h.student(a,'Criança fictícia B',2,from),z=await h.student(b,'Criança outra QA',1,from),w=await h.student(f,'Aluno outro segmento QA',1,from);const opts=await good(h.r,'/api/options'),field=opts.find(x=>x.group==='infantil'&&x.label.includes('sons')),bad=opts.find(x=>x.group==='instruments');if(schema)withDb(h,d=>d.exec(ddl));return {h,a,b,f,x,y,z,w,field,bad}}
const sc=(f,student=f.x,cls=f.a)=>({classId:cls.classId,subjectId:cls.subjectId,schoolYear:year,enrollmentId:student.enrollmentId});
const save=(f,extra={})=>({action:'save',...sc(f),operationId:id(),recordId:id(),expectedRevision:0,authority:'local_teacher',confirmed:true,date:today,fieldId:f.field.id,fieldRevision:f.field.revision,intention:'Explorar sons e formas',context:'Roda com materiais da sala',play:'Escolheu objetos e explorou diferentes sons',narrative:'A criança bateu de leve e comparou os sons com os colegas.',nextExploration:'Experimentar sons com papel e madeira',reflection:'Disse que o papel fazia um som baixinho.',materials:'Papel, madeira leve',accessibility:'Oferecer objeto com pega maior e tempo de exploração.',familyContext:'',...extra});
const list=(f,extra={})=>({action:'list',...sc(f),from,to:today,...extra});
const read=(f,r,extra={})=>({action:'read',...sc(f),recordId:r.id,...extra});
const preview=(f,records,extra={})=>({action:'preview',...sc(f),confirmed:true,authority:'local_teacher',selections:records.map(r=>({id:r.id,revision:r.revision,sha256:r.sha256})),synthesis:'Síntese docente: continuar oferecendo oportunidades de explorar.',...extra});
async function deny(h,q,expected=422,headers={}){const r=await h.r(ep,q,headers);assert.equal(r.status,expected,await r.text())}
test('narrative chronological map, explicit authored synthesis and selected local preview no writes/export',async t=>{
 const f=await seed(t),q=save(f,{date:from,reflection:'',familyContext:'Contexto familiar fictício informado pelo docente'}),first=await good(f.h.r,ep,q),second=await good(f.h.r,ep,save(f)),before=snapshot(f.h);
 assert.equal(first.revision,1);assert.equal(first.classificationAutomatic,false);assert.equal(first.field.label,f.field.label);assert.equal(first.studioStatus,'unavailable');assert.equal(first.authority,'declared_local_teacher');
 const all=await good(f.h.r,ep,list(f));assert.deepEqual(all.records.map(r=>r.id),[first,second].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).map(r=>r.id));assert.equal(all.administrativeCount,2);
 const out=await good(f.h.r,ep,preview(f,[second,first]));assert.deepEqual(out.records.map(r=>r.id),all.records.map(r=>r.id));assert.equal(out.reviewed,true);assert.equal(out.exported,false);assert.match(out.synthesis,/Síntese docente/);assert.ok(!JSON.stringify(out).match(/studentId|score|ranking|diagnosis|skillId|camera|microphone/));assert.ok(!JSON.stringify(out).includes('Criança fictícia A'));assert.deepEqual(snapshot(f.h),before);
});
test('revision history and exact replay after restart, old selected preview stale, no silent edits',async t=>{
 const f=await seed(t),q=save(f),first=await good(f.h.r,ep,q),edited=save(f,{recordId:first.id,expectedRevision:1,narrative:'Nova observação docente, sem diagnóstico.'}),second=await good(f.h.r,ep,edited);assert.equal(second.revision,2);const before=snapshot(f.h);assert.deepEqual(await good(f.h.r,ep,q),first);assert.deepEqual(await good(f.h.r,ep,edited),second);await deny(f.h,preview(f,[first]),409);await deny(f.h,save(f,{recordId:first.id,expectedRevision:1}),409);const next=await f.h.restart();assert.deepEqual(await good(next.r,ep,read(f,second)),second);assert.equal((await good(next.r,ep,preview(f,[second]))).reviewed,true);assert.deepEqual(snapshot(f.h),before);
});
test('strict no classification/IA/media/automatic skill, wrong catalog and non-Infantil denial without writes',async t=>{
 const f=await seed(t),before=snapshot(f.h);
 for(const q of [save(f,{score:10}),save(f,{ranking:1}),save(f,{skillId:'BNCC'}),save(f,{audioBlob:'x'}),save(f,{photo:'x'}),save(f,{studioRef:{id:id(),revision:1}}),save(f,{authority:'ai'}),save(f,{confirmed:false}),save(f,{fieldId:f.bad.id,fieldRevision:f.bad.revision}),save(f,{fieldRevision:f.field.revision+1}),save(f,{...sc(f,f.w,f.f)}),save(f,{date:'1900-01-01'}),save(f,{date:(year+1)+'-01-01'})])await deny(f.h,q);
 assert.deepEqual(snapshot(f.h),before);
});
test('cross-scope and stable pupil raw rebind, duplicate active enrollment, segment-change deep link fail closed',async t=>{
 const f=await seed(t),q=save(f),r=await good(f.h.r,ep,q);await deny(f.h,read(f,r,{...sc(f,f.y,f.a)}));await deny(f.h,read(f,r,{...sc(f,f.z,f.b)}));await deny(f.h,preview(f,[r],{...sc(f,f.z,f.b)}));
 const original=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.x.enrollmentId).student_id),other=withDb(f.h,d=>d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.z.enrollmentId).student_id);
 withDb(f.h,d=>d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(other,f.x.enrollmentId));let before=snapshot(f.h);await deny(f.h,read(f,r));await deny(f.h,q);await deny(f.h,preview(f,[r]));assert.deepEqual(snapshot(f.h),before);
 withDb(f.h,d=>{d.prepare('UPDATE class_enrollment SET student_id=? WHERE id=?').run(original,f.x.enrollmentId);d.prepare('INSERT INTO class_enrollment VALUES(?,?,?,?,?,?,?)').run(id(),original,f.a.classId,99,from,null,1)});before=snapshot(f.h);await deny(f.h,list(f));await deny(f.h,save(f));assert.deepEqual(snapshot(f.h),before);
 withDb(f.h,d=>{d.prepare('DELETE FROM class_enrollment WHERE student_id=? AND roll_no=99').run(original);d.prepare("UPDATE classes SET segment='fundamental' WHERE id=?").run(f.a.classId)});before=snapshot(f.h);await deny(f.h,read(f,r));await deny(f.h,preview(f,[r]));assert.deepEqual(snapshot(f.h),before);
});
test('SQL AFTER receipt substitution rolls back entire save; missing teacher receipt blocks reads and replay',async t=>{
 const f=await seed(t),q=save(f);withDb(f.h,d=>d.exec("CREATE TRIGGER lab_bad AFTER INSERT ON lab_bussola_discovery_receipt BEGIN UPDATE lab_bussola_discovery SET snapshot_sha256=lower(hex(randomblob(32))) WHERE id=NEW.record_id; END"));const before=snapshot(f.h);await deny(f.h,q);assert.deepEqual(snapshot(f.h),before);withDb(f.h,d=>d.exec('DROP TRIGGER lab_bad'));const r=await good(f.h.r,ep,q);withDb(f.h,d=>d.prepare('DELETE FROM lab_bussola_discovery_receipt WHERE operation_id=?').run(q.operationId));const after=snapshot(f.h);await deny(f.h,read(f,r));await deny(f.h,q);await deny(f.h,preview(f,[r]));assert.deepEqual(snapshot(f.h),after);
});
test('preview requires explicit exact selection/snapshot, source changes invalidate current selection; no auth bypass',async t=>{
 const f=await seed(t),r=await good(f.h.r,ep,save(f)),before=snapshot(f.h);
 for(const q of [preview(f,[r],{confirmed:false}),preview(f,[r],{authority:'ai'}),preview(f,[r],{selections:[]}),preview(f,[r,r]),preview(f,[r],{selections:[{id:r.id,revision:r.revision,sha256:'0'.repeat(64)}]}),preview(f,[r],{synthesis:''})]){const rr=await f.h.r(ep,q);assert.ok([409,422].includes(rr.status),await rr.text())}
 for(const headers of [{Authorization:'Bearer wrong'},{Origin:'https://example.invalid'},{'X-CSRF-Token':'wrong'}]){const r0=await f.h.r(ep,preview(f,[r]),headers);assert.ok([401,403].includes(r0.status));}assert.deepEqual(snapshot(f.h),before);
});
test('actual transfer invalidates bound enrollment revision, no cross-class reattachment; teacher edit stale',async t=>{
 const f=await seed(t),q=save(f),r=await good(f.h.r,ep,q);const moving=await good(f.h.r,'/api/students',{action:'transfer',...f.a,operationId:id(),enrollmentId:f.x.enrollmentId,expectedRevision:1,targetClassId:f.b.classId,targetSubjectId:f.b.subjectId,targetEnrollmentId:id(),validFrom:today,rollNo:2});
 let before=snapshot(f.h);await deny(f.h,read(f,r));await deny(f.h,preview(f,[r]));await deny(f.h,read(f,r,{...sc(f,moving,f.b)}));assert.deepEqual(snapshot(f.h),before);
 const q2=save(f,{...sc(f,f.y,f.a)}),r2=await good(f.h.r,ep,q2);withDb(f.h,d=>d.prepare('UPDATE teacher_profile SET revision=revision+1 WHERE singleton=1').run());before=snapshot(f.h);await deny(f.h,read(f,r2,{...sc(f,f.y,f.a)}));await deny(f.h,q2);assert.deepEqual(snapshot(f.h),before);
});
test('same-record concurrent expected revision and operation id conflict; catalog label snapshot remains original',async t=>{
 const f=await seed(t),q=save(f),r=await good(f.h.r,ep,q),a=save(f,{recordId:r.id,expectedRevision:1,narrative:'Observação A'}),b=save(f,{recordId:r.id,expectedRevision:1,narrative:'Observação B'}),responses=await Promise.all([f.h.r(ep,a),f.h.r(ep,b)]);assert.deepEqual(responses.map(x=>x.status).sort(),[200,409]);const ok=responses.find(x=>x.status===200),edited=await ok.json();assert.equal(edited.revision,2);const before=snapshot(f.h);await deny(f.h,{...q,narrative:'replay divergente'},409);assert.deepEqual(snapshot(f.h),before);
 withDb(f.h,d=>d.prepare('UPDATE essential_options SET active=0,revision=revision+1 WHERE id=?').run(f.field.id));const changed=snapshot(f.h),old=await good(f.h.r,ep,read(f,edited));assert.deepEqual(old,edited);assert.equal(old.field.label,f.field.label);await deny(f.h,save(f));assert.deepEqual(snapshot(f.h),changed);
});
test('AFTER receipt rewrites previous history or changes identity at final write: atomic rollback, no silent success',async t=>{
 const f=await seed(t),first=await good(f.h.r,ep,save(f)),q=save(f,{recordId:first.id,expectedRevision:1});
 withDb(f.h,d=>d.exec("CREATE TRIGGER lab_prior_bad AFTER INSERT ON lab_bussola_discovery_receipt WHEN NEW.revision=2 BEGIN UPDATE lab_bussola_discovery_history SET snapshot_sha256=lower(hex(randomblob(32))) WHERE record_id=NEW.record_id AND revision=1; END"));
 let before=snapshot(f.h);await deny(f.h,q);assert.deepEqual(snapshot(f.h),before);
 withDb(f.h,d=>{d.exec('DROP TRIGGER lab_prior_bad');const eid=f.x.enrollmentId,pupil=d.prepare('SELECT student_id FROM class_enrollment WHERE id=?').get(f.z.enrollmentId).student_id;d.exec("CREATE TRIGGER lab_scope_bad AFTER INSERT ON lab_bussola_discovery_receipt WHEN NEW.revision=2 BEGIN UPDATE class_enrollment SET student_id='"+pupil+"' WHERE id='"+eid+"'; END")});
 before=snapshot(f.h);await deny(f.h,q);assert.deepEqual(snapshot(f.h),before);assert.deepEqual(await good(f.h.r,ep,read(f,first)),first);
});
test('unaccepted profile and absent fixture schema cannot generate any official discovery data',async t=>{
 const bare=await seed(t,{profile:false}),bareBefore=snapshot(bare.h),r=await bare.h.r(ep,{action:'list',classId:id(),subjectId:id(),schoolYear:year,enrollmentId:id(),from,to:today});assert.equal(r.status,428,await r.text());assert.deepEqual(snapshot(bare.h),bareBefore);
 const f=await seed(t,{schema:false}),before=snapshot(f.h),write=await f.h.r(ep,save(f));assert.notEqual(write.status,200);const after=snapshot(f.h);assert.deepEqual(after,before);assert.ok(!Object.keys(after.tables).some(k=>k.startsWith('lab_bussola_discovery')));
});
