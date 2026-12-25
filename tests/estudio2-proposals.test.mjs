import test from 'node:test';
import assert from 'node:assert/strict';
import {makeStudioProposal,makeCharacterProposal} from '../src/modules/estudio2/proposals.mjs';
import {randomUUID} from 'node:crypto';
import {setup,good} from './acomp-fixture.mjs';
const id=()=>randomUUID(),context={kind:'kit',age:'infantil-3',theme:'Bosque fictício',objectives:'Imaginar e cooperar',variant:0};

test('proposta offline é determinística, alternativa diferente, editável e sem IDs persistidos',()=>{
 const original=structuredClone(context),first=makeStudioProposal(context),next=makeStudioProposal({...context,variant:1});
 assert.deepEqual(context,original);assert.deepEqual(makeStudioProposal(context),first);
 assert.notDeepEqual(next,first);assert.equal(typeof first.title,'string');assert.ok(first.title.trim());
 assert.equal(typeof first.notes,'string');assert.ok(first.notes.trim());
 assert.ok(first.materials.length>=3);assert.ok(first.materials.every(x=>typeof x.kind==='string'&&x.title.trim()&&x.text.trim()&&!Object.hasOwn(x,'id')));
 assert.ok(new Set(first.materials.map(x=>x.kind)).size>=3);
 const younger=makeStudioProposal({...context,age:'infantil-1'});assert.notDeepEqual(younger,first);
});
test('personagem livre recebe proposta textual local, preserva entrada e não fabrica imagem',()=>{
 const input={name:'Luna fictícia',description:'Raposa laranja, laço roxo, alegre',style:'Aquarela infantil',variant:0},original=structuredClone(input);
 const first=makeCharacterProposal(input),next=makeCharacterProposal({...input,variant:1});
 assert.deepEqual(input,original);assert.deepEqual(makeCharacterProposal(input),first);assert.notDeepEqual(next,first);
 assert.equal(first.name,input.name);assert.equal(first.style,input.style);assert.ok(first.description.includes(input.description));
 assert.deepEqual(Object.keys(first).sort(),['description','name','style']);
 for(const v of [{...input,name:''},{...input,description:['texto']},{...input,description:'x'.repeat(601)},{...input,style:'x'.repeat(121)},{...input,variant:-1}])assert.throws(()=>makeCharacterProposal(v),{code:'validation_error'});
 for(const v of [{...context,kind:'unknown'},{...context,age:'fundamental'},{...context,theme:''},{...context,objectives:'x'.repeat(1501)},{...context,variant:{}}])assert.throws(()=>makeStudioProposal(v),{code:'validation_error'});
});
test('materiais editados só são gravados após aplicação e salvar; aceite separado e duplicação não herdada',async t=>{
 const f=await setup(t);await f.profile();const e='/api/studio2',proposal=makeStudioProposal(context);
 assert.deepEqual(await good(f.r,e,{action:'list'}),[]);
 const projectId=id(),materials=proposal.materials.map(x=>({...x,id:id()}));materials[0].text='Texto revisado pelo professor fictício';
 const draft={title:proposal.title,age:context.age,kind:context.kind,theme:context.theme,objectives:context.objectives,notes:proposal.notes,scenes:[],slides:[],tracks:[],characters:[],materials};
 const input={action:'save',operationId:id(),projectId,expectedRevision:0,draft};const saved=await good(f.r,e,input);assert.equal(saved.reviewed,false);assert.deepEqual(saved.draft.materials,materials);
 const approved=await good(f.r,e,{action:'approve',operationId:id(),projectId,expectedRevision:1});assert.equal(approved.reviewed,true);
 const cp=await good(f.r,e,{action:'duplicate',operationId:id(),projectId:id(),sourceId:projectId,sourceRevision:1});assert.equal(cp.reviewed,false);assert.deepEqual(cp.draft.materials,materials);
 const {r}=await f.restart();assert.deepEqual(await good(r,e,{action:'get',projectId}),approved);
 const malformed={...input,projectId:id(),operationId:id(),draft:{...draft,materials:[{...materials[0],unknown:'campo'}]}};
 assert.equal((await r(e,malformed)).status,422);
});
