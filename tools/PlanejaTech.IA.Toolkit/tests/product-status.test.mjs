import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { productStatus } from '../scripts/lib/product-status.mjs';
import { specialistFiles } from '../scripts/lib/domain-specialist.mjs';
import { fullContext, preparationFor } from './domain-fixture.mjs';
import { fingerprint } from '../scripts/lib/candidate.mjs';
import { prepareActionPlan } from '../scripts/lib/sdd-workflow.mjs';
import { initializeRelease } from '../scripts/lib/release-workflow.mjs';
function fixture(t,isModel=false){
 const repo=mkdtempSync(join(tmpdir(),'product-status-'));
 t.after(()=>rmSync(repo,{recursive:true,force:true}));
 const save=(path,value)=>{const body=typeof value==='string'?value:JSON.stringify(value);mkdirSync(dirname(join(repo,path)),{recursive:true});writeFileSync(join(repo,path),body);return fingerprint(body);};
 save('project.json',{name:'SensitiveProductName',provider:'codex',is_model:isModel});
 const state={execution_workflow:'sdd-v2',scope_status:'pending',plan_gate:'pending',context_path:'references/business-context.json'};
 save('references/project-state.json',state);
 save(state.context_path,{});
 return {repo,save,state};
}
function planned(t){
 const f=fixture(t),{save,state}=f;
 Object.assign(state,{scope_status:'defined',plan_gate:'approved',plan_path:'references/business-plan.json',approval_path:'references/approval.json',specialist_path:'references/domain-specialist.json'});
 const contextHash=save(state.context_path,fullContext);
 const specialist=specialistFiles({name:'SensitiveProductName',provider:'codex',context:fullContext,preparation:preparationFor(fullContext)});
 for(const [path,text] of specialist)save(path,text);
 const meta=JSON.parse(specialist.get(state.specialist_path));
 const consultation='references/domain-consultations/feature.json';
 save(consultation,{schema_version:1,feature_id:'feature',context_sha256:meta.context_sha256,preparation_sha256:meta.preparation_sha256,skill_sha256:meta.skill_sha256,findings:['Request needs an owner'],domain_impacts:['Check the owner before saving']});
 const specification_path='references/functional-spec.json',design_path='references/technical-design.json';
 const specification_sha256=save(specification_path,{schema_version:1,context_sha256:contextHash,requirements:[{id:'private-req',description:'Register with owner',scenarios:[{id:'private-scenario',given:'Valid input',when:'Register',then:'Item stored'}]}]});
 const design_sha256=save(design_path,{schema_version:1,context_sha256:contextHash,specification_sha256,architecture:['Existing application services'],decisions:['Preserve ownership'],validation_strategy:['Use local Node test']});
 const plan_sha256=save(state.plan_path,{schema_version:2,context_sha256:contextHash,objective:'Register request',scope:['Register request'],out_of_scope:[],risks:[],consultation_paths:[consultation],specification_path,specification_sha256,design_path,design_sha256,phases:[{id:'feature',deliverables:['Working registration'],acceptance_criteria:['Test passes'],validation_commands:['node --test src/request.test.mjs'],depends_on:[],tasks:[{id:'private-task',requirement_ids:['private-req'],scenario_ids:['private-scenario'],owner:'application-engineer',read_files:['src'],write_files:['src'],deliverables:['Registration use case'],validation_commands:['node --test src/request.test.mjs'],test_paths:['src/request.test.mjs'],experience_impact:{classification:'not_applicable',rationale:'No interface in fixture.'}}]}]});
 save('references/approval-source.md','Synthetic approval in test');
 save(state.approval_path,{schema_version:1,decision:'approved',context_sha256:contextHash,plan_sha256,approved_by:'Synthetic owner',approved_at:'2026-01-01T00:00:00Z',source_reference:'references/approval-source.md'});
 save('references/project-state.json',state);
 save('src/request.mjs','export const register=()=>1;');
 save('src/request.test.mjs',"import test from 'node:test';test('fixture',()=>{});");
 return f;
}
function safe(result,repo){
 const value=JSON.stringify(result);
 assert.doesNotMatch(value,/SensitiveProductName|private-task|private-req|private-scenario|SensitiveProblem/);
 assert.ok(!value.includes(repo));
 assert.equal(result.schema_version,1);
 assert.ok(result.next_action?.message && result.next_action?.owner);
}
test('a cópia modelo orienta adoção e não publica nem repete onboarding registrado',async t=>{
 const {repo,save}=fixture(t,true);
 let r=await productStatus({repo});safe(r,repo);assert.equal(r.current_phase,'adoption');assert.equal(r.stages.find(x=>x.id==='adoption').status,'pending');
 save('.scratch/adoption-intent.json',{schema_version:1,status:'prepared_for_discovery',name:'SensitiveProductName',problem:'SensitiveProblem',provider:'codex',architecture:{starting_profile:'simple-application',status:'not_assessed'}});
 r=await productStatus({repo});safe(r,repo);assert.equal(r.stages.find(x=>x.id==='adoption').status,'in_progress');assert.match(r.next_action.message,/descoberta/i);
 assert.equal(existsSync(join(repo,'qa-artifacts')),false);
});
test('produto real com contexto parcial apresenta descoberta sem erro nem escrita',async t=>{
 const {repo}=fixture(t); const before=readFileSync(join(repo,'project.json'));
 const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.current_phase,'discovery');assert.equal(r.stages.find(x=>x.id==='adoption').status,'completed');
 assert.deepEqual(readFileSync(join(repo,'project.json')),before);assert.equal(existsSync(join(repo,'qa-artifacts')),false);
});
test('plano aprovado sem registro de ação não é confundido com execução',async t=>{
 const {repo}=planned(t);const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.current_phase,'planning');assert.match(r.next_action.command,/sdd-plan/);
 assert.equal(existsSync(join(repo,'references/action-plans')),false);
});
test('plano materializado mostra contagens de SDD e não cria release automaticamente',async t=>{
 const {repo}=planned(t);prepareActionPlan({repo});const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.current_phase,'implementation');assert.equal(r.stages.find(x=>x.id==='implementation').status,'in_progress');
 assert.equal(r.resume.status,'no_local_history');assert.match(r.resume.current_sha256,/^[a-f0-9]{64}$/);assert.match(r.resume.guidance,/outra pasta/);
 assert.deepEqual(r.progress,{completed:0,ready:1,phases_completed:0,phases_total:1});
 assert.equal(existsSync(join(repo,'qa-artifacts/releases')),false);
});
test('release antiga e artefato não confirmado não são promovidos a prontidão ou produção',async t=>{
 const {repo,save}=planned(t);prepareActionPlan({repo});initializeRelease({repo,id:'v1'});save('src/request.mjs','export const register=()=>2;');
 const r=await productStatus({repo,releaseId:'v1',stage:'production'});safe(r,repo);
 assert.equal(r.stages.find(x=>x.id==='production').status,'blocked');
 assert.ok(r.blockers.some(b=>b.id==='version_binding'));assert.ok(r.blockers.some(b=>b.id==='artifact'));
 assert.notEqual(r.stages.find(x=>x.id==='operation').status,'completed');
});
test('seleção inválida e registros corruptos não vazam diagnóstico bruto',async t=>{
 const {repo,save}=fixture(t);const r=await productStatus({repo,releaseId:'../../SensitiveProblem'});safe(r,repo);assert.ok(r.blockers.some(b=>b.id==='invalid_release_selection'));
 save('references/project-state.json','not-json SensitiveProblem');
 const invalid=await productStatus({repo});safe(invalid,repo);assert.equal(invalid.status,'blocked');
});

test('proposta válida ainda sem aceite pede somente a decisão humana',async t=>{
 const {repo,save,state}=planned(t);state.plan_gate='pending';save('references/project-state.json',state);
 const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.current_phase,'planning');assert.equal(r.stages.find(x=>x.id==='planning').status,'ready');
 assert.equal(r.next_action.owner,'responsável pelo produto');
 assert.equal(existsSync(join(repo,'references/action-plans')),false);
});

test('descobre uma única release e infere o ambiente sem divulgar destino ou escrever registros',async t=>{
 const {repo,save}=planned(t);prepareActionPlan({repo});initializeRelease({repo,id:'privateversion'});
 const relative='qa-artifacts/releases/privateversion/plan.json';
 const plan=JSON.parse(readFileSync(join(repo,relative),'utf8'));
 plan.target.environment='production';plan.target.destination='https://SensitiveProblem.invalid';
 save(relative,plan);
 const before=readFileSync(join(repo,relative));
 const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.release.stage,'production');assert.equal(r.release.selection,'automatic');assert.equal(r.release.status,'blocked');
 assert.ok(!JSON.stringify(r).includes('privateversion'));
 assert.deepEqual(readFileSync(join(repo,relative)),before);
 const explicit=await productStatus({repo,stage:'staging'});assert.equal(explicit.release.stage,'staging');
});

test('múltiplas releases válidas exigem resolução de versão e não escolhem silenciosamente',async t=>{
 const {repo}=planned(t);prepareActionPlan({repo});
 initializeRelease({repo,id:'first'});initializeRelease({repo,id:'second'});
 const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.release.selection,'ambiguous');assert.equal(r.release.available_count,2);
 assert.equal(r.release.stage,undefined);assert.equal(r.current_phase,'implementation');
 assert.ok(r.blockers.some(b=>b.id==='release_selection'));
 assert.match(r.release.selection_guidance,/Somente se/i);
 const selected=await productStatus({repo,releaseId:'first'});assert.equal(selected.release.selection,'explicit');assert.equal(selected.release.stage,'staging');
});

test('descoberta rejeita identidade divergente, links e nomes inseguros sem divulgar valores',async t=>{
 const {repo,save}=planned(t);prepareActionPlan({repo});initializeRelease({repo,id:'valid'});
 const manifest=JSON.parse(readFileSync(join(repo,'qa-artifacts/releases/valid/plan.json'),'utf8'));
 save('qa-artifacts/releases/wrong/plan.json',manifest);
 save('qa-artifacts/releases/.hidden/plan.json',{...manifest,release_id:'.hidden'});
 if(process.platform!=='win32'){
  const {symlinkSync}=await import('node:fs');
  symlinkSync(join(repo,'qa-artifacts/releases/valid'),join(repo,'qa-artifacts/releases/link'),'dir');
  save('qa-artifacts/releases/linked/unrelated.json',{...manifest,release_id:'linked'});
  symlinkSync(join(repo,'qa-artifacts/releases/linked/unrelated.json'),join(repo,'qa-artifacts/releases/linked/plan.json'),'file');
 }
 const r=await productStatus({repo});safe(r,repo);
 assert.equal(r.release.selection,'automatic');assert.equal(r.release.stage,'staging');
 assert.ok(!r.blockers.some(b=>b.id==='release_selection'));
});
