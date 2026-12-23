import test from 'node:test';
import {designDigest} from '../scripts/lib/interface-design.mjs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { decisionFor } from './technology-fixture.mjs';
import { fullContext, preparationFor } from './domain-fixture.mjs';
import { createProject } from './generation-fixture.mjs';
import { inspectTechnologyDecision } from '../scripts/lib/technology-decision.mjs';
import * as ui from '../scripts/lib/interface-profile.mjs';

export function interfaceDecision(framework='react-vite') {
 const decision=decisionFor(fullContext);
 const url=({vue:'https://vuejs.org/guide/best-practices/performance.html',angular:'https://angular.dev/best-practices/a11y',maui:'https://learn.microsoft.com/dotnet/maui/fundamentals/accessibility'})[framework]??'https://react.dev/learn/thinking-in-react';
 decision.options[0].source_urls.push(url);
 decision.research.push({url,accessed_at:'2026-11-10',status:'consulted',findings:'UI baseada em componentes e estado mínimo; versão validada no perfil.'});
 decision.options[0].interface={platform:'web',framework,version:'19.3.1',rendering:'client',source_roots:['frontend'],component_library:'none',style_strategy:'css',design_system:'Identidade visual revisada no plano',targets:['Desktop e mobile'],accessibility:['WCAG 2.2 AA e avaliação manual'],validation:['Tipos, build, interação, teclado e screenshots'],source_urls:[url]};
 return decision;
}
async function fixture(decision=interfaceDecision()) {
 const repo=mkdtempSync(join(tmpdir(),'interface-'));
 const preparation=preparationFor(fullContext);
 for(const url of decision.options[0].interface?.source_urls??[]){const source=structuredClone(preparation.sources[0]);source.id='interface';source.url=url;source.receipt.final_url=url;preparation.sources.push(source);preparation.coverage.push({topic:'Interface',rationale:'Validar a stack selecionada',source_ids:['interface']});}
 await createProject({name:'InterfaceApp',target:repo,presentation:'api',provider:'all',technologyDecision:decision,preparation});
 return repo;
}

test('structured interface selection requires its own consulted source, never infers UI from API or strings',async ()=>{
 const repo=mkdtempSync(join(tmpdir(),'interface-approval-'));mkdirSync(join(repo,'references'));
 writeFileSync(join(repo,'references/aceite-tecnologia.md'),'Aceite explícito da decisão técnica.');
 try {
  const d=interfaceDecision();
  assert.equal(inspectTechnologyDecision({decision:d,context:fullContext,repo}).interface.framework,'react-vite');
  d.research.at(-1).status='unavailable';
  assert.throws(()=>inspectTechnologyDecision({decision:d,context:fullContext,repo}),/interface|pesquisa/i);
  const plain=decisionFor(fullContext);plain.options[0].technologies.push('React mencionado como alternativa');
  assert.equal(inspectTechnologyDecision({decision:plain,context:fullContext,repo}).interface.platform,'none');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('generation prepares only selected interface skill and provider adapters without frontend business files',async ()=>{
 const repo=await fixture();
 try {
  const meta=ui.inspectInterface(repo);
  assert.equal(meta.selection.framework,'react-vite');
  assert.equal(meta.files.filter(file=>file.path.includes('/skills/')).length,4);
  assert.equal(existsSync(join(repo,'frontend')),false);
  assert.ok(JSON.parse(readFileSync(join(repo,'references/traceability-graph.json'))).nodes.some(node=>node.source.path==='references/interface-profile.json'));
  assert.equal(JSON.parse(readFileSync(join(repo,'references/project-state.json'))).interface_profile_path,'references/interface-profile.json');
  assert.ok(readFileSync(join(repo,meta.skill_path),'utf8').includes('WCAG'));
  assert.equal(ui.prepareInterface({repo,dryRun:true}).status,'unchanged');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('manual skill edits, stale decisions and state paths block interface use and preparation',async ()=>{
 const repo=await fixture();
 try {
  const meta=ui.inspectInterface(repo);
  writeFileSync(join(repo,meta.skill_path),'manual content');
  assert.throws(()=>ui.inspectInterface(repo),/diverg|alterad|conflit/i);
  assert.throws(()=>ui.prepareInterface({repo}),/diverg|alterad|conflit/i);
  assert.equal(readFileSync(join(repo,meta.skill_path),'utf8'),'manual content');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('none stays clean and non-materializable profiles never fall back to React',async ()=>{
 const noUI=decisionFor(fullContext);noUI.options[0].interface={platform:'none',framework:'none'};
 const repo=await fixture(noUI);
 try {assert.equal(ui.interfaceStatus(repo).status,'not_required');assert.equal(existsSync(join(repo,'references/interface-profile.json')),false);}
 finally{rmSync(repo,{recursive:true,force:true});}
 const other=interfaceDecision('vue');other.options[0].interface.version='3.5.0';
 const another=await fixture(other);
 try {assert.equal(ui.inspectInterface(another).selection.framework,'vue');assert.equal(ui.interfaceStatus(another).capabilities.generator_available,false);}
 finally{rmSync(another,{recursive:true,force:true});}
});

test('UI CLI exposes capabilities, refuses business generation before approval, and requires explicit local diagnostics',async()=>{
 const {main}=await import('../scripts/toolkit.mjs');const repo=await fixture();
 try{
  assert.ok((await main(['ui-capabilities'])).profiles.some(p=>p.id==='react-vite'));
  assert.equal((await main(['ui-status','--repo',repo])).status,'ready');
  assert.equal((await main(['ui-generate','--repo',repo,'--dry-run'])).reason_code,'business_gate_required');
  assert.equal((await main(['ui-validate','--repo',repo])).delivery_valid,false);
  assert.equal((await main(['ui-validate','--repo',repo,'--local'])).reason_code,'frontend_dependencies_missing');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('generator capability does not silently drop the selected component library or styling technology',async ()=>{
 const repo=await fixture();
 try{
  const d=JSON.parse(readFileSync(join(repo,'references/technology-decision.json')));
  d.options[0].interface.component_library='Material UI';
  writeFileSync(join(repo,'references/technology-decision.json'),JSON.stringify(d));
  ui.prepareInterface({repo});
  assert.equal(ui.interfaceStatus(repo).capabilities.generator_available,false);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

function approveBusiness(repo){
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const save=(path,data)=>writeFileSync(join(repo,path),typeof data==='string'?data:JSON.stringify(data));
 const state=JSON.parse(readFileSync(join(repo,'references/project-state.json')));
 const meta=JSON.parse(readFileSync(join(repo,'references/domain-specialist.json')));
 save('references/consultation.json',{schema_version:1,feature_id:'ui-phase',context_sha256:meta.context_sha256,preparation_sha256:meta.preparation_sha256,skill_sha256:meta.skill_sha256,findings:['Fluxo de interface revisado'],domain_impacts:['Formulários acessíveis']});
 const plan={schema_version:1,context_sha256:hash(readFileSync(join(repo,state.context_path))),consultation_paths:['references/consultation.json'],objective:'Implementar a interface aprovada',scope:['Interface'],out_of_scope:[],risks:[],phases:[{id:'ui-phase',deliverables:['Interface'],acceptance_criteria:['Teclado e estados corretos'],validation_commands:['Tipos e browser']}]};
 save('references/business-plan.json',plan);save('references/approval.md','O usuário aprovou o plano nesta fixture de teste.');
 save('references/approval.json',{schema_version:1,decision:'approved',context_sha256:plan.context_sha256,plan_sha256:hash(readFileSync(join(repo,'references/business-plan.json'))),approved_by:'Responsável pelo projeto',approved_at:'2026-11-11T00:00:00Z',source_reference:'references/approval.md'});
 save('references/project-state.json',{...state,execution_workflow:'legacy-v1',scope_status:'defined',plan_gate:'approved',plan_path:'references/business-plan.json',approval_path:'references/approval.json'});
 const design=JSON.parse(readFileSync(join(repo,'references/interface-design.json')));
 save('references/ux-prototype.html','<!doctype html><main>Protótipo sintético do teste de contrato</main>');
 Object.assign(design,{status:'approved',design_reference:{proposal_id:'toolkit-option-1',origin:'toolkit',revision:'1.0',prototype_path:'references/ux-prototype.html',usage_rules:['Aplicar padrão aprovado nas telas do produto']},experience_goals:['Fluxo compreensível para atendentes'],references:[{url:'https://designsystem.digital.gov/',accessed_at:'2026-11-10',analysis:'Fixture de análise de hierarquia e legibilidade',application:'Fixture de aplicação ao formulário'}],visual_direction:Object.fromEntries(['principles','typography','layout','color','spacing','components','motion'].map(key=>[key,['Direção específica revisada nesta fixture']])),journeys:[{task:'Registrar solicitação',steps:['Abrir formulário','Confirmar dados'],states:['Vazio','Erro','Sucesso'],acceptance:['Atendente consegue concluir']}],responsive_rules:['Adaptar navegação ao mobile'],content_guidelines:['Texto claro e específico'],validation_plan:['Revisar protótipo e testar tarefas'],prototypes:[{path:'references/ux-prototype.html',sha256:hash(readFileSync(join(repo,'references/ux-prototype.html'))),description:'Mockup de fixture, não prova de qualidade visual'}],approval_reference:'references/ux-design-approval.json'});
 save('references/ux-approval.md','Fixture: usuário aprovou explicitamente esta direção e protótipo de UX.');
 save('references/ux-design-approval.json',{schema_version:1,kind:'ux_design',decision:'approved',design_sha256:designDigest(design),approved_by:'Responsável pelo design',approved_at:'2026-11-11T00:00:00Z',source_reference:'references/ux-approval.md'});
 save('references/interface-design.json',design);
}


test('approved UI generation preserves backend and refuses overwriting customized frontend',async()=>{
 const {generateInterface}=await import('../scripts/lib/interface-generator.mjs');const repo=await fixture();
 try{
  approveBusiness(repo);
  const planned=generateInterface({repo,dryRun:true});assert.equal(planned.status,'planned');assert.equal(existsSync(join(repo,'frontend')),false);
  const backend=readFileSync(join(repo,'project.json'),'utf8');
  assert.equal(generateInterface({repo}).status,'prepared');
  assert.equal(readFileSync(join(repo,'project.json'),'utf8'),backend);
  assert.equal(generateInterface({repo}).status,'unchanged');
  writeFileSync(join(repo,'frontend/src/App.tsx'),'custom interface');
  assert.throws(()=>generateInterface({repo}),/conflito/);
  assert.equal(readFileSync(join(repo,'frontend/src/App.tsx'),'utf8'),'custom interface');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('UI candidate fixes UX review requirement before dispatch in addition to code and security',async()=>{
 const {generateInterface}=await import('../scripts/lib/interface-generator.mjs');
 const {startTask,advanceTask}=await import('../scripts/lib/task-loop.mjs');
 const {acceptCandidate,validateCandidate}=await import('../scripts/lib/engineering-loop.mjs');
 const repo=await fixture();
 try{
  approveBusiness(repo);generateInterface({repo});
  const delegation={schema_version:1,task_id:'ui-loop',objective:'Ajustar interface aprovada',business_context:'Contexto registrado',technical_context:'React',scope:['frontend'],out_of_scope:[],assigned_agent:'ui-engineer',supporting_agents:[],required_inputs:[],expected_deliverables:['Interface'],constraints:[],file_ownership:{read:['frontend'],write:['frontend']},risks:[],acceptance_criteria:['Navegação acessível'],validation_commands:[],evidence_required:[],deadline_or_priority:'normal',human_gate:'none',experience_impact:{classification:'direct',rationale:'A mudança altera navegação e feedback visível.'}};
  startTask({repo,delegation,phase:'business',provider:'codex'});
  advanceTask({repo,id:'ui-loop',expectedRevision:1,event:{type:'gate_checked'}});
  advanceTask({repo,id:'ui-loop',expectedRevision:2,event:{type:'gate_checked'}});
  writeFileSync(join(repo,'frontend/src/App.tsx'),readFileSync(join(repo,'frontend/src/App.tsx'),'utf8')+'\n// revised UI\n');
  const state=acceptCandidate({repo,id:'ui-loop',expectedRevision:3,profile:'node-tests-v1'});
  assert.deepEqual(state.engineering.required_reviews,['code','security','ux_accessibility']);
  const validated=await validateCandidate({repo,id:'ui-loop',expectedRevision:state.revision,validator:async()=>({status:'passed',isolation:'unverified',execution_mode:'host_controlled',checks:['inventory','frozen_oracles','host_controls','node-tests-v1'].map(id=>({id,code:0})),environment:{platform:'synthetic',runtime:'test'}})});
  assert.equal(validated.status,'validation_blocked');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('explicit indirect UX impact requires review even when only backend code changed',async()=>{
 const {generateInterface}=await import('../scripts/lib/interface-generator.mjs');
 const {startTask,advanceTask}=await import('../scripts/lib/task-loop.mjs');
 const {acceptCandidate}=await import('../scripts/lib/engineering-loop.mjs');
 const repo=await fixture();
 try{
  approveBusiness(repo);generateInterface({repo});mkdirSync(join(repo,'src'),{recursive:true});writeFileSync(join(repo,'src/main.mjs'),'export const value = "original";');
  const delegation={schema_version:1,task_id:'indirect-ux',objective:'Alterar erros retornados ao cliente',business_context:'Contexto registrado',technical_context:'React e API',scope:['src'],out_of_scope:[],assigned_agent:'application-engineer',supporting_agents:[],required_inputs:[],expected_deliverables:['Erro coerente'],constraints:[],file_ownership:{read:['.'],write:['.']},risks:[],acceptance_criteria:['Erro apresentado de forma compreensível'],validation_commands:[],evidence_required:[],deadline_or_priority:'normal',human_gate:'none',experience_impact:{classification:'indirect',rationale:'O texto da API é exibido pela jornada de interface.',affected_journeys:['Cadastro']}};
  startTask({repo,delegation,phase:'business',provider:'codex'});advanceTask({repo,id:'indirect-ux',expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo,id:'indirect-ux',expectedRevision:2,event:{type:'gate_checked'}});
  writeFileSync(join(repo,'src/main.mjs'),'export const value = "error changed";');
  const candidate=acceptCandidate({repo,id:'indirect-ux',expectedRevision:3,profile:'node-tests-v1'});
  assert.ok(candidate.engineering.required_reviews.includes('ux_accessibility'));
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('unknown UX impact and false not-applicable classification block interface candidates',async()=>{
 const {generateInterface}=await import('../scripts/lib/interface-generator.mjs');
 const {startTask,advanceTask}=await import('../scripts/lib/task-loop.mjs');
 const {acceptCandidate}=await import('../scripts/lib/engineering-loop.mjs');
 for(const impact of [{classification:'unknown',rationale:'Ainda não avaliado.'},{classification:'not_applicable',rationale:'Sem impacto UX.'}]){
  const repo=await fixture();
  try{
   approveBusiness(repo);generateInterface({repo});
   const delegation={schema_version:1,task_id:'invalid-impact',objective:'Alterar interface',business_context:'Contexto registrado',technical_context:'React',scope:['frontend'],out_of_scope:[],assigned_agent:'ui-engineer',supporting_agents:[],required_inputs:[],expected_deliverables:['UI'],constraints:[],file_ownership:{read:['frontend'],write:['frontend']},risks:[],acceptance_criteria:['Fluxo coerente'],validation_commands:[],evidence_required:[],deadline_or_priority:'normal',human_gate:'none',experience_impact:impact};
   startTask({repo,delegation,phase:'business',provider:'codex'});advanceTask({repo,id:'invalid-impact',expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo,id:'invalid-impact',expectedRevision:2,event:{type:'gate_checked'}});
   writeFileSync(join(repo,'frontend/src/App.tsx'),readFileSync(join(repo,'frontend/src/App.tsx'),'utf8')+'\n// UI changed\n');
   assert.throws(()=>acceptCandidate({repo,id:'invalid-impact',expectedRevision:3,profile:'node-tests-v1'}),/classificado|diverge/);
  }finally{rmSync(repo,{recursive:true,force:true});}
 }
});

test('UX medium findings remain delivery-visible as approved with remarks after independent review',async()=>{
 const {generateInterface}=await import('../scripts/lib/interface-generator.mjs');
 const {startTask,advanceTask}=await import('../scripts/lib/task-loop.mjs');
 const {acceptCandidate,validateCandidate,reviewCandidate,engineeringStatus}=await import('../scripts/lib/engineering-loop.mjs');
 const {fingerprint}=await import('../scripts/lib/candidate.mjs');
 const repo=await fixture();
 try{
  approveBusiness(repo);generateInterface({repo});
  // Synthetic loop test: distinct explicit browser/accessibility files and
  // hashes model observed backend receipts, not a live browser run.
  rmSync(join(repo,'frontend/tests/browser.test.mjs'));
  const uiPaths=['frontend/tests/journey.spec.mjs','frontend/tests/journey.a11y.spec.mjs'];
  for(const path of uiPaths)writeFileSync(join(repo,path),'// synthetic browser test fixture');
  const delegation={schema_version:1,task_id:'ux-remarks',objective:'Ajustar confirmação de salvamento',business_context:'Contexto registrado',technical_context:'React',scope:['frontend'],out_of_scope:[],assigned_agent:'ui-engineer',supporting_agents:[],required_inputs:[],expected_deliverables:['Confirmação'],constraints:[],file_ownership:{read:['frontend'],write:['frontend']},risks:[],acceptance_criteria:['O resultado do salvamento fica claro'],validation_commands:[],evidence_required:uiPaths,deadline_or_priority:'normal',human_gate:'none',experience_impact:{classification:'direct',rationale:'A alteração muda feedback visível após salvar.',affected_journeys:['Salvar cadastro']}};
  startTask({repo,delegation,phase:'business',provider:'codex'});advanceTask({repo,id:'ux-remarks',expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo,id:'ux-remarks',expectedRevision:2,event:{type:'gate_checked'}});
  writeFileSync(join(repo,'frontend/src/App.tsx'),readFileSync(join(repo,'frontend/src/App.tsx'),'utf8')+'\n// visible feedback adjustment\n');
  let state=acceptCandidate({repo,id:'ux-remarks',expectedRevision:3,profile:'node-tests-v1'});
  const baseObserved={status:'passed',isolation:'unverified',execution_mode:'host_controlled',checks:['inventory','frozen_oracles','host_controls','node-tests-v1','ui_build','ui_browser','ui_accessibility'].map(id=>({id,code:0})),environment:{platform:'synthetic',runtime:'test'}};
  state=await validateCandidate({repo,id:'ux-remarks',expectedRevision:state.revision,validator:async()=>({...baseObserved,execution_started:false})});
  assert.equal(state.status,'validation_blocked');assert.equal(state.engineering.validation.reason_code,'ui_evidence_invalid');
  const rows=uiPaths.map(path=>({path,sha256:fingerprint(readFileSync(join(repo,path))),kind:path.includes('.a11y.')?'accessibility':'browser',test_count:1}));
  const pairs=files=>fingerprint(files.map(f=>[f.path,f.sha256]).sort(([a],[b])=>a.localeCompare(b,'en')));
  // Synthetic local source/approval evidence: only these tests inject a
  // simulated validator. The real executor requires actual CI preparation.
  const sourceRoot=join(repo,'qa-artifacts/ui-executor');mkdirSync(join(sourceRoot,'evidence'),{recursive:true});
  const manifest=JSON.stringify({fixture:'simulated source'}),manifestHash=fingerprint(manifest);
  const source=JSON.stringify({manifest_sha256:manifestHash,scope:'synthetic_fixture'}),sourceHash=fingerprint(source);
  const approval=JSON.stringify({manifest_sha256:manifestHash,source_reference:'evidence/fixture.json',evidence_sha256:sourceHash}),approvalHash=fingerprint(approval);
  writeFileSync(join(sourceRoot,'source-manifest.json'),manifest);writeFileSync(join(sourceRoot,'source-approval.json'),approval);writeFileSync(join(sourceRoot,'evidence/fixture.json'),source);
  const ui_execution={backend:'linux-docker-network-none-v1',image_id:'sha256:'+'b'.repeat(64),isolation:'verified',cache_sha256:'c'.repeat(64),browser_sha256:'d'.repeat(64),source_manifest_sha256:manifestHash,source_approval_sha256:approvalHash,source_evidence_sha256:sourceHash,frozen_dependencies_sha256:'e'.repeat(64),candidate_dependencies_sha256:'f'.repeat(64),frozen_dist_sha256:'1'.repeat(64),candidate_dist_sha256:'2'.repeat(64),inputs_sha256:pairs(state.engineering.files.filter(f=>f.path.startsWith('frontend/'))),oracles_sha256:pairs(state.oracle_files),frozen_test_files:rows,candidate_test_files:rows};
  state=await validateCandidate({repo,id:'ux-remarks',expectedRevision:state.revision,validator:async()=>({...baseObserved,execution_mode:'isolated',isolation:'verified',ui_execution,test_files:rows.map(({path,sha256,test_count})=>({path,sha256,test_count}))})});
  assert.equal(state.status,'review_pending');
  const dispatcher=async({repo,task,files,candidate})=>{
   const type=task.assigned_agent==='ux-accessibility-reviewer'?'ux_accessibility':task.assigned_agent==='code-reviewer'?'code':'security';
   const finding={finding_id:'UX-001',severity:'medium',title:'A confirmação pode ser mais clara',evidence:'No estado de sucesso a mensagem não informa o próximo passo',path:'frontend/src/App.tsx',line:1,impact:'A pessoa pode hesitar após concluir o cadastro',recommendation:'Indicar o que foi salvo e próximo passo',affected_feature:'Cadastro',affected_flow:'Salvar cadastro',priority:'P2',cause_hypothesis:'Microcopy não cobre a continuidade',dependencies:[],acceptance_criteria:['Mensagem confirma a conclusão e informa próximo passo'],owner:'ui-engineer',required_tests:['Teste de estado de sucesso'],resolution_status:'planned'};
   const criteria=['task_clarity','visual_hierarchy','visual_identity','interaction_states','responsive_behavior','accessibility','performance'];
   const report={schema_version:1,task_id:task.task_id,review_type:type,verdict:type==='ux_accessibility'?'approved_with_findings':'approved',findings:type==='ux_accessibility'?[finding]:[],residual_risk:'',...(type==='ux_accessibility'?{ux_assessment:criteria.map(criterion=>({criterion,score:4,evidence:['Protótipo e estado observados no viewport informado']}))}:{})};
   const path=join(repo,'qa-artifacts',`${task.task_id}.json`);mkdirSync(join(repo,'qa-artifacts'),{recursive:true});writeFileSync(path,JSON.stringify(report));
   return {status:'completed',verdict:report.verdict,output:path,run_id:task.task_id,candidate_sha256:candidate.sha256,package_sha256:fingerprint(files.map(file=>({path:file,content:candidate.removed.includes(file)?null:readFileSync(join(repo,file),'utf8')})))};
  };
  state=await reviewCandidate({repo,id:'ux-remarks',expectedRevision:state.revision,dispatcher});
  assert.equal(state.status,'ready_for_delivery');
  const status=engineeringStatus({repo,id:'ux-remarks'});assert.equal(status.delivery_valid,true);assert.equal(status.ux_gate.outcome,'approved_with_remarks');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('preparation recovery refuses live or unknown writers and clears only confirmed dead pre-write lock',async ()=>{
 const repo=await fixture();
 try{
  mkdirSync(join(repo,'.scratch'),{recursive:true});const path=join(repo,'.scratch/interface.lock');
  writeFileSync(path,JSON.stringify({pid:process.pid,journal:null}));assert.throws(()=>ui.recoverInterface({repo}),/ativo|encerramento/);
  writeFileSync(path,'invalid');assert.throws(()=>ui.recoverInterface({repo}),/inválido/);
  writeFileSync(path,JSON.stringify({pid:2147483647,journal:null}));
  assert.equal(ui.recoverInterface({repo}).status,'recovered');assert.equal(existsSync(path),false);assert.equal(ui.interfaceStatus(repo).status,'ready');
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('SIMULATED local UI diagnostic records sanitized checks but never grants isolated delivery',async()=>{
 const {generateInterface,validateInterface}=await import('../scripts/lib/interface-generator.mjs');const repo=await fixture();
 try{
  approveBusiness(repo);generateInterface({repo});mkdirSync(join(repo,'frontend/node_modules'));
  const calls=[];const result=await validateInterface({repo,local:true,runner:async invocation=>{calls.push(invocation.args);return {code:0,stdout:'private-output-not-for-reports'};}});
  assert.equal(result.status,'passed');assert.equal(result.delivery_valid,false);assert.equal(result.isolation,'not_verified');
  assert.deepEqual(calls,[['run','build'],['run','test:browser']]);assert.ok(!readFileSync(result.report,'utf8').includes('private-output'));
  const unstable=await validateInterface({repo,local:true,runner:async()=>{writeFileSync(join(repo,'frontend/src/App.tsx'),'concurrent source');return {code:0};}});
  assert.equal(unstable.status,'blocked');assert.equal(unstable.stable,false);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('new descendant does not inherit the parent interface selection, metadata or frontend',async()=>{
 const {generationOptions}=await import('./generation-fixture.mjs');
 const {pathToFileURL}=await import('node:url');const repo=await fixture();const child=mkdtempSync(join(tmpdir(),'interface-child-'));
 try{
  const {createProject:again}=await import(pathToFileURL(join(repo,'tools/InterfaceApp.IA.Toolkit/scripts/lib/project-generator.mjs')));
  await again(generationOptions({name:'CleanChild',target:child,presentation:'console'}));
  assert.equal(existsSync(join(child,'references/interface-profile.json')),false);
  assert.equal(existsSync(join(child,'frontend')),false);
  assert.equal(JSON.parse(readFileSync(join(child,'references/technology-decision.json'))).options[0].interface,undefined);
 }finally{rmSync(repo,{recursive:true,force:true});rmSync(child,{recursive:true,force:true});}
});


test('approved UI roots cover Angular inline TS and native MAUI CSharp even with application engineer',async()=>{
 const {startTask,advanceTask}=await import('../scripts/lib/task-loop.mjs');
 const {acceptCandidate,validateCandidate}=await import('../scripts/lib/engineering-loop.mjs');
 for(const [framework,file]of [['angular','app.component.ts'],['maui','MainPage.cs']]){
  const decision=interfaceDecision(framework);const selection=decision.options[0].interface;
  selection.version=framework==='maui'?'8.0.0':'21.0.0';selection.platform=framework==='maui'?'native':'web';selection.rendering=framework==='maui'?'native':'client';selection.source_roots=['src/app'];
  const repo=await fixture(decision);
  try{
   approveBusiness(repo);mkdirSync(join(repo,'src/app'),{recursive:true});writeFileSync(join(repo,'src/app',file),'original UI');
   const delegation={schema_version:1,task_id:'inline-ui',objective:'Atualizar interface',business_context:'Contexto registrado',technical_context:framework,scope:['src/app'],out_of_scope:[],assigned_agent:'application-engineer',supporting_agents:[],required_inputs:[],expected_deliverables:['UI'],constraints:[],file_ownership:{read:['src/app'],write:['src/app']},risks:[],acceptance_criteria:['Interface funcional'],validation_commands:[],evidence_required:[],deadline_or_priority:'normal',human_gate:'none'};
   startTask({repo,delegation,phase:'business',provider:'codex'});advanceTask({repo,id:'inline-ui',expectedRevision:1,event:{type:'gate_checked'}});advanceTask({repo,id:'inline-ui',expectedRevision:2,event:{type:'gate_checked'}});
   writeFileSync(join(repo,'src/app',file),'changed inline UI');
   const state=acceptCandidate({repo,id:'inline-ui',expectedRevision:3,profile:'node-tests-v1'});
   assert.ok(state.engineering.required_reviews.includes('ux_accessibility'));
   const validated=await validateCandidate({repo,id:'inline-ui',expectedRevision:state.revision,validator:async()=>({status:'passed',isolation:'unverified',execution_mode:'host_controlled',checks:['inventory','frozen_oracles','host_controls','node-tests-v1'].map(id=>({id,code:0})),environment:{platform:'synthetic',runtime:'test'}})});
   assert.equal(validated.status,'validation_blocked');
  }finally{rmSync(repo,{recursive:true,force:true});}
 }
});

test('product UX brief requires actual direction, journeys, prototype and human reference; changes invalidate it',async()=>{
 const design=await import('../scripts/lib/interface-design.mjs');const repo=await fixture();
 try{
  assert.equal(design.initializeDesign({repo}).status,'exists');
  assert.throws(()=>design.inspectDesign(repo),/design|UX/);
  approveBusiness(repo);
  assert.equal(design.inspectDesign(repo).status,'approved');
  const path=join(repo,'references/interface-design.json');const original=readFileSync(path,'utf8');const changed=JSON.parse(original);changed.visual_direction.color=['Nova direção sem novo aceite'];writeFileSync(path,JSON.stringify(changed));assert.throws(()=>design.inspectDesign(repo),/aceite UX/);writeFileSync(path,original);
  writeFileSync(join(repo,'references/ux-prototype.html'),'changed prototype');
  assert.throws(()=>design.inspectDesign(repo),/protótipo|evidência/);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('accepted design records selected proposal as product standard and accepts local user references',async()=>{
 const {inspectDesign,designDigest}=await import('../scripts/lib/interface-design.mjs');const repo=await fixture();
 try{
  approveBusiness(repo);const path=join(repo,'references/interface-design.json');const design=JSON.parse(readFileSync(path));
  delete design.design_reference;writeFileSync(path,JSON.stringify(design));assert.throws(()=>inspectDesign(repo),/referência|padrão/);
  const prototype=design.prototypes[0];design.design_reference={proposal_id:'user-option-2',origin:'user',revision:'2',prototype_path:prototype.path,usage_rules:['Aplicar hierarquia, tipografia e componentes nas novas telas']};
  design.references=[{origin:'user',path:prototype.path,sha256:prototype.sha256,accessed_at:'2026-11-11',analysis:'Referência própria informada pelo usuário',application:'Padrão visual escolhido para o produto'}];
  writeFileSync(path,JSON.stringify(design));const approvalPath=join(repo,design.approval_reference);const approval=JSON.parse(readFileSync(approvalPath));approval.design_sha256=designDigest(design);writeFileSync(approvalPath,JSON.stringify(approval));
  const checked=inspectDesign(repo);assert.equal(checked.design_reference.origin,'user');assert.equal(checked.design_reference.proposal_id,'user-option-2');
  design.design_reference.usage_rules=['Novo padrão não aprovado'];writeFileSync(path,JSON.stringify(design));assert.throws(()=>inspectDesign(repo),/aceite UX/);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('interface gerada é verificável pelo toolkit do próprio projeto renomeado',async()=>{
 const {pathToFileURL}=await import('node:url');
 const repo=await fixture();
 try{
  const {main}=await import(pathToFileURL(join(repo,'tools/InterfaceApp.IA.Toolkit/scripts/toolkit.mjs')));
  const result=await main(['ui-status']);
  assert.equal(result.status,'ready');
  assert.equal(result.business_authorized,false);
  const meta=JSON.parse(readFileSync(join(repo,'references/interface-profile.json'),'utf8'));
  assert.equal(result.profile_sha256,meta.profile_sha256);
  assert.notEqual(meta.skill_path,'tools/InterfaceApp.IA.Toolkit/fabrica/skills/interfaceapp-interface/SKILL.md');
  assert.ok(existsSync(join(repo,'tools/InterfaceApp.IA.Toolkit/fabrica/skills/interfaceapp-interface/SKILL.md')));
  assert.match(readFileSync(join(repo,meta.skill_path),'utf8'),/tools\/InterfaceApp\.IA\.Toolkit\/fabrica\/ui\/experience-quality\.md/);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('uncertain UI container teardown preserves the transition and blocks retry or PID-only recovery',async()=>{
 const {generateInterface}=await import('../scripts/lib/interface-generator.mjs');
 const {startTask,advanceTask,recoverTask}=await import('../scripts/lib/task-loop.mjs');
 const {acceptCandidate,validateCandidate}=await import('../scripts/lib/engineering-loop.mjs');
 const repo=await fixture(), id='ui-uncertain';
 try{
  approveBusiness(repo);generateInterface({repo});
  const delegation={schema_version:1,task_id:id,objective:'Ajustar interface aprovada',business_context:'Contexto registrado',technical_context:'React',scope:['frontend'],out_of_scope:[],assigned_agent:'ui-engineer',supporting_agents:[],required_inputs:[],expected_deliverables:['Interface'],constraints:[],file_ownership:{read:['frontend'],write:['frontend']},risks:[],acceptance_criteria:['Navegação acessível'],validation_commands:[],evidence_required:[],deadline_or_priority:'normal',human_gate:'none',experience_impact:{classification:'direct',rationale:'A mudança altera navegação e feedback visível.'}};
  startTask({repo,delegation,phase:'business',provider:'codex'});
  advanceTask({repo,id,expectedRevision:1,event:{type:'gate_checked'}});
  advanceTask({repo,id,expectedRevision:2,event:{type:'gate_checked'}});
  writeFileSync(join(repo,'frontend/src/App.tsx'),readFileSync(join(repo,'frontend/src/App.tsx'),'utf8')+'\n// revised UI\n');
  const accepted=acceptCandidate({repo,id,expectedRevision:3,profile:'node-tests-v1'});
  const result=await validateCandidate({repo,id,expectedRevision:accepted.revision,validator:async()=>({status:'blocked',reason_code:'ui_cleanup_unconfirmed',execution_started:true})});
  assert.equal(result.status,'validating');assert.equal(result.attempts,1);assert.equal(result.engineering.operation.kind,'validation');
  const {taskPaths}=await import('../scripts/lib/task-loop.mjs');
  const paths=taskPaths(repo,id), transition=join(paths.root,id+'.transition.lock');
  assert.equal(existsSync(transition),true);
  await assert.rejects(()=>validateCandidate({repo,id,expectedRevision:result.revision}));
  assert.throws(()=>acceptCandidate({repo,id,expectedRevision:result.revision,profile:'node-tests-v1'}));
  // Mimic a dead controller without terminating any process.
  const state=JSON.parse(readFileSync(paths.state,'utf8'));state.engineering.operation.pid=2147483647;
  writeFileSync(paths.state,JSON.stringify(state));writeFileSync(transition,JSON.stringify({id,pid:2147483647}));
  assert.throws(()=>recoverTask({repo,id}),/encerramento Docker não comprovado/);
  assert.equal(existsSync(transition),true);
 }finally{rmSync(repo,{recursive:true,force:true});}
});

test('SDD preflight returns the actual missing React/Vite inputs before asking a product owner',async()=>{
 const {main}=await import('../scripts/toolkit.mjs');const {architectureDigest}=await import('../scripts/lib/architecture-decision.mjs');const repo=await fixture();
 try{
  approveBusiness(repo);
  const hash=v=>createHash('sha256').update(v).digest('hex'),save=(path,data)=>{const bytes=JSON.stringify(data);writeFileSync(join(repo,path),bytes);return hash(bytes)};
  const state=JSON.parse(readFileSync(join(repo,'references/project-state.json')));
  const contextHash=hash(readFileSync(join(repo,state.context_path)));
  const context=JSON.parse(readFileSync(join(repo,state.context_path)));
  const spec={schema_version:1,context_sha256:contextHash,requirements:[{id:'request',description:'Formulário acessível',context_refs:[{pointer:'/scope/0',quote:context.scope[0]}],scenarios:[{id:'request-form',given:'Um formulário',when:'Pessoa preenche',then:'A interface confirma'}]}]};
  const specHash=save('references/draft-spec.json',spec);
  const design={schema_version:1,context_sha256:contextHash,specification_sha256:specHash,architecture:['Usar apresentação selecionada'],decisions:['Preservar arquitetura aprovada'],validation_strategy:['Executar navegador e acessibilidade'],system_design:{applicability:'not_required',decision:'not_applicable',rationale:'Sem novo desenho de sistema',signals:[],components:[],flows:[],data_boundaries:[],integrations:[],failure_modes:[],quality_attributes:[],security:[],observability:[],ux_touchpoints:[],validation_strategy:[]}};
  const designHash=save('references/draft-design.json',design);
  const a=JSON.parse(readFileSync(join(repo,state.architecture_path)));
  const task={id:'form',requirement_ids:['request'],scenario_ids:['request-form'],owner:'application-engineer',read_files:['frontend/tests'],write_files:['frontend/src'],deliverables:['Formulário aprovado'],validation_commands:['Executar E2E'],test_paths:['frontend/tests/form.spec.mjs'],experience_impact:{classification:'direct',rationale:'Formulário visível',affected_journeys:['Registrar solicitação']},architecture_impact:{classification:'N1',rationale:'Interface localizada',signals:['local_change','single_module'],affected_modules:['frontend'],evidence_requirement_ids:['request'],decision_refs:[]}};
  const draft={schema_version:2,context_sha256:contextHash,specification_path:'references/draft-spec.json',specification_sha256:specHash,design_path:'references/draft-design.json',design_sha256:designHash,architecture_sha256:architectureDigest(a),objective:'Entregar formulário',scope:['Formulário'],out_of_scope:[],risks:[],consultation_paths:['references/consultation.json'],phases:[{id:'ui-phase',depends_on:[],deliverables:['Formulário'],acceptance_criteria:['Formulário acessível'],validation_commands:['Executar E2E'],tasks:[task]}]};
  const file='references/draft-plan.json';save(file,draft);
  const result=await main(['sdd-plan-check','--repo',repo,'--plan-file',file]);
  assert.equal(result.reason_code,'ui_plan_read_inputs_missing',JSON.stringify(result));
  assert.deepEqual(result.tasks,[{task_id:'form',missing_read_inputs:['frontend/index.html','frontend/package.json','frontend/package-lock.json']}]);
  task.read_files.push(...result.tasks[0].missing_read_inputs);save(file,draft);
  assert.equal((await main(['sdd-plan-check','--repo',repo,'--plan-file',file])).status,'valid');
 }finally{rmSync(repo,{recursive:true,force:true})}
});
