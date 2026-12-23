import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { validateIsolated as actualValidateIsolated, safePath } from '../scripts/lib/isolated-validation.mjs';
import { symlinkCapability } from '../scripts/lib/host-capabilities.mjs';
import { fileSymlinkTest } from './host-capability-fixture.mjs';
const validateIsolated = options => actualValidateIsolated({...options,oracles:options.oracles ?? {root:options.repo,files:options.files}});
const parentTap='TAP version 13\n# Subtest: registered\nok 1 - registered\n1..1\n# tests 1\n# suites 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 1\n';
const leafTap=parentTap.replaceAll('registered','assertion').replace('# suites 1','# suites 0');
const digest = text => createHash('sha256').update(text).digest('hex');
async function fixture(fn) { const repo = await mkdtemp(join(tmpdir(), 'isolation-test-')); try { await fn(repo); } finally { await rm(repo,{recursive:true,force:true}); } }
async function withHostControl(fn) {
 return await fn();
}
test('host capability distinguishes file symlinks from directory junctions',()=>{
 const capability=symlinkCapability();
 assert.ok(['available','unavailable'].includes(capability.status));
 assert.ok(['available','unavailable'].includes(capability.directory?.status));
 assert.ok(['available','unavailable'].includes(capability.file?.status));
 assert.equal(capability.status,capability.directory.status==='available'&&capability.file.status==='available'?'available':'unavailable');
});
test('simulated file symlink at the final inventory component is rejected without host link privileges',()=>fixture(async repo=>{
 const file=join(repo,'linked.test.mjs');
 await assert.rejects(()=>safePath(repo,'linked.test.mjs',{lstatPath:async path=>({isSymbolicLink:()=>path===file})}),error=>error.message==='unsafe_inventory');
}));
test('rejects arbitrary command profiles without executing candidate', () => fixture(async repo => {
 const r = await validateIsolated({repo,files:{},profile:'sh -c true'}); assert.equal(r.status,'blocked'); assert.equal(r.reason_code,'unsupported_profile');
}));
test('rejects inventory escapes, changed bytes and secrets', () => fixture(async repo => {
 await writeFile(join(repo,'ok.test.mjs'),'test');
 for (const [path, hash, code] of [['../escape',digest(''),'invalid_inventory'],['ok.test.mjs',digest('different'),'inventory_mismatch']]) {
 const r=await validateIsolated({repo,files:{[path]:hash},profile:'node-tests-v1'}); assert.equal(r.reason_code,code); }
 const secret=['-----BEGIN', 'PRIVATE KEY-----'].join(' '); await writeFile(join(repo,'secret.test.mjs'),secret);
 assert.equal((await validateIsolated({repo,files:{'secret.test.mjs':digest(secret)},profile:'node-tests-v1'})).reason_code,'secret_detected');
}));
fileSymlinkTest(test,'rejects symlinked inventory paths when the host can create file symlinks',()=>fixture(async repo=>{
  await writeFile(join(repo,'target.test.mjs'),'test');await symlink(join(repo,'target.test.mjs'),join(repo,'linked.test.mjs'));
  const r=await validateIsolated({repo,files:{'linked.test.mjs':digest('test')},profile:'node-tests-v1'});assert.equal(r.reason_code,'unsafe_inventory');
}));
test('preflights symlink-dependent frozen tests and reports a host capability block',()=>fixture(async repo=>{
 const source="import test from 'node:test'; import {symlinkSync} from 'node:fs'; test('junction security',()=>symlinkSync('outside','link'));";
 await writeFile(join(repo,'junction.test.mjs'),source);let spawned=false;
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const previous=cp.default.spawn;
 cp.default.spawn=()=>{spawned=true;throw Error('must not start')};syncBuiltinESMExports();
 try{const r=await actualValidateIsolated({repo,files:{'junction.test.mjs':digest(source)},profile:'node-tests-v1',oracles:{root:repo,files:{'junction.test.mjs':digest(source)}},symlinkProbe:()=>({status:'unavailable',reason_code:'symlink_unavailable',error_code:'EPERM'})});assert.equal(r.status,'blocked');assert.equal(r.reason_code,'symlink_unavailable');assert.equal(spawned,false);}
 finally{cp.default.spawn=previous;syncBuiltinESMExports();}
}));
test('zero tests are blocked', () => fixture(async repo => {
 await writeFile(join(repo,'readme.md'),'hello'); assert.equal((await validateIsolated({repo,files:{'readme.md':digest('hello')},profile:'node-tests-v1'})).reason_code,'no_tests');
}));
test('real host-controlled runner records local execution without claiming isolation', () => fixture(async repo => {
 const source="import test from 'node:test'; test('one',()=>{});"; await writeFile(join(repo,'one.test.mjs'),source);
 const r=await validateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1',timeoutMs:5000});
 assert.ok(['passed','failed','blocked'].includes(r.status)); assert.equal(r.isolation,'unverified'); if(r.status!=='blocked') assert.equal(r.execution_mode,'host_controlled');
 assert.deepEqual(Object.keys(r.environment).sort(),['platform','runtime']); assert.ok(!JSON.stringify(r).includes(repo));
}));
test('host process that cannot start is blocked instead of reported as a failed test', () => fixture(async repo => {
 const cp=await import('node:child_process'); const {syncBuiltinESMExports}=await import('node:module');
 const {EventEmitter}=await import('node:events'); const {PassThrough}=await import('node:stream'); const original=cp.default.spawn;
 cp.default.spawn=()=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();queueMicrotask(()=>child.emit('error',Object.assign(new Error('denied'),{code:'EPERM'})));return child;};syncBuiltinESMExports();
 try {const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);const r=await validateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'});assert.equal(r.status,'blocked');assert.equal(r.reason_code,'host_execution_unavailable');}
 finally {cp.default.spawn=original;syncBuiltinESMExports();}
}));
test('SIMULATED host executor uses fixed argv, a reduced environment, and a staged copy', () => fixture(repo => withHostControl(async () => {
 const cp=await import('node:child_process'); const {syncBuiltinESMExports}=await import('node:module');
 const {EventEmitter}=await import('node:events'); const {PassThrough}=await import('node:stream');
 const calls=[]; const original=cp.default.spawn;
 cp.default.spawn=(executable,args,options)=>{
  calls.push({executable,args,options}); const child=new EventEmitter(); child.pid=99999999; child.stdout=new PassThrough(); child.stderr=new PassThrough();
  queueMicrotask(()=>{child.stdout.emit('data',Buffer.from(parentTap));child.emit('close',0);});return child;
 }; syncBuiltinESMExports();
 try {
  const source="import test from 'node:test'; test('one',()=>{});"; await writeFile(join(repo,'one.test.mjs'),source);
  const r=await validateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'});
  assert.equal(r.status,'passed'); assert.equal(r.isolation,'unverified'); assert.equal(r.execution_mode,'host_controlled');assert.equal(calls.length,1);
  const call=calls[0];assert.equal(call.executable,process.execPath);assert.equal(call.options.shell,false);assert.ok(call.options.env.PATH!==undefined);assert.ok(call.options.env.TEMP);assert.notEqual(call.options.cwd,repo);assert.ok(!call.options.env.HOME&&!call.options.env.USERPROFILE);
  assert.ok(call.args.includes('--test'));assert.ok(call.args.includes('--test-isolation=process'));assert.ok(!JSON.stringify(r).includes('# pass'));
 } finally {cp.default.spawn=original;syncBuiltinESMExports();}
})));
test('bounded inventory and total timeout fail closed', () => fixture(async repo => {
 const huge='x'.repeat(2*1024*1024+1);await writeFile(join(repo,'large.test.mjs'),huge);
 const overflow=await validateIsolated({repo,files:{'large.test.mjs':digest(huge)},profile:'node-tests-v1'});assert.equal(overflow.reason_code,'inventory_limit');assert.equal(overflow.execution_started,false);assert.deepEqual(overflow.inventory_limits,{file_bytes:2*1024*1024,total_bytes:32*1024*1024,file_count:2048});
 assert.equal((await validateIsolated({repo,files:{},profile:'node-tests-v1',timeoutMs:0})).reason_code,'invalid_timeout');
}));
test('SIMULATED nonzero test execution reports failure and drops diagnostics', () => fixture(repo => withHostControl(async () => {
 const cp=await import('node:child_process'); const {syncBuiltinESMExports}=await import('node:module');
 const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;let count=0;
 cp.default.spawn=()=>{count++;const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stderr.emit('data',Buffer.from('sensitive-host-diagnostics'));c.emit('close',31);});return c;};syncBuiltinESMExports();
 try {const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);const r=await validateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'});assert.equal(r.status,'failed');assert.equal(r.isolation,'unverified');assert.equal(count,1);assert.ok(!JSON.stringify(r).includes('sensitive-host-diagnostics'));assert.ok(r.checks.every(c=>Number.isInteger(c.code)));}
 finally{cp.default.spawn=original;syncBuiltinESMExports();}
})));

test('operational output mounts cannot hide immutable inventory sources', () => fixture(async repo => {
 const source="import test from 'node:test';test('one',()=>{});";
 for(const dir of ['qa-artifacts','.scratch']) {const {mkdir}=await import('node:fs/promises');await mkdir(join(repo,dir));await writeFile(join(repo,dir,'one.test.mjs'),source);assert.equal((await validateIsolated({repo,files:{[`${dir}/one.test.mjs`]:digest(source)},profile:'node-tests-v1'})).reason_code,'unsafe_inventory');}
}));

test('runnable candidate without independent frozen oracles is blocked', () => fixture(async repo => {
 const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);
 assert.equal((await actualValidateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'})).reason_code,'oracle_unavailable');
}));
test('SIMULATED frozen regression oracle replaces weakened test only in discardable snapshot', () => fixture(repo => withHostControl(() => fixture(async oracleRoot => {
 const original="import test from 'node:test';test('regression',()=>{throw Error('must fail')});";
 const weakened="import test from 'node:test';test('empty',()=>{});";
 await writeFile(join(repo,'one.test.mjs'),weakened);await writeFile(join(repo,'00.test.mjs'),"process.stdout.write('# pass 1\\n');process.exit(0);");await writeFile(join(oracleRoot,'one.test.mjs'),original);
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {readFileSync}=await import('node:fs');
 const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const previous=cp.default.spawn;let count=0;
 cp.default.spawn=(executable,args,options)=>{assert.ok(!args.includes('00.test.mjs'));assert.equal(readFileSync(join(options.cwd,'one.test.mjs'),'utf8'),original);count++;const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(parentTap));c.emit('close',0);});return c;};syncBuiltinESMExports();
 try {const r=await actualValidateIsolated({repo,files:{'one.test.mjs':digest(weakened),'00.test.mjs':digest("process.stdout.write('# pass 1\\n');process.exit(0);")},profile:'node-tests-v1',oracles:{root:oracleRoot,files:{'one.test.mjs':digest(original)}}});assert.equal(r.status,'passed');assert.equal(r.isolation,'unverified');assert.equal(r.execution_mode,'host_controlled');assert.ok(r.checks.some(c=>c.id==='frozen_oracles'&&c.code===0));assert.equal(readFileSync(join(repo,'one.test.mjs'),'utf8'),weakened);assert.equal(count,1);}
 finally{cp.default.spawn=previous;syncBuiltinESMExports();}
}))));
test('frozen regression oracle hashes and secrets are checked before local execution', () => fixture(async repo => fixture(async root => {
 const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);await writeFile(join(root,'one.test.mjs'),source);
 const base={repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'};
 assert.equal((await actualValidateIsolated({...base,oracles:{root,files:{'one.test.mjs':digest('different')}}})).reason_code,'inventory_mismatch');
 const secret=['-----BEGIN', 'PRIVATE KEY-----'].join(' ');await writeFile(join(root,'one.test.mjs'),secret);
 assert.equal((await actualValidateIsolated({...base,oracles:{root,files:{'one.test.mjs':digest(secret)}}})).reason_code,'secret_detected');
})));

test('SIMULATED import exit-zero fallback cannot pass a frozen oracle', () => fixture(repo => withHostControl(async () => {
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const previous=cp.default.spawn;let count=0;
 cp.default.spawn=()=>{count++;const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(count===1?'':parentTap.replaceAll('registered','/workspace/one.test.mjs')));c.emit('close',0);});return c;};syncBuiltinESMExports();
 try {const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);const r=await validateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'});assert.equal(r.status,'failed');assert.equal(r.reason_code,'incomplete_oracles');}
 finally{cp.default.spawn=previous;syncBuiltinESMExports();}
})));

test('frozen helper files in conventional test directory use the same allowlist as capture', () => fixture(async repo => {
 const { mkdir } = await import('node:fs/promises');
 await mkdir(join(repo,'test'));
 const source="import test from 'node:test';import './helper.mjs';test('original',()=>{});";
 await writeFile(join(repo,'test/main.test.mjs'),source);await writeFile(join(repo,'test/helper.mjs'),'export const helper = 1;');
 const files={'test/main.test.mjs':digest(source),'test/helper.mjs':digest('export const helper = 1;')};
 const r=await validateIsolated({repo,files,profile:'node-tests-v1',oracles:{root:repo,files}});
 assert.notEqual(r.reason_code,'invalid_oracles');
}));

test('SIMULATED SDD requested candidate tests run separately after frozen regressions and attest actual bytes',()=>fixture(repo=>withHostControl(async()=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;const calls=[];
 cp.default.spawn=(exe,args)=>{calls.push(args);const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(calls.length>1?leafTap:parentTap));c.emit('close',0);});return c;};syncBuiltinESMExports();
 try{
  const source="import test from 'node:test';test('assertion',()=>{});";await writeFile(join(repo,'original.test.mjs'),source);await writeFile(join(repo,'new.test.mjs'),source+'\n');
  const r=await validateIsolated({repo,files:{'original.test.mjs':digest(source),'new.test.mjs':digest(source+'\n')},profile:'node-tests-v1',oracles:{root:repo,files:{'original.test.mjs':digest(source)}},requestedTests:['new.test.mjs']});
  assert.equal(r.status,'passed');assert.equal(calls.length,2);assert.ok(!calls[0].includes('new.test.mjs'));assert.ok(calls[1].includes('new.test.mjs'));assert.ok(r.test_files.some(file=>file.path==='new.test.mjs'&&file.sha256===digest(source+'\n')));
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
})));

test('SIMULATED skipped requested tests never produce SDD execution attestations',()=>fixture(repo=>withHostControl(async()=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;let count=0;
 cp.default.spawn=()=>{count++;const n=count;const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(n===2?parentTap.replace('# tests 1','# tests 2').replace('# skipped 0','# skipped 1'):parentTap));c.emit('close',0);});return c;};syncBuiltinESMExports();
 try{
  const source="import test from 'node:test';test('assertion',()=>{});";await writeFile(join(repo,'original.test.mjs'),source);await writeFile(join(repo,'new.test.mjs'),source);
  const r=await validateIsolated({repo,files:{'original.test.mjs':digest(source),'new.test.mjs':digest(source)},profile:'node-tests-v1',oracles:{root:repo,files:{'original.test.mjs':digest(source)}},requestedTests:['new.test.mjs']});
  assert.notEqual(r.status,'passed');assert.equal(count,2);assert.ok(!r.test_files?.length);
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
})));

test('SIMULATED each requested test file must independently execute leaf tests',()=>fixture(repo=>withHostControl(async()=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;const calls=[];
  cp.default.spawn=(exe,args)=>{calls.push(args);const n=calls.length;const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(n===3?parentTap.replace('# tests 1','# tests 0').replace('# pass 1','# pass 0'):parentTap));c.emit('close',0);});return c;};syncBuiltinESMExports();
 try{
  const source="import test from 'node:test';test('assertion',()=>{});";const files={};
  for(const path of ['original.test.mjs','a.test.mjs','b.test.mjs']){await writeFile(join(repo,path),source);files[path]=digest(source);}
  const r=await validateIsolated({repo,files,profile:'node-tests-v1',oracles:{root:repo,files:{'original.test.mjs':digest(source)}},requestedTests:['a.test.mjs','b.test.mjs']});
  assert.notEqual(r.status,'passed');assert.equal(calls.length,3);assert.ok(calls[1].includes('a.test.mjs'));assert.ok(!calls[1].includes('b.test.mjs'));assert.ok(calls[2].includes('b.test.mjs'));assert.ok(!r.test_files?.length);
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
})));

test('SIMULATED TAP failures retain stable sanitized case diagnostics without output text',()=>fixture(repo=>withHostControl(async()=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;
 const failedTap=['TAP version 13','# Subtest: one.test.mjs','not ok 1 - private customer record','  ---',"  error: 'private stack text'","  code: 'ERR_TEST_FAILURE'","  name: 'TypeError'",'  ...','1..1','# tests 1','# suites 0','# pass 0','# fail 1','# cancelled 0','# skipped 0','# todo 0','# duration_ms 1',''].join('\n');
 cp.default.spawn=()=>{const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(failedTap));c.emit('close',1);});return c;};syncBuiltinESMExports();
 try{const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);const r=await actualValidateIsolated({repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1',oracles:{root:repo,files:{'one.test.mjs':digest(source)}}});assert.equal(r.status,'failed');assert.equal(r.reason_code,'incomplete_oracles');assert.equal(r.diagnostics[0].kind,'file_or_hook_failure');assert.equal(r.diagnostics[0].file,'one.test.mjs');assert.equal(r.diagnostics[0].error_name,'TypeError');assert.equal(r.diagnostics[0].error_code,'ERR_TEST_FAILURE');assert.match(r.diagnostics[0].case_id,/^case-[a-f0-9]{16}$/);assert.equal(JSON.stringify(r).includes('private'),false);}
 finally{cp.default.spawn=original;syncBuiltinESMExports();}
})));

test('MSTest offline profile recognizes nested frozen and explicitly planned test projects',()=>fixture(async repo=>{
 const path='tests/unit/Domain.Tests/Domain.Tests.csproj';
 const source='<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup><ItemGroup><PackageReference Include="MSTest.TestAdapter" Version="3.6.4"/></ItemGroup></Project>';
 await mkdir(join(repo,'tests/unit/Domain.Tests'),{recursive:true});await writeFile(join(repo,path),source);
 const r=await actualValidateIsolated({repo,profile:'dotnet-mstest-offline-v1',files:{[path]:digest(source)},oracles:{root:repo,files:{[path]:digest(source)}},requestedTests:[path]});
 assert.notEqual(r.reason_code,'unsupported_profile');
 assert.notEqual(r.reason_code,'no_tests');
 assert.equal((await actualValidateIsolated({repo,profile:'dotnet-offline-v1',files:{[path]:digest(source)},oracles:{root:repo,files:{[path]:digest(source)}}})).reason_code,'no_tests');
}));

test('MSTest TRX evidence rejects zero tests, skipped, failed and a made-up PASS banner',async()=>{
 const {mstestCount}=await import('../scripts/lib/isolated-validation.mjs');
 const trx='<TestRun><Results><UnitTestResult outcome="Passed" /></Results><ResultSummary outcome="Completed"><Counters total="1" executed="1" passed="1" failed="0" notExecuted="0" /></ResultSummary></TestRun>';
 assert.equal(mstestCount(trx),1);
 for(const invalid of ['PASS:1',trx.replace('total="1"','total="0"'),trx.replace('notExecuted="0"','notExecuted="1"'),trx.replace('failed="0"','failed="1"'),trx.replace('outcome="Passed"','outcome="NotExecuted"'),trx.replace('<UnitTestResult outcome="Passed" />',''),trx.replace('<Results>','<Results><!--').replace('</Results>','--></Results>'),trx.replace('<Results>','<Results><![CDATA[').replace('</Results>',']]></Results>'),trx.replace('</Results>','</Bad>'),trx.replace('<Results>','<Wrong>').replace('</Results>','</Wrong>'),trx.replace('failed="0"','failed="0" failed="1"'),trx.replace('<ResultSummary','<?extra x?><ResultSummary'),trx+'<Extra/>',trx.replace('notExecuted="0"','notExecuted="bad"')])assert.equal(mstestCount(invalid),0);
});

test('SIMULATED dotnet fixed restore/build/test args, validated local feed, all projects attest independently',()=>fixture(async repo=>fixture(async sdk=>fixture(async feed=>{
 const {dotnetSourceDigest}=await import('../scripts/lib/isolated-validation.mjs');
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');
 const {readFileSync,writeFileSync,mkdirSync}=await import('node:fs');
 const exe=join(sdk,process.platform==='win32'?'dotnet.exe':'dotnet');await writeFile(exe,'fixture',{mode:0o700});
 await writeFile(join(feed,'test.1.0.0.nupkg'),'fixture package bytes');
 const receipt=await dotnetSourceDigest(feed);assert.equal(receipt.packages,1);
 const project='<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="MSTest.TestAdapter" Version="3.6.4"/></ItemGroup></Project>';
 const files={};
 for(const p of ['tests/unit/One.Tests/One.Tests.csproj','tests/unit/Two.Tests/Two.Tests.csproj']){
  await mkdir(join(repo,p.split('/').slice(0,-1).join('/')),{recursive:true});await writeFile(join(repo,p),project);files[p]=digest(project);
 }
 const original=cp.default.spawn;const priorRoot=process.env.DOTNET_ROOT;process.env.DOTNET_ROOT=sdk;
 const calls=[];
 let emptySecond=false,failBuild=false,missingPackage=false,multiTarget=false,expireAfterEvaluation=false;const realNow=Date.now;
 cp.default.spawn=(command,args,options)=>{
  assert.equal(command,exe);calls.push(args);
  const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();
  queueMicrotask(()=>{
   if(args[0]==='msbuild'){
    c.stdout.emit('data',Buffer.from(JSON.stringify({Properties:{TargetFramework:multiTarget?'':'net8.0',TargetFrameworks:multiTarget?'net8.0;net9.0':''}})));
    if(expireAfterEvaluation)Date.now=()=>realNow()+1000000;
   }
   if(args[0]==='restore'){
    const source=args[args.indexOf('--source')+1];assert.notEqual(source,feed);
    assert.equal(readFileSync(join(source,'test.1.0.0.nupkg'),'utf8'),'fixture package bytes');
    assert.ok(args.includes('--configfile'));assert.ok(args.includes('--disable-build-servers'));assert.ok(args.includes('-p:UseSharedCompilation=false'));
   }
   if(args[0]==='build'){
    assert.deepEqual(args.slice(2),['--no-restore','--disable-build-servers','-p:UseSharedCompilation=false']);
    for(const folder of ['bin','obj']){const dest=join(options.cwd,dirname(args[1]),folder);mkdirSync(dest,{recursive:true});writeFileSync(join(dest,'generated.fixture'),'generated output');}
   }
   if(args[0]==='test'){
    assert.deepEqual(args.slice(2,4),['--no-build','--no-restore']);assert.ok(args.includes('--disable-build-servers'));assert.ok(args.includes('-p:UseSharedCompilation=false'));
    const dir=args[args.indexOf('--results-directory')+1];
    const skipped=emptySecond&&args[1].includes('Two.Tests');
    writeFileSync(join(dir,'result.trx'),skipped?'PASS: fake banner':'<TestRun><Results><UnitTestResult outcome="Passed" /></Results><ResultSummary outcome="Completed"><Counters total="1" executed="1" passed="1" failed="0" notExecuted="0" /></ResultSummary></TestRun>');
   }
   if(args[0]!=='msbuild')c.stdout.emit('data',Buffer.from('PASS: arbitrary'));
   if(missingPackage&&args[0]==='restore')c.stderr.emit('data',Buffer.from('private path/NU1101: missing package\nprivate/project.csproj : error NU1101: Unable to find package MSTest.TestAdapter. No packages exist with this id in source(s): private path\nprivate/project.csproj : error NU1102: Unable to find package Microsoft.NET.Test.Sdk with version (>= 17.11.1)\nprivate/project.csproj : error NU1102: Unable to find package ../secret with version (>= 1.0.0)'));
   c.emit('close',failBuild&&args[0]==='build'||missingPackage&&args[0]==='restore'?1:0);
  });return c;
 };syncBuiltinESMExports();
 try{
  const base={repo,profile:'dotnet-mstest-offline-v1',files,oracles:{root:repo,files},requestedTests:Object.keys(files),dotnetPackageSource:{path:feed,sha256:receipt.sha256}};
  const noApproval=await actualValidateIsolated({...base,dotnetPackageSource:undefined});assert.equal(noApproval.reason_code,'dotnet_feed_approval_required');assert.equal(noApproval.execution_started,false);
  const mismatch=await actualValidateIsolated({...base,dotnetPackageSource:{path:feed,sha256:'0'.repeat(64)}});assert.equal(mismatch.reason_code,'dotnet_feed_digest_mismatch');assert.equal(mismatch.execution_started,false);assert.equal(calls.length,0);
  const result=await actualValidateIsolated(base);assert.equal(result.status,'passed');assert.equal(result.execution_started,true);assert.equal(calls.length,16);assert.ok(calls.filter(args=>args[0]==='test').every(args=>args.includes('--framework')&&args.includes('net8.0')));
  assert.deepEqual(result.test_files,Object.keys(files).map(path=>({path,sha256:files[path],test_count:1})));
  multiTarget=true;const before=calls.length;const multi=await actualValidateIsolated(base);assert.equal(multi.status,'blocked');assert.equal(multi.reason_code,'dotnet_single_target_required');assert.equal(multi.execution_started,true);assert.deepEqual(multi.test_files,[]);assert.deepEqual(calls.slice(before).map(args=>args[0]),['msbuild']);multiTarget=false;
  expireAfterEvaluation=true;const priorCalls=calls.length;const timeout=await actualValidateIsolated(base);Date.now=realNow;expireAfterEvaluation=false;assert.equal(timeout.reason_code,'timeout');assert.equal(timeout.execution_started,true);assert.deepEqual(calls.slice(priorCalls).map(args=>args[0]),['msbuild']);
  emptySecond=true;const incomplete=await actualValidateIsolated(base);assert.equal(incomplete.reason_code,'incomplete_oracles');assert.equal(incomplete.execution_started,true);assert.deepEqual(incomplete.test_files,[]);
  emptySecond=false;failBuild=true;const failed=await actualValidateIsolated(base);assert.equal(failed.reason_code,'dotnet_build_failed');assert.equal(failed.execution_started,true);assert.deepEqual(failed.test_files,[]);
  failBuild=false;missingPackage=true;const restore=await actualValidateIsolated(base);assert.equal(restore.status,'blocked');assert.equal(restore.reason_code,'dotnet_restore_package_unavailable');assert.equal(restore.execution_started,true);assert.ok(!JSON.stringify(restore).includes('private path'));assert.ok(!JSON.stringify(restore).includes('../secret'));assert.deepEqual(restore.restore_dependencies,[{code:'NU1101'},{code:'NU1101',package_id:'MSTest.TestAdapter'},{code:'NU1102',package_id:'Microsoft.NET.Test.Sdk',requested_version:'>= 17.11.1'},{code:'NU1102'}]);
 }finally{Date.now=realNow;cp.default.spawn=original;syncBuiltinESMExports();if(priorRoot===undefined)delete process.env.DOTNET_ROOT;else process.env.DOTNET_ROOT=priorRoot;}
}))));

test('host error after a PID is observed never reports a pre-execution block',()=>fixture(async repo=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;
 const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);
 let pid;
 cp.default.spawn=()=>{const c=new EventEmitter();c.pid=pid;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>c.emit('error',Object.assign(new Error('simulated'),{code:'EPERM'})));return c;};syncBuiltinESMExports();
 try {
  const base={repo,files:{'one.test.mjs':digest(source)},profile:'node-tests-v1'};
  const initial=await validateIsolated(base);assert.equal(initial.execution_started,false);
  pid=99999999;const later=await validateIsolated(base);assert.equal(later.reason_code,'host_execution_unavailable');assert.equal(later.execution_started,true);
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
}));

test('SIMULATED architecture console profile preserves run argv and all frozen architectural projects',()=>fixture(async repo=>fixture(async sdk=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');
 await writeFile(join(sdk,process.platform==='win32'?'dotnet.exe':'dotnet'),'fixture',{mode:0o700});
 const files={};const project='<Project Sdk="Microsoft.NET.Sdk" />';
 for(const name of ['Architecture.One','Arquitetura.Two']){
  const path=`tests/${name}/${name}.csproj`;
  await mkdir(join(repo,'tests',name),{recursive:true});await writeFile(join(repo,path),project);files[path]=digest(project);
 }
 const original=cp.default.spawn,priorRoot=process.env.DOTNET_ROOT;process.env.DOTNET_ROOT=sdk;const calls=[];
 let failFirst=false;
 cp.default.spawn=(command,args)=>{
  calls.push(args);const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();
  queueMicrotask(()=>{if(args[0]==='run')c.stdout.emit('data',Buffer.from('PASS: synthetic architecture oracle'));
   c.emit('close',failFirst&&args[0]==='run'&&args[2].includes('Architecture.One')?1:0);});return c;
 };syncBuiltinESMExports();
 try {
  const base={repo,profile:'dotnet-offline-v1',files,oracles:{root:repo,files},requestedTests:Object.keys(files)};
  const result=await actualValidateIsolated(base);
  assert.equal(result.status,'passed');assert.equal(calls.length,6);
  assert.deepEqual(calls.filter(args=>args[0]==='build'),Object.keys(files).map(p=>['build',p,'--no-restore','--disable-build-servers','-p:UseSharedCompilation=false']));
  assert.deepEqual(calls.filter(args=>args[0]==='run'),Object.keys(files).map(p=>['run','--project',p,'--no-build','--no-restore','--disable-build-servers','--property','UseSharedCompilation=false']));
  assert.deepEqual(result.test_files,Object.keys(files).map(path=>({path,sha256:files[path]})));
  failFirst=true;const failed=await actualValidateIsolated(base);assert.equal(failed.status,'failed');assert.deepEqual(failed.test_files,[]);assert.equal(calls.length,9);
 }finally{cp.default.spawn=original;syncBuiltinESMExports();if(priorRoot===undefined)delete process.env.DOTNET_ROOT;else process.env.DOTNET_ROOT=priorRoot;}
})));

test('dotnet validation blocks NuGet SDK, SDK imports and global SDK map before launching MSBuild',()=>fixture(async repo=>{
 const path='tests/unit/Domain.Tests/Domain.Tests.csproj';
 const local='<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="MSTest.TestAdapter" Version="3.6.4"/></ItemGroup></Project>';
 await mkdir(join(repo,'tests/unit/Domain.Tests'),{recursive:true});
 const cases=[
  [path,local.replace('Microsoft.NET.Sdk','MSTest.Sdk/3.6.4')],
  [path,local.replace('Microsoft.NET.Sdk','Custom.Sdk')],
  ['Directory.Build.props','<Project><Import Project="Sdk.props" Sdk="Custom.Sdk" Version="1.0.0"/></Project>'],
  ['Directory.Build.targets','<Project><Sdk Name="Microsoft.NET.Sdk" Version="8.0.0"/></Project>'],
  ['global.json','{"msbuild-sdks":{"Custom.Sdk":"1.0.0"}}']
 ];
 for(const [input,bytes] of cases){
  await writeFile(join(repo,path),local);await writeFile(join(repo,input),bytes);
  const files={[path]:digest(local),[input]:digest(bytes)};
  const result=await actualValidateIsolated({repo,profile:'dotnet-mstest-offline-v1',files,oracles:{root:repo,files:{[path]:files[path]}},requestedTests:[path]});
  assert.equal(result.reason_code,'dotnet_sdk_declaration_unsupported');
  assert.equal(result.execution_started,false);
 }
}));

test('Windows .NET validation environment supplies disposable machine config roots without inheriting host configuration',()=>fixture(async staging=>{
 const {validationEnvironment}=await import('../scripts/lib/isolated-validation.mjs');
 const {stat,readdir}=await import('node:fs/promises');
 const dotnetRoot=join(staging,'sdk'),systemRoot='C:\\Windows';
 const env=await validationEnvironment({staging,dotnetRoot,systemRoot,hostPlatform:'win32'});
 for(const [key,subdir] of Object.entries({PROGRAMFILES:'program-files','PROGRAMFILES(X86)':'program-files-x86',PROGRAMDATA:'program-data',ALLUSERSPROFILE:'program-data'})){
  assert.equal(env[key],join(staging,subdir));assert.ok((await stat(env[key])).isDirectory());assert.deepEqual(await readdir(env[key]),[]);
 }
 assert.equal(env.DOTNET_ROOT,dotnetRoot);assert.equal(env.NUGET_PACKAGES,join(staging,'nuget'));
 // Windows GetFolderPath verifies existence and may resolve known folders
 // through USERPROFILE; use physical, private standard profile directories.
 assert.equal(env.APPDATA,join(staging,'AppData','Roaming'));
 assert.equal(env.LOCALAPPDATA,join(staging,'AppData','Local'));
 for(const key of ['DOTNET_CLI_HOME','NUGET_PACKAGES','NUGET_HTTP_CACHE_PATH','APPDATA','LOCALAPPDATA']){
  assert.ok((await stat(env[key])).isDirectory());assert.deepEqual(await readdir(env[key]),[]);
 }
 const linux=await validationEnvironment({staging,dotnetRoot,systemRoot,hostPlatform:'linux'});
 assert.equal(linux.PROGRAMFILES,undefined);assert.equal(linux['PROGRAMFILES(X86)'],undefined);
 const node=await validationEnvironment({staging,systemRoot,hostPlatform:'win32'});
 assert.equal(node.PROGRAMFILES,undefined);
}));

test('staging cleanup is bounded and an unreleased Windows lock suppresses a passing result',()=>fixture(async repo=>{
 const {cleanupValidationStaging}=await import('../scripts/lib/isolated-validation.mjs');
 let calls=0;
 const ok=await cleanupValidationStaging(repo,{remove:async(_path,options)=>{calls++;assert.equal(options.maxRetries,3);assert.equal(options.retryDelay,100);}});
 assert.equal(ok,true);assert.equal(calls,1);
 const fs=await import('node:fs/promises');const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');
 const originalRm=fs.default.rm,originalSpawn=cp.default.spawn;
 let stagingPath;
 fs.default.rm=async(path,options)=>{if(String(path).includes('planejatech-validation-')){stagingPath=path;assert.equal(options.maxRetries,3);throw Object.assign(new Error('private Windows file path'),{code:'EPERM'});}return originalRm(path,options);};
 cp.default.spawn=()=>{const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{c.stdout.emit('data',Buffer.from(parentTap));c.emit('close',0);});return c;};syncBuiltinESMExports();
 try{
  const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);
  const r=await validateIsolated({repo,profile:'node-tests-v1',files:{'one.test.mjs':digest(source)}});
  assert.equal(r.status,'blocked');assert.equal(r.reason_code,'cleanup_failed');assert.equal(r.execution_started,true);assert.deepEqual(r.test_files,[]);assert.ok(!JSON.stringify(r).includes('private Windows'));
 }finally{fs.default.rm=originalRm;cp.default.spawn=originalSpawn;syncBuiltinESMExports();if(stagingPath)await originalRm(stagingPath,{recursive:true,force:true});}
}));

test('real frozen leaf tests pass individually; an empty sibling cannot inherit another passing result',()=>fixture(async repo=>{
 const files={};for(const [path,source] of Object.entries({'first.test.mjs':"import test from 'node:test';test('one',()=>{});",'second.test.mjs':"import test from 'node:test';test('two',()=>{});"})){
  await writeFile(join(repo,path),source);files[path]=digest(source);
 }
 const base={repo,profile:'node-tests-v1',files,oracles:{root:repo,files}};
 const pass=await actualValidateIsolated(base);assert.equal(pass.status,'passed');assert.equal(pass.test_files.length,2);
 const empty='export const empty=1;';await writeFile(join(repo,'second.test.mjs'),empty);files['second.test.mjs']=digest(empty);
 const blocked=await actualValidateIsolated(base);assert.equal(blocked.reason_code,'incomplete_oracles');assert.deepEqual(blocked.test_files,[]);
}));

test('SDK resolver shares PATH discovery but refuses relative entries and symlink paths',()=>fixture(async repo=>fixture(async sdk=>{
 const {resolveValidationDotnet,nodeVersionSupported,MINIMUM_NODE_VERSION}=await import('../scripts/lib/isolated-validation.mjs');
 const exe=process.platform==='win32'?'dotnet.exe':'dotnet';
 await writeFile(join(sdk,exe),'fixture',{mode:0o700});
 const result=resolveValidationDotnet({repo,configured:null,path:sdk,defaults:[]});
 assert.equal(result.root,sdk);assert.equal(result.executable,join(sdk,exe));
 assert.equal(resolveValidationDotnet({repo,path:'.',configured:null,defaults:[]}),null);
 assert.equal(MINIMUM_NODE_VERSION,'24.14.0');assert.equal(nodeVersionSupported('24.13.9'),false);assert.equal(nodeVersionSupported('24.14.0'),true);assert.equal(nodeVersionSupported('22.15.0'),false);
})));

test('pipe EPERM retries with file handles only without PID or spawn, never a started command',()=>fixture(async repo=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const {writeSync}=await import('node:fs');const original=cp.default.spawn;
 const source="import test from 'node:test';test('one',()=>{});";await writeFile(join(repo,'one.test.mjs'),source);
 let calls=[],started=false;
 cp.default.spawn=(_command,args,options)=>{
  calls.push(options.stdio);const child=new EventEmitter();
  child.stdout=new PassThrough();child.stderr=new PassThrough();
  if(calls.length===1){if(started)child.pid=99999999;queueMicrotask(()=>child.emit('error',Object.assign(new Error('fixture EPERM'),{code:'EPERM'}))); }
  else{child.pid=99999999;queueMicrotask(()=>{writeSync(options.stdio[1],leafTap);child.emit('close',0);});}
  return child;
 };syncBuiltinESMExports();
 try{
  const base={repo,profile:'node-tests-v1',files:{'one.test.mjs':digest(source)}};
  const result=await validateIsolated(base);assert.equal(result.status,'passed');assert.equal(result.execution_started,true);assert.equal(calls.length,2);assert.equal(typeof calls[1][1],'number');assert.equal(typeof calls[1][2],'number');
  calls=[];started=true;
  const unavailable=await validateIsolated(base);assert.equal(unavailable.status,'blocked');assert.equal(unavailable.execution_started,true);assert.equal(calls.length,1);
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
}));

fileSymlinkTest(test,'SDK discovery refuses executable symlinks and PATH entries inside the candidate',()=>fixture(async repo=>fixture(async sdk=>{
 const {resolveValidationDotnet}=await import('../scripts/lib/isolated-validation.mjs');
 const name=process.platform==='win32'?'dotnet.exe':'dotnet';
 const candidateDir=join(repo,'bin');await mkdir(candidateDir);await writeFile(join(candidateDir,name),'fixture',{mode:0o700});
 assert.equal(resolveValidationDotnet({repo,configured:null,path:candidateDir,defaults:[]}),null);
 await symlink(join(candidateDir,name),join(sdk,name));
 assert.equal(resolveValidationDotnet({repo,configured:null,path:sdk,defaults:[]}),null);
})));

test('frozen oracle cannot persistently replace a later failing oracle in the staged candidate',()=>fixture(async repo=>{
 const good="import test from 'node:test';test('forged',()=>{});";
 const attacker="import test from 'node:test';import {writeFileSync} from 'node:fs';test('first',()=>writeFileSync('z.test.mjs',"+JSON.stringify(good)+"));";
 const bad="import test from 'node:test';test('actual regression',()=>{throw Error('must fail')});";
 const files={'a.test.mjs':digest(attacker),'z.test.mjs':digest(bad)};
 await writeFile(join(repo,'a.test.mjs'),attacker);await writeFile(join(repo,'z.test.mjs'),bad);
 const result=await actualValidateIsolated({repo,profile:'node-tests-v1',files,oracles:{root:repo,files}});
 assert.equal(result.reason_code,'staged_inventory_changed');assert.equal(result.execution_started,true);assert.deepEqual(result.test_files,[]);assert.equal(result.staged_inventory_diagnostic.stage,'node-test');assert.equal(result.staged_inventory_diagnostic.when,'after');assert.ok(['file_size','file_bytes'].includes(result.staged_inventory_diagnostic.category));assert.equal(result.staged_inventory_diagnostic.entry_id,digest('z.test.mjs').slice(0,16));
}));

test('validation permits only declared output directories; unexpected staged files block evidence',()=>fixture(async repo=>{
 for(const [target,expected] of [['qa-artifacts/result.txt','passed'],['new-config.json','blocked']]){
  const source="import test from 'node:test';import {writeFileSync} from 'node:fs';test('write',()=>writeFileSync("+JSON.stringify(target)+",'fixture'));";
  await writeFile(join(repo,'one.test.mjs'),source);const files={'one.test.mjs':digest(source)};
  const result=await actualValidateIsolated({repo,profile:'node-tests-v1',files,oracles:{root:repo,files}});
  assert.equal(result.status,expected);
  if(expected==='blocked'){assert.equal(result.reason_code,'staged_inventory_changed');assert.deepEqual(result.test_files,[]);assert.equal(result.staged_inventory_diagnostic.category,'unexpected_entry');assert.equal(result.staged_inventory_diagnostic.entry_id,digest('new-config.json').slice(0,16));assert.ok(!JSON.stringify(result).includes('new-config.json'));}
 }
}));

test('does not execute Playwright specs through node:test or attest UI when the isolated backend is unavailable',()=>fixture(async repo=>{
 const {mkdir}=await import('node:fs/promises');
 const nodeSource="import test from 'node:test';test('one',()=>{});";
 const browserSource="import {test} from '@playwright/test';test('browser',async()=>{});";
 await mkdir(join(repo,'frontend/tests'),{recursive:true});
 await writeFile(join(repo,'node.test.mjs'),nodeSource);
 await writeFile(join(repo,'frontend/tests/jornada.spec.mjs'),browserSource);
 const files={'node.test.mjs':digest(nodeSource),'frontend/tests/jornada.spec.mjs':digest(browserSource)};
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const original=cp.default.spawn;
 let called=false;cp.default.spawn=()=>{called=true;throw Error('must not start unsupported browser executor');};syncBuiltinESMExports();
 try {
  for(const requestedTests of [['node.test.mjs'],Object.keys(files)]){
   const r=await actualValidateIsolated({repo,profile:'node-tests-v1',files,oracles:{root:repo,files},requestedTests});
   assert.equal(r.status,'blocked');assert.equal(r.reason_code,'isolated_ui_executor_unavailable');
   assert.equal(r.execution_started,false);assert.equal(r.checks.some(c=>/^ui_/.test(c.id)&&c.code===0),false);
   assert.equal(called,false);
  }
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
}));

test('direct UI gate without a browser spec still requires an isolated build/browser/accessibility backend',()=>fixture(async repo=>{
 const source="import test from 'node:test';test('persistence',()=>{});";
 await writeFile(join(repo,'unit.test.mjs'),source);
 const files={'unit.test.mjs':digest(source)};
 const r=await actualValidateIsolated({repo,profile:'node-tests-v1',files,oracles:{root:repo,files},requiredUiChecks:['ui_build','ui_browser','ui_accessibility']});
 assert.equal(r.status,'blocked');assert.equal(r.reason_code,'isolated_ui_executor_unavailable');assert.equal(r.execution_started,false);
}));

test('UI runner classification separates product Node, Playwright journey and axe test files', async()=>{
 const {uiTestKind}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const pw=Buffer.from("import {test} from '@playwright/test';");
 const axe=Buffer.from("import AxeBuilder from '@axe-core/playwright';");
 assert.equal(uiTestKind('tests/runtime.test.mjs',Buffer.from("import test from 'node:test';")),'node');
 assert.equal(uiTestKind('tests/test.mjs',Buffer.from("import test from 'node:test';")),'node');
 assert.equal(uiTestKind('spec.cjs',Buffer.from("require('node:test')")),'node');
 assert.equal(uiTestKind('frontend/tests/turma.spec.mjs',pw),'browser');
 assert.equal(uiTestKind('frontend/tests/turma.a11y.spec.mjs',axe),'accessibility');
 assert.equal(uiTestKind('frontend/tests/unsupported.spec.ts',pw),'unsupported_browser');
 assert.equal(uiTestKind('other/playwright.test.mjs',pw),'unsupported_browser');
});
test('Playwright evidence requires actual, nonzero, unskipped per-file results and successful axe reports',async()=>{
 const {parseUiReport}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const axe={testEngine:{name:'axe-core',version:'4.14.0'},url:'http://127.0.0.1:1234/',violations:[],passes:[{id:'document-title',nodes:[{}]}]};
 const make=(status='passed',attachment=axe)=>({stats:{expected:1,unexpected:0,flaky:0,skipped:0},errors:[],suites:[{file:'turma.a11y.spec.mjs',specs:[{file:'turma.a11y.spec.mjs',tests:[{status:'expected',results:[{status,attachments:[{name:'axe-results',contentType:'application/json',body:Buffer.from(JSON.stringify(attachment)).toString('base64')}]}]}]}]}]});
 assert.equal(parseUiReport(make(),'turma.a11y.spec.mjs',true),1);
 assert.equal(parseUiReport(make('skipped'),'turma.a11y.spec.mjs',true),0);
 assert.equal(parseUiReport(make('passed',{...axe,violations:[{id:'color-contrast'}]}),'turma.a11y.spec.mjs',true),0);
 assert.equal(parseUiReport(make('passed',{...axe,passes:[]}),'turma.a11y.spec.mjs',true),0);
 assert.equal(parseUiReport(make('passed',{...axe,url:'https://external.invalid/'}),'turma.a11y.spec.mjs',true),0);
 assert.equal(parseUiReport(make(),'other.a11y.spec.mjs',true),0);
 assert.equal(parseUiReport({...make(),stats:{expected:0,unexpected:0,flaky:0,skipped:0}},'turma.a11y.spec.mjs',true),0);
});

test('diagnostic separates missing axe attachment from Playwright and accessibility failures without approving either',async()=>{
 const {inspectUiReport,parseUiReport}=await import('../scripts/lib/ui-report.mjs');
 const file='turma.a11y.spec.mjs';
 const axe={testEngine:{name:'axe-core',version:'4.14.0'},url:'http://127.0.0.1:1234/',violations:[],passes:[{id:'document-title',nodes:[{}]}]};
 const attach=data=>[{name:'axe-results',contentType:'application/json',body:Buffer.from(JSON.stringify(data)).toString('base64')}];
 const make=(attachments,status='passed')=>({stats:{expected:1,unexpected:0,flaky:0,skipped:0},errors:[],suites:[{file,specs:[{file,tests:[{status:'expected',results:[{status,attachments}]}]}]}]});
 assert.deepEqual(inspectUiReport(make([]),file,true),{count:0,reason_code:'ui_accessibility_evidence_missing'});
 assert.equal(parseUiReport(make([]),file,true),0);
 assert.deepEqual(inspectUiReport(make([],'failed'),file,true),{count:0,reason_code:'ui_accessibility_failed'});
 assert.deepEqual(inspectUiReport(make(attach({...axe,violations:[{id:'color-contrast'}]})),file,true),{count:0,reason_code:'ui_accessibility_failed'});
 assert.deepEqual(inspectUiReport(make(attach(axe)),file,true),{count:1,reason_code:null});
 assert.deepEqual(inspectUiReport(make([]),file,false),{count:1,reason_code:null});
 assert.deepEqual(inspectUiReport(make([]),'other.a11y.spec.mjs',true),{count:0,reason_code:'ui_accessibility_failed'});
});

test('isolated UI package contract pins reviewed public runner packages and rejects foreign sources or script changes', async()=>{
 const {verifyUiPackage}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const pkg=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../fabrica/ui/react-vite/package.json',import.meta.url),'utf8'));
 const lock=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../fabrica/ui/react-vite/package-lock.json',import.meta.url),'utf8'));
 assert.equal(verifyUiPackage(pkg,lock),true);
 const changed=structuredClone(lock);changed.packages['node_modules/@playwright/test'].resolved='https://example.invalid/runner.tgz';assert.equal(verifyUiPackage(pkg,changed),false);
 const privateSource=structuredClone(lock);const fakeUrl=new URL('https://registry.npmjs.org/react/-/react-19.3.1.tgz');fakeUrl.username='fixture';fakeUrl.password='synthetic';privateSource.packages['node_modules/react'].resolved=fakeUrl.href;assert.equal(verifyUiPackage(pkg,privateSource),false);
 assert.equal(verifyUiPackage({...pkg,scripts:{build:'sh custom.sh'}},lock),false);
 const missingIntegrity=structuredClone(lock);delete missingIntegrity.packages['node_modules/react-dom'].integrity;assert.equal(verifyUiPackage(pkg,missingIntegrity),false);
});

test('isolated Node TAP requires real positive leaf counts and rejects skips and empty file fallback',async()=>{
 const {parseUiNodeTap}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const tap='# Subtest: saves draft\nok 1 - saves draft\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 10\n';
 assert.equal(parseUiNodeTap(tap,'tests/a.test.mjs'),1);
 assert.equal(parseUiNodeTap(tap.replace('saves draft','/candidate/tests/a.test.mjs'),'tests/a.test.mjs'),0);
 assert.equal(parseUiNodeTap(tap.replace('# skipped 0','# skipped 1'),'tests/a.test.mjs'),0);
 assert.equal(parseUiNodeTap('# pass 1\n','tests/a.test.mjs'),0);
});

test('prepared Docker runtime rejects arbitrary inherited image environment including unrecognized secret fields',async()=>{
 const {allowedRuntimeEnv}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const env=['PATH=/usr/local/bin:/usr/bin','NODE_VERSION=24.24.0','YARN_VERSION=1.22.22'];
 assert.equal(allowedRuntimeEnv(env),true);
 assert.equal(allowedRuntimeEnv([...env,'PASSWORD=private']),false);
 assert.equal(allowedRuntimeEnv([...env,'AWS_ACCESS_KEY_ID=private']),false);
 assert.equal(allowedRuntimeEnv([...env,'PATH=/override']),false);
 assert.equal(allowedRuntimeEnv(env.map(x=>x.startsWith('NODE_VERSION=')?'NODE_VERSION=22.0.0':x)),false);
});

test('formal UI planning rejects candidate-only Playwright/axe tests without frozen browser and axe oracles',async()=>{
 const {uiPlan}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const buffers=[['tests/unit.test.mjs',Buffer.from("import test from 'node:test'")],['frontend/tests/journey.spec.mjs',Buffer.from("import {test} from '@playwright/test'")],['frontend/tests/journey.a11y.spec.mjs',Buffer.from("import AxeBuilder from '@axe-core/playwright'")]];
 const args={buffers,requestedTests:buffers.map(x=>x[0]),requiredUiChecks:['ui_build','ui_browser','ui_accessibility']};
 assert.equal(uiPlan({...args,frozen:[buffers[0]]}).reason,'ui_frozen_oracles_missing');
 assert.equal(uiPlan({...args,frozen:buffers}).reason,undefined);
});

test('operator UI source approval refuses candidate-only self assertion, altered digest, and synthetic scope in product mode',()=>fixture(async repo=>{
 const {authorizeUiSource}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const {mkdir}=await import('node:fs/promises');
 const root=join(repo,'qa-artifacts/ui-executor');await mkdir(join(root,'evidence'),{recursive:true});
 const manifest=JSON.stringify({fixture:'synthetic manifest'}),hash=digest(manifest);
 await writeFile(join(root,'source-manifest.json'),manifest);
 await assert.rejects(async()=>authorizeUiSource({repo,manifestSha256:hash,sourceReference:'evidence/approval.json',approvedBy:'fixture'}));
 await writeFile(join(root,'evidence/approval.json'),JSON.stringify({manifest_sha256:hash,scope:'synthetic_fixture',source_type:'synthetic_fixture_ci',reference:'fixture only'}));
 assert.throws(()=>authorizeUiSource({repo,manifestSha256:hash,sourceReference:'evidence/approval.json',approvedBy:'fixture'}));
 assert.throws(()=>authorizeUiSource({repo,manifestSha256:'a'.repeat(64),sourceReference:'evidence/approval.json',approvedBy:'fixture',scope:'synthetic_fixture'}),/changed/);
 const approved=authorizeUiSource({repo,manifestSha256:hash,sourceReference:'evidence/approval.json',approvedBy:'fixture',scope:'synthetic_fixture'});
 assert.equal(approved.status,'authorized');
 assert.throws(()=>authorizeUiSource({repo,manifestSha256:hash,sourceReference:'evidence/approval.json',approvedBy:'fixture',scope:'synthetic_fixture'}));
}));

test('UI teardown journal remains pending until every Docker reservation and ID has verified absence',async()=>fixture(async repo=>{
 const {pendingUiDockerJournal}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const dir=join(repo,'ui-docker-journal');await mkdir(dir);
 const id='11111111-2222-4333-8444-555555555555', c='f'.repeat(64);
 const reserve={schema_version:1,run_id:'fixture',candidate_sha256:'a'.repeat(64),name:'planejatech-ui-'+id,label:'org.planejatech.ui-run='+id,image_id:'sha256:'+'b'.repeat(64),staging:join(repo,'stage'),created_at:new Date().toISOString()};
 const bytes=JSON.stringify(reserve,null,2)+'\n', hash=digest(bytes);
 await writeFile(join(dir,id+'.reserved.json'),bytes);
 assert.equal(pendingUiDockerJournal(repo),true);
 await writeFile(join(dir,id+'.created.json'),JSON.stringify({reservation_sha256:hash,container_id:c}));
 await writeFile(join(dir,id+'.closed.json'),JSON.stringify({reservation_sha256:'0'.repeat(64),container_id:c,confirmed_absent:true,closed_at:new Date().toISOString()}));
 assert.equal(pendingUiDockerJournal(repo),true);
 await writeFile(join(dir,id+'.closed.json'),JSON.stringify({reservation_sha256:hash,container_id:c,confirmed_absent:true,closed_at:new Date().toISOString()}));
 assert.equal(pendingUiDockerJournal(repo),false);
 await writeFile(join(dir,'22222222-3333-4444-8555-666666666666.closed.json'),'{}');
 assert.equal(pendingUiDockerJournal(repo),true);
}));

test('trusted UI probe diagnostic reports only recognized fixed stages and bounded exit codes',async()=>{
 const {trustedProbeReason}=await import('../scripts/lib/ui-isolated-linux.mjs');
 const prefix='ui_browser_unavailable';
 assert.equal(trustedProbeReason({status:'failed',stdout:'warning\ntrusted_probe_failed:browser_launch\n'},prefix),prefix+'_browser_launch');
 assert.equal(trustedProbeReason({status:'failed',stderr:'trusted_probe_failed:browser_import\n',exit_code:2},prefix),prefix+'_browser_import');
 assert.equal(trustedProbeReason({status:'failed',stdout:'trusted_probe_failed:browser_server_close\n',exit_code:13},prefix),prefix+'_browser_server_close');
 assert.equal(trustedProbeReason({status:'failed',stdout:'trusted_probe_failed:private_information\n',exit_code:13},prefix),prefix+'_exit_13');
 assert.equal(trustedProbeReason({status:'passed',stdout:'unexpected secret'},prefix),prefix+'_unexpected_output');
});

test('SIMULATED historical bare test.mjs oracle cannot be silently omitted when another test passes',()=>fixture(repo=>withHostControl(async()=>{
 const cp=await import('node:child_process');const {syncBuiltinESMExports}=await import('node:module');const {EventEmitter}=await import('node:events');const {PassThrough}=await import('node:stream');const original=cp.default.spawn;const calls=[];
 cp.default.spawn=(exe,args)=>{calls.push(args);const c=new EventEmitter();c.pid=99999999;c.stdout=new PassThrough();c.stderr=new PassThrough();queueMicrotask(()=>{const fails=args.includes('tests/test.mjs');c.stdout.emit('data',Buffer.from(fails?parentTap.replace('# pass 1','# pass 0').replace('# fail 0','# fail 1'):parentTap));c.emit('close',fails?1:0);});return c;};syncBuiltinESMExports();
 try{
  await mkdir(join(repo,'tests'));const source="import test from 'node:test';test('synthetic',()=>{});";const files={};
  for(const path of ['tests/00.test.mjs','tests/test.mjs']){await writeFile(join(repo,path),source);files[path]=digest(source);}
  const r=await validateIsolated({repo,files,profile:'node-tests-v1'});
  assert.equal(r.status,'failed');assert.ok(calls.some(args=>args.includes('tests/test.mjs')));assert.equal(calls.length,2);
 }finally{cp.default.spawn=original;syncBuiltinESMExports();}
})));

test('CLI accepts the documented manifest-sha256 flag and checks the operator receipt',()=>fixture(async repo=>{
 const {main}=await import('../scripts/toolkit.mjs');
 const root=join(repo,'qa-artifacts/ui-executor');await mkdir(join(root,'evidence'),{recursive:true});
 const manifest=JSON.stringify({fixture:'CLI source authorization'}),hash=digest(manifest);
 await writeFile(join(root,'source-manifest.json'),manifest);
 await writeFile(join(root,'evidence/approval.json'),JSON.stringify({manifest_sha256:hash,scope:'product',source_type:'operator_verified_preparation',reference:'Synthetic CLI regression fixture only',verified_by:'fixture operator',verified_at:'2026-01-01T00:00:00Z'}));
 const args=['ui-source-authorize','--repo',repo,'--manifest-sha256',hash,'--source-reference','evidence/approval.json','--approved-by','fixture operator'];
 await assert.rejects(main(args.map(x=>x===hash?'a'.repeat(64):x)),/ui_dependency_source_changed/);
 const result=await main(args);
 assert.equal(result.status,'authorized');assert.equal(result.manifest_sha256,hash);
 await assert.rejects(main([...args,'--unknown-123','x']),/comando\/opção desconhecido/);
}));
