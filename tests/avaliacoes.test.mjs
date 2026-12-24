import test from 'node:test';import assert from 'node:assert/strict';import {setup,good,id} from './acomp-fixture.mjs';
const evalSave=(scope,instrument,results,extra={})=>({action:'save',...scope,operationId:id(),assessmentId:id(),expectedRevision:0,title:'Avaliação QA',date:'2027-03-05',instrumentId:instrument.id,kind:'numeric',maxScoreUnits:1000,results,...extra});
test('nota zero é lançada, pendente não vira zero e limite por instrumento é validado',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;
 const x=await h.student(a,'Aluno QA 1',1),y=await h.student(a,'Aluno QA 2',2);
 const opts=await good(r,'/api/options',undefined),inst=opts.find(o=>o.group==='instruments'&&o.label==='Atividade');
 const res=[{enrollmentId:x.enrollmentId,status:'recorded',value:0},{enrollmentId:y.enrollmentId,status:'pending',value:null}];
 const payload=evalSave(a,inst,res);
 for(const n of [-1,1001,1.5])assert.equal((await r('/api/assessments',{...payload,results:[{...res[0],value:n},res[1]]})).status,422);
 const saved=await good(r,'/api/assessments',payload);assert.equal(saved.results[0].value,0);assert.equal(saved.results[1].value,null);assert.deepEqual(await good(r,'/api/assessments',payload),saved);
 const changed=await good(r,'/api/options',{operationId:id(),id:inst.id,group:inst.group,expectedRevision:inst.revision,label:'Atividade atualizada',active:false,area:''});assert.equal(changed.active,false);
 const current=await good(r,'/api/assessments',{action:'detail',...a,assessmentId:saved.id});assert.equal(current.instrumentLabel,'Atividade');
 const next=await good(r,'/api/assessments',{...payload,operationId:id(),expectedRevision:1,title:'Avaliação ajustada QA',results:[{...res[0],value:550},res[1]]});assert.equal(next.revision,2);assert.equal(next.instrumentLabel,'Atividade');assert.equal((await r('/api/assessments',{...payload,operationId:id(),assessmentId:id()})).status,422);
 assert.equal((await r('/api/assessments',{...payload,operationId:id(),expectedRevision:1})).status,409);
});
test('Infantil rejeita avaliações classificatórias; observações e intervenções ficam no recorte correto',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Infantil QA','infantil'),b=await h.cls('Outra QA'),r=h.r;const x=await h.student(a,'Aluno Infantil QA'),y=await h.student(b,'Aluno Outra QA');
 const opts=await good(r,'/api/options',undefined),inst=opts.find(o=>o.group==='instruments'),cat=opts.find(o=>o.group==='observationKinds');
 assert.equal((await r('/api/assessments',evalSave(a,inst,[{enrollmentId:x.enrollmentId,status:'recorded',value:900}]))).status,422);
 const obs={action:'saveObservation',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:x.enrollmentId,date:'2027-03-05',categoryId:cat.id,content:'Participou da vivência QA'};
 assert.equal((await r('/api/followup',{...obs,enrollmentId:y.enrollmentId})).status,422);
 const saved=await good(r,'/api/followup',obs);assert.equal(saved.content,obs.content);assert.deepEqual(await good(r,'/api/followup',obs),saved);
 const action=await good(r,'/api/followup',{action:'saveAction',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:x.enrollmentId,date:'2027-03-05',focus:'Retomar vivência',content:'Experimentar novamente',due:'2027-03-09'});
 const closed=await good(r,'/api/followup',{action:'completeAction',...a,operationId:id(),recordId:action.id,expectedRevision:1,enrollmentId:x.enrollmentId,result:'Atividade realizada QA'});assert.equal(closed.status,'completed');
 const view=await good(r,'/api/studentrecord',{...a,enrollmentId:x.enrollmentId,from:'2027-03-01',to:'2027-03-10'});assert.equal(view.student.name,'Aluno Infantil QA');assert.equal(view.assessments.length,0);assert.equal(view.observations.length,2);assert.ok(!JSON.stringify(view).includes('Aluno Outra QA'));
 assert.equal((await r('/api/studentrecord',{...b,enrollmentId:x.enrollmentId,from:'2027-03-01',to:'2027-03-10'})).status,422);
});
test('conceito usa snapshot, tarefa distingue pendência e entrega, ficha filtra período e estudante',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;const x=await h.student(a,'Aluno QA 1'),y=await h.student(a,'Aluno QA 2',2);
 const opts=await good(r,'/api/options',undefined),inst=opts.find(o=>o.group==='instruments'),concept=opts.find(o=>o.group==='concepts');
 const conceptInput=evalSave(a,inst,[{enrollmentId:x.enrollmentId,status:'recorded',value:concept.id},{enrollmentId:y.enrollmentId,status:'pending',value:null}],{kind:'concept',maxScoreUnits:null});
 const c=await good(r,'/api/assessments',conceptInput);assert.equal(c.results[0].label,concept.label);
 await good(r,'/api/options',{operationId:id(),id:concept.id,group:concept.group,expectedRevision:concept.revision,label:'Conceito novo QA',active:true,area:''});
 const task=await good(r,'/api/assessments',evalSave(a,inst,[{enrollmentId:x.enrollmentId,status:'recorded',value:'delivered'},{enrollmentId:y.enrollmentId,status:'pending',value:null}],{kind:'task',maxScoreUnits:null,date:'2027-03-06'}));assert.equal(task.results[0].value,'delivered');
 const view=await good(r,'/api/studentrecord',{...a,enrollmentId:x.enrollmentId,from:'2027-03-05',to:'2027-03-05'});assert.equal(view.assessments.length,1);assert.equal(view.assessments[0].result.label,concept.label);assert.ok(!JSON.stringify(view).includes('Aluno QA 2'));
});
