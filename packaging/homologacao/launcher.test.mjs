import {test} from 'node:test';
import assert from 'node:assert/strict';
import {homologationDirectory} from './launcher.mjs';
test('separates rehearsal storage from production even under a path with spaces',()=>{
 assert.equal(homologationDirectory('C:\\Users\\Example Name\\AppData\\Local'),'C:\\Users\\Example Name\\AppData\\Local\\PlanejaTech-Catalogo-v6\\data');
});
test('rejects relative, UNC, root and ambiguous directories',()=>{
 for(const value of [undefined,'relative','C:\\','\\\\server\\share','C:\\Data\\..\\Other','C:\\Path\\','C:\\Bad\0Path','C:\\Data:stream'])assert.throws(()=>homologationDirectory(value),/local_application_directory_unavailable/);
});
test('integrated launcher never enables live without proof and consent, offline still opens',async()=>{const {runIntegratedGate,homologationVaultDirectory}=await import('./launcher.mjs');const events=[];const args={confirm:()=>true,prove:()=>({status:'verified'}),start:online=>{events.push(online);return online}};assert.equal(await runIntegratedGate({...args,confirm:()=>false}),false);assert.equal(await runIntegratedGate({...args,prove:()=>({status:'blocked'})}),false);assert.equal(await runIntegratedGate(args),true);assert.deepEqual(events,[false,false,true]);assert.notEqual(homologationDirectory('C:\\Users\\QA\\AppData\\Local'),homologationVaultDirectory('C:\\Users\\QA\\AppData\\Local'))});
test('startup prepares online capability automatically; no consent prompt and fails closed',async()=>{const {runAutomaticIntegratedGate}=await import('./launcher.mjs');let calls=0;const proof=()=>{calls++;return {status:'verified'}};const start=online=>online;assert.equal(await runAutomaticIntegratedGate({available:()=>true,prove:proof,start}),true);assert.equal(calls,1);assert.equal(await runAutomaticIntegratedGate({available:()=>false,prove:proof,start}),false);assert.equal(calls,1);assert.equal(await runAutomaticIntegratedGate({available:()=>true,prove:()=>({status:'blocked'}),start}),false);assert.equal(await runAutomaticIntegratedGate({available:()=>true,prove:()=>{throw Error('blocked')},start}),false);});
