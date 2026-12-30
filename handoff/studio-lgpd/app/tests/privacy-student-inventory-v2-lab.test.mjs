import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {setup,good,id} from './acomp-fixture.mjs';
const endpoint='/api/privacy/rights',institution={authority:'institution_authorized',confirmed:true},request=(s,e)=>({action:'studentInventoryV2',...institution,classId:s.classId,subjectId:s.subjectId,enrollmentId:e.enrollmentId});
const privateCanary='PRIVATE_SENTINEL_FICTICIO';
const db=(h,fn)=>{const d=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{return fn(d)}finally{d.close()}};
const snapshot=h=>db(h,d=>Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()])));
async function seed(h,a,x,date='2027-03-05'){
 const r=h.r,opts=await good(r,'/api/options',undefined),instrument=opts.find(o=>o.group==='instruments'),category=opts.find(o=>o.group==='observationKinds');
 const occ=await good(r,'/api/diary',{action:'open',...a,operationId:id(),occurrenceId:id(),date,sequence:1,lessonId:null});
 await good(r,'/api/diary',{action:'save',...a,operationId:id(),occurrenceId:occ.id,expectedRevision:occ.revision,content:privateCanary,status:'closed',marks:occ.marks.map(m=>({enrollmentId:m.enrollmentId,status:'present'}))});
 const ass=await good(r,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:privateCanary,date,instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results:[{enrollmentId:x.enrollmentId,status:'recorded',value:0}]});
 await good(r,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:ass.id,expectedRevision:ass.revision,title:privateCanary,date,instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results:[{enrollmentId:x.enrollmentId,status:'recorded',value:900}]});
 const oi={action:'saveObservation',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:x.enrollmentId,date,categoryId:category.id,content:privateCanary},obs=await good(r,'/api/followup',oi);
 await good(r,'/api/followup',{...oi,operationId:id(),expectedRevision:obs.revision,content:'Outra observação fictícia'});
 const d=await good(r,'/api/reports',{action:'prepare',...a,operationId:id(),reportId:id(),type:'individual',enrollmentId:x.enrollmentId,from:'2027-03-01',to:'2027-03-31'});
 await good(r,'/api/reports',{action:'review',...a,operationId:id(),reportId:d.id,expectedRevision:d.revision,blocks:d.blocks,confirmed:true});
 await good(r,'/api/reports',{action:'prepare',...a,operationId:id(),reportId:id(),type:'attendance',enrollmentId:null,from:'2027-03-01',to:'2027-03-31'});
 return {occ,ass,obs,d};
}
test('real v2 inventory exact structured counts and revisions no PII/third-party; same class two components, transfer isolated and terms pending',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Turma A fictícia'),b=await h.cls('Turma B fictícia'),a2=await good(h.r,'/api/classes',{operationId:id(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma A fictícia',subjectName:'História'},201),x=await h.student(a,privateCanary);
 assert.equal(a.classId,a2.classId);await seed(h,a,x);
 const moved=await good(h.r,'/api/students',{action:'transfer',...a,operationId:id(),enrollmentId:x.enrollmentId,expectedRevision:1,targetClassId:b.classId,targetSubjectId:b.subjectId,targetEnrollmentId:id(),validFrom:'2027-03-15',rollNo:1});
 await seed(h,b,moved,'2027-03-20');
 db(h,d=>d.prepare("UPDATE terms_acceptances SET document_version='0.0'").run());assert.equal((await h.r('/api/profile')).status,428);
 const before=snapshot(h),one=await good(h.r,endpoint,request(a,x)),other=await good(h.r,endpoint,request(b,moved)),empty=await good(h.r,endpoint,request(a2,x));
 for(const v of [one,other]){assert.equal(v.scopeVerified,true);assert.equal(v.identityVerified,false);assert.equal(v.authorityVerified,false);assert.equal(v.complete,false);assert.equal(v.retention.automaticDeletion,false);assert.deepEqual(v.counts,{enrollments:1,attendance:1,assessments:1,observations:1,targetedReports:1});assert.deepEqual(v.historicalReferenceCounts,{attendanceRevisions:2,assessmentRevisions:2,observationRevisions:2,targetedReportVersions:2});assert.deepEqual(v.unverifiedCoverage,['aggregate_reports','derived_exports','backups','free_text','external_files','other_enrollments']);assert.ok(!JSON.stringify(v).includes(privateCanary));assert.ok(!JSON.stringify(v).includes(x.enrollmentId));}
 assert.deepEqual(empty.counts,{enrollments:1,attendance:0,assessments:0,observations:0,targetedReports:0});assert.deepEqual(empty.historicalReferenceCounts,{attendanceRevisions:0,assessmentRevisions:0,observationRevisions:0,targetedReportVersions:0});
 for(const [scope,e] of [[a,moved],[b,x]])assert.equal((await h.r(endpoint,request(scope,e))).status,422);
 assert.equal((await h.r(endpoint,{...request(a,x),authority:'local_profile_owner'})).status,422);
 assert.equal((await h.r(endpoint,request(a,x),{'X-CSRF-Token':'bad'})).status,403);
 assert.equal((await h.r(endpoint,request(a,x),{Authorization:'Bearer bad'})).status,401);
 const legacy=await good(h.r,endpoint,{...request(a,x),action:'studentInventory'});assert.deepEqual(legacy.counts,one.counts);assert.equal(legacy.historicalReferenceCounts,undefined);assert.deepEqual(snapshot(h),before);
});
for(const kind of ['attendance','assessment','observation','report'])test('malformed/oversized '+kind+' history fail closed, no sentinel or writes',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),x=await h.student(a,privateCanary),s=await seed(h,a,x);
 db(h,d=>{if(kind==='attendance')d.prepare('UPDATE occurrence_history SET marks_json=? WHERE occurrence_id=? AND revision=1').run(privateCanary,s.occ.id);if(kind==='assessment')d.prepare('UPDATE assessment_history SET results_json=? WHERE assessment_id=? AND revision=1').run(JSON.stringify(privateCanary.repeat(50000)),s.ass.id);if(kind==='observation')d.prepare('UPDATE observation_history SET record_json=? WHERE record_id=? AND revision=1').run(JSON.stringify({enrollmentId:x.enrollmentId,content:privateCanary}),s.obs.id);if(kind==='report')d.prepare('UPDATE report_versions SET blocks_json=? WHERE report_id=? AND revision=1').run(JSON.stringify({privateCanary}),s.d.id)});
 const before=snapshot(h),r=await h.r(endpoint,request(a,x)),body=await r.text();assert.equal(r.status,422);assert.equal(JSON.parse(body).field,'inventoryHistory');assert.ok(!body.includes(privateCanary));assert.deepEqual(snapshot(h),before);
});
for(const kind of ['attendance','assessment'])for(const defect of ['all_missing','same_class_extra','cross_class_extra','current_malformed','current_changed'])test(kind+' current membership/state '+defect+' fails closed against latest verified history',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Turma atual fictícia'),b=await h.cls('Outra turma fictícia'),x=await h.student(a,privateCanary),s=await seed(h,a,x);
 const extra=await h.student(a,'Outro fictício',2),foreign=await h.student(b,'Aluno fora de escopo fictício');
 db(h,d=>{
  const table=kind==='attendance'?'attendance_marks':'assessment_results',column=kind==='attendance'?'occurrence_id':'assessment_id',pid=kind==='attendance'?s.occ.id:s.ass.id;
  if(defect==='all_missing')d.prepare('DELETE FROM '+table+' WHERE '+column+'=?').run(pid);
  if(defect.endsWith('_extra')){
   const enrollment=defect==='same_class_extra'?extra.enrollmentId:foreign.enrollmentId;
   if(kind==='attendance')d.prepare('INSERT INTO attendance_marks VALUES(?,?,?,?,?)').run(pid,enrollment,privateCanary,99,'present');
   else d.prepare('INSERT INTO assessment_results VALUES(?,?,?,?,?,?,?)').run(pid,enrollment,privateCanary,99,'recorded','0',null);
  }
  if(defect==='current_malformed'){
   if(kind==='attendance'){d.exec('PRAGMA ignore_check_constraints=ON');d.prepare("UPDATE attendance_marks SET status=? WHERE occurrence_id=?").run(privateCanary,pid)}
   else d.prepare("UPDATE assessment_results SET value_json=? WHERE assessment_id=?").run(privateCanary,pid);
  }
  if(defect==='current_changed'){
   if(kind==='attendance')d.prepare("UPDATE attendance_marks SET status='absent' WHERE occurrence_id=?").run(pid);
   else d.prepare("UPDATE assessment_results SET value_json='1' WHERE assessment_id=?").run(pid);
  }
 });
 const before=snapshot(h),r=await h.r(endpoint,request(a,x)),body=await r.text();
 assert.equal(r.status,422);assert.equal(JSON.parse(body).field,'inventoryHistory');assert.ok(!body.includes(privateCanary));assert.ok(!body.includes(x.enrollmentId));assert.deepEqual(snapshot(h),before);
});
test('legitimate empty latest history and current membership for earlier date are counted zero, no false corruption',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Turma vazia anterior fictícia'),x=await h.student(a,privateCanary);
 const opts=await good(h.r,'/api/options',undefined),instrument=opts.find(o=>o.group==='instruments');
 const occ=await good(h.r,'/api/diary',{action:'open',...a,operationId:id(),occurrenceId:id(),date:'2027-01-15',sequence:1,lessonId:null});
 assert.deepEqual(occ.marks,[]);
 const ass=await good(h.r,'/api/assessments',{action:'save',...a,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Avaliação fictícia vazia',date:'2027-01-15',instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results:[]});
 assert.deepEqual(ass.results,[]);const before=snapshot(h),v=await good(h.r,endpoint,request(a,x));
 assert.deepEqual(v.counts,{enrollments:1,attendance:0,assessments:0,observations:0,targetedReports:0});assert.equal(v.historicalReferenceCounts.attendanceRevisions,0);assert.equal(v.historicalReferenceCounts.assessmentRevisions,0);
 assert.equal(v.identityVerified,false);assert.equal(v.authorityVerified,false);assert.ok(!JSON.stringify(v).includes(privateCanary));assert.deepEqual(snapshot(h),before);
});
for(const column of ['value_json','label'])test('oversized current-only assessment '+column+' fails closed before allocating raw source',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),x=await h.student(a,privateCanary),s=await seed(h,a,x);
 db(h,d=>d.prepare('UPDATE assessment_results SET '+column+'=? WHERE assessment_id=?').run(privateCanary.repeat(50000),s.ass.id));
 const before=snapshot(h),r=await h.r(endpoint,request(a,x)),body=await r.text();assert.equal(r.status,422);assert.equal(JSON.parse(body).field,'inventoryHistory');assert.ok(!body.includes(privateCanary));assert.deepEqual(snapshot(h),before);
});
