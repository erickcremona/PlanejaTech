import test from 'node:test';import assert from 'node:assert/strict';import {setup,good,id} from './acomp-fixture.mjs';
test('agenda exibe tarefas persistidas, recorte e conclusão sem duplicidade após reiniciar',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),r=h.r;
 const task={action:'save',...a,operationId:id(),taskId:id(),expectedRevision:0,date:'2027-03-05',title:'Preparar aula QA',notes:'Papel',status:'pending'};
 const first=await good(r,'/api/agenda',task);assert.deepEqual(await good(r,'/api/agenda',task),first);
 assert.equal((await r('/api/agenda',{...task,operationId:id(),expectedRevision:1,...b})).status,422);
 const list=await good(r,'/api/agenda',{action:'week',from:'2027-03-01',to:'2027-03-07',...a});assert.equal(list.tasks.length,1);
 assert.equal((await good(r,'/api/agenda',{action:'week',from:'2027-03-01',to:'2027-03-07',...b})).tasks.length,0);
 const done=await good(r,'/api/agenda',{...task,operationId:id(),expectedRevision:1,status:'completed'});assert.equal(done.status,'completed');
 const next=await h.restart();assert.equal((await good(next.r,'/api/agenda',{action:'week',from:'2027-03-01',to:'2027-03-07',...a})).tasks[0].status,'completed');
});
test('material reutilizado é cópia independente e inativação preserva original e histórico',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),r=h.r;
 const input={action:'save',...a,operationId:id(),materialId:id(),expectedRevision:0,title:'Atividade QA',kind:'Atividade',content:'Texto original QA',active:true};
 const resource=await good(r,'/api/materials',input);
 const copy=await good(r,'/api/materials',{action:'copy',...b,sourceClassId:a.classId,sourceSubjectId:a.subjectId,sourceId:resource.id,sourceRevision:1,materialId:id(),operationId:id(),title:'Cópia QA'});
 assert.notEqual(copy.id,resource.id);assert.equal(copy.content,resource.content);
 await good(r,'/api/materials',{action:'save',...b,operationId:id(),materialId:copy.id,expectedRevision:1,title:copy.title,kind:copy.kind,content:'Texto editado QA',active:true});
 assert.equal((await good(r,'/api/materials',{action:'list',...a}))[0].content,'Texto original QA');
 await good(r,'/api/materials',{...input,operationId:id(),expectedRevision:1,active:false});
 const rows=await good(r,'/api/materials',{action:'list',...a});assert.equal(rows[0].active,false);
 assert.equal((await r('/api/materials',{action:'copy',...b,sourceClassId:a.classId,sourceSubjectId:a.subjectId,sourceId:resource.id,sourceRevision:2,materialId:id(),operationId:id(),title:'Nova cópia QA'})).status,422);
});
test('dashboard agrega somente presença fechada, alunos vigentes e pendências observadas',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),r=h.r;const x=await h.student(a,'Aluno A QA',1),y=await h.student(b,'Aluno B QA',1);
 const d={action:'open',...a,operationId:id(),occurrenceId:id(),date:'2027-03-05',sequence:1,lessonId:null};const occ=await good(r,'/api/diary',d);
 await good(r,'/api/diary',{action:'save',...a,operationId:id(),occurrenceId:occ.id,expectedRevision:occ.revision,content:'Registro QA',status:'closed',marks:[{enrollmentId:x.enrollmentId,status:'present'}]});
 await good(r,'/api/agenda',{action:'save',...a,operationId:id(),taskId:id(),expectedRevision:0,date:'2027-03-05',title:'Preparar QA',notes:'',status:'pending'});
 const one=await good(r,'/api/dashboard',{classId:a.classId,from:'2027-03-01',to:'2027-03-05'});assert.equal(one.activeStudents,1);assert.equal(one.attendance.present,1);assert.equal(one.attendance.pending,0);assert.equal(one.pending.length,1);
 const two=await good(r,'/api/dashboard',{classId:b.classId,from:'2027-03-01',to:'2027-03-05'});assert.equal(two.activeStudents,1);assert.equal(two.attendance.present,0);assert.equal(two.pending.length,0);
 const all=await good(r,'/api/dashboard',{classId:null,from:'2027-03-01',to:'2027-03-05'});assert.equal(all.activeStudents,2);assert.equal(all.attendance.present,1);
});
test('vínculo sem encerramento não conta aluno ativo no ano letivo seguinte',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;await h.student(a);
 const result=await good(r,'/api/dashboard',{classId:null,from:'2028-03-01',to:'2028-03-05'});assert.equal(result.activeStudents,0);
});
