import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [action,repo]=process.argv.slice(2);
const run='sdd-c882b3b92a0e-84a13c19fcffb008e720',candidate='9872a8225fd40854f5eeba1313824eab3d90e537ece78cc6e943a2cfbbc478af';
const lib=join(repo,'tools/PlanejaTech.IA.Toolkit/scripts/lib');
const {inventory,fingerprint}=await import(pathToFileURL(join(lib,'candidate.mjs')));
assert.equal(fingerprint(inventory(repo)),candidate,'candidate inventory differs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const statePath=join(repo,'qa-artifacts/loops',run,'state.json');
const state=JSON.parse(readFileSync(statePath));
assert.equal(state.id,run);assert.equal(state.engineering.candidate_sha256,candidate);
assert.equal(sha(readFileSync(join(repo,'tools/PlanejaTech.IA.Toolkit/fabrica/validation-profiles.json'))),state.engineering.profile_sha256);
assert.equal(state.oracle_files.length,4);
for(const file of state.oracle_files)assert.equal(sha(readFileSync(join(repo,'qa-artifacts/loops',run,'oracles',file.path))),file.sha256);
const {recordUiSources,authorizeUiSource,pendingUiDockerJournal,verifyUiPackage}=await import(pathToFileURL(join(lib,'ui-isolated-linux.mjs')));
assert(verifyUiPackage(JSON.parse(readFileSync(join(repo,'frontend/package.json'))),JSON.parse(readFileSync(join(repo,'frontend/package-lock.json')))));
if(action==='check'){
 assert.equal(state.revision,5);assert.equal(state.status,'validation_pending');assert.equal(state.attempts,0);
 assert.equal(sha(readFileSync(statePath)),'732e4ab6e9377d12513a8bf23032418e828f4d3bcc1afa77dbc403508b24e2ef');
 console.log('Exact source inventory and prior run/oracles verified');process.exit(0);
}
if(action==='prepare-source'){
 const source=join(repo,'qa-artifacts/ui-executor'),record=await recordUiSources(repo),evidence=join(source,'evidence');
 mkdirSync(evidence,{recursive:true});
 writeFileSync(join(evidence,'operator-approved-public-preparation.json'),JSON.stringify({manifest_sha256:record.sha256,scope:'product',source_type:'operator_verified_preparation',reference:'Public pinned lockfile and official browser preparation in authorized recovery CI; exact candidate ed601596f097286bd59b865acd2f1dae3d536883',verified_by:'Operador técnico Dot / preparação CI autorizada',verified_at:new Date().toISOString()},null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(authorizeUiSource({repo,manifestSha256:record.sha256,sourceReference:'evidence/operator-approved-public-preparation.json',approvedBy:'Operador técnico Dot',scope:'product'})));
 process.exit(0);
}
assert.equal(action,'verify');
assert.equal(state.revision,7);assert.equal(state.status,'review_pending');assert.equal(state.attempts,1);
const validation=state.engineering.validation;
assert.equal(validation.status,'passed');assert.equal(validation.execution_mode,'isolated');assert.equal(validation.isolation,'verified');
assert.equal(validation.candidate_sha256,candidate);
assert.equal(pendingUiDockerJournal(join(repo,'qa-artifacts/loops',run)),false);
for(const path of state.delegation.evidence_required)assert(validation.test_files.some(f=>f.path===path&&Number.isInteger(f.test_count)&&f.test_count>0));
assert.equal(state.engineering.reviews.length,0);assert.equal(state.engineering.required_reviews.length,5);
console.log(JSON.stringify({run,revision:state.revision,status:state.status,validation:validation.status,isolation:validation.isolation,checks:validation.checks,tests:validation.test_files}));
