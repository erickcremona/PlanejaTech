import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
import {openCreativeAssistant} from '../src/modules/estudio2/ai-proposals.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {promptFor} from '../src/modules/assistente-externo/catalog.mjs';
const id=()=>randomUUID();
const studentCanary='MENOR_FICTICIO_NAO_ENVIAR_A91',healthCanary='SAUDE_FICTICIA_NAO_ENVIAR_B72',voiceCanary='VOZ_FICTICIA_NAO_ENVIAR_C83',classCanary='TURMA_FICTICIA_NAO_ENVIAR_D94';
const canaries=[studentCanary,healthCanary,voiceCanary,classCanary];
const originalFetch=globalThis.fetch,unexpected=[];
test.before(()=>{globalThis.fetch=(input,...args)=>{const u=new URL(input instanceof Request?input.url:input);if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)){unexpected.push(u.origin);throw Error('blocked_outbound_test');}return originalFetch(input,...args);}});
test.after(()=>{globalThis.fetch=originalFetch;assert.deepEqual(unexpected,[]);});
async function create(t){
 const f=await setup(t);
 const privacy=await good(f.r,'/api/privacy');assert.equal(privacy.status,'acceptance_required');
 assert.equal((await f.r('/api/chatgptplan',{action:'inspect'})).status,428);
 const profile={operationId:id(),expectedRevision:0,fullName:'Docente Fictício LG03',displayName:'QA',role:'Docente',registration:'',includeRegistration:false};
 assert.equal((await f.r('/api/profile',profile)).status,422);
 await good(f.r,'/api/profile',{...profile,acceptance:{accepted:true,version:privacy.terms.version,sha256:privacy.terms.sha256}});
 const cls=await f.cls(classCanary,'infantil');const student=await f.student({classId:cls.classId,subjectId:cls.subjectId},studentCanary);
 const character={id:id(),revision:1,name:studentCanary,description:healthCanary,style:voiceCanary,approvedAssetId:null};
 const project=await good(f.r,'/api/studio2',{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:classCanary,age:'infantil-3',kind:'kit',theme:'Céu de papel',objectives:'Imaginar',notes:healthCanary,characters:[character],scenes:[],slides:[],tracks:[],materials:[]}});
 let connection={enabled:true,mode:'plan',provider:'openai',model:'fixture-plan-a',lifecycle:'active',capabilities:{text:true},credits:'available',generationAvailable:true,accountId:'ficticio'};
 const calls=[];const store=openCreativeAssistant(f.dir,{connection:()=>structuredClone(connection),transport:{async generate(model,input){calls.push({model,input});return {kind:'text',description:'Personagem de papel',alternative:'Explore cores e formas.',input:10,output:20}}},clock:()=>new Date('2026-12-25T12:00:00Z')});f.onCleanup(()=>store.close());
 const prepare=(extra={})=>store.handle({action:'prepare',projectId:project.id,expectedRevision:project.revision,type:'character',description:'paper-animals',style:'collage',approvedCharacterId:character.id,...extra});
 const request=(q,extra={})=>store.handle({action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true,creditsConfirmed:true,privacyConfirmed:true,...extra});
 const count=()=>{const db=openDatabase(f.dir,{migrations:studioMigrations});try{return db.prepare('SELECT count(*) AS n FROM studio_ai_proposals').get().n;}finally{db.close();}};
 return {...f,project,character,student,calls,store,prepare,request,count,change:x=>{connection={...connection,...x}}};
}
test('fronteira online recusa texto livre, nomes fictícios, estilo livre e campos anexos antes de reservar',async t=>{
 const f=await create(t);
 for(const extra of [{description:studentCanary},{description:'Uma raposa chamada '+studentCanary},{description:'Roteiro sobre '+healthCanary},{style:voiceCanary},{description:'paper-animals',style:'Colagem livre'},{description:'paper-animals\u200b'},{description:'constructor'},{studentId:id()},{assetData:'fixture'}])await assert.rejects(f.prepare(extra));
 assert.equal(f.count(),0);assert.equal(f.calls.length,0);
});
test('solicitação online contém somente catálogo fechado, autorizações específicas; canários do projeto não saem',async t=>{
 const f=await create(t),q=await f.prepare();
 assert.equal(q.privacyPolicy,'creative-neutral-catalog-v1');
 assert.equal(q.prompt,JSON.stringify({type:'character',description:'Animais fictícios de papel, sem pessoas reais.',style:'Colagem de papel',variant:0}));
 await assert.rejects(f.request(q,{privacyConfirmed:false}));await assert.rejects(f.request(q,{confirmed:false}));await assert.rejects(f.request(q,{creditsConfirmed:false}));
 assert.equal(f.calls.length,0);assert.equal(f.count(),0);
 const operationId=id(),p=await f.request(q,{operationId});
 assert.equal(p.status,'proposed');assert.equal(f.count(),1);assert.equal(f.calls.length,1);
 assert.deepEqual(f.calls[0],{model:{provider:'openai',id:'fixture-plan-a'},input:JSON.parse(q.prompt)});
 for(const sentinel of [...canaries,f.project.id,f.character.id])assert.equal(JSON.stringify(f.calls).includes(sentinel),false);
 await f.request(q,{operationId});assert.equal(f.calls.length,1);await assert.rejects(f.request(q));assert.equal(f.calls.length,1);
 const saved=await good(f.r,'/api/studio2',{action:'get',projectId:f.project.id});assert.deepEqual(saved,f.project);
 // Explicit review can edit fictional character name locally; not a new dispatch.
 const accepted=await f.store.handle({action:'accept',operationId:id(),proposalId:p.id,expectedRevision:p.revision,expectedProjectRevision:f.project.revision,proposal:{...p.proposal,name:'Luna de papel, personagem fictício'}});
 assert.equal(accepted.project.draft.characters.at(-1).name,'Luna de papel, personagem fictício');assert.equal(f.calls.length,1);
});
test('revogação após preparar impede nova chamada e sem aceite de dados pessoais; alteração de modelo invalida quote',async t=>{
 const f=await create(t),q=await f.prepare();f.change({enabled:false});await assert.rejects(f.request(q));assert.equal(f.calls.length,0);assert.equal(f.count(),0);
 f.change({enabled:true});const q2=await f.prepare();f.change({model:'fixture-plan-b'});await assert.rejects(f.request(q2));assert.equal(f.calls.length,0);
});
test('seleções estruturadas não admitem dados externos nem avaliação classificatória de infantil',()=>{
 for(const extra of [{topic:studentCanary},{kind:healthCanary},{segment:voiceCanary},{studentId:id()},{topic:'__proto__'}])assert.throws(()=>promptFor({segment:'infantil',kind:'activities',topic:'arts',...extra}));
 for(const kind of ['test','rubrics'])assert.throws(()=>promptFor({segment:'infantil',kind,topic:'arts'}));
 const p=promptFor({segment:'infantil',kind:'activities',topic:'arts'});assert.match(p,/observação descritiva/);for(const s of canaries)assert.equal(p.includes(s),false);
});
test('criação livre fictícia continua local e o professor pode pedir alternativa, sem transporte online',async t=>{
 const f=await create(t);
 await good(f.r,'/api/assistant-external',{action:'save',operationId:id(),revision:0,provider:'openai',model:'gpt-6.1-terra',enabled:true,budgetMicros:1000000000});
 const base={action:'prepare',projectId:f.project.id,expectedRevision:f.project.revision,type:'character',description:'Tatu de papel lilás com chapéu chamado Lua',style:'Colagem colorida',approvedCharacterId:null};
 const q=await good(f.r,'/api/studio2/ai',base);assert.equal(q.mode,'contract_test');assert.match(q.prompt,/Tatu de papel/);
 const p=await good(f.r,'/api/studio2/ai',{action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true});
 assert.equal(p.status,'proposed');
 const q2=await good(f.r,'/api/studio2/ai',{...base,previousProposalId:p.id});assert.notEqual(q2.prompt,q.prompt);
 const p2=await good(f.r,'/api/studio2/ai',{action:'request',operationId:id(),authorizationId:q2.authorizationId,confirmed:true});assert.equal(p2.status,'proposed');
 assert.equal(f.calls.length,0);assert.deepEqual(await good(f.r,'/api/studio2',{action:'get',projectId:f.project.id}),f.project);
});
test('catálogo consulta apenas provedor e credencial autorizada de fixture; revogação impede consulta nova',async t=>{
 const f=await create(t);
 const {openModelCatalog}=await import('../src/modules/assistente-externo/model-catalog-store.mjs');
 let release,started;const entered=new Promise(r=>{started=r}),gate=new Promise(r=>{release=r}),calls=[];
 const catalog=openModelCatalog(f.dir,{discovery:{async list(...args){calls.push(args);started();await gate;return []}}});f.onCleanup(()=>catalog.close());
 await assert.rejects(catalog.handle({action:'refresh',provider:'openai'}));
 await assert.rejects(catalog.handle({action:'configure',provider:'openai',key:'fixture-catalog-key',consent:false}));
 await catalog.handle({action:'configure',provider:'openai',key:'fixture-catalog-key',consent:true});
 const refresh=catalog.handle({action:'refresh',provider:'openai'});await entered;
 await catalog.handle({action:'remove',provider:'openai'});release();await assert.rejects(refresh);
 await assert.rejects(catalog.handle({action:'refresh',provider:'openai'}));
 assert.deepEqual(calls,[['openai','fixture-catalog-key']]);
 const state=await catalog.handle({action:'inspect',provider:'openai'});assert.equal(state.configured,false);assert.deepEqual(state.models,[]);assert.equal(state.generationAvailable,false);
});
