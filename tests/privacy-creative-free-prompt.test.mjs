import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
import {openCreativeAssistant} from '../src/modules/estudio2/ai-proposals.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
const id=()=>randomUUID(), pupil='Ágata Silva Fictícia', privateNote='CANARIO_SAUDE_NAO_ANEXAR', standIn='Capivara de papel chamada Estrela';
const originalFetch=globalThis.fetch;
test.before(()=>{globalThis.fetch=(input,...args)=>{const u=new URL(input instanceof Request?input.url:input);assert.ok(['127.0.0.1','localhost','[::1]'].includes(u.hostname),'only loopback in this test');return originalFetch(input,...args)}});
test.after(()=>{globalThis.fetch=originalFetch});
async function fixture(t){
 const f=await setup(t);await f.profile();const cls=await f.cls('Turma fictícia','infantil');await f.student({classId:cls.classId,subjectId:cls.subjectId},pupil);
 const character={id:id(),revision:1,name:pupil,description:privateNote,style:'Registro local',approvedAssetId:null};const project=await good(f.r,'/api/studio2',{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:privateNote,age:'infantil-3',kind:'kit',theme:'Papel',objectives:'Imaginação',notes:privateNote,characters:[character],scenes:[],slides:[],tracks:[],materials:[]}});
 let state={enabled:true,mode:'plan',provider:'openai',model:'fixture-plan-a',lifecycle:'active',capabilities:{text:true},credits:'available',generationAvailable:true,accountId:'ficticio'};const calls=[];let transportFailure=false;
 const store=openCreativeAssistant(f.dir,{connection:()=>structuredClone(state),transport:{async generate(model,input){calls.push({model,input});if(transportFailure)throw Object.assign(Error('fixture limit'),{code:'credits_exhausted'});return {kind:'text',description:input.description,alternative:'Explore formas e cores.',input:10,output:20}}},clock:()=>new Date('2026-12-25T12:00:00Z')});f.onCleanup(()=>store.close());
 const prepare=(extra={})=>store.handle({action:'prepare',projectId:project.id,expectedRevision:project.revision,type:'character',inputMode:'free',description:standIn,style:'Colagem colorida',approvedCharacterId:character.id,...extra});
 const request=(q,extra={})=>store.handle({action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true,privacyConfirmed:true,creditsConfirmed:true,...extra});
 const count=()=>{const db=openDatabase(f.dir,{migrations:studioMigrations});try{return db.prepare('SELECT count(*) n FROM studio_ai_proposals').get().n}finally{db.close()}};
 return {...f,cls,project,character,store,calls,prepare,request,count,failTransport:()=>{transportFailure=true},change:x=>{state={...state,...x}}};
}
test('free fictional prompt is explicit, preview equals actual transport, local reference and notes never attached; consent, replay and alternative',async t=>{
 const f=await fixture(t);const q=await f.prepare();assert.equal(q.privacyPolicy,'creative-free-reviewed-v1');assert.equal(q.reserveMicros,0);assert.deepEqual(JSON.parse(q.prompt),{type:'character',description:standIn,style:'Colagem colorida',variant:0});
 for(const x of [{confirmed:false},{privacyConfirmed:false},{creditsConfirmed:false}])await assert.rejects(f.request(q,x));
 assert.equal(f.calls.length,0);assert.equal(f.count(),0);
 const operationId=id(),p=await f.request(q,{operationId});assert.equal(p.status,'proposed');assert.deepEqual(f.calls,[{model:{provider:'openai',id:'fixture-plan-a'},input:JSON.parse(q.prompt)}]);
 for(const secret of [pupil,privateNote,f.project.id,f.character.id])assert.equal(JSON.stringify(f.calls).includes(secret),false);
 await f.request(q,{operationId});await assert.rejects(f.request(q));assert.equal(f.calls.length,1);
 const q2=await f.prepare({previousProposalId:p.id});assert.equal(JSON.parse(q2.prompt).variant,1);assert.equal(f.calls.length,1);
 await f.request(q2);assert.equal(f.calls.length,2);assert.deepEqual(await good(f.r,'/api/studio2',{action:'get',projectId:f.project.id}),f.project);
});
test('explicit free mode rejects known pupil names including accents/punctuation, contact, identifier and invisible text without leaking input',async t=>{
 const f=await fixture(t);for(const extra of [{description:'História com AGATA-SILVA'},{description:'Amiga Ágata'},{description:'Amiga Á.g.a.t.a'},{style:'Silva'},{description:'Número ١٢٣٤٥٦٧٨٩٠'},{description:'Contato exemplo@invalid.test'},{description:'CPF 123.456.789-00'},{description:'Telefone 11999999999'},{description:'Nome do aluno João'},{description:'Raposa\u200b de papel'},{description:'https://invalid.test'},{studentId:id()},{inputMode:'unknown'}])await assert.rejects(f.prepare(extra),e=>e.code==='validation_error');
 assert.equal(f.count(),0);assert.equal(f.calls.length,0);await f.prepare();
});
test('known name registered after preview invalidates the request before reservation, no paid fallback',async t=>{
 const f=await fixture(t),q=await f.prepare({description:'Uma estrela chamada Orquídea imaginária'});await f.student({classId:f.cls.classId,subjectId:f.cls.subjectId},'Orquídea Fictícia',2);
 await assert.rejects(f.request(q));assert.equal(f.count(),0);assert.equal(f.calls.length,0);
 const q2=await f.prepare();f.change({credits:'unknown'});await assert.rejects(f.request(q2));assert.equal(f.count(),0);assert.equal(f.calls.length,0);
});
test('catalog compatibility remains closed by default; explicit free mode cannot enable an alternative provider',async t=>{
 const f=await fixture(t);await assert.rejects(f.prepare({inputMode:undefined}));const catalog=await f.prepare({inputMode:undefined,description:'paper-animals',style:'collage'});assert.equal(catalog.privacyPolicy,'creative-neutral-catalog-v1');f.change({mode:'api'});await assert.rejects(f.prepare());assert.equal(f.calls.length,0);assert.equal(f.count(),0);
});
test('shared UI includes explicit free and catalog choices and private confirmation without automatically using project fields',async()=>{
 const {readFile}=await import('node:fs/promises');const ui=await readFile(new URL('../frontend/src/studio2/CreativeAssistantPanel.jsx',import.meta.url),'utf8');
 assert.match(ui,/onlineMode,setOnlineMode/);assert.match(ui,/value="free">Texto livre/);assert.match(ui,/value="catalog">Temas prontos/);
 assert.match(ui,/inputMode:'free'/);assert.match(ui,/q\.privacyPolicy===creativeFreeTextPolicy/);
 assert.match(ui,/filtro não identifica todos os dados pessoais/);
 assert.match(ui,/Conferi o conteúdo e autorizo este envio específico/);
 assert.match(ui,/Conferi a franquia e que créditos adicionais estão desativados/);
});

test('free plan exhaustion records one explicit attempt with no API-key fallback or project change',async t=>{
 const f=await fixture(t);f.change({lifecycle:'retired'});await assert.rejects(f.prepare());assert.equal(f.calls.length,0);
 f.change({lifecycle:'active'});const q=await f.prepare();f.failTransport();const operationId=id();
 const result=await f.request(q,{operationId});assert.equal(result.status,'credits_exhausted');assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].model,{provider:'openai',id:'fixture-plan-a'});
 await f.request(q,{operationId});await assert.rejects(f.request(q));assert.equal(f.calls.length,1);
 const db=openDatabase(f.dir,{migrations:studioMigrations});try{assert.equal(db.prepare('SELECT count(*) n FROM external_ledger').get().n,0)}finally{db.close()}
 assert.deepEqual(await good(f.r,'/api/studio2',{action:'get',projectId:f.project.id}),f.project);
});
