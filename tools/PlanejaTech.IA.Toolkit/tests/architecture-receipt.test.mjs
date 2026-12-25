import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fingerprint} from '../scripts/lib/candidate.mjs';
import {architectureReceiptEvidence} from '../scripts/lib/architecture-inspection.mjs';
import {architectureDigest} from '../scripts/lib/architecture-decision.mjs';

function fixture(t,profile){
 const repo=mkdtempSync(join(tmpdir(),'architecture-receipt-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
 const runId='run-candidate',testPath=profile==='node-tests-v1'?'tests/architecture.test.mjs':'tests/Product.Arquitetura.Tests/Product.Arquitetura.Tests.csproj';
 const source='frozen test bytes';const fileHash=fingerprint(source);const files=[{path:testPath,sha256:fileHash}];const candidateHash=fingerprint(files);
 const oracleFiles=[{path:testPath,sha256:fileHash}];const reviewFiles=[];
 for(const type of ['code','security']){const path=`qa-artifacts/reviews/${type}.json`,text=`${type} review`;mkdirSync(dirname(join(repo,path)),{recursive:true});writeFileSync(join(repo,path),text);reviewFiles.push({type,verdict:'approved',candidate_sha256:candidateHash,path,sha256:fingerprint(text)});}
 const oraclePath=join(repo,'qa-artifacts/loops',runId,'oracles',testPath);mkdirSync(dirname(oraclePath),{recursive:true});writeFileSync(oraclePath,source);
 const planHash='a'.repeat(64);const run={id:runId,phase:'business',status:'ready_for_delivery',delegation:{sdd:{plan_sha256:planHash}},oracle_files:oracleFiles,engineering:{profile,candidate_sha256:candidateHash,files,required_reviews:['code','security'],reviews:reviewFiles,validation:{status:'passed',execution_mode:'host_controlled',isolation:'unverified',candidate_sha256:candidateHash,oracle_sha256:fingerprint(oracleFiles),test_files:[{path:testPath,sha256:fileHash}],checks:['inventory','frozen_oracles','host_controls',profile].map(id=>({id,code:0}))}}};
 const runText=JSON.stringify(run);const runPath=join(repo,'qa-artifacts/loops',runId,'state.json');writeFileSync(runPath,runText);
 const decision={layout:{name:'Product'},migration:{validation_profile:profile}};
 const receipt={schema_version:1,decision_sha256:architectureDigest(decision),plan_sha256:planHash,run_id:runId,run_sha256:fingerprint(runText)};
 return {repo,run,decision,receipt,oraclePath,testPath,source};
}

for(const profile of ['node-tests-v1','dotnet-offline-v1'])test(`architecture receipt binds ${profile} tests and frozen oracles to the candidate`,t=>{
 const f=fixture(t,profile);assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),true);
 f.run.oracle_files=[];const text=JSON.stringify(f.run);writeFileSync(join(f.repo,'qa-artifacts/loops',f.receipt.run_id,'state.json'),text);f.receipt.run_sha256=fingerprint(text);
 assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),false);
});

test('architecture receipt rejects altered frozen-oracle bytes and hashes',t=>{
 const f=fixture(t,'node-tests-v1');writeFileSync(f.oraclePath,'altered');
 assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),false);
});

test('architecture receipt rejects frozen-oracle entries without valid SHA-256 values',t=>{
 const f=fixture(t,'node-tests-v1');f.run.oracle_files[0].sha256='invalid';
 const runText=JSON.stringify(f.run);writeFileSync(join(f.repo,'qa-artifacts/loops',f.receipt.run_id,'state.json'),runText);f.receipt.run_sha256=fingerprint(runText);
 assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),false);
});

test('generic MSTest profile cannot substitute for architecture migration evidence',t=>{
 const f=fixture(t,'dotnet-mstest-offline-v1');
 // Even if an ordinary test project wears an architecture name, the new
 // profile records generic tests rather than the dedicated architectural proof.
 f.run.engineering.validation.test_files[0].test_count=1;
 const bytes=JSON.stringify(f.run);writeFileSync(join(f.repo,'qa-artifacts/loops',f.receipt.run_id,'state.json'),bytes);f.receipt.run_sha256=fingerprint(bytes);
 assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),false);
});

// Synthetic local receipt contract fixture; does not run a browser, Docker,
// product tests, or external reviewers, and is never a product attestation.
function uiFixture(t){
 const f=fixture(t,'node-tests-v1'),{repo,run,receipt}=f,e=run.engineering,v=e.validation;
 const loop=join(repo,'qa-artifacts/loops',run.id),write=(path,value)=>{const full=join(loop,path);mkdirSync(dirname(full),{recursive:true});writeFileSync(full,value);};
 for(const [path,kind] of [['frontend/tests/journey.spec.mjs','browser'],['frontend/tests/journey.a11y.spec.mjs','accessibility']]){
  const bytes='synthetic '+kind+' test';const row={path,sha256:fingerprint(bytes)};e.files.push(row);run.oracle_files.push(row);write('oracles/'+path,bytes);
 }
 e.files.sort((a,b)=>a.path.localeCompare(b.path,'en'));run.oracle_files.sort((a,b)=>a.path.localeCompare(b.path,'en'));e.candidate_sha256=fingerprint(e.files);v.candidate_sha256=e.candidate_sha256;v.oracle_sha256=fingerprint(run.oracle_files);
 run.ownership={read:['frontend','tests'],write:[]};run.delegation.experience_impact={classification:'direct',rationale:'synthetic fixture only'};run.delegation.evidence_required=e.files.map(x=>x.path);
 v.test_files=e.files.map(x=>({...x,test_count:1}));e.profile_sha256=v.profile_sha256='f'.repeat(64);
 v.execution_mode='isolated';v.isolation='verified';v.checks.push(...['ui_build','ui_browser','ui_accessibility'].map(id=>({id,code:0})));
 const sourceManifest=JSON.stringify({schema_version:1,backend:'linux-docker-network-none-v1',source_preparation:'synthetic contract fixture',image_id:'sha256:'+'1'.repeat(64),cache_sha256:'2'.repeat(64),browser_sha256:'3'.repeat(64)}),manifestHash=fingerprint(sourceManifest);
 const sourceEvidence=JSON.stringify({manifest_sha256:manifestHash,scope:'synthetic_fixture',source_type:'synthetic_fixture_ci',reference:'Fixture only'}),sourceHash=fingerprint(sourceEvidence);
 const sourceApproval=JSON.stringify({schema_version:1,decision:'approved',manifest_sha256:manifestHash,evidence_sha256:sourceHash,scope:'synthetic_fixture',source_reference:'evidence/fixture.json',approved_by:'fixture'}),approvalHash=fingerprint(sourceApproval);
 for(const [sha,bytes] of [[manifestHash,sourceManifest],[sourceHash,sourceEvidence],[approvalHash,sourceApproval]])write('ui-source/'+sha+'.json',bytes);
 const pair=rows=>fingerprint(rows.map(x=>[x.path,x.sha256]).sort(([a],[b])=>a.localeCompare(b,'en')));
 const browserRows=e.files.filter(x=>x.path.startsWith('frontend/')).map(x=>({...x,kind:x.path.endsWith('.a11y.spec.mjs')?'accessibility':'browser',test_count:1}));
 v.ui_execution={backend:'linux-docker-network-none-v1',isolation:'verified',image_id:'sha256:'+'1'.repeat(64),cache_sha256:'2'.repeat(64),browser_sha256:'3'.repeat(64),source_manifest_sha256:manifestHash,source_approval_sha256:approvalHash,source_evidence_sha256:sourceHash,inputs_sha256:pair(e.files),oracles_sha256:pair(run.oracle_files),frozen_dependencies_sha256:'4'.repeat(64),candidate_dependencies_sha256:'5'.repeat(64),frozen_dist_sha256:'6'.repeat(64),candidate_dist_sha256:'7'.repeat(64),frozen_test_files:browserRows,candidate_test_files:browserRows};
 for(const type of ['architecture','ux_accessibility']){const path=`qa-artifacts/reviews/${type}.json`,bytes=`${type} synthetic fixture`;writeFileSync(join(repo,path),bytes);e.required_reviews.push(type);e.reviews.push({type,verdict:'approved',path,sha256:fingerprint(bytes)});}
 for(const r of e.reviews)r.candidate_sha256=e.candidate_sha256;
 receipt.source_sha256=fingerprint(e.files);const persist=()=>{const bytes=JSON.stringify(run);write('state.json',bytes);receipt.run_sha256=fingerprint(bytes);};persist();
 return {...f,loop,persist,approvalHash};
}

test('architecture receipt accepts the formally isolated UI evidence contract (synthetic fixture only)',t=>{
 const f=uiFixture(t);assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),true);
});

for(const [name,mutate] of [
 ['host-controlled proof substituted for UI',f=>{f.run.engineering.validation.execution_mode='host_controlled';f.run.engineering.validation.isolation='unverified';f.persist()}],
 ['missing UI evidence',f=>{delete f.run.engineering.validation.ui_execution;f.persist()}],
 ['unverified isolation',f=>{f.run.engineering.validation.isolation='unverified';f.persist()}],
 ['missing UI check',f=>{f.run.engineering.validation.checks.pop();f.persist()}],
 ['failed observed check',f=>{f.run.engineering.validation.checks.push({id:'failed-fixture',code:1});f.persist()}],
 ['wrong source inventory',f=>{f.receipt.source_sha256='a'.repeat(64)}],
 ['wrong inputs digest',f=>{f.run.engineering.validation.ui_execution.inputs_sha256='a'.repeat(64);f.persist()}],
 ['missing requested test',f=>{f.run.engineering.validation.test_files.pop();f.persist()}],
 ['zero observed tests',f=>{f.run.engineering.validation.test_files[0].test_count=0;f.persist()}],
 ['changed test profile',f=>{f.run.engineering.validation.profile_sha256='a'.repeat(64);f.persist()}],
 ['tampered frozen bytes',f=>{writeFileSync(f.oraclePath,'changed')}],
 ['tampered authorization archive',f=>{writeFileSync(join(f.loop,'ui-source',f.approvalHash+'.json'),'{}')}],
 ['missing authorization archive',f=>{rmSync(join(f.loop,'ui-source',f.approvalHash+'.json'))}],
 ['changed source image identity',f=>{f.run.engineering.validation.ui_execution.image_id='sha256:'+'8'.repeat(64);f.persist()}],
 ['UI count disagrees with observed browser evidence',f=>{f.run.engineering.validation.test_files.find(row=>row.path.startsWith('frontend/')).test_count=2;f.persist()}],
 ['UI declaration hidden behind host result',f=>{f.run.engineering.required_reviews=f.run.engineering.required_reviews.filter(x=>x!=='ux_accessibility');delete f.run.engineering.validation.ui_execution;f.run.engineering.validation.execution_mode='host_controlled';f.run.engineering.validation.isolation='unverified';f.persist()}],
 ['missing required UX reviewer',f=>{f.run.engineering.required_reviews=f.run.engineering.required_reviews.filter(x=>x!=='ux_accessibility');f.persist()}],
 ['altered review bytes',f=>{writeFileSync(join(f.repo,f.run.engineering.reviews[0].path),'changed')}],
 ['unverified native review receipt',f=>{f.run.engineering.native_review={manifest_sha256:'a'.repeat(64)};f.persist()}]
])test(`architecture UI receipt refuses ${name}`,t=>{
 const f=uiFixture(t);mutate(f);assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),false);
});

test('architecture UI receipt reads a populated SDD state above the architectural document cap',t=>{
 const f=uiFixture(t);f.run.baseline_files=Array.from({length:1400},(_,i)=>({path:'src/'+('a'.repeat(115))+i+'.mjs',sha256:'1'.repeat(64)}));f.persist();
 assert.ok(Buffer.byteLength(JSON.stringify(f.run))>256*1024);
 assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),true);
});
test('architecture UI receipt refuses a state beyond the existing SDD state limit',t=>{
 const f=uiFixture(t);f.run.baseline_files=Array.from({length:2048},(_,i)=>({path:'src/'+('a'.repeat(500))+i+'.mjs',sha256:'1'.repeat(64)}));f.persist();
 assert.ok(Buffer.byteLength(JSON.stringify(f.run))>1024*1024);
 assert.equal(architectureReceiptEvidence(f.repo,f.decision,f.receipt),false);
});
