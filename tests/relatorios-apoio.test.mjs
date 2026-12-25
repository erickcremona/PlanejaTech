import test from 'node:test';import assert from 'node:assert/strict';import {setup,good,id} from './acomp-fixture.mjs';
const prepare=(scope,enrollmentId,extra={})=>({action:'prepare',...scope,operationId:id(),reportId:id(),type:'individual',enrollmentId,from:'2027-03-01',to:'2027-03-31',...extra});
const verify=(d,scope,extra={})=>({action:'review',...scope,reportId:d.id,operationId:id(),expectedRevision:d.revision,blocks:d.blocks,confirmed:true,...extra});
test('relatório individual não mistura alunos e exige revisão; código funcional só com opção habilitada',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Turma A QA'),b=await h.cls('Turma B QA'),r=h.r;
 const x=await h.student(a,'Aluno X QA'),y=await h.student(a,'Aluno Y QA',2),z=await h.student(b,'Aluno Z QA');
 const opts=await good(r,'/api/options',undefined),cat=opts.find(o=>o.group==='observationKinds');
 await good(r,'/api/followup',{action:'saveObservation',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:x.enrollmentId,date:'2027-03-05',categoryId:cat.id,content:'Observação X QA'});
 await good(r,'/api/followup',{action:'saveObservation',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:y.enrollmentId,date:'2027-03-05',categoryId:cat.id,content:'Observação Y QA'});
 await good(r,'/api/profile',{operationId:id(),expectedRevision:1,fullName:'Docente QA',displayName:'QA',role:'Docente',registration:'MATRICULA-QA',includeRegistration:false});
 assert.equal((await r('/api/reports',prepare(a,z.enrollmentId))).status,422);
 const d=await good(r,'/api/reports',prepare(a,x.enrollmentId));const text=JSON.stringify(d);assert.match(text,/Aluno X QA/);assert.match(text,/Observação X QA/);assert.doesNotMatch(text,/Aluno Y QA|Observação Y QA|Aluno Z QA|MATRICULA-QA/);
 assert.equal((await r('/api/reports',{action:'export',...a,reportId:d.id,expectedRevision:d.revision,format:'csv'})).status,409);
 const approved=await good(r,'/api/reports',verify(d,a));assert.equal(approved.status,'reviewed');
 const exported=await good(r,'/api/reports',{action:'export',...a,reportId:d.id,expectedRevision:approved.revision,format:'docx'});assert.equal(exported.mime,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');const bytes=Buffer.from(exported.base64,'base64');assert.equal(bytes.subarray(0,4).toString('hex'),'504b0304');
 assert.equal((await r('/api/reports',{action:'export',...b,reportId:d.id,expectedRevision:approved.revision,format:'csv'})).status,422);
});
test('mudança de origem invalida prévia, edição é preservada no histórico e regeneração exige aceite',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r,x=await h.student(a,'Aluno QA');const p=prepare(a,x.enrollmentId);
 const d=await good(r,'/api/reports',p);const edited=d.blocks.map((b,i)=>({...b,text:i===0?b.text+'\nTexto revisado QA':b.text})),approved=await good(r,'/api/reports',verify(d,a,{blocks:edited}));
 const opts=await good(r,'/api/options',undefined),cat=opts.find(o=>o.group==='observationKinds');
 await good(r,'/api/followup',{action:'saveObservation',...a,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:x.enrollmentId,date:'2027-03-06',categoryId:cat.id,content:'Nova observação QA'});
 assert.equal((await r('/api/reports',{action:'export',...a,reportId:d.id,expectedRevision:approved.revision,format:'print'})).status,409);
 assert.equal((await r('/api/reports',{action:'regenerate',...a,reportId:d.id,operationId:id(),expectedRevision:approved.revision,confirmed:false})).status,422);
 const regen=await good(r,'/api/reports',{action:'regenerate',...a,reportId:d.id,operationId:id(),expectedRevision:approved.revision,confirmed:true});assert.equal(regen.status,'draft');assert.match(JSON.stringify(regen.blocks),/Nova observação QA/);
 const old=await good(r,'/api/reports',{action:'version',...a,reportId:d.id,revision:approved.revision});assert.match(JSON.stringify(old.blocks),/Texto revisado QA/);
});
test('CSV neutraliza fórmula e relatório da turma não inclui outra turma',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),r=h.r;
 await h.student(a,'=1+1 QA');await h.student(b,'Outro QA');
 const d=await good(r,'/api/reports',prepare(a,null,{type:'attendance_blank'})),approved=await good(r,'/api/reports',verify(d,a));
 const ex=await good(r,'/api/reports',{action:'export',...a,reportId:d.id,expectedRevision:approved.revision,format:'csv'});const csv=Buffer.from(ex.base64,'base64').toString('utf8');
 assert.match(csv,/'=1\+1 QA/);assert.doesNotMatch(csv,/Outro QA/);
});
test('modelo de impressão é reutilizável e relatório de planejamento inclui período salvo',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;
 const model=await good(r,'/api/reports',{action:'saveModel',operationId:id(),modelId:id(),expectedRevision:0,name:'Modelo QA',school:'Escola fictícia QA',layout:'landscape'});
 assert.equal(model.revision,1);const listed=await good(r,'/api/reports',{action:'models'});assert.equal(listed[0].name,'Modelo QA');
 const p=await good(r,'/api/periods',{...a,id:id(),operationId:id(),expectedRevision:0,status:'saved',periodicity:'mensal',startDate:'2027-03-01',endDate:'2027-03-31',objective:'Objetivo do período QA',content:'Conteúdo QA',skillId:null});
 const d=await good(r,'/api/reports',prepare(a,null,{type:'plan',model:{version:1,name:model.name,school:model.school,layout:model.layout}}));assert.match(JSON.stringify(d.blocks),/Objetivo do período QA/);assert.match(JSON.stringify(d.blocks),/Escola fictícia QA/);assert.equal(d.model.layout,'landscape');
 const approved=await good(r,'/api/reports',verify(d,a));const print=await good(r,'/api/reports',{action:'export',...a,reportId:d.id,expectedRevision:approved.revision,format:'print'});assert.equal(print.model.layout,'landscape');
});
test('escola e turno reais da turma aparecem no relatório e edição invalida prévia antiga',async t=>{
 const h=await setup(t);await h.profile();const r=h.r;
 const school=await good(r,'/api/options',{operationId:id(),id:id(),group:'schools',expectedRevision:0,label:'Escola fictícia QA',active:true,area:''});
 const shift=(await good(r,'/api/options',undefined)).find(o=>o.group==='shifts'&&o.label==='Manhã');
 const a=await good(r,'/api/classes',{operationId:id(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma QA escola',subjectName:'Matemática',schoolId:school.id,shiftId:shift.id},201);
 const d=await good(r,'/api/reports',prepare(a,null,{type:'plan'}));assert.match(d.blocks[0].text,/Escola da turma: Escola fictícia QA/);assert.match(d.blocks[0].text,/Turno: Manhã/);
 const approved=await good(r,'/api/reports',verify(d,a));const row=(await good(r,'/api/classes',undefined)).find(x=>x.classId===a.classId);
 await good(r,'/api/classdetails',{operationId:id(),classId:a.classId,expectedRevision:row.detailsRevision,schoolId:school.id,shiftId:null});
 assert.equal((await r('/api/reports',{action:'export',...a,reportId:d.id,expectedRevision:approved.revision,format:'print'})).status,409);
});

test('portfólio infantil: somente registros do recorte confirmado e sem notas/classificação',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Creche QA','infantil'),b=await h.cls('Outra creche QA','infantil'),r=h.r;
 const x=await h.student(a,'Criança fictícia A'),y=await h.student(a,'Criança fictícia B',2),z=await h.student(b,'Criança fictícia C');
 const opts=await good(r,'/api/options',undefined),cat=opts.find(o=>o.group==='observationKinds'&&o.label==='Produção e criação'),talk=opts.find(o=>o.group==='observationKinds'&&o.label==='Escuta e expressão');
 assert.ok(cat&&talk,'categorias essenciais de portfólio');
 const save=(student,scope,label,kind=cat)=>good(r,'/api/followup',{action:'saveObservation',...scope,operationId:id(),recordId:id(),expectedRevision:0,enrollmentId:student.enrollmentId,date:'2027-03-05',categoryId:kind.id,content:label});
 await save(x,a,'Pintura feita pela criança A');await save(x,a,'Expressão observada A',talk);await save(y,a,'Pintura da criança B');await save(z,b,'Expressão de outra turma');
 const ordinary=opts.find(o=>o.group==='observationKinds'&&o.label==='Aprendizagem');await save(x,a,'Observação geral fora do portfólio',ordinary);
 const draft=await good(r,'/api/reports',prepare(a,x.enrollmentId,{type:'portfolio'}));
 const content=JSON.stringify(draft.blocks);assert.match(content,/Pintura feita pela criança A/);assert.match(content,/Expressão observada A/);assert.doesNotMatch(content,/criança B|outra turma|fora do portfólio|Avaliações e tarefas|nota oficial/i);
 assert.equal((await r('/api/reports',prepare(a,z.enrollmentId,{type:'portfolio'}))).status,422);
 assert.equal((await r('/api/reports',{action:'export',...a,reportId:draft.id,expectedRevision:draft.revision,format:'print'})).status,409);
 const reviewed=await good(r,'/api/reports',verify(draft,a));assert.equal(reviewed.status,'reviewed');
 const family=await good(r,'/api/reports',prepare(a,x.enrollmentId,{type:'family_note'}));assert.match(JSON.stringify(family.blocks),/Prezada família/);assert.doesNotMatch(JSON.stringify(family.blocks),/criança B|outra turma|fora do portfólio/i);
 await save(x,a,'Nova criação da criança A');assert.equal((await r('/api/reports',{action:'export',...a,reportId:draft.id,expectedRevision:reviewed.revision,format:'print'})).status,409);
});
