import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
import {appMigrations} from '../src/runtime/database.mjs';
async function setup(t,old=false){
 const dir=await mkdtemp(join(tmpdir(),'planeja-cat-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 if(old){const c=openCurriculumStore(dir,{migrations:appMigrations.slice(0,2)});c.saveClassAndSubject({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Legada',subjectName:'Matemática'});c.close();}
 async function start(){
  app=await startLocalApplication({dataDirectory:dir});const base=app.address;
  const res=await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  const {sessionToken,csrfToken}=await res.json();
  const r=(path,data)=>fetch(base+path,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(data===undefined?{}:{Origin:base,'X-CSRF-Token':csrfToken,'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  const legalResponse=await r('/api/privacy');assert.equal(legalResponse.status,200);const legal=await legalResponse.json();if(legal.status==='acceptance_required'){assert.equal(legal.existingProfile,false);const rr=await r('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}});assert.equal(rr.status,200);}else{assert.equal(legal.status,'accepted');const profile=await (await r('/api/profile')).json();assert.equal(profile.status,'ready');}
  return r;
 }
 return {r:await start(),async restart(){await app.close();return start()}};
}
const edit=(item,patch={})=>({operationId:randomUUID(),id:item.id,group:item.group,expectedRevision:item.revision,label:item.label,active:item.active,area:item.area??'',...patch});
test('instalação vem com opções neutras e reinsumos idempotentes; escolas e turmas vazias',async t=>{
 const h=await setup(t),r=h.r,resp=await r('/api/options');assert.equal(resp.status,200);
 const options=await resp.json();assert.ok(options.some(x=>x.group==='fundamental'&&x.label==='Matemática'&&x.active));assert.ok(options.some(x=>x.group==='infantil'));assert.ok(options.some(x=>x.group==='medio'));assert.ok(options.some(x=>x.group==='shifts'));assert.ok(options.some(x=>x.group==='instruments'));
 assert.equal(options.filter(x=>x.group==='schools').length,0);assert.equal((await (await r('/api/classes')).json()).length,0);
 const next=await h.restart();assert.deepEqual(await (await next('/api/options')).json(),options);
});
test('renomear e inativar componente mantém ID e história; nova seleção respeita estado',async t=>{
 const h=await setup(t,true),r=h.r;const options=await (await r('/api/options')).json();const item=options.find(x=>x.group==='fundamental'&&x.label==='Matemática');
 const change=edit(item,{label:'Matemática aplicada'}),response=await r('/api/options',change);assert.equal(response.status,200);
 const changed=await response.json();assert.equal(changed.id,item.id);assert.deepEqual(await (await r('/api/options',change)).json(),changed);
 assert.equal((await r('/api/options',edit(item,{label:'Conflito'}))).status,409);
 const base={schoolYear:2027,segment:'fundamental',grade:5,className:'Nova turma',subjectName:'Matemática aplicada',catalogId:item.id};
 assert.equal((await r('/api/classes',{...base,operationId:randomUUID()})).status,201);
 const rows=await (await r('/api/classes')).json();assert.ok(rows.some(x=>x.className==='Legada'&&x.subjectName==='Matemática'));assert.ok(rows.some(x=>x.className==='Nova turma'&&x.subjectName==='Matemática aplicada'));
 const inactive=await (await r('/api/options',edit(changed,{active:false}))).json();assert.equal(inactive.active,false);
 const next=await h.restart(),newOpts=await (await next('/api/options')).json();assert.equal(newOpts.find(x=>x.id===item.id).active,false);
 assert.equal((await next('/api/classes',{...base,className:'Não deve gravar',operationId:randomUUID()})).status,422);
 assert.equal((await next('/api/classes',{...base,subjectName:'Matemática aplicada',catalogId:undefined,className:'Sem ID',operationId:randomUUID()})).status,422);
 const activated=await (await next('/api/options',edit(inactive,{active:true}))).json();assert.equal(activated.active,true);
 assert.equal((await next('/api/classes',{...base,className:'Outra turma',operationId:randomUUID()})).status,201);
});
test('cadastro aceita componente personalizado e recusa duplicata ou grupo divergente',async t=>{
 const {r}=await setup(t);const custom={operationId:randomUUID(),id:randomUUID(),group:'infantil',expectedRevision:0,label:'Experiência de música',active:true,area:''};
 const res=await r('/api/options',custom);assert.equal(res.status,200);const row=await res.json();assert.equal(row.id,custom.id);
 assert.equal((await r('/api/options',{...custom,id:randomUUID(),operationId:randomUUID(),label:' experiência DE música '})).status,422);
 assert.equal((await r('/api/classes',{operationId:randomUUID(),schoolYear:2027,segment:'infantil',grade:2,className:'Turma fictícia',subjectName:row.label,catalogId:row.id})).status,201);
 assert.equal((await r('/api/classes',{operationId:randomUUID(),schoolYear:2027,segment:'medio',grade:2,className:'Turma fictícia',subjectName:row.label,catalogId:row.id})).status,422);
});
test('periodicidade personalizada é persistida por ID com rótulo histórico',async t=>{
 const {r}=await setup(t);const id= randomUUID();
 const option=await (await r('/api/options',{operationId:randomUUID(),id,group:'periods',expectedRevision:0,label:'Ciclo QA',active:true,area:''})).json();
 const link=await (await r('/api/classes',{operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma QA',subjectName:'Matemática'})).json();
 const payload={...link,id:randomUUID(),operationId:randomUUID(),expectedRevision:0,status:'saved',periodicity:'outro',periodicityCatalogId:id,startDate:'2027-03-01',endDate:'2027-03-31',objective:'Objetivos QA',content:'Conteúdo QA',skillId:null};
 const response=await r('/api/periods',payload);assert.equal(response.status,200);const value=await response.json();assert.equal(value.periodicityLabel,'Ciclo QA');
 const change=await (await r('/api/options',edit(option,{label:'Ciclo atualizado',active:false}))).json();assert.equal(change.active,false);
 const list=await (await r('/api/plans')).json();assert.equal(list.periods[0].periodicityLabel,'Ciclo QA');
 assert.equal((await r('/api/periods',{...payload,id:randomUUID(),operationId:randomUUID()})).status,422);
 const preserved=await r('/api/periods',{...payload,operationId:randomUUID(),expectedRevision:1,objective:'Atualizado'});assert.equal(preserved.status,200);assert.equal((await preserved.json()).periodicityLabel,'Ciclo QA');
});
test('reutilizar rótulo antigo numa nova opção não confunde identidade de componentes',async t=>{
 const {r}=await setup(t);
 const old=(await (await r('/api/options')).json()).find(o=>o.group==='fundamental'&&o.label==='Matemática');
 const base={schoolYear:2027,segment:'fundamental',grade:5,className:'Turma QA',subjectName:old.label,catalogId:old.id};
 const first=await (await r('/api/classes',{...base,operationId:randomUUID()})).json();
 assert.equal((await r('/api/options',edit(old,{label:'Matemática modificada'}))).status,200);
 const otherId=randomUUID();
 assert.equal((await r('/api/options',{operationId:randomUUID(),id:otherId,group:'fundamental',expectedRevision:0,label:'Matemática',active:true,area:''})).status,200);
 const response=await r('/api/classes',{...base,catalogId:otherId,operationId:randomUUID()});assert.equal(response.status,201);
 const second=await response.json();assert.notEqual(first.subjectId,second.subjectId);
 assert.equal((await (await r('/api/classes')).json()).length,2);
});
test('renomear componente na mesma turma usa novo rótulo para novo planejamento, sem alterar o anterior',async t=>{
 const {r}=await setup(t);const item=(await (await r('/api/options')).json()).find(o=>o.group==='fundamental'&&o.label==='Matemática');
 const base={schoolYear:2027,segment:'fundamental',grade:5,className:'Turma QA',subjectName:item.label,catalogId:item.id};
 const first=await (await r('/api/classes',{...base,operationId:randomUUID()})).json();
 const period={...first,id:randomUUID(),operationId:randomUUID(),expectedRevision:0,status:'saved',periodicity:'mensal',startDate:'2027-03-01',endDate:'2027-03-31',objective:'Objetivos QA',content:'Conteúdo QA',skillId:null};
 assert.equal((await r('/api/periods',period)).status,200);
 const changed=await (await r('/api/options',edit(item,{label:'Matemática aplicada'}))).json();
 const second=await (await r('/api/classes',{...base,subjectName:changed.label,operationId:randomUUID()})).json();
 assert.equal(first.classId,second.classId);assert.notEqual(first.subjectId,second.subjectId);
 const rows=await (await r('/api/classes')).json();assert.equal(rows.find(x=>x.subjectId===first.subjectId).subjectName,'Matemática');assert.equal(rows.find(x=>x.subjectId===second.subjectId).subjectName,'Matemática aplicada');
 assert.equal((await r('/api/periods',{...period,id:randomUUID(),operationId:randomUUID()})).status,422);
 assert.equal((await r('/api/periods',{...period,...second,id:randomUUID(),operationId:randomUUID()})).status,200);
 assert.equal((await r('/api/periods',{...period,expectedRevision:1,operationId:randomUUID(),objective:'Histórico editado'})).status,200);
 assert.equal((await r('/api/plans')).status,200);
});
test('componente inativo impede novo período sem impedir editar o período existente',async t=>{
 const {r}=await setup(t);const item=(await (await r('/api/options')).json()).find(o=>o.group==='fundamental'&&o.label==='Matemática');
 const link=await (await r('/api/classes',{operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma QA',subjectName:item.label,catalogId:item.id})).json();
 const p={...link,id:randomUUID(),operationId:randomUUID(),expectedRevision:0,status:'saved',periodicity:'mensal',startDate:'2027-03-01',endDate:'2027-03-31',objective:'Objetivo QA',content:'Conteúdo QA',skillId:null};
 assert.equal((await r('/api/periods',p)).status,200);
 assert.equal((await r('/api/options',edit(item,{active:false}))).status,200);
 assert.equal((await r('/api/periods',{...p,id:randomUUID(),operationId:randomUUID()})).status,422);
 assert.equal((await r('/api/periods',{...p,expectedRevision:1,operationId:randomUUID(),objective:'Continuidade QA'})).status,200);
});
test('operação com UUID maiúsculo e minúsculo é uma única operação; origem inicial é explícita',async t=>{
 const {r}=await setup(t);const seed=(await (await r('/api/options')).json()).find(o=>o.group==='fundamental'&&o.label==='Matemática');
 assert.equal(seed.origin,'initial');assert.equal(seed.seedVersion,1);
 const input=edit(seed,{label:'Matemática QA'});const first=await (await r('/api/options',input)).json();
 const replay=await r('/api/options',{...input,operationId:input.operationId.toUpperCase()});assert.equal(replay.status,200);assert.deepEqual(await replay.json(),first);
});
test('associação legada não catalogada é reaproveitada quando cadastrar o mesmo nome',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-legacy-custom-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 const store=openCurriculumStore(dir,{migrations:appMigrations.slice(0,2)}),legacy=store.saveClassAndSubject({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma legado QA',subjectName:'Disciplina especial QA'});store.close();
 app=await startLocalApplication({dataDirectory:dir});
 const base=app.address,{sessionToken,csrfToken}=await (await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})})).json();
 const post=(path,data)=>fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+sessionToken,Origin:base,'X-CSRF-Token':csrfToken,'Content-Type':'application/json'},body:JSON.stringify(data)});
 const legalResponse=await fetch(base+'/api/privacy',{headers:{Authorization:'Bearer '+sessionToken}});assert.equal(legalResponse.status,200);const legal=await legalResponse.json();assert.equal(legal.status,'acceptance_required');assert.equal(legal.existingProfile,false);assert.equal((await post('/api/profile',{operationId:randomUUID(),expectedRevision:0,fullName:'Docente QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}})).status,200);
 const id=randomUUID();assert.equal((await post('/api/options',{operationId:randomUUID(),id,group:'fundamental',expectedRevision:0,label:'Disciplina especial QA',active:true,area:''})).status,200);
 const response=await post('/api/classes',{operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma legado QA',subjectName:'Disciplina especial QA',catalogId:id});assert.equal(response.status,201);assert.deepEqual(await response.json(),legacy);
});
