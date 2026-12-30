import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,good,id} from './acomp-fixture.mjs';
import {validateDraft} from '../src/modules/estudio2/validate.mjs';
import {openCreativeAssistant} from '../src/modules/estudio2/ai-proposals.mjs';
import {creativePrivacyPolicy} from '../src/modules/privacidade/creative-catalog.mjs';
test('historical LG03 successor distinguishes unknown credits, retired model and exhaustion without API key fallback',async t=>{
 const f=await setup(t);await f.profile();
 const draft=validateDraft({title:'Projeto fictício QA',age:'infantil-3',kind:'kit',theme:'Cores',objectives:'Imaginar',notes:'Somente local',characters:[],scenes:[],slides:[],tracks:[],materials:[]});
 const project=await good(f.r,'/api/studio2',{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft});
 let state={enabled:true,mode:'plan',provider:'openai',model:'fixture-plan-a',lifecycle:'active',capabilities:{text:true},credits:'unknown',generationAvailable:true};
 const calls=[],transport={async generate(...args){calls.push(args);throw Object.assign(Error('fixture limit'),{code:'credits_exhausted'})}};
 const s=openCreativeAssistant(f.dir,{connection:()=>structuredClone(state),transport,clock:()=>new Date('2026-12-25T12:00:00Z')});
 try{
  // The historical online neutral-catalog safeguard is retained. This does
  // not decide the product's future custom-character/free-text policy.
  const input={action:'prepare',projectId:project.id,expectedRevision:1,type:'character',description:'paper-animals',style:'collage',approvedCharacterId:null};
  await assert.rejects(s.handle({...input,description:'Texto livre do professor'}));assert.equal(calls.length,0);
  for(const change of [{credits:'unknown'},{credits:'available',lifecycle:'retired'},{credits:'available',lifecycle:'active',enabled:false}]){state={...state,...change};const blocked=await s.handle({action:'inspect'});assert.equal(blocked.generationAvailable,false);assert.equal(blocked.credits,state.credits);await assert.rejects(s.handle(input));assert.equal(calls.length,0);}
  state={...state,enabled:true,credits:'available',lifecycle:'active'};
  const q=await s.handle(input);assert.equal(q.mode,'plan');assert.equal(q.model,'fixture-plan-a');assert.equal(q.privacyPolicy,creativePrivacyPolicy);
  const req={action:'request',operationId:randomUUID(),authorizationId:q.authorizationId,confirmed:true,creditsConfirmed:true};
  await assert.rejects(s.handle(req));assert.equal(calls.length,0);
  const result=await s.handle({...req,privacyConfirmed:true});
  assert.equal(result.status,'credits_exhausted');assert.equal(calls.length,1);
  assert.equal(calls[0][0].id,'fixture-plan-a');assert.equal(calls[0][1].description,'Animais fictícios de papel, sem pessoas reais.');
  const info=await s.handle({action:'inspect'});assert.equal(info.mode,'plan');assert.equal(info.model,'fixture-plan-a');
  const ledger=await good(f.r,'/api/assistant-external',{action:'inspect'});assert.equal(ledger.spentMicros,0);assert.equal(ledger.pendingMicros,0);
  assert.deepEqual(await good(f.r,'/api/studio2',{action:'get',projectId:project.id}),project);
 }finally{s.close()}
});
