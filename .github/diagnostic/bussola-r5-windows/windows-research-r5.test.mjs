import {test} from 'node:test';import assert from 'node:assert/strict';import {checkDiagnostic,validateReceipts} from './windows-research-r5.mjs';
const prep={context_sha256:'d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090',sources:Array.from({length:12},(_,i)=>({id:'test-'+i,url:'https://test'+i+'.invalid/source',required:true}))};
const diag=(status='accessible')=>({status:status==='blocked'?'blocked':'observed',approval:false,network:'attempted',sources:prep.sources.map((s,i)=>({id:s.id,host:new URL(s.url).hostname,required:true,status:status==='blocked'&&i===0?'blocked':'accessible'}))});
test('all12 accessible and exit0 allows collection gate',()=>assert.equal(checkDiagnostic(diag(),prep,0).status,'observed'));
test('blocked and exit2 remains blocked',()=>assert.equal(checkDiagnostic(diag('blocked'),prep,2).status,'blocked'));
test('blocked with exit0 rejected',()=>assert.throws(()=>checkDiagnostic(diag('blocked'),prep,0)));
test('missing source, duplicate or wrong host rejected',()=>{let d=diag();d.sources.pop();assert.throws(()=>checkDiagnostic(d,prep,0));d=diag();d.sources[1]=d.sources[0];assert.throws(()=>checkDiagnostic(d,prep,0));d=diag();d.sources[0].host='wrong.invalid';assert.throws(()=>checkDiagnostic(d,prep,0));});
test('approval true rejected',()=>{let d=diag();d.approval=true;assert.throws(()=>checkDiagnostic(d,prep,0));});
test('synthetic receipt shape preserves prep; wrong source and missing receipt rejected',()=>{const r=structuredClone(prep);for(const s of r.sources)s.receipt={content_sha256:'a'.repeat(64),bytes:10};validateReceipts(r,prep);r.sources[0].url='https://different.invalid/';assert.throws(()=>validateReceipts(r,prep));r.sources[0].url=prep.sources[0].url;delete r.sources[0].receipt;assert.throws(()=>validateReceipts(r,prep));});

