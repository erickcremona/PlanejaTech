import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedOperation, DeadlineError } from './b7-launch-deadline.mjs';
test('unsettled operation rejects with typed deadline and bounded completion', async()=>{
 const begin=performance.now();
 await assert.rejects(boundedOperation('android-devices',20,()=>new Promise(()=>{})),e=>e instanceof DeadlineError&&e.operation==='android-devices');
 assert.ok(performance.now()-begin<1000);
});
test('success and failure preserved; late resolutions/rejections do not alter result',async()=>{
 assert.equal(await boundedOperation('webview-page',100,()=>Promise.resolve(5)),5);
 const cause=Error('fixture failure');
 await assert.rejects(boundedOperation('webview-page',100,()=>Promise.reject(cause)),e=>e===cause);
 let rejectLater;
 await assert.rejects(boundedOperation('webview-page',10,()=>new Promise((_,reject)=>{rejectLater=reject})),DeadlineError);
 rejectLater(Error('late fixture'));
 await new Promise(r=>setTimeout(r,20));
});
test('direct unresolved await remains alive with active handle, bounded diagnostic records and exits',async()=>{
 const {spawnSync}=await import('node:child_process');
 const old=spawnSync(process.execPath,['--input-type=module','-e','setInterval(()=>{},100);await new Promise(()=>{})'],{timeout:350,encoding:'utf8'});
 assert.equal(old.error?.code,'ETIMEDOUT');
 const moduleURL=new URL('./b7-launch-deadline.mjs',import.meta.url).href;
 const code=`import {boundedOperation,DeadlineError} from ${JSON.stringify(moduleURL)};setInterval(()=>{},100);try{await boundedOperation('webview-page',30,()=>new Promise(()=>{}))}catch(e){console.log(e instanceof DeadlineError,e.operation);process.exit(1)}`;
 const next=spawnSync(process.execPath,['--input-type=module','-e',code],{timeout:1000,encoding:'utf8'});
 assert.equal(next.error,undefined);assert.equal(next.status,1);assert.equal(next.stdout.trim(),'true webview-page');
});
