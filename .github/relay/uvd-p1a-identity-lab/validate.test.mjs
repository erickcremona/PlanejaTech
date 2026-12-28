import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEvidence} from './validate.mjs';
const h='a'.repeat(64);
const identities={'msvc-cl':'d8c46a127d398eba987caecda686ec54f8563774535d364a784aaffac7daadee','msvc-link':'5aaf9365fabd86eb2a7f3fccd85c835e1453c462a93d44270058ba583414c276','msvc-c1xx':'b81dee743af12f5447d091b132a15613e3ab28aeae69b3c16c708101a7926691','msvc-c2':'edec5bd39cd78cf31137e7a387f94753dc69b5a1ed5a16725a61aa1bfbe67580'};
const mk=()=>({schema:'uvd-p1a-identity-lab-v1',status:'metadata_only',host:'windows-server-2025-x64-ci',imageOS:'win25-vs2026',imageVersion:'20261213.340.1',commit:'b'.repeat(40),runId:'123',execution:'not_performed',qualification:'not_established',networkIsolation:'not_asserted',gateEffect:'none',candidates:['msvc-cl','msvc-link','msvc-c1xx','msvc-c2'].map(tool_id=>({tool_id,status:'exact_match',sha256:identities[tool_id],signature:'embedded_cms_signature_math_valid',certificate_sha256:h,trust:'not_verified'}))});
test('accepts exact closed metadata, no qualification',()=>assert.equal(validateEvidence(mk()),true));
test('rejects forged readiness or execution',()=>{for(const [k,v] of [['qualification','ready'],['execution','performed'],['networkIsolation','verified'],['gateEffect','approved']]){let x=mk();x[k]=v;assert.equal(validateEvidence(x),false)}});
test('rejects arbitrary path, raw strings and extra keys',()=>{let x=mk();x.candidates[0].path='C:\\private';assert.equal(validateEvidence(x),false);x=mk();x.imageVersion='C:\\secret';assert.equal(validateEvidence(x),false)});
test('accepts explicit not-run/mismatch without manufactured observed SHA',()=>{let x=mk();x.candidates[0]={tool_id:'msvc-cl',status:'identity_mismatch'};assert.equal(validateEvidence(x),true);x.candidates[0].sha256=h;assert.equal(validateEvidence(x),false)});
test('rejects duplicate/missing tool identifiers',()=>{let x=mk();x.candidates[1].tool_id='msvc-cl';assert.equal(validateEvidence(x),false);x=mk();x.candidates.pop();assert.equal(validateEvidence(x),false)});

test('rejects false candidate hash',()=>{let x=mk();x.candidates[0].sha256=h;assert.equal(validateEvidence(x),false)});
