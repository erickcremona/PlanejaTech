import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const cli=fileURLToPath(new URL('../scripts/toolkit.mjs',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const hashes={context_sha256:'a'.repeat(64),decision_sha256:'b'.repeat(64),requirements_sha256:'c'.repeat(64)};
function run(args,input){return spawnSync(process.execPath,[cli,...args],{input,encoding:'utf8',timeout:12000,maxBuffer:256*1024});}
function pe(machine=0x8664){
 // Synthetic metadata-only fixture: no code section, entry point or executable instructions.
 const b=Buffer.alloc(0x400),w=(o,v)=>b.writeUInt16LE(v,o),d=(o,v)=>b.writeUInt32LE(v,o);
 w(0,0x5a4d);d(0x3c,0x80);d(0x80,0x4550);w(0x84,machine);w(0x86,1);w(0x94,240);
 const opt=0x98;w(opt,0x20b);d(opt+60,0x200);d(opt+108,16);d(opt+112+16,0x1000);d(opt+112+20,0x100);
 const s=opt+240;b.write('.rsrc',s);d(s+8,0x200);d(s+12,0x1000);d(s+16,0x200);d(s+20,0x200);
 // Resource directory type 16/name 1/lang 1033 with exact single version record.
 d(0x20c,0x10000);d(0x210,16);d(0x214,0x80000018);
 d(0x224,0x10000);d(0x228,1);d(0x22c,0x80000030);
 d(0x23c,0x10000);d(0x240,1033);d(0x244,0x48);
 d(0x248,0x1060);d(0x24c,92);
 const v=0x260;w(v,92);w(v+2,52);w(v+4,0);b.write('VS_VERSION_INFO\0',v+6,'utf16le');
 const f=v+40;d(f,0xfeef04bd);d(f+4,0x10000);d(f+8,(19<<16)|52);d(f+12,37032*65536);d(f+16,(1<<16)|2);d(f+20,(3<<16)|4);
 return b;
}
function manifest(){
 const observed=pe();
 return {schema_version:1,profile_id:'native-tool-inventory-pe-v1',...hashes,host:{os:'windows',arch:'x64'},target:{os:'windows',arch:'arm64'},entries:[
  {tool_id:'msvc-cl',root_id:'visual-studio-tools',candidate_logical_id:'msvc-cl/x64/arm64/14.52.37025',toolset_version:'14.52.37025',status:'metadata_observed',file_sha256:sha(observed),size_bytes:observed.length,machine:'x64',file_version:'19.52.37032.0'},
  {tool_id:'windows-sdk',root_id:'windows-kits',candidate_logical_id:'windows-sdk/arm64/10.0.26100.0',sdk_version:'10.0.26100.0',status:'not_inspected'}
 ]};
}
function check(m,bytes=Buffer.from(JSON.stringify(m)),bind=hashes,extra=[]){return run(['native-inventory-check','--manifest-sha256',sha(bytes),'--context-sha256',bind.context_sha256,'--decision-sha256',bind.decision_sha256,'--requirements-sha256',bind.requirements_sha256,...extra],bytes);}
function pass(r){assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
function reject(r,reason){assert.equal(r.status,2);assert.ok(!r.stdout.includes('ready'));assert.ok(!r.stderr.includes('private-secret'));const x=JSON.parse(r.stdout);assert.equal(x.status,'blocked');assert.equal(x.qualification,'not_established');assert.equal(x.physical_host_adapter,'not_verified');assert.equal(x.journal.at(-1).stage,'validation_rejected');if(reason)assert.equal(x.reason_code,reason);}
test('fixed PE resource reports only exact metadata, not readiness',()=>{
 const b=pe();const r=pass(run(['native-inventory-pe','--sha256',sha(b)],b));
 assert.equal(r.file_sha256,sha(b));assert.equal(r.file_version,'19.52.37032.0');assert.equal(r.product_version,'1.2.3.4');assert.equal(r.machine,'x64');assert.equal(r.execution,'not_performed');assert.equal(r.qualification,'not_established');
});
test('PE ARM64 and absent version are distinguished',()=>{
 const b=pe(0xaa64);assert.equal(pass(run(['native-inventory-pe','--sha256',sha(b)],b)).machine,'arm64');
 b.writeUInt32LE(0,0x98+128);b.writeUInt32LE(0,0x98+132);
 let r=pass(run(['native-inventory-pe','--sha256',sha(b)],b));assert.equal(r.status,'version_unverified');assert.equal(r.file_version,null);
});
test('PE rejects digest discrepancy, truncated resources, wrong architecture and overflowing RVA',()=>{
 const b=pe();reject(run(['native-inventory-pe','--sha256','0'.repeat(64)],b),'hash_mismatch');
 const bads=[b.subarray(0,0x26f),Buffer.from(b),Buffer.from(b),Buffer.from(b),Buffer.from(b)];
 bads[1].writeUInt16LE(0,0x84);bads[2].writeUInt32LE(0xffffffff,0x248);bads[3].writeUInt16LE(2,0x20e);bads[4].writeUInt32LE(0,0x288);
 for(const [i,v] of bads.entries())reject(run(['native-inventory-pe','--sha256',sha(v)],v),i===1?'unsupported_machine':'invalid_metadata');
});
test('sealed input binds independent digests and preserves host/target and asserted-only status',()=>{
 let m=manifest();const bytes=Buffer.from(JSON.stringify(m));const r=pass(check(m,bytes));
 assert.equal(r.manifest_sha256,sha(bytes));assert.equal(r.host.arch,'x64');assert.equal(r.target.arch,'arm64');
 assert.equal(r.status,'manifest_validated');assert.equal(r.physical_host_adapter,'not_verified');assert.equal(r.qualification,'not_established');assert.equal(r.replay_protection,'binding_only_no_state');
 assert.equal(r.entries[0].evidence_class,'assertion_only');assert.equal(r.entries[1].status,'not_inspected');
 assert.equal(r.journal.at(-1).stage,'validation_complete');
 const different={...hashes,context_sha256:'d'.repeat(64)};reject(check(m,bytes,different),'binding_mismatch');
});
test('manifest rejects unknown fields, paths, roots, targets, duplicate logical identities and false readiness',()=>{
 const changes=[m=>m.path='private-secret',m=>m.entries[0].path='C:\\private-secret',m=>m.entries[0].root_id='arbitrary',m=>m.target.arch='mips',m=>m.entries[0].candidate_logical_id='../x',m=>m.entries.push({...m.entries[0]}),m=>m.entries[0].status='available',m=>m.entries[0].machine='arm64',m=>m.entries[0].file_version='19.52.37032.0\n',m=>delete m.entries[0].file_sha256];
 for(const [i,change] of changes.entries()){const m=manifest();change(m);reject(check(m),i===3?'unsupported_platform':'invalid_manifest');}
});
test('noncanonical, duplicate JSON and unbound or extra CLI flags are rejected',()=>{
 let m=manifest();const s=JSON.stringify(m);
 for(const b of [Buffer.from(' '+s),Buffer.from(s.replace('"schema_version":1','"schema_version":1,"schema_version":1')),Buffer.from(s+'\n\n'),Buffer.from([0xff])])reject(check(m,b),'noncanonical_manifest');
 reject(check(m,Buffer.from(s),hashes,['--file','private-secret']),'invalid_arguments');
 reject(run(['native-inventory-pe','--sha256',sha(pe()),'--repo','private-secret'],pe()));
 reject(run(['native-inventory-pe'],pe()));
 reject(run(['native-inventory-check','--manifest-sha256','a'.repeat(64)],Buffer.from(s)));
});
test('manifest bounds and unresolved SDK claims cannot promote the gate',()=>{
 const m=manifest();m.entries[1].status='metadata_observed';m.entries[1].set_sha256='d'.repeat(64);
 let r=pass(check(m));assert.equal(r.entries[1].evidence_class,'assertion_only');assert.equal(r.physical_host_adapter,'not_verified');
 assert.match(r.catalog_sha256,/^[a-f0-9]{64}$/);
 reject(check(manifest(),Buffer.alloc(256*1024+1,0x20)),'resource_limit');
 const bytes=Buffer.from(JSON.stringify(manifest())+'\n');r=pass(check(manifest(),bytes));assert.equal(r.manifest_sha256,sha(bytes));
 const bad=run(['native-inventory-check','--manifest-sha256','f'.repeat(64),'--context-sha256',hashes.context_sha256,'--decision-sha256',hashes.decision_sha256,'--requirements-sha256',hashes.requirements_sha256],bytes);reject(bad,'hash_mismatch');
});
test('both explicit commands succeed under Node permission model without write/child-process grants',()=>{
 const root=fileURLToPath(new URL('../../../',import.meta.url));
 const b=pe(),m=manifest(),bytes=Buffer.from(JSON.stringify(m));
 const permitted=(args,input)=>spawnSync(process.execPath,['--permission','--allow-fs-read='+root,cli,...args],{input,encoding:'utf8',timeout:12000,maxBuffer:256*1024});
 assert.equal(pass(permitted(['native-inventory-pe','--sha256',sha(b)],b)).file_version,'19.52.37032.0');
 assert.equal(pass(permitted(['native-inventory-check','--manifest-sha256',sha(bytes),'--context-sha256',hashes.context_sha256,'--decision-sha256',hashes.decision_sha256,'--requirements-sha256',hashes.requirements_sha256],bytes)).status,'manifest_validated');
});
function aliased(named){
  const b=pe();b.fill(0,0x200,0x260);b.writeUInt32LE(0x200,0x98+132);
  const d=(o,v)=>b.writeUInt32LE(v,o),w=(o,v)=>b.writeUInt16LE(v,o);
  w(0x20c,named?1:0);w(0x20e,named?1:2);
  d(0x210,named?0x80000060:10);d(0x214,0x80000020);
  d(0x218,16);d(0x21c,0x80000020);
  w(0x22e,1);d(0x230,1);d(0x234,0x80000038);
  w(0x246,1);d(0x248,1033);d(0x24c,0x50);
  d(0x250,0x1060);d(0x254,92);
  return b;
 }
test('rejects named root resource overlapping version payload',()=>{
 const b=aliased(true);reject(run(['native-inventory-pe','--sha256',sha(b)],b),'unsupported_resource_layout');
});
test('rejects numeric sibling child offset aliases',()=>{
 const b=aliased(false);reject(run(['native-inventory-pe','--sha256',sha(b)],b),'invalid_metadata');
});
test('rejects misaligned version data RVA even with otherwise valid fixed record',()=>{
 const b=pe();b.copy(b,0x261,0x260,0x260+92);b.writeUInt32LE(0x1061,0x248);
 reject(run(['native-inventory-pe','--sha256',sha(b)],b),'invalid_metadata');
});
test('rejects unvisited numeric root child overlapping the later selected version payload',()=>{
 const b=aliased(false);b.writeUInt32LE(0x80000060,0x214);
 reject(run(['native-inventory-pe','--sha256',sha(b)],b),'invalid_metadata');
});
test('rejects unvisited numeric root child overlapping a later selected version directory',()=>{
 const b=aliased(false);b.writeUInt32LE(0x80000038,0x214);
 reject(run(['native-inventory-pe','--sha256',sha(b)],b),'invalid_metadata');
});
test('rejects distinct child pointers with overlapping minimum directory regions',()=>{
 const b=aliased(false);b.writeUInt32LE(0x80000024,0x214);
 reject(run(['native-inventory-pe','--sha256',sha(b)],b),'invalid_metadata');
});
test('accepts scoped fixed version with a distinct non-version root child region',()=>{
 const b=aliased(false);b.writeUInt32LE(0x800000c0,0x214);
 b.writeUInt16LE(1,0x2ce);b.writeUInt32LE(1,0x2d0);b.writeUInt32LE(0x800000d8,0x2d4);
 const r=pass(run(['native-inventory-pe','--sha256',sha(b)],b));
 assert.equal(r.file_version,'19.52.37032.0');assert.equal(r.qualification,'not_established');
});
