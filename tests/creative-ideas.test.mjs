import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,id,good} from './acomp-fixture.mjs';
import {ideaCategories,ideaProposal,ideaDraft} from '../src/modules/criativo/ideas.mjs';
const ages=['infantil-1','infantil-2','infantil-3'];
const expected=['story','theater','game','art','emotion','play'];
test('Ateliê tem seis práticas distintas para todas as faixas da Educação Infantil',()=>{
 assert.deepEqual(ideaCategories.map(x=>x.id),expected);
 for(const category of expected){
  const suggestions=ages.map(age=>ideaProposal({category,age,theme:'Natureza',variant:0}));
  assert.equal(new Set(suggestions.map(x=>x.text)).size,3);
  for(const [i,p] of suggestions.entries()) {
   assert.equal(p.age,ages[i]);assert.match(p.text,/adulto|professor/i);
   assert.match(p.title,/Natureza/);assert.ok(p.text.length<2200);
   assert.ok(!/nota final|classificação|\bEI\d{2}[A-Z]{2}\d{2}\b/.test(p.text));
  }
 }
});
test('pedir nova proposta fornece alternativa editável sem mutar a primeira',()=>{
 for(const category of expected){
  const config={category,age:'infantil-3',theme:'Natureza'};
  const first=ideaProposal({...config,variant:0}),saved=structuredClone(first),second=ideaProposal({...config,variant:1});
  assert.notEqual(first.text,second.text);assert.deepEqual(first,saved);
  assert.deepEqual(ideaProposal({...config,variant:2}),first);
  assert.notEqual(first,ideaProposal({...config,variant:0}));
 }
});
test('histórias oferecem desfechos, jogos são lúdicos e teatro trabalha interpretação',()=>{
 const p=category=>ideaProposal({category,theme:'Amizade',age:'infantil-3'}).text;
 assert.match(p('story'),/final|desfecho/);assert.match(p('story'),/\?/);
 assert.match(p('theater'),/personage|cena|fala/i);assert.match(p('game'),/par|ordem|sequência/i);
 assert.match(p('art'),/escolh|livre/i);assert.match(p('emotion'),/emoç|sentimento/i);
 assert.match(p('play'),/movimento|explor/i);
});
test('validar configuração e conteúdo; nenhum dado de turma integra o draft',()=>{
 const valid={category:'story',age:'infantil-3',theme:'Natureza'};
 for(const extra of [{category:'bad'},{age:'medio'},{theme:''},{theme:'x'.repeat(161)},{theme:'a\nX'},{theme:'\0'},{variant:-1},{variant:0.5},{studentName:'Nome QA'}]) assert.throws(()=>ideaProposal({...valid,...extra}));
 const candidate=ideaProposal(valid);
 const d=ideaDraft({...candidate,title:'Título revisto',text:'Texto revisto'});
 assert.deepEqual(d,{segment:'infantil',age:valid.age,theme:valid.theme,duration:'day',origin:'offline',items:[{kind:'story',title:'Título revisto',text:'Texto revisto'}]});
 assert.throws(()=>ideaDraft({...candidate,text:''}));assert.throws(()=>ideaDraft({...candidate,title:'a'.repeat(221)}));
});
test('propostas personalizadas das seis categorias são guardadas, reabertas e duplicadas na biblioteca existente',async t=>{
 const f=await setup(t);await f.profile();
 for(const category of expected){const proposal=ideaProposal({category,age:'infantil-2',theme:'Natureza'});const draft=ideaDraft({...proposal,text:proposal.text+'\nProfessor revisou.'});const kitId=id();const row=await good(f.r,'/api/creative',{action:'save',operationId:id(),kitId,expectedRevision:0,scope:null,draft,confirmed:false});assert.equal(row.reviewed,false);assert.deepEqual(row.draft,draft);const open=await good(f.r,'/api/creative',{action:'get',kitId});assert.deepEqual(open,row);}
 const {r}=await f.restart();const list=await good(r,'/api/creative',{action:'list'});assert.equal(list.length,6);assert.ok(list.every(row=>row.draft.items[0].text.endsWith('Professor revisou.')));
 const source=list[0];const duplicate=await good(r,'/api/creative',{action:'duplicate',operationId:id(),sourceId:source.id,sourceRevision:source.revision,kitId:id()});assert.deepEqual(duplicate.draft,source.draft);assert.equal(duplicate.reviewed,false);
});
