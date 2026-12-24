import test from 'node:test';import assert from 'node:assert/strict';import {setup,good,id} from './acomp-fixture.mjs';
const save=(scope,patch={})=>({action:'save',...scope,operationId:id(),enrollmentId:id(),studentId:id(),expectedRevision:0,name:'Estudante Fictício',rollNo:1,validFrom:'2027-02-01',validTo:null,...patch});
test('perfil obrigatório, instalação sem alunos e recorte de turma validado',async t=>{
 const h=await setup(t);const {r,base}=h;assert.equal((await r('/api/students',{action:'list',classId:id(),subjectId:id()})).status,428);
 assert.equal((await fetch(base+'/api/students',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:'{}'})).status,401);await h.profile();
 const a=await h.cls('Turma A QA'),b=await h.cls('Turma B QA');
 assert.deepEqual(await good(r,'/api/students',{action:'list',...a}),[]);
 assert.equal((await r('/api/students',{action:'list',...a},{'X-CSRF-Token':'errado'})).status,403);
 const x=save(a),v=await good(r,'/api/students',x);assert.equal(v.revision,1);assert.equal(v.name,x.name);assert.equal(v.enrollmentId,x.enrollmentId);
 assert.deepEqual(await good(r,'/api/students',x),v);
 const y=await good(r,'/api/students',save(b));assert.notEqual(v.studentId,y.studentId);
 assert.deepEqual((await good(r,'/api/students',{action:'list',...a})).map(x=>x.studentId),[v.studentId]);
 assert.equal((await r('/api/students',{action:'detail',...b,enrollmentId:v.enrollmentId})).status,422);
 assert.equal((await r('/api/students',{...x,operationId:id(),expectedRevision:1,...b})).status,422);
});
test('homônimos não são fundidos, número exclusivo na vigência e transferência preserva histórico',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('Turma A QA'),b=await h.cls('Turma B QA'),r=h.r;
 const x=await good(r,'/api/students',save(a));assert.equal((await r('/api/students',save(a))).status,422);
 const y=await good(r,'/api/students',save(a,{rollNo:2}));assert.notEqual(x.studentId,y.studentId);
 assert.equal((await r('/api/students',save(a,{rollNo:3,studentId:x.studentId}))).status,422);
 const transfer={action:'transfer',...a,operationId:id(),enrollmentId:x.enrollmentId,expectedRevision:1,targetClassId:b.classId,targetSubjectId:b.subjectId,targetEnrollmentId:id(),validFrom:'2027-03-01',rollNo:1};
 const moved=await good(r,'/api/students',transfer);assert.equal(moved.studentId,x.studentId);assert.equal(moved.enrollmentId,transfer.targetEnrollmentId);
 assert.deepEqual(await good(r,'/api/students',transfer),moved);
 const history=await good(r,'/api/students',{action:'detail',...a,enrollmentId:x.enrollmentId});assert.equal(history.validTo,'2027-02-28');
 const reopened=await h.restart();assert.equal((await good(reopened.r,'/api/students',{action:'list',...b}))[0].studentId,x.studentId);
 await assert.rejects(r('/api/students',save(a,{rollNo:1})));
 assert.equal((await good(reopened.r,'/api/students',{action:'list',...a})).length,2);
 const reused=await good(reopened.r,'/api/students',save(a,{rollNo:1,validFrom:'2027-03-01'}));assert.equal(reused.rollNo,1);
});
test('validação estrita, vigência e revisão evitam alterações parciais',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;
 for(const patch of [{cpf:'123'},{name:' '},{rollNo:0},{validFrom:'2027-02-30'},{validFrom:'2026-12-31'},{validTo:'2027-01-01'},{validTo:'2028-01-01'}])assert.equal((await r('/api/students',save(a,patch))).status,422,JSON.stringify(patch));
 const x=save(a),saved=await good(r,'/api/students',x);
 const changed=await good(r,'/api/students',{...x,operationId:id(),expectedRevision:1,name:'Nome QA ajustado'});
 assert.equal(changed.revision,2);assert.equal((await r('/api/students',{...x,operationId:id(),expectedRevision:1,name:'Outro'})).status,409);
 assert.equal((await r('/api/students',x)).status,409,'replay de revisão velha não retorna PII antiga');
 assert.equal((await good(r,'/api/students',{action:'detail',...a,enrollmentId:saved.enrollmentId})).name,'Nome QA ajustado');
});
test('importação em lote explícita é atômica, preserva homônimos e evita duplicação por replay',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls(),r=h.r;
 const items=[{studentId:id(),enrollmentId:id(),name:'Homônimo QA'},{studentId:id(),enrollmentId:id(),name:'Homônimo QA'}];
 const body={action:'import',...a,operationId:id(),validFrom:'2027-02-01',confirmed:true,items};
 assert.equal((await r('/api/students',{...body,confirmed:false})).status,422);assert.equal((await r('/api/students',{...body,items:[items[0],{...items[1],name:''}]})).status,422);assert.deepEqual(await good(r,'/api/students',{action:'list',...a}),[]);
 const imported=await good(r,'/api/students',body);assert.equal(imported.count,2);assert.deepEqual(await good(r,'/api/students',body),imported);const rows=await good(r,'/api/students',{action:'list',...a});assert.equal(rows.length,2);assert.notEqual(rows[0].studentId,rows[1].studentId);
});
test('transferência fecha vínculo anterior e impede reabertura concorrente ou segunda transferência',async t=>{
 const h=await setup(t);await h.profile();const a=await h.cls('A QA'),b=await h.cls('B QA'),c=await h.cls('C QA'),r=h.r;
 const orig=save(a),student=await good(r,'/api/students',orig),transfer={action:'transfer',...a,operationId:id(),enrollmentId:student.enrollmentId,expectedRevision:1,targetClassId:b.classId,targetSubjectId:b.subjectId,targetEnrollmentId:id(),validFrom:'2027-03-01',rollNo:1};
 await good(r,'/api/students',transfer);
 assert.equal((await r('/api/students',{...orig,operationId:id(),expectedRevision:2,validTo:null})).status,422);
 assert.equal((await r('/api/students',{...transfer,operationId:id(),expectedRevision:2,targetClassId:c.classId,targetSubjectId:c.subjectId,targetEnrollmentId:id()})).status,422);
 assert.equal((await good(r,'/api/students',{action:'list',...b})).length,1);assert.equal((await good(r,'/api/students',{action:'list',...c})).length,0);
});
