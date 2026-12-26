import {test} from 'node:test';import assert from 'node:assert/strict';import {verifyMeta} from './materialize-r6.mjs';
const fixture={status:'ready',context_sha256:'d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090',preparation_sha256:'d60a147cabe79713dfdd8098efd2854f32ce3b587b00619e1cf3acbfaa8e722c',skill_sha256:'a'.repeat(64),skill_path:'tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md',preparation_path:'references/domain-preparation.json',adapter_paths:['.agents/skills/planejatech-especialista-dominio/SKILL.md']};
test('synthetic exact metadata binds',()=>verifyMeta(fixture,structuredClone(fixture)));
test('wrong context or preparation fails',()=>{assert.throws(()=>verifyMeta(fixture,{...fixture,context_sha256:'0'.repeat(64)}));assert.throws(()=>verifyMeta({...fixture,preparation_sha256:'0'.repeat(64)},fixture));});
test('additional adapter path fails allowlist',()=>assert.throws(()=>verifyMeta(fixture,{...fixture,adapter_paths:[...fixture.adapter_paths,'.extra/SKILL.md']})));
test('different skill hash fails',()=>assert.throws(()=>verifyMeta(fixture,{...fixture,skill_sha256:'b'.repeat(64)})));
test('status not ready cannot bind',()=>assert.throws(()=>verifyMeta(fixture,{...fixture,status:'blocked'})));

