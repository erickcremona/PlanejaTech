import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {main} from '../scripts/toolkit.mjs';
const api=()=>import('../scripts/lib/release-workflow.mjs');
function fixture(t){const repo=mkdtempSync(join(tmpdir(),'release-check-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));mkdirSync(join(repo,'references'));writeFileSync(join(repo,'project.json'),JSON.stringify({name:'Fixture',is_model:false}));writeFileSync(join(repo,'references/business-context.json'),'{}');writeFileSync(join(repo,'app.mjs'),'export const value=1;');return {repo,id:'v1'};}
test('release draft cannot claim readiness from empty or caller-declared checks',async t=>{const f=fixture(t);const {initializeRelease,checkRelease}=await api();const draft=initializeRelease(f);assert.equal(draft.status,'draft');const result=checkRelease(f);assert.equal(result.status,'preparing');assert.ok(result.blockers.includes('delivery'));assert.ok(result.blockers.includes('approved_scope'));assert.ok(result.metric.satisfied<result.metric.required);assert.ok(result.metric.required>=9);});
test('release initialization is idempotent and model repositories stay protected',async t=>{const f=fixture(t);const {initializeRelease}=await api();initializeRelease(f);assert.equal(initializeRelease(f).status,'exists');writeFileSync(join(f.repo,'project.json'),JSON.stringify({name:'Fixture',is_model:true}));assert.throws(()=>initializeRelease({...f,id:'v2'}));});
test('release CLI exposes preparation and assessment without publishing',async t=>{const f=fixture(t);assert.equal((await main(['release-init','--repo',f.repo,'--id',f.id])).status,'draft');const result=await main(['release-check','--repo',f.repo,'--id',f.id,'--stage','production']);assert.equal(result.status,'preparing');assert.ok(result.blockers.includes('staging_validation'));});
test('local distribution refuses missing approval and unready candidates without creating output',async t=>{const f=fixture(t);const {initializeRelease,deployRelease}=await api();const draft=initializeRelease(f);const plan=JSON.parse(readFileSync(join(f.repo,draft.path),'utf8'));plan.target={kind:'local-artifact',environment:'staging',destination:join(tmpdir(),'must-not-be-created-release.zip'),rationale:'Synthetic fixture',research:[]};writeFileSync(join(f.repo,draft.path),JSON.stringify(plan));assert.throws(()=>deployRelease(f));assert.equal(existsSync(plan.target.destination),false);});
test('streaming distributes more than 32 MiB without overwriting, accepts exact hash only, and rejects oversized files and links',async t=>{
 const {releaseArtifact,releaseArtifactLimit}=await import('../scripts/lib/release-artifact.mjs');
 const {truncateSync,symlinkSync,linkSync}=await import('node:fs');
 const {createHash}=await import('node:crypto');
 const {repo}=fixture(t);
 mkdirSync(join(repo,'qa-artifacts'));
 const path='qa-artifacts/large.zip',src=join(repo,path),dst=join(repo,'copy.zip');
 const size=33*1024*1024,digest=createHash('sha256');
 const block=Buffer.alloc(1024*1024);
 for(let n=0;n<33;n++)digest.update(block);
 const artifact={path,sha256:digest.digest('hex')};
 writeFileSync(src,'');truncateSync(src,size);
 releaseArtifact(repo,artifact,dst);
 assert.throws(()=>releaseArtifact(repo,artifact,dst),{code:'EEXIST'});
 assert.equal(readFileSync(dst).length,size);
 assert.throws(()=>releaseArtifact(repo,{...artifact,sha256:'0'.repeat(64)},join(repo,'nonexistent.zip')), /alterado/);
 assert.equal(existsSync(join(repo,'nonexistent.zip')),false);
 const duplicate=join(repo,'hardlink.zip');
 linkSync(src,duplicate);
 assert.throws(()=>releaseArtifact(repo,artifact),/hardlink/);
 rmSync(duplicate);
 truncateSync(src,releaseArtifactLimit+1);
 assert.throws(()=>releaseArtifact(repo,artifact),/256 MiB/);
 if(process.platform!=='win32'){
  symlinkSync(src,join(repo,'qa-artifacts/link.zip'));
  assert.throws(()=>releaseArtifact(repo,{...artifact,path:'qa-artifacts/link.zip'}),/link/);
 }
});
test('Windows release destination syntax rejects ADS, reserved devices and ambiguous path components',async()=>{
 const {assertWindowsDestination}=await import('../scripts/lib/release-artifact.mjs');
 const unsafe=[
  'C:/f/arquivo.zip:ads','C:/f/arquivo.zip.','C:/f/arquivo.zip ',
  'C:/f./arquivo.zip','C:/f /arquivo.zip','C:/f/CON.zip','C:/f/PRN',
  'C:/AUX/arquivo.zip','C:/f/NUL.txt','C:/f/COM1.txt','C:/f/LPT9.txt','C:/f/COM¹.txt',
  '//?/C:/f/arquivo.zip','//./C:/f/arquivo.zip','C:/f/CON .zip',
 ];
 for(const path of unsafe)assert.throws(()=>assertWindowsDestination(path),/destino Windows inválido/,path);
 for(const path of ['C:/f/arquivo.zip','C:/f/./arquivo.zip','C:/f/COM10.zip','//servidor/share/arquivo.zip'])assert.doesNotThrow(()=>assertWindowsDestination(path),path);
});

test('manifesto usa bytes exatos, inclusive BOM UTF-8',async t=>{
 const f=fixture(t),{initializeRelease,checkRelease}=await api(), {createHash}=await import('node:crypto');
 const draft=initializeRelease(f),path=join(f.repo,draft.path);
 const prior=checkRelease(f).manifest_sha256;
 writeFileSync(path,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),readFileSync(path)]));
 const after=checkRelease(f).manifest_sha256;
 assert.notEqual(after,prior);
 assert.equal(after,createHash('sha256').update(readFileSync(path)).digest('hex'));
});

test('reconciliação não aceita recibo incompleto apenas por status distributed',async t=>{
 const f=fixture(t),{initializeRelease,checkRelease}=await api(); initializeRelease(f);
 writeFileSync(join(f.repo,'qa-artifacts/releases/v1/distribution-11111111-1111-1111-1111-111111111111.json'),JSON.stringify({status:'distributed'}));
 assert.ok(checkRelease(f).blockers.includes('distribution_reconciliation'));
});

test('resolução imutável de tentativa interrompida comprova ausência ou hash e recusa conflito',async t=>{
 const f=fixture(t),{initializeRelease,checkRelease,reconcileRelease,releaseCriteria,releaseEvidenceBinding}=await api();
 const {fingerprint}=await import('../scripts/lib/candidate.mjs');
 const {realpathSync}=await import('node:fs');
 const folder=mkdtempSync(join(tmpdir(),'release-resolution-'));t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const dest=join(realpathSync.native(folder),'fixture.zip'),draft=initializeRelease(f);
 const plan=JSON.parse(readFileSync(join(f.repo,draft.path),'utf8'));
 const proofPath='qa-artifacts/proof.md',proofBytes=Buffer.from('\uFEFFSynthetic local observation.');
 writeFileSync(join(f.repo,proofPath),proofBytes);
 const proof={status:'passed',verified_by:'Fixture owner',verified_at:new Date().toISOString(),statement:'Synthetic local observation.',evidence_path:proofPath,evidence_sha256:fingerprint(proofBytes)};
 plan.run_id='fixture-run';plan.artifact={path:'qa-artifacts/fixture.zip',sha256:fingerprint('fixture bytes')};
 plan.target={kind:'local-artifact',environment:'staging',destination:dest,rationale:'Synthetic fixture',research:[]};
 for(const key of releaseCriteria)plan.criteria[key]={...proof,release_binding_sha256:releaseEvidenceBinding(plan)};
 const manifest_text='\uFEFF'+JSON.stringify(plan);writeFileSync(join(f.repo,draft.path),manifest_text);
 const manifest_sha256=fingerprint(manifest_text),approval_text='\uFEFF'+JSON.stringify({kind:'release_deploy',decision:'approved',stage:'staging',manifest_sha256,approved_by:'Fixture owner',approved_at:new Date().toISOString(),source_reference:proofPath,source_reference_sha256:proof.evidence_sha256});
 const createReceipt=(suffix,schema_version=3)=>{
  const receiptFile='qa-artifacts/releases/v1/distribution-'+suffix+'.json';
  const content=JSON.stringify({schema_version,release_id:f.id,stage:'staging',manifest_sha256,artifact_sha256:plan.artifact.sha256,manifest_text,approval_text,approval_sha256:fingerprint(approval_text),destination:dest,destination_identity:'file:'+(process.platform==='win32'?dest.toLowerCase():dest),status:'prepared',scope:'artifact_copy_only',prepared_at:new Date().toISOString()});
  writeFileSync(join(f.repo,receiptFile),content);
  return {receiptFile,content};
 };
 const a=createReceipt('11111111-1111-1111-1111-111111111111');
 assert.ok(checkRelease(f).blockers.includes('distribution_reconciliation'));
 const preview=await main(['release-reconcile','--repo',f.repo,'--id',f.id,'--receipt-file',a.receiptFile,'--dry-run']);
 assert.match(await main(['help']),/release-reconcile/);
 assert.equal(preview.observed_destination,'cancelled');
 const evidenceFile='qa-artifacts/reconcile.json';
 const evidence={...proof,verified_at:new Date().toISOString(),decision:'cancelled',release_id:f.id,receipt_path:a.receiptFile,receipt_sha256:preview.receipt_sha256};
 writeFileSync(join(f.repo,evidenceFile),JSON.stringify(evidence));
 const lock=join(f.repo,'qa-artifacts/releases/v1/deploy.lock');
 writeFileSync(lock,'{}');
 assert.throws(()=>reconcileRelease({...f,receiptFile:a.receiptFile,evidenceFile}),/lock/);rmSync(lock);
 writeFileSync(dest,'unexpected bytes');
 assert.throws(()=>reconcileRelease({...f,receiptFile:a.receiptFile,evidenceFile}),/alterado/);rmSync(dest);
 const cancelled=await main(['release-reconcile','--repo',f.repo,'--id',f.id,'--receipt-file',a.receiptFile,'--evidence-file',evidenceFile]);
 assert.equal(cancelled.decision,'cancelled');
 assert.equal(readFileSync(join(f.repo,a.receiptFile),'utf8'),a.content);
 assert.equal(existsSync(dest),false);
 assert.throws(()=>reconcileRelease({...f,receiptFile:a.receiptFile,evidenceFile}),/encerrado/);
 assert.ok(!checkRelease(f).blockers.includes('distribution_reconciliation'));
 const b=createReceipt('22222222-2222-2222-2222-222222222222',2);
 writeFileSync(dest,'fixture bytes');
 const observed=reconcileRelease({...f,receiptFile:b.receiptFile,dryRun:true});
 assert.equal(observed.observed_destination,'distributed');
 writeFileSync(join(f.repo,evidenceFile),JSON.stringify({...evidence,verified_at:new Date().toISOString(),decision:'distributed',receipt_path:b.receiptFile,receipt_sha256:observed.receipt_sha256}));
 const distributed=reconcileRelease({...f,receiptFile:b.receiptFile,evidenceFile});
 assert.equal(distributed.decision,'distributed');assert.equal(readFileSync(join(f.repo,b.receiptFile),'utf8'),b.content);
 assert.equal(readFileSync(dest,'utf8'),'fixture bytes');
 assert.ok(!checkRelease(f).blockers.includes('distribution_reconciliation'));
 // A resolution cannot be reused against changed receipt bytes.
 writeFileSync(join(f.repo,b.receiptFile),b.content+'\n');
 assert.ok(checkRelease(f).blockers.includes('distribution_reconciliation'));
});
