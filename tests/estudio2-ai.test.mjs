import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
import {validateDraft} from '../src/modules/estudio2/validate.mjs';
// Deny unexpected global fetch outbound in this test process; actual fixture
// transport uses injected fetch and is independently exercised by legacy tests.
const originalFetch=globalThis.fetch, unexpectedOutbound=[];
test.before(()=>{globalThis.fetch=(input,...args)=>{const u=new URL(input instanceof Request?input.url:input);if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)){unexpectedOutbound.push(u.origin);throw Error('unexpected_external_fetch_blocked')}return originalFetch(input,...args)}});
test.after(()=>{globalThis.fetch=originalFetch;assert.deepEqual(unexpectedOutbound,[])});
// Proposed interface. Reconcile contract and exact ownership before freezing.
const id=()=>randomUUID(), api='/api/studio2/ai', studio='/api/studio2';
const char={id:id(),revision:1,name:'Tatu de Papel QA',description:'Tatu lilás com chapéu azul de papel',style:'Colagem',approvedAssetId:null};
const draft=()=>validateDraft({title:'Estúdio fictício EC06',age:'infantil-3',kind:'kit',theme:'Céu de papel',objectives:'Imaginar',notes:'Texto local original',characters:[char],scenes:[],slides:[],tracks:[],materials:[]});
const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082','hex');
const sha=b=>createHash('sha256').update(b).digest('hex');
const description='Uma capivara de papel turquesa com mochila laranja chamada Mira', model='gpt-6.1-terra';
async function create(t){const f=await setup(t);await f.profile();return {...f,project:await good(f.r,studio,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:draft()})};}
async function status(r,path,x,allowed){const res=await r(path,x),body=await res.json();assert.ok(allowed.includes(res.status),JSON.stringify({status:res.status,body}));return body;}
async function prepare(f,options={}){return good(f.r,api,{action:'prepare',projectId:f.project.id,expectedRevision:f.project.revision,type:'character',description,style:'Colagem colorida',approvedCharacterId:null,...options});}
async function request(f,q,extra={}){return good(f.r,api,{action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true,...extra});}
async function unchanged(f){assert.deepEqual(await good(f.r,studio,{action:'get',projectId:f.project.id}),f.project);}
async function enable(f,budgetMicros=1000000000){return good(f.r,'/api/assistant-external',{action:'save',operationId:id(),revision:0,provider:'openai',model,enabled:true,budgetMicros});}
test('fixture real: projeto, personagem guardado, configuração IA simulada e catálogo sem rede',async t=>{
 const f=await create(t);assert.deepEqual(f.project.draft,draft());const c=await enable(f);assert.equal(c.enabled,true);assert.equal(c.mode,'contract_test');assert.equal(c.externalAvailable,false);
 const catalog=await good(f.r,'/api/modelcatalog',{action:'configure',provider:'openai',key:'fixture-catalog-key',consent:true});assert.equal(catalog.configured,true);
 const rows=await good(f.r,'/api/modelcatalog',{action:'refresh',provider:'openai'});assert.ok(rows.models.length>0);assert.doesNotMatch(JSON.stringify(rows),/fixture-catalog-key/);const cl=await f.cls('Turma fictícia EC06','infantil');await f.student({classId:cl.classId,subjectId:cl.subjectId},'ESTUDANTE_SENTINELA_QA');
 const asset=await good(f.r,'/api/studio2/assets',{action:'begin',operationId:id(),projectId:f.project.id,kind:'image',mime:'image/png',bytes:png.length,sha256:sha(png),authorization:'own',provenance:'Fixture gráfica sem dados reais'});
 await good(f.r,'/api/studio2/assets',{action:'append',assetId:asset.id,offset:0,data:png.toString('base64')});
 const ready=await good(f.r,'/api/studio2/assets',{action:'complete',assetId:asset.id});assert.equal(ready.sha256,sha(png));assert.equal(ready.width,1);await unchanged(f);
});
test('IA desligada: capacidade explicada, geração bloqueada; criação local intacta',async t=>{
 const f=await create(t),info=await good(f.r,api,{action:'inspect'});assert.equal(info.enabled,false);assert.equal(info.generationAvailable,false);
 await status(f.r,api,{action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description,style:'Colagem colorida',approvedCharacterId:null},[403,422]);
 await unchanged(f);const ledger=await good(f.r,'/api/assistant-external',{action:'inspect'});assert.equal(ledger.pendingMicros,0);assert.equal(ledger.spentMicros,0);
});
test('proposta isolada, revisão editável, nova/recusa não alteram original; aceite vinculado à revisão',async t=>{
 const f=await create(t);await enable(f);
 const q=await prepare(f);assert.ok(q.authorizationId);assert.equal(q.provider,'openai');assert.equal(q.model,model);assert.ok(Number.isSafeInteger(q.reserveMicros)&&q.reserveMicros>0);assert.equal(q.mode,'contract_test');assert.match(q.prompt,/capivara|Mira/i);await unchanged(f);
 await status(f.r,api,{action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:false},[403,422]);
 await status(f.r,api,{action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true,description:'Troca não autorizada'},[403,422]);await unchanged(f);
 const one=await request(f,q);assert.ok(one.id);assert.equal(one.status,'proposed');assert.match(one.proposal.description,/capivara|Mira/i);await unchanged(f);
 const q2=await prepare(f,{previousProposalId:one.id});const two=await request(f,q2);assert.notEqual(one.id,two.id);assert.notDeepEqual(one.proposal,two.proposal);await unchanged(f);
 await good(f.r,api,{action:'reject',operationId:id(),proposalId:one.id,expectedRevision:one.revision});await unchanged(f);
 const edited={...two.proposal,description:'Mira, capivara turquesa com mochila verde, edição do professor QA'};
 const accepted=await good(f.r,api,{action:'accept',operationId:id(),proposalId:two.id,expectedRevision:two.revision,expectedProjectRevision:f.project.revision,proposal:edited});
 assert.equal(accepted.project.reviewed,false);assert.equal(accepted.project.revision,f.project.revision+1);
 assert.deepEqual(accepted.project.draft.characters[0],char);assert.ok(accepted.project.draft.characters.some(c=>c.description===edited.description));
 const {r}=await f.restart();assert.deepEqual(await good(r,studio,{action:'get',projectId:f.project.id}),accepted.project);
});
test('roteiros de cenas/slides e ideias preservam versão exata de personagem; sem aplicação implícita',async t=>{
 const f=await create(t);await enable(f);
 for(const type of ['scene','slide','ideas','materials']){
  const q=await prepare(f,{type,description:'Proposta fictícia sobre cores de papel',approvedCharacterId:char.id});
  const p=await request(f,q);assert.equal(p.status,'proposed');assert.equal(p.approvedCharacterId,char.id);assert.ok(p.proposal);await unchanged(f);
  await good(f.r,api,{action:'reject',operationId:id(),proposalId:p.id,expectedRevision:p.revision});await unchanged(f);
 }
});
test('orçamento sem reserva suficiente bloqueia; texto-only não inventa PNG/voz/música/vídeo',async t=>{
 const f=await create(t);await enable(f,1);
 await status(f.r,api,{action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description,style:'Colagem',approvedCharacterId:null},[403,422]);
 const ledger=await good(f.r,'/api/assistant-external',{action:'inspect'});assert.equal(ledger.pendingMicros,0);assert.equal(ledger.spentMicros,0);
 await good(f.r,'/api/assistant-external',{action:'save',operationId:id(),revision:1,provider:'openai',model,enabled:true,budgetMicros:1000000000});
 const info=await good(f.r,api,{action:'inspect'});assert.equal(info.capabilities.text.available,true);
 for(const kind of ['image','speech','music','video']){
  assert.equal(info.capabilities[kind].available,false);
  await status(f.r,api,{action:'prepare',projectId:f.project.id,expectedRevision:1,type:kind,description,style:'Colagem',approvedCharacterId:null},[403,422]);
 }
 await unchanged(f);assert.deepEqual(await good(f.r,'/api/studio2/assets',{action:'list',projectId:f.project.id}),[]);
});
test('dados de menor, imagens/vozes por inferência e autorização divergente rejeitados; revisão antiga bloqueia',async t=>{
 const f=await create(t);await enable(f);
 const base={action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description,style:'Colagem',approvedCharacterId:null};
 for(const extra of [{studentId:id()},{studentName:'ESTUDANTE_SENTINELA_QA'},{media:'data:image/png;base64,AA=='},{context:{enrollmentId:id()}},{description:'E-mail do aluno: sentinela@example.invalid, telefone +55 21 99999-9999'}])await status(f.r,api,{...base,...extra},[403,422]);
 const q=await prepare(f);assert.doesNotMatch(JSON.stringify(q),/ESTUDANTE_SENTINELA_QA|sentinela@example.invalid|data:image/);
 const p=await request(f,q);const next=await good(f.r,studio,{action:'save',operationId:id(),projectId:f.project.id,expectedRevision:1,draft:{...f.project.draft,notes:'Edição posterior'}});
 await status(f.r,api,{action:'accept',operationId:id(),proposalId:p.id,expectedRevision:p.revision,expectedProjectRevision:1,proposal:p.proposal},[409,422]);assert.deepEqual(await good(f.r,studio,{action:'get',projectId:f.project.id}),next);
});
// Trusted host-only test seam; never a renderer/API transport switch.
test('transporte espião: reserva antes dispatch, resposta incerta congelada, sem retry/fallback',async t=>{
 const f=await create(t);await enable(f);
 const {openCreativeAssistant}=await import('../src/modules/estudio2/ai-proposals.mjs');
 const calls=[];let store;const cls=await f.cls('Turma fictícia EC06','infantil');await f.student({classId:cls.classId,subjectId:cls.subjectId},'ESTUDANTE_SENTINELA_QA');
 const transport={async generate(model,input){
  calls.push({model,input,pending:(await store.handle({action:'inspect'})).pendingMicros});
  throw Object.assign(Error('fixture network uncertain'),{code:'provider_uncertain'});
 }};
 store=openCreativeAssistant(f.dir,{transport,clock:()=>new Date('2026-12-25T12:00:00Z')});try{
 const q=await store.handle({action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description,style:'Colagem',approvedCharacterId:null});
 const op={action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true};
 const result=await store.handle(op);assert.equal(result.status,'uncertain');assert.equal(calls.length,1);assert.equal(calls[0].model.provider,'openai');assert.match(JSON.stringify(calls[0].input),/capivara/i);assert.doesNotMatch(JSON.stringify(calls[0].input),/ESTUDANTE_SENTINELA_QA|Turma fictícia EC06|studentId|enrollmentId|data:image/);assert.ok(calls[0].pending>0);assert.equal((await store.handle(op)).status,'uncertain');assert.equal(calls.length,1);
 await assert.rejects(store.handle({...op,operationId:id()}));assert.equal(calls.length,1);assert.ok((await store.handle({action:'inspect'})).pendingMicros>0);await unchanged(f);
 }finally{store.close();}
});
test('franquia: modelo retirado, saldo desconhecido e crédito esgotado são estados distintos, nunca muda para chave',async t=>{
 const f=await create(t);await enable(f);
 const {openCreativeAssistant}=await import('../src/modules/estudio2/ai-proposals.mjs');
 const calls=[];let state={enabled:true,mode:'plan',provider:'openai',model:'fixture-plan-a',lifecycle:'active',capabilities:{text:true},credits:'unknown',generationAvailable:true};
 // Test dependency must be trusted host-side only and expose no token to renderer.
 const connection=()=>structuredClone(state);
 const transport={async generate(...args){calls.push(args);throw Object.assign(Error('fixture limit'),{code:'credits_exhausted'})}};
 const s=openCreativeAssistant(f.dir,{connection,transport,clock:()=>new Date('2026-12-25T12:00:00Z')});
 const prepareInput={action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description:'paper-animals',style:'collage',approvedCharacterId:null};
 try{
  for(const change of [{credits:'unknown'},{credits:'available',lifecycle:'retired'},{credits:'available',lifecycle:'active',enabled:false}]){
   state={...state,...change};await assert.rejects(s.handle(prepareInput),e=>e.code==='validation_error'&&e.field==='enabled');assert.equal(calls.length,0);
  }
  state={...state,enabled:true,credits:'available',lifecycle:'active'};
  const q=await s.handle(prepareInput);assert.equal(q.mode,'plan');assert.equal(q.model,'fixture-plan-a');
  await assert.rejects(s.handle({...prepareInput,description,style:'Colagem'}),e=>e.field==='privacy_catalog');assert.equal(calls.length,0);
  const request={action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true,creditsConfirmed:true};
  await assert.rejects(s.handle(request),e=>e.field==='privacy_confirmation');assert.equal(calls.length,0);
  const result=await s.handle({...request,privacyConfirmed:true});
  assert.equal(result.status,'credits_exhausted');assert.equal(calls.length,1);
  const info=await s.handle({action:'inspect'});assert.equal(info.mode,'plan');assert.equal(info.model,'fixture-plan-a');
  const ledger=await good(f.r,'/api/assistant-external',{action:'inspect'});assert.equal(ledger.spentMicros,0);assert.equal(ledger.pendingMicros,0);await unchanged(f);
 }finally{s.close()}
});
test('capacidade visual comprovada em fixture: PNG real separado, aceite explícito e versão não recriada',async t=>{
 const f=await create(t);await enable(f);
 const {openCreativeAssistant}=await import('../src/modules/estudio2/ai-proposals.mjs');
 const calls=[];
 const connection=()=>({enabled:true,mode:'contract_test',provider:'openai',model,capabilities:{text:true,image:true},lifecycle:'active',generationAvailable:true});
 // Bytes validáveis, NÃO prova qualidade artística, compatibilidade ou direito de fornecedor real.
 const transport={async generate(m,input){calls.push({m,input});return {kind:'image',mime:'image/png',data:png.toString('base64'),width:1,height:1,input:200,output:100,description};}};
 const s=openCreativeAssistant(f.dir,{connection,transport,clock:()=>new Date('2026-12-25T12:00:00Z')});
 try{
  const q=await s.handle({action:'prepare',projectId:f.project.id,expectedRevision:1,type:'image',description,style:'Colagem',approvedCharacterId:char.id});
  const p=await s.handle({action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true});assert.equal(p.status,'proposed');assert.equal(calls.length,1);
  assert.equal(p.proposal.mime,'image/png');assert.equal(p.proposal.sha256,sha(png));await unchanged(f);
  const accepted=await s.handle({action:'accept',operationId:id(),proposalId:p.id,expectedRevision:p.revision,expectedProjectRevision:1,proposal:p.proposal});
  const newChar=accepted.project.draft.characters.find(c=>c.id!==char.id);assert.ok(newChar?.approvedAssetId);
  const asset=await good(f.r,'/api/studio2/assets',{action:'inspect',assetId:newChar.approvedAssetId});assert.equal(asset.status,'ready');assert.equal(asset.sha256,sha(png));
  assert.match(asset.provenance,/simula|fixture|ensaio/i);const bytes=await good(f.r,'/api/studio2/assets',{action:'read',assetId:asset.id,offset:0,length:png.length});assert.deepEqual(Buffer.from(bytes.data,'base64'),png);
  assert.equal(calls.length,1);assert.deepEqual(accepted.project.draft.characters[0],char);
 }finally{s.close()}
});
test('concorrência entre consultas de estúdio e reutilização do consentimento sem segunda chamada',async t=>{
 const f=await create(t);await enable(f);
 const {openCreativeAssistant}=await import('../src/modules/estudio2/ai-proposals.mjs');let release;const calls=[];
 const firstTransport={generate(_model,input){calls.push(input);return new Promise(resolve=>{release=resolve})}};
 const s=openCreativeAssistant(f.dir,{transport:firstTransport,clock:()=>new Date('2026-12-25T12:00:00Z')});
 const peer=openCreativeAssistant(f.dir,{transport:firstTransport,clock:()=>new Date('2026-12-25T12:00:00Z')});
 const req={action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description,style:'Colagem',approvedCharacterId:null};
 try{
  const q1=await s.handle(req),q2=await peer.handle(req),o1={action:'request',operationId:id(),authorizationId:q1.authorizationId,confirmed:true};
  const running=s.handle(o1);assert.equal(calls.length,1);let ledger=await good(f.r,'/api/assistant-external',{action:'inspect'});assert.ok(ledger.pendingMicros>0);
  await assert.rejects(peer.handle({action:'request',operationId:id(),authorizationId:q2.authorizationId,confirmed:true}));assert.equal(calls.length,1);
  assert.equal((await s.handle(o1)).status,'uncertain');assert.equal(calls.length,1);
  release({kind:'text',description,input:100,output:100});const result=await running;assert.equal(result.status,'proposed');
  await assert.rejects(s.handle({...o1,operationId:id()}));await assert.rejects(s.handle({...o1,operationId:id(),creditsConfirmed:true}));assert.equal(calls.length,1);
  ledger=await good(f.r,'/api/assistant-external',{action:'inspect'});assert.equal(ledger.pendingMicros,0);assert.ok(ledger.spentMicros>0);await unchanged(f);
 }finally{release?.({kind:'text',description,input:100,output:100});s.close();peer.close()}
});
test('consentimento expirado, revisão de configuração alterada e chamada sem CSRF não despacham',async t=>{
 const f=await create(t);await enable(f);const {openCreativeAssistant}=await import('../src/modules/estudio2/ai-proposals.mjs');
 let now=new Date('2026-12-25T12:00:00Z');const calls=[];const s=openCreativeAssistant(f.dir,{clock:()=>now,transport:{async generate(...a){calls.push(a);throw Error('not reached')}}});
 const req={action:'prepare',projectId:f.project.id,expectedRevision:1,type:'character',description,style:'Colagem',approvedCharacterId:null};
 try{
  const submit=q=>s.handle({action:'request',operationId:id(),authorizationId:q.authorizationId,confirmed:true});
  const expired=await s.handle(req);now=new Date(now.getTime()+300001);await assert.rejects(submit(expired));assert.equal(calls.length,0);
  const old=await s.handle(req);await good(f.r,'/api/assistant-external',{action:'save',operationId:id(),revision:1,provider:'openai',model,budgetMicros:1000000000,enabled:false});await assert.rejects(submit(old));assert.equal(calls.length,0);
  const response=await f.r(api,{action:'inspect'},{'X-CSRF-Token':'invalid'});assert.equal(response.status,403);await unchanged(f);
 }finally{s.close()}
});
test('migrações sucessoras v23→v25 e v24→v25 preservam projeto e backup original',async t=>{
 const {mkdtemp,readdir,readFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{DatabaseSync}=await import('node:sqlite'),{openDatabase,studioMigrations,registerStudioCharacter}=await import('../src/runtime/database.mjs'),{openStudioStore}=await import('../src/modules/estudio2/store.mjs');
 for(const version of [23,24]){
  const dir=await mkdtemp(join(tmpdir(),'ec06-migration-')),projectId=id(),d=draft(),payload=JSON.stringify(d);
  t.after(()=>rm(dir,{recursive:true,force:true}));const old=openDatabase(dir,{migrations:studioMigrations.slice(0,version)});
  try{for(const c of d.characters)registerStudioCharacter(old,c);old.prepare('INSERT INTO studio_projects VALUES(?,1,1,?)').run(projectId,payload);old.prepare('INSERT INTO studio_revisions VALUES(?,1,1,?)').run(projectId,payload);assert.equal(old.prepare('PRAGMA user_version').get().user_version,version)}finally{old.close()}
  const store=openStudioStore(dir);try{assert.deepEqual(store.handle({action:'get',projectId}),{id:projectId,revision:1,reviewed:true,draft:d})}finally{store.close()}
  const backupName=(await readdir(dir)).find(n=>/^planejatech-before-v25-.*\.sqlite3$/.test(n));assert.ok(backupName);
  const location=join(dir,backupName),before=sha(await readFile(location)),backup=new DatabaseSync(location,{readOnly:true});try{assert.equal(backup.prepare('PRAGMA user_version').get().user_version,version);assert.equal(backup.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(backup.prepare('SELECT payload_json FROM studio_projects WHERE id=?').get(projectId).payload_json,payload)}finally{backup.close()}
  assert.equal(sha(await readFile(location)),before);const actual=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});try{assert.equal(actual.prepare('PRAGMA user_version').get().user_version,25);assert.deepEqual(actual.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(actual.prepare('SELECT count(*) n FROM studio_ai_proposals').get().n,0);assert.equal(actual.prepare('SELECT count(*) n FROM studio_presentation_exports').get().n,0)}finally{actual.close()}
 }
});
test('proposta sobre slides históricos com áudio global e individual exige resolução docente explícita; original e áudio intactos',async t=>{
 const f=await create(t);await enable(f);
 // A canonical mono PCM technical fixture with silence, no music or voice.
 const n=4800,wav=Buffer.alloc(44+n*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(n*2,40);
 async function audio(provenance){const a=await good(f.r,'/api/studio2/assets',{action:'begin',operationId:id(),projectId:f.project.id,kind:'audio',mime:'audio/wav',bytes:wav.length,sha256:sha(wav),authorization:'own',provenance});await good(f.r,'/api/studio2/assets',{action:'append',assetId:a.id,offset:0,data:wav.toString('base64')});return good(f.r,'/api/studio2/assets',{action:'complete',assetId:a.id});}
 const global=await audio('Sinal técnico global próprio'),local=await audio('Sinal técnico individual próprio');
 const historical=validateDraft({...f.project.draft,kind:'slides',slides:[{id:id(),title:'Quadro fictício',text:'Observe as cores',audioAssetId:null,characterVersionId:char.id}],tracks:[{id:id(),assetId:global.id,kind:'narration',startMs:0,durationMs:100,volume:50}]});
 historical.slides[0].audioAssetId=local.id;
 // Seed only a synthetic historical persisted revision using the old EC04
 // representation. The reconciled EC05 validator prohibits newly mixed audio.
 // Do not bypass the product API during the actual accept/correct/retry journey.
 const {openDatabase,studioMigrations,runTransaction}=await import('../src/runtime/database.mjs'),db=openDatabase(f.dir,{migrations:studioMigrations}),legacyRevision=f.project.revision+1,payload=JSON.stringify(historical);
 try{runTransaction(db,()=>{db.prepare('UPDATE studio_projects SET revision=?,checked_revision=?,payload_json=? WHERE id=?').run(legacyRevision,legacyRevision,payload,f.project.id);db.prepare('INSERT INTO studio_revisions VALUES(?,?,1,?)').run(f.project.id,legacyRevision,payload)})}finally{db.close()}
 f.project=await good(f.r,studio,{action:'get',projectId:f.project.id});assert.equal(f.project.reviewed,true);assert.deepEqual(f.project.draft,historical);
 const q=await prepare(f,{type:'slide',description:'Proposta de quadro de papel'}),p=await request(f,q);
 await unchanged(f);
 const rejected=await status(f.r,api,{action:'accept',operationId:id(),proposalId:p.id,expectedRevision:p.revision,expectedProjectRevision:f.project.revision,proposal:p.proposal},[422]);assert.equal(rejected.field,'slideAudioMode');
 await unchanged(f);
 for(const asset of [global,local]){
  const after=await good(f.r,'/api/studio2/assets',{action:'inspect',assetId:asset.id});assert.deepEqual(after,asset);
  const bytes=await good(f.r,'/api/studio2/assets',{action:'read',assetId:asset.id,offset:0,length:wav.length});assert.deepEqual(Buffer.from(bytes.data,'base64'),wav);
 }
 // The user resolves the composition, not IA. Previous authorization is stale.
 const resolved=await good(f.r,studio,{action:'save',operationId:id(),projectId:f.project.id,expectedRevision:f.project.revision,draft:{...f.project.draft,tracks:[]}});
 await status(f.r,api,{action:'accept',operationId:id(),proposalId:p.id,expectedRevision:p.revision,expectedProjectRevision:resolved.revision,proposal:p.proposal},[409,422]);
 assert.deepEqual(await good(f.r,studio,{action:'get',projectId:f.project.id}),resolved);
 f.project=resolved;const again=await request(f,await prepare(f,{type:'slide',description:'Novo quadro de papel'}));
 const accepted=await good(f.r,api,{action:'accept',operationId:id(),proposalId:again.id,expectedRevision:again.revision,expectedProjectRevision:resolved.revision,proposal:again.proposal});
 assert.equal(accepted.project.reviewed,false);assert.equal(accepted.project.draft.slides.length,2);assert.deepEqual(accepted.project.draft.tracks,[]);assert.deepEqual(accepted.project.draft.slides[0],resolved.draft.slides[0]);assert.equal(accepted.project.draft.slides[1].audioAssetId,null);
});
