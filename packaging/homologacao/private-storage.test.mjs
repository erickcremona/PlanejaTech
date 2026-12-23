import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareDedicatedDirectory,describeLaunchFailure} from './private-storage.mjs';

const dir='isolated-fixture';
function fixture(present=false,secure=true){
 const calls=[];let exists=present,accepted=secure;
 const options={dir,inspect:()=>{calls.push('inspect');return exists?'present':'missing'},confirm:async()=>{calls.push('confirm');return true},createProtected:()=>{calls.push('create-protected');exists=true;accepted=true},verify:()=>{calls.push('verify');if(!accepted)throw Error('storage_error');return true}};
 return {calls,options};
}
test('new storage is created protected only after consent and verified before use',async()=>{
 const f=fixture();assert.deepEqual(await prepareDedicatedDirectory(f.options),{status:'ready',dir});
 assert.deepEqual(f.calls,['inspect','confirm','inspect','create-protected','inspect','verify']);
});
test('cancel does not create or inspect ACL of an absent folder',async()=>{
 const f=fixture();f.options.confirm=async()=>{f.calls.push('confirm');return false};
 assert.deepEqual(await prepareDedicatedDirectory(f.options),{status:'cancelled'});
 assert.deepEqual(f.calls,['inspect','confirm']);
});
test('existing private folder is verified and reused without changing permissions or prompting',async()=>{
 const f=fixture(true);assert.deepEqual(await prepareDedicatedDirectory(f.options),{status:'ready',dir});
 assert.deepEqual(f.calls,['inspect','verify']);
});
test('existing unsafe folder blocks without repair, fallback or overwrite',async()=>{
 const f=fixture(true,false);await assert.rejects(prepareDedicatedDirectory(f.options),/storage_error/);
 assert.deepEqual(f.calls,['inspect','verify']);
});
test('folder appearing while confirmation is pending is not modified and is verified',async()=>{
 const f=fixture();let n=0;f.options.inspect=()=>{f.calls.push('inspect');return ++n===1?'missing':'present'};
 f.options.verify=()=>{f.calls.push('verify');throw Error('storage_error')};
 await assert.rejects(prepareDedicatedDirectory(f.options),/storage_error/);
 assert.deepEqual(f.calls,['inspect','confirm','inspect','verify']);
});
test('creation failure is closed; no retry or alternate directory is used',async()=>{
 const f=fixture();f.options.createProtected=()=>{f.calls.push('create-protected');throw Error('storage_error')};
 await assert.rejects(prepareDedicatedDirectory(f.options),/storage_error/);
 assert.deepEqual(f.calls,['inspect','confirm','inspect','create-protected']);
});
test('launcher guidance distinguishes package, storage, startup and browser without exposing raw error',()=>{
 const cases=[['package','pacote'],['storage','pasta'],['startup','iniciar'],['browser','navegador']];
 for(const [stage,label] of cases){const msg=describeLaunchFailure(stage,Error('SECRET path C:/Users/Private'));assert.match(msg,new RegExp(label,'i'));assert.doesNotMatch(msg,/SECRET|C:\//);}
 assert.notEqual(describeLaunchFailure('storage'),describeLaunchFailure('browser'));
});
