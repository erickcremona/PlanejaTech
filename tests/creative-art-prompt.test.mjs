import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as art from '../src/modules/criativo/catalog.mjs';

test('orientação de arte usa apenas as opções pedagógicas explícitas',()=>{
 const spec={age:'infantil-3',subject:'floresta',style:'watercolor',format:'poster'};
 const p=art.artPrompt({...spec,student:'Nome privado',theme:'Nome de turma privada'});
 assert.match(p,/floresta/i);
 assert.match(p,/4 a 5 anos/);
 assert.match(p,/aquarela/i);
 assert.match(p,/cartaz/i);
 assert.match(p,/sem dados pessoais/i);
 assert.doesNotMatch(p,/Nome privado|Nome de turma privada/);
 assert.equal(p,art.artPrompt(spec));
});

test('opções de arte fora do catálogo são recusadas',()=>{
 assert.throws(()=>art.artPrompt({age:'infantil-3',subject:'nome privado',style:'watercolor',format:'poster'}));
 assert.throws(()=>art.artPrompt({age:'infantil-3',subject:'floresta',style:'__proto__',format:'poster'}));
});
