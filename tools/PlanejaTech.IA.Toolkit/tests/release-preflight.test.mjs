import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync,rmSync,symlinkSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {releasePreflight} from '../scripts/lib/release-preflight.mjs';
import {inventory} from '../scripts/lib/candidate.mjs';

function fixture(t) {
 const repo=mkdtempSync(join(tmpdir(),'release-preflight-'));
 t.after(()=>rmSync(repo,{recursive:true,force:true}));
 const plan={schema_version:1,product_type:'desktop',distribution:'local-file',network_required:false,persistent_data:false,external_credentials:false,public_domain:false,checks:{}};
 const save=(path,value)=>{const p=join(repo,path);mkdirSync(dirname(p),{recursive:true});const bytes=JSON.stringify(value);writeFileSync(p,bytes);return createHash('sha256').update(bytes).digest('hex');};
 const strategy=()=>save('references/release-strategy.json',plan);
 const result=()=>releasePreflight({repo});
 const check=id=>result().checks.find(c=>c.id===id);
 return {repo,plan,save,strategy,result,check};
}
test('does not require a release, credentials or plan and does not write anything', t=>{
 const f=fixture(t);
 const r=f.result();
 assert.equal(r.status,'not_started');
 assert.equal(r.scope,'planning_only');
 assert.equal(r.blocking_stage,'delivery_only');
 assert.deepEqual(readdirSync(f.repo),[]);
 assert.ok(r.next_step);
});
test('offline local app does not need store, domain or server but retains essential checks',t=>{
 const f=fixture(t);f.strategy();
 for(const id of ['store_account','public_domain','hosting','secrets','backup_migration'])assert.equal(f.check(id).status,'not_applicable');
 for(const id of ['artifact_build','distribution','costs','operations','staging','smoke_tests','rollback','data_privacy'])assert.equal(f.check(id).status,'pending');
 assert.equal(f.result().status,'planning');
});
test('mobile store requires account and permissions, not a server by default',t=>{
 const f=fixture(t);f.plan.product_type='mobile';f.plan.distribution='app-store';f.plan.network_required=null;f.plan.public_domain=null;f.strategy();
 assert.equal(f.check('store_account').status,'pending');
 assert.equal(f.check('hosting').status,'pending');
 assert.equal(f.check('permissions').status,'pending');
 assert.equal(f.check('public_domain').status,'pending');
});
test('web and API hosted or self-hosted do not need a store account',t=>{
 const f=fixture(t);
 for(const product of ['web','api'])for(const distribution of ['hosted','self-hosted']){
  Object.assign(f.plan,{product_type:product,distribution,network_required:true,public_domain:false});
  f.strategy();
  assert.equal(f.check('store_account').status,'not_applicable');
  for(const id of ['hosting','public_domain','security','staging'])assert.equal(f.check(id).status,'pending');
 }
});
test('mobile online without public domain keeps store and hosting checks but no domain purchase requirement',t=>{
 const f=fixture(t);
 Object.assign(f.plan,{product_type:'mobile',distribution:'app-store',network_required:true,public_domain:false});
 f.strategy();
 assert.equal(f.check('public_domain').status,'not_applicable');
 for(const id of ['store_account','hosting','permissions','security'])assert.equal(f.check(id).status,'pending');
 f.plan.public_domain=null;f.strategy();assert.equal(f.check('public_domain').status,'pending');
 f.plan.public_domain=true;f.strategy();assert.equal(f.check('public_domain').status,'pending');
});
test('explicit blocked store item is not erased by contextual applicability',t=>{
 const f=fixture(t);Object.assign(f.plan,{product_type:'web',distribution:'hosted',network_required:true});
 f.plan.checks.store_account={status:'blocked',action:'Confirmar requisito de distribuição adicional',responsible:'Operador'};
 f.strategy();assert.equal(f.check('store_account').status,'blocked');
});
test('declared plan and blocked steps are distinguished from inspected evidence',t=>{
 const f=fixture(t);f.plan.checks.artifact_build={status:'planned',action:'Preparar arquivo instalável',responsible:'Desenvolvedor'};
 f.plan.checks.rollback={status:'blocked',action:'Obter cópia anterior',responsible:'Operador'};
 f.strategy();assert.equal(f.check('artifact_build').status,'planned');assert.equal(f.check('rollback').status,'blocked');
 assert.equal(f.result().status,'blocked');assert.equal(f.result().blocking_stage,'delivery_only');
});
test('observed evidence needs bounded local file, matching check and binding; stale context is refused',t=>{
 const f=fixture(t);f.save('references/business-context.json',{scope:'local'});
 f.strategy();const digest=f.result().strategy_binding_sha256;
 const path='qa-artifacts/release-preflight/build.json';
 const evidence={schema_version:1,check_id:'artifact_build',strategy_binding_sha256:digest,observed_by:'Operador fictício',observed_at:'2024-01-01T00:00:00Z',statement:'Build verificado em ensaio local.'};
 const sha=f.save(path,evidence);
 f.plan.checks.artifact_build={status:'observed',evidence_path:path,evidence_sha256:sha};f.strategy();
 assert.equal(f.check('artifact_build').status,'observed');
 assert.equal(f.check('artifact_build').assurance,'local_record_not_authenticated');
 f.save('references/business-context.json',{scope:'changed'});assert.equal(f.check('artifact_build').status,'blocked');
});
test('caller cannot manufacture applicability or use sensitive path as evidence',t=>{
 const f=fixture(t);f.plan.checks.rollback={status:'not_applicable',action:'ignorar'};
 f.plan.checks.artifact_build={status:'observed',evidence_path:'secrets/private.json',evidence_sha256:'a'.repeat(64)};
 f.strategy();assert.equal(f.check('rollback').status,'blocked');assert.equal(f.check('artifact_build').status,'blocked');
});
test('unsafe plan paths, corrupt JSON and candidate secrets are not echoed',t=>{
 const f=fixture(t);
 assert.equal(releasePreflight({repo:f.repo,planFile:'../plan.json'}).status,'blocked');
 assert.equal(releasePreflight({repo:f.repo,planFile:'.env'}).status,'blocked');
 f.save('references/release-strategy.json',{password:'fixture-private-xyz'});
 const r=f.result();assert.equal(r.status,'blocked');assert.ok(!JSON.stringify(r).includes('fixture-private-xyz'));
});
test('contradictory hosted/offline assertions fail rather than waive server checks',t=>{
 const f=fixture(t);f.plan.product_type='web';f.plan.distribution='hosted';f.strategy();
 assert.equal(f.result().status,'blocked');
 assert.notEqual(f.check('hosting').status,'not_applicable');
});
test('review_ready describes records only and never constitutes release permission',t=>{
 const f=fixture(t);f.strategy();
 const initial=f.result();
 for(const check of initial.checks.filter(c=>c.status==='pending')){
  const path='qa-artifacts/release-preflight/'+check.id+'.json';
  const sha=f.save(path,{schema_version:1,check_id:check.id,strategy_binding_sha256:initial.strategy_binding_sha256,observed_by:'Fixture fictício',observed_at:'2024-01-01T00:00:00Z',statement:'Registro sintético para testar a estrutura.'});
  f.plan.checks[check.id]={status:'observed',evidence_path:path,evidence_sha256:sha};
 }
 f.strategy();const result=f.result();
 assert.equal(result.status,'review_ready');
 assert.equal(result.scope,'planning_only');
 assert.equal(result.assurance,'no_network_no_credentials_no_provisioning_no_release_approval');
 // A change to any planned action invalidates the old planning evidence.
 f.plan.checks.operations.action='Trocar procedimento operacional';
 f.strategy();assert.equal(f.check('artifact_build').status,'blocked');
});
test('explicit candidate paths are accepted, links are refused without reading target',t=>{
 const f=fixture(t);f.save('references/proposta/release-strategy.json',f.plan);
 assert.equal(releasePreflight({repo:f.repo,planFile:'references/proposta/release-strategy.json'}).status,'planning');
 const link=join(f.repo,'references/linked.json');
 try{symlinkSync(join(f.repo,'references/proposta/release-strategy.json'),link,'file');}
 catch(error){if(['EPERM','EACCES','ENOSYS'].includes(error.code))return t.skip('O host não permite criar links reais.');throw error;}
 assert.equal(releasePreflight({repo:f.repo,planFile:'references/linked.json'}).status,'blocked');
});

test('operational observations preserve strategy and SDD inventory while binding exact evidence',t=>{
 const f=fixture(t);f.plan.checks.artifact_build={status:'planned',action:'Preparar arquivo instalável',responsible:'Desenvolvedor'};
 f.strategy();const strategyBefore=readFileSync(join(f.repo,'references/release-strategy.json'));
 const inventoryBefore=inventory(f.repo);
 const binding=f.result().strategy_binding_sha256;
 const evidencePath='qa-artifacts/release-preflight/build.json';
 const evidence={schema_version:1,check_id:'artifact_build',strategy_binding_sha256:binding,observed_by:'Operador fictício',observed_at:'2024-01-01T00:00:00Z',statement:'Build conferido em validação fictícia.'};
 const evidenceSha=f.save(evidencePath,evidence);
 f.save('qa-artifacts/release-preflight/observations.json',{schema_version:1,strategy_binding_sha256:binding,checks:{artifact_build:{status:'observed',evidence_path:evidencePath,evidence_sha256:evidenceSha}}});
 assert.equal(f.check('artifact_build').status,'observed');
 assert.equal(f.check('artifact_build').assurance,'local_record_not_authenticated');
 assert.deepEqual(inventory(f.repo),inventoryBefore);
 assert.deepEqual(readFileSync(join(f.repo,'references/release-strategy.json')),strategyBefore);
 f.save(evidencePath,{...evidence,statement:'Evidência alterada.'});
 assert.equal(f.check('artifact_build').status,'blocked');
});
test('operational observations cannot replace a blocked or unplanned item or change its owner',t=>{
 const f=fixture(t);f.plan.checks.rollback={status:'blocked',action:'Obter versão anterior',responsible:'Operador'};
 f.strategy();const binding=f.result().strategy_binding_sha256;
 const record={status:'observed',evidence_path:'qa-artifacts/release-preflight/evidence.json',evidence_sha256:'a'.repeat(64)};
 const publish=(checks,b=binding)=>f.save('qa-artifacts/release-preflight/observations.json',{schema_version:1,strategy_binding_sha256:b,checks});
 publish({rollback:record,artifact_build:record});
 assert.equal(f.check('rollback').status,'blocked');
 assert.equal(f.check('artifact_build').status,'blocked');
 publish({artifact_build:{...record,responsible:'Outro operador'}});
 assert.equal(f.result().status,'blocked');
 publish({},'a'.repeat(64));
 assert.equal(f.result().status,'blocked');
});

test('referência estruturada preserva localização da ação específica sem ecoar texto livre',async t=>{
 const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=await import('node:fs');
 const {join}=await import('node:path');const {tmpdir}=await import('node:os');
 const {releasePreflight}=await import('../scripts/lib/release-preflight.mjs');
 const repo=mkdtempSync(join(tmpdir(),'release-specific-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));mkdirSync(join(repo,'references'));
 writeFileSync(join(repo,'references/release-strategy.json'),JSON.stringify({schema_version:1,product_type:'mobile',distribution:'app-store',network_required:false,persistent_data:false,external_credentials:false,public_domain:false,checks:{store_account:{status:'blocked',action:'Aguardar validação da loja.',responsible:'Responsável designado'}}}));
 const report=releasePreflight({repo});const item=report.checks.find(x=>x.id==='store_account');
 assert.deepEqual(item.plan_reference,{document:'references/release-strategy.json',action_pointer:'/checks/store_account/action',responsible_pointer:'/checks/store_account/responsible'});
 assert.match(report.next_step,/ação registrada/i);
 assert.doesNotMatch(JSON.stringify(report),/Aguardar validação da loja/);
});

test('installable products distinguish delivery trust and target-device validation from successful CI', t=>{
 const f=fixture(t);
 const ids=['installation_trust','target_device'];
 for(const product of ['desktop','cli','mobile'])for(const distribution of ['local-file','app-store']){
  Object.assign(f.plan,{product_type:product,distribution,network_required:false});
  f.strategy();
  for(const id of ids)assert.equal(f.check(id)?.status,'pending');
  assert.match(f.check('installation_trust').action,/assinatura/i);
  assert.match(f.check('target_device').action,/conta comum/i);
 }
 // A build receipt cannot stand in for an installation on an end-user machine.
 f.plan.checks.artifact_build={status:'planned',action:'Conferir build no CI',responsible:'Desenvolvedor'};
 f.strategy();
 const binding=f.result().strategy_binding_sha256,path='qa-artifacts/release-preflight/build.json';
 const sha=f.save(path,{schema_version:1,check_id:'artifact_build',strategy_binding_sha256:binding,observed_by:'Operador fictício',observed_at:'2024-01-01T00:00:00Z',statement:'Ensaio de build em servidor.'});
 f.save('qa-artifacts/release-preflight/observations.json',{schema_version:1,strategy_binding_sha256:binding,checks:{artifact_build:{status:'observed',evidence_path:path,evidence_sha256:sha}}});
 assert.equal(f.check('artifact_build').status,'observed');
 for(const id of ids)assert.equal(f.check(id)?.status,'pending');
});

test('only explicitly hosted web and API waive installation-specific planning',t=>{
 const f=fixture(t);
 for(const product of ['web','api'])for(const distribution of ['hosted','self-hosted']){
  Object.assign(f.plan,{product_type:product,distribution,network_required:true});f.strategy();
  for(const id of ['installation_trust','target_device'])assert.equal(f.check(id)?.status,'not_applicable');
 }
 Object.assign(f.plan,{product_type:'undecided',distribution:'undecided',network_required:null});f.strategy();
 assert.equal(f.check('installation_trust')?.status,'pending');
 Object.assign(f.plan,{product_type:'other',distribution:'local-file'});f.strategy();
 assert.equal(f.check('target_device')?.status,'pending');
 // Contextual applicability never erases a recorded impediment.
 Object.assign(f.plan,{product_type:'web',distribution:'hosted',network_required:true});
 f.plan.checks.installation_trust={status:'blocked',action:'Revisar artefato adicional distribuído',responsible:'Operador'};
 f.strategy();assert.equal(f.check('installation_trust')?.status,'blocked');
});

test('a SmartScreen impediment is supported without requesting disabling protections or treating release as approved',t=>{
 const f=fixture(t);
 f.plan.checks.installation_trust={status:'blocked',action:'Avaliar assinatura e canal confiável sem mudar a proteção do computador',responsible:'Especialista de entrega'};
 f.strategy();
 const r=f.result(),item=f.check('installation_trust');
 assert.equal(r.status,'blocked');
 assert.equal(r.blocking_stage,'delivery_only');
 assert.equal(r.scope,'planning_only');
 assert.equal(item?.status,'blocked');
 assert.equal(item.plan_reference.action_pointer,'/checks/installation_trust/action');
 assert.match(item.action,/sem desativar/i);
 assert.equal(f.check('target_device').status,'pending');
});
