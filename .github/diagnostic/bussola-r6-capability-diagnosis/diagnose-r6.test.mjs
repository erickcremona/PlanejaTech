import {test} from 'node:test';import assert from 'node:assert/strict';import {sanitizeDiagnostic} from './diagnose-r6.mjs';
const p={sources:Array.from({length:12},(_,i)=>({id:'sample-'+i,url:'https://sample'+i+'.invalid/document',required:true}))};
const d=(statuses)=>({status:statuses.some(s=>s!=='unchanged')?'blocked':'observed',approval:false,network:'attempted',sources:p.sources.map((s,i)=>({id:s.id,host:new URL(s.url).hostname,required:true,status:statuses[i],raw_error:'untrusted sensitive text'}))});
test('all12 unchanged safe output',()=>{const x=sanitizeDiagnostic(d(Array(12).fill('unchanged')),p,0);assert.equal(x.sources.length,12);assert(!JSON.stringify(x).includes('sensitive'));});
test('different individual blocked/changed identified only by safe id host status',()=>{const s=Array(12).fill('unchanged');s[1]='blocked';s[5]='changed';const x=sanitizeDiagnostic(d(s),p,2);assert.deepEqual(x.sources.filter(s=>s.status!=='unchanged').map(s=>[s.id,s.reason_code]),[['sample-1','source_unavailable'],['sample-5','source_changed']]);});
test('blocked with exit0 rejected',()=>{const s=Array(12).fill('blocked');assert.throws(()=>sanitizeDiagnostic(d(s),p,0));});
test('missing duplicate or unknown status rejected',()=>{const x=d(Array(12).fill('unchanged'));x.sources[1]=x.sources[0];assert.throws(()=>sanitizeDiagnostic(x,p,0));const y=d(Array(12).fill('accessible'));assert.throws(()=>sanitizeDiagnostic(y,p,0));});
test('wrong host rejected',()=>{const x=d(Array(12).fill('unchanged'));x.sources[0].host='wrong.invalid';assert.throws(()=>sanitizeDiagnostic(x,p,0));});

