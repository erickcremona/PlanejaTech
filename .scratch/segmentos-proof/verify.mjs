import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const wrapper=dirname(fileURLToPath(import.meta.url));
const manifest=JSON.parse(readFileSync(join(wrapper,'manifest.json'),'utf8'));
const [action,repo,out]=process.argv.slice(2);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const lib=join(repo,'tools/PlanejaTech.IA.Toolkit/scripts/lib');
const {inventory,fingerprint,owns}=await import(pathToFileURL(join(lib,'candidate.mjs')));
const current=inventory(repo);
assert.equal(fingerprint(current),manifest.candidate_sha256,'candidate inventory differs');
assert.equal(sha(readFileSync(join(repo,'frontend/package.json'))),manifest.package_sha256);
assert.equal(sha(readFileSync(join(repo,'frontend/package-lock.json'))),manifest.lock_sha256);
assert.equal(sha(readFileSync(join(repo,'tools/PlanejaTech.IA.Toolkit/fabrica/validation-profiles.json'))),manifest.profile_sha256);
const frozen=Object.fromEntries(manifest.oracles.map(row=>[row.path,row.sha256]));
for(const [file,digest]of Object.entries(frozen)){assert.equal(sha(readFileSync(join(wrapper,'frozen',file))),digest,'frozen oracle differs');assert(owns(manifest.owned,file));}
const files=Object.fromEntries(current.filter(row=>owns(manifest.owned,row.path)).map(row=>[row.path,row.sha256]));
const {recordUiSources,authorizeUiSource,pendingUiDockerJournal,verifyUiPackage}=await import(pathToFileURL(join(lib,'ui-isolated-linux.mjs')));
assert(verifyUiPackage(JSON.parse(readFileSync(join(repo,'frontend/package.json'))),JSON.parse(readFileSync(join(repo,'frontend/package-lock.json')))));
if(action==='check'){console.log('Exact candidate, profile, owned inputs and frozen oracle identities verified.');process.exit(0);}
const source=join(repo,'qa-artifacts/ui-executor');
if(action==='prepare-source'){
 // The technical operator verified the pinned public lockfile/recipe and
 // explicitly authorized this isolated preparation. No product code ran on host.
 const record=await recordUiSources(repo),evidence=join(source,'evidence');
 mkdirSync(evidence,{recursive:true});
 writeFileSync(join(evidence,'operator-approved-public-preparation.json'),JSON.stringify({
  manifest_sha256:record.sha256,scope:'product',source_type:'operator_verified_preparation',
  reference:'Public lockfile and official browser preparation in reviewed disposable CI controller; exact candidate '+manifest.source_commit,
  verified_by:'Operador técnico Dot / preparação CI autorizada',verified_at:new Date().toISOString()
 },null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(authorizeUiSource({repo,manifestSha256:record.sha256,sourceReference:'evidence/operator-approved-public-preparation.json',approvedBy:'Operador técnico Dot',scope:'product'})));
 process.exit(0);
}
assert.equal(action,'validate');
const {validateIsolated}=await import(pathToFileURL(join(lib,'isolated-validation.mjs')));
const journal=join(repo,'qa-artifacts/ui-proof-journal');
mkdirSync(journal,{recursive:true});
const result=await validateIsolated({repo,files,profile:manifest.profile,timeoutMs:120000,oracles:{root:join(wrapper,'frozen'),files:frozen},requestedTests:manifest.requestedTests,requiredUiChecks:['ui_build','ui_browser','ui_accessibility'],uiFramework:'react-vite',uiJournal:{root:journal,run_id:manifest.run_id,candidate_sha256:manifest.candidate_sha256}});
mkdirSync(out,{recursive:true});
const receipt={schema_version:1,scope:'actual_fictitious_product_validation_not_active_loop_transition',source_commit:manifest.source_commit,candidate_sha256:manifest.candidate_sha256,run_id:manifest.run_id,revision:manifest.revision,profile_sha256:manifest.profile_sha256,oracles_sha256:fingerprint(manifest.oracles),clean_journal:!pendingUiDockerJournal(journal),result};
writeFileSync(join(out,'validation.json'),JSON.stringify(receipt,null,2)+'\n');
for(const name of ['source-manifest.json','source-approval.json','evidence/operator-approved-public-preparation.json'])copyFileSync(join(source,name),join(out,name.split('/').at(-1)));
console.log(JSON.stringify(receipt,null,2));
assert.equal(result.status,'passed',result.reason_code);
assert.equal(result.execution_mode,'isolated');
assert.equal(result.isolation,'verified');
assert.equal(receipt.clean_journal,true);
assert.equal(fingerprint(inventory(repo)),manifest.candidate_sha256);
for(const testPath of manifest.requestedTests){
 const observed=result.test_files?.find(x=>x.path===testPath&&x.sha256===files[testPath]);
 assert(observed&&Number.isSafeInteger(observed.test_count)&&observed.test_count>0,'test evidence missing');
}
