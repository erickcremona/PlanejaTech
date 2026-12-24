import test from 'node:test';import assert from 'node:assert/strict';import {setup,good,id} from './acomp-fixture.mjs';
const open=(scope,extra={})=>({action:'open',...scope,operationId:id(),occurrenceId:id(),date:'2027-03-05',sequence:1,lessonId:null,...extra});
const save=(scope,occ,marks,extra={})=>({action:'save',...scope,operationId:id(),occurrenceId:occ.id,expectedRevision:occ.revision,content:'Conteúdo realizado QA',status:'draft',marks,...extra});
test('duas ocorrências do mesmo dia usam roster vigente, não misturam turmas ou assumem faltas',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),r=h.r;
 const one=await h.student(a,'Aluno QA 1',1),late=await h.student(a,'Aluno QA 2',2,'2027-03-06'),outside=await h.student(b,'Aluno QA 3',1);
 const request=open(a),first=await good(r,'/api/diary',request),second=await good(r,'/api/diary',open(a,{sequence:2}));
 assert.notEqual(first.id,second.id);assert.equal(first.marks.length,1);assert.equal(first.marks[0].enrollmentId,one.enrollmentId);assert.equal(first.marks[0].status,'pending');
 assert.deepEqual(await good(r,'/api/diary',request),first);assert.equal((await r('/api/diary',open(a))).status,409);
 assert.equal((await r('/api/diary',{action:'detail',...b,occurrenceId:first.id})).status,422);
 for(const e of [late,outside])assert.equal((await r('/api/diary',save(a,first,[{enrollmentId:e.enrollmentId,status:'present'}]))).status,422);
});
test('fechamento exige estados explícitos; reabertura e cancelamento preservam histórico',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;
 const x=await h.student(a,'Aluno QA 1',1),y=await h.student(a,'Aluno QA 2',2),occ=await good(r,'/api/diary',open(a));
 assert.equal((await r('/api/diary',save(a,occ,[{enrollmentId:x.enrollmentId,status:'present'},{enrollmentId:y.enrollmentId,status:'pending'}],{status:'closed'}))).status,422);
 const request=save(a,occ,[{enrollmentId:x.enrollmentId,status:'present'},{enrollmentId:y.enrollmentId,status:'justified'}],{status:'closed'}),closed=await good(r,'/api/diary',request);assert.equal(closed.status,'closed');assert.deepEqual(closed.counts,{present:1,absent:0,justified:1,pending:0});assert.deepEqual(await good(r,'/api/diary',request),closed);
 assert.equal((await r('/api/diary',save(a,closed,closed.marks.map(({enrollmentId,status})=>({enrollmentId,status}))))).status,409);
 assert.equal((await r('/api/diary',{action:'transition',...a,operationId:id(),occurrenceId:closed.id,expectedRevision:closed.revision,status:'draft',reason:''})).status,422);
 const reopened=await good(r,'/api/diary',{action:'transition',...a,operationId:id(),occurrenceId:closed.id,expectedRevision:closed.revision,status:'draft',reason:'Correção QA'});
 assert.equal(reopened.status,'draft');assert.ok(reopened.history.some(x=>x.status==='closed'));assert.ok(reopened.history.some(x=>x.reason==='Correção QA'));
 const canceled=await good(r,'/api/diary',{action:'transition',...a,operationId:id(),occurrenceId:closed.id,expectedRevision:reopened.revision,status:'cancelled',reason:'Ocorrência cancelada QA'});assert.equal(canceled.status,'cancelled');
 const next=await h.restart();const result=await good(next.r,'/api/diary',{action:'detail',...a,occurrenceId:closed.id});assert.equal(result.status,'cancelled');assert.ok(result.history.some(x=>x.status==='closed'));
});
test('diário realizado não sobrescreve os bytes do planejamento e rejeita plano de outro recorte',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),r=h.r;await h.student(a);
 const p=await good(r,'/api/periods',{...a,id:id(),operationId:id(),expectedRevision:0,status:'saved',periodicity:'mensal',startDate:'2027-03-01',endDate:'2027-03-31',objective:'Objetivo QA',content:'Conteúdo QA',skillId:null});
 const lesson=await good(r,'/api/lessons',{id:id(),operationId:id(),expectedRevision:0,periodId:p.id,status:'saved',title:'Aula QA',date:'2027-03-05',duration:50,objective:'QA',content:'Planejado QA',methodology:'QA',activities:'QA',resources:'QA',assessment:'QA'});
 assert.equal((await r('/api/diary',open(b,{lessonId:lesson.id}))).status,422);
 const before=await good(r,'/api/plans',undefined),occ=await good(r,'/api/diary',open(a,{lessonId:lesson.id}));assert.equal(occ.plannedContent,'Planejado QA');
 await good(r,'/api/diary',save(a,occ,occ.marks.map(x=>({enrollmentId:x.enrollmentId,status:'present'})),{status:'closed'}));assert.deepEqual(await good(r,'/api/plans',undefined),before);
});
