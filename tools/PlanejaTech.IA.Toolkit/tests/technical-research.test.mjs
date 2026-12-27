import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,linkSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import * as domain from '../scripts/lib/domain-research.mjs';
import {inspectTechnicalResearchDraft,inspectTechnicalResearchStructure,inspectTechnicalResearch,assertTechnicalReceiptMatch,verifyTechnicalResearchOnline,readTechnicalJson} from '../scripts/lib/technical-research.mjs';
import {architectureTechnologyHash} from '../scripts/lib/architecture-decision.mjs';
import {fullContext,preparationFor,digest,sourceBody,researchRequest} from './domain-fixture.mjs';
import {decisionFor} from './technology-fixture.mjs';
import {inspectTechnologyDecision} from '../scripts/lib/technology-decision.mjs';
import {createProject} from './generation-fixture.mjs';
import {inspectInterface,prepareInterface,prepareSupplementalInterface,applyInterfaceFiles,recoverInterface} from '../scripts/lib/interface-profile.mjs';
import {architectureStatus} from '../scripts/lib/architecture-inspection.mjs';
import {syncGraph} from '../scripts/lib/traceability-sync.mjs';
import {main} from '../scripts/toolkit.mjs';
const url='https://react.dev/learn/thinking-in-react',today=()=>new Date().toISOString().slice(0,10),hash=o=>digest(JSON.stringify(o));
function inputs(){
 const context=fullContext, preparation=preparationFor(context), decision=decisionFor(context);
 decision.approval={status:'proposed',source_reference:null};decision.research_mode='supplemental-v1';decision.options[0].source_urls.push(url);
 decision.research.push({url,status:'consulted',accessed_at:'2026-11-10',findings:'Fixture local de pesquisa de interface.'});
 decision.options[0].interface={platform:'web',framework:'react-vite',version:'19.3.1',rendering:'client',source_roots:['frontend'],component_library:'none',style_strategy:'css',design_system:'Fixture',targets:['Local'],accessibility:['Teclado'],validation:['E2E'],source_urls:[url]};
 const source={...structuredClone(preparation.sources[0]),id:'react-tech',url,title:'React',required:true};delete source.receipt;
 const technicalResearch={schema_version:1,context_sha256:decision.context_sha256,technology_sha256:architectureTechnologyHash(decision),sources:[source],coverage:[{topic:'Interface',rationale:'Origem técnica selecionada',source_ids:[source.id]}],synthesis:[{topic:'Interface',kind:'external_finding',finding:'Fixture de interface',source_ids:[source.id]}]};
 return {context,preparation,decision,technicalResearch};
}
// This fixture is intentionally non-production. It tests pure shape and
// integrity, not real network, and must always fail the production gate.
function synthetic(input=inputs()){
 const x=structuredClone(input),packet=x.technicalResearch;
 delete packet.verification;
 for(const source of packet.sources)source.receipt={final_url:source.url,accessed_at:today(),content_sha256:digest(sourceBody),bytes:Buffer.byteLength(sourceBody)};
 const {source_map}=inspectTechnicalResearchDraft(x,{requireReceipts:true});
 packet.verification={preparation_sha256:hash(packet),transport:'synthetic-test-v1',transport_sha256:digest('synthetic fixture only'),revalidated_at:today(),source_map,observations:packet.sources.map(s=>({id:s.id,receipt:structuredClone(s.receipt)}))};
 return x;
}
function approval(x,repo,{explicit=true}={}){
 mkdirSync(join(repo,'references'),{recursive:true});
 const evidence='Synthetic test fixture, not owner approval.'+(explicit?'\ntechnology_sha256: '+architectureTechnologyHash(x.decision)+'\ntechnical_research_sha256: '+hash(x.technicalResearch)+'\n':'');
 writeFileSync(join(repo,'references/aceite-tecnologia.md'),evidence);
 x.decision.approval={status:'approved',source_reference:'references/aceite-tecnologia.md',technical_research_sha256:hash(x.technicalResearch),source_reference_sha256:digest(evidence)};
}
function legacyDecision(x){
 const legacy=decisionFor(x.context),uiUrl=x.preparation.sources[1].url;
 legacy.options[0].source_urls.push(uiUrl);legacy.research.push({url:uiUrl,accessed_at:'2026-11-10',status:'consulted',findings:'Fixture accessibility'});
 legacy.options[0].interface={...x.decision.options[0].interface,source_urls:[uiUrl]};
 return legacy;
}
test('pure supplemental structure verifies map, but synthetic evidence cannot satisfy production gate',()=>{
 const x=synthetic(),before=JSON.stringify(x.preparation),shape=inspectTechnicalResearchStructure(x);
 assert.equal(shape.status,'structure_only');assert.equal(shape.transport,'synthetic-test-v1');assert.equal(shape.business_authorized,false);assert.equal(shape.source_map.length,2);
 assert.throws(()=>domain.verifyTechnologySources(x.decision,x.preparation,{context:x.context,technicalResearch:x.technicalResearch}),/não produtivo/);
 assert.throws(()=>domain.verifyTechnologySources(x.decision,x.preparation),/comprovante/i);assert.equal(JSON.stringify(x.preparation),before);
});
test('pure source map rejects digest, duplicate ID/URL, stale context/decision, unreserved alias and missing evidence',()=>{
 const x=synthetic(),check=y=>inspectTechnicalResearchStructure(y);let y=structuredClone(x);
 y.technicalResearch.sources[0].receipt.content_sha256='a'.repeat(64);assert.throws(()=>check(y));
 y=structuredClone(x);y.preparation.sources.push({...y.technicalResearch.sources[0]});assert.throws(()=>check(y));
 y=structuredClone(x);y.decision.drivers.push('new driver');assert.throws(()=>check(y));
 y=structuredClone(x);y.context={...y.context,problem:'Other local problem'};assert.throws(()=>check(y));
 y=structuredClone(x);y.technicalResearch.verification.source_map[0].origin='technical';assert.throws(()=>check(y));
 y=structuredClone(x);delete y.technicalResearch.sources[0].receipt;assert.throws(()=>check(y));
 y=inputs();const alias='https://learn.microsoft.com/en-us/%61spnet/core/';y.decision.options[0].source_urls[1]=alias;y.decision.options[0].interface.source_urls=[alias];y.decision.research.at(-1).url=alias;y.technicalResearch.sources[0].url=alias;y.technicalResearch.technology_sha256=architectureTechnologyHash(y.decision);assert.throws(()=>inspectTechnicalResearchDraft(y),/duplicada|ambígua/i);
});
test('pure source evidence rejects final URL collision, content/redirect drift and private redirect; synthetic low-level transport only',async()=>{
 const x=synthetic(),s=x.technicalResearch.sources[0],y=structuredClone(x);y.technicalResearch.sources[0].receipt.final_url=x.preparation.sources[0].url;
 assert.throws(()=>inspectTechnicalResearchDraft(y,{requireReceipts:true}),/ambígua|duplicada/);
 assert.throws(()=>assertTechnicalReceiptMatch(s,{...s.receipt,final_url:'https://react.dev/other'}),/mudou/);
 assert.throws(()=>assertTechnicalReceiptMatch(s,{...s.receipt,content_sha256:'b'.repeat(64)}),/mudou/);
 await assert.rejects(()=>domain.consult(s,()=>({status:302,location:'https://127.0.0.1/hidden'})),/público/);
});
test('12 domain plus six technical structural fixture passes, 13 per packet rejected, domain untouched',()=>{
 const x=inputs(),template=structuredClone(x.preparation.sources[0]);
 for(let i=0;i<10;i++){const s={...structuredClone(template),id:'domain-'+i,url:'https://www.w3.org/domain/'+i};s.receipt.final_url=s.url;x.preparation.sources.push(s);x.preparation.coverage.push({topic:'Domain '+i,rationale:'Fixture',source_ids:[s.id]});}
 for(let i=0;i<5;i++){const s={...structuredClone(x.technicalResearch.sources[0]),id:'tech-'+i,url:'https://react.dev/learning/'+i};x.technicalResearch.sources.push(s);x.technicalResearch.coverage.push({topic:'Technical '+i,rationale:'Fixture',source_ids:[s.id]});x.technicalResearch.synthesis.push({topic:'Technical '+i,kind:'external_finding',finding:'Fixture only',source_ids:[s.id]});x.decision.options[0].source_urls.push(s.url);x.decision.research.push({url:s.url,status:'consulted',accessed_at:'2026-11-10',findings:'Fixture only'});}
 x.technicalResearch.technology_sha256=architectureTechnologyHash(x.decision);
 const before=JSON.stringify(x.preparation),packet=synthetic(x);assert.equal(packet.preparation.sources.length,12);assert.equal(packet.technicalResearch.sources.length,6);assert.equal(inspectTechnicalResearchStructure(packet).status,'structure_only');assert.equal(JSON.stringify(x.preparation),before);
 const extra={...structuredClone(template),id:'domain-extra',url:'https://www.w3.org/domain/extra'};extra.receipt.final_url=extra.url;x.preparation.sources.push(extra);x.preparation.coverage.push({topic:'Domain extra',rationale:'Fixture',source_ids:[extra.id]});assert.throws(()=>inspectTechnicalResearchDraft(x),/12 fontes/);
 const y=inputs();y.technicalResearch.sources=Array.from({length:13},(_,i)=>({...y.technicalResearch.sources[0],id:'source-'+i,url:'https://react.dev/source/'+i}));assert.throws(()=>inspectTechnicalResearchDraft(y),/quantidade/);
});
test('production collect, revalidate and online verification refuse injected request before any call; synthetic marker rejected offline',async()=>{
 const x=inputs(),s=synthetic();let calls=0;const request=()=>{calls++;return researchRequest();};
 await assert.rejects(()=>domain.collectTechnicalResearch({...x,request}),/injeção/);
 await assert.rejects(()=>domain.revalidateTechnicalResearch({...s,request}),/injeção/);
 await assert.rejects(()=>verifyTechnicalResearchOnline({...s,request}),/injeção/);
 await assert.rejects(()=>verifyTechnicalResearchOnline(s),/não produtivo/);
 assert.equal(calls,0);
});
test('CLI supplemental synthetic record blocked read-only; injected collect output never written',async()=>{
 const x=synthetic(),repo=mkdtempSync(join(tmpdir(),'tech-cli-'));
 try{
  for(const [n,v]of Object.entries({context:x.context,decision:x.decision,preparation:x.preparation,technical:x.technicalResearch}))writeFileSync(join(repo,n+'.json'),JSON.stringify(v));
  const args=['--context-file',join(repo,'context.json'),'--decision-file',join(repo,'decision.json'),'--preparation-file',join(repo,'preparation.json'),'--technical-research-file',join(repo,'technical.json')];
  let calls=0;const request=()=>{calls++;throw Error('must not use network')};
  await assert.rejects(()=>main(['technical-research-check',...args],{researchRequest:request}),/não produtivo/);
  const output=join(repo,'out.json');
  await assert.rejects(()=>main(['technical-research-collect',...args,'--output',output],{researchRequest:request}),/injeção/);
  assert.equal(calls,0);assert.equal(existsSync(output),false);
 }finally{rmSync(repo,{recursive:true,force:true});}
});
test('explicit approval hashes required, and approved synthetic packet cannot authorize new product',async()=>{
 const x=synthetic(),root=mkdtempSync(join(tmpdir(),'tech-generate-')),repo=join(root,'product');
 try{
  approval(x,root,{explicit:false});assert.throws(()=>inspectTechnologyDecision({...x,repo:root,requireApproval:true}),/aceite/);
  approval(x,root);assert.throws(()=>inspectTechnologyDecision({...x,repo:root,requireApproval:true}),/não produtivo/);
  let requests=0;await assert.rejects(()=>createProject({name:'TechSupplement',target:repo,decisionRepo:root,context:x.context,technologyDecision:x.decision,preparation:x.preparation,technicalResearch:x.technicalResearch,provider:'codex',researchRequest:()=>{requests++;return researchRequest();}}),/não produtivo/);
  assert.equal(requests,0);assert.equal(existsSync(repo),false);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('actual legacy UI remains functional; synthetic supplemental dry-run/apply rejected, domain and state unchanged',async()=>{
 const x=synthetic(),root=mkdtempSync(join(tmpdir(),'tech-evolution-')),repo=join(root,'product');
 try{
  await createProject({name:'TechEvolution',target:repo,decisionRepo:root,context:x.context,technologyDecision:legacyDecision(x),preparation:x.preparation,provider:'codex'});
  assert.equal(inspectInterface(repo).selection.framework,'react-vite');assert.equal(prepareInterface({repo,dryRun:true}).status,'unchanged');
  const p=rel=>join(repo,rel),files=['references/project-state.json','references/domain-preparation.json','references/domain-specialist.json','references/capability-recommendations.md','references/interface-profile.json'],before=Object.fromEntries(files.map(f=>[f,readFileSync(p(f))]));
  approval(x,repo);writeFileSync(p('references/technology-decision.json'),JSON.stringify(x.decision,null,2)+'\n');
  assert.throws(()=>prepareInterface({repo,technicalResearch:x.technicalResearch}),/suplementar explícita/);
  await assert.rejects(()=>prepareSupplementalInterface({repo,technicalResearch:x.technicalResearch,dryRun:true}),/não produtivo/);
  await assert.rejects(()=>prepareSupplementalInterface({repo,technicalResearch:x.technicalResearch}),/não produtivo/);
  for(const f of files)assert.deepEqual(readFileSync(p(f)),before[f]);assert.equal(existsSync(p('references/technical-research')),false);
  assert.equal(architectureStatus({repo}).status,'blocked');
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('R2 generator rejects approval drift during existing domain research without creating destination',async()=>{
 const root=mkdtempSync(join(tmpdir(),'tech-approval-race-')),target=join(root,'destination'),decision=decisionFor(fullContext);
 try{
  mkdirSync(join(root,'references'));const evidence=join(root,decision.approval.source_reference);writeFileSync(evidence,'Synthetic original approval.');
  await assert.rejects(()=>createProject({name:'TechDrift',target,decisionRepo:root,context:fullContext,technologyDecision:decision,preparation:preparationFor(fullContext),provider:'codex',researchRequest:()=>{writeFileSync(evidence,'Synthetic changed approval.');return researchRequest();}}),/aceite.*alterado|diverg/i);
  assert.equal(existsSync(target),false);assert.equal(readFileSync(evidence,'utf8'),'Synthetic changed approval.');
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('R2 unchanged intended output tampered during transaction causes rollback of changed output',()=>{
 const repo=mkdtempSync(join(tmpdir(),'tech-output-race-'));
 try{
  const f=n=>join(repo,n);writeFileSync(f('packet.json'),'packet');writeFileSync(f('profile.json'),'before');
  const files=new Map([['packet.json','packet'],['profile.json','after']]),get=files.get.bind(files);
  files.get=n=>{if(n==='profile.json')writeFileSync(f('packet.json'),'tampered');return get(n);};
  assert.throws(()=>applyInterfaceFiles({repo,files,oldFiles:[{path:'profile.json',sha256:digest('before')}],inputHashes:[['packet.json',digest('packet')]]}),/alterad|conflito/i);
  assert.equal(readFileSync(f('profile.json'),'utf8'),'before');assert.equal(readFileSync(f('packet.json'),'utf8'),'tampered');
 }finally{rmSync(repo,{recursive:true,force:true});}
});
test('R2 rollback conflict retains recovery lock instead of allowing another writer',()=>{
 const repo=mkdtempSync(join(tmpdir(),'tech-rollback-race-'));
 try{
  const p=join(repo,'profile.json');writeFileSync(p,'old');const files=new Map([['profile.json','new']]);files.get=()=>{writeFileSync(p,'concurrent change');throw Error('synthetic write failure');};
  assert.throws(()=>applyInterfaceFiles({repo,files,oldFiles:[{path:'profile.json',sha256:digest('old')}]}),/recupera/i);
  assert.equal(existsSync(join(repo,'.scratch/interface.lock')),true);assert.equal(readFileSync(p,'utf8'),'concurrent change');
 }finally{rmSync(repo,{recursive:true,force:true});}
});
test('interface transaction refuses stale watched inputs even if unchanged/dry run',()=>{
 const repo=mkdtempSync(join(tmpdir(),'tech-watch-'));
 try{
  writeFileSync(join(repo,'evidence.json'),'changed');writeFileSync(join(repo,'profile.json'),'old');
  const input={repo,files:new Map([['profile.json','old']]),oldFiles:[{path:'profile.json',sha256:digest('old')}],inputHashes:[['evidence.json',digest('before')]]};
  assert.throws(()=>applyInterfaceFiles({...input,dryRun:true}),/insumos/);assert.throws(()=>applyInterfaceFiles(input),/insumos/);assert.equal(existsSync(join(repo,'.scratch')),false);
 }finally{rmSync(repo,{recursive:true,force:true});}
});
test('bounded technical read rejects hardlink/symlink, with explicit host diagnostic',t=>{
 const root=mkdtempSync(join(tmpdir(),'tech-path-')),p=join(root,'packet.json'),alias=join(root,'alias.json');
 try{
  writeFileSync(p,'{}');
  try{linkSync(p,alias);assert.throws(()=>readTechnicalJson(p),/arquivo inválido/i);rmSync(alias);}catch(error){if(!['EPERM','EACCES','ENOTSUP'].includes(error.code))throw error;t.diagnostic('hardlink creation denied by host');}
  try{symlinkSync(p,alias);assert.throws(()=>readTechnicalJson(alias),/link/i);}catch(error){if(!['EPERM','EACCES','ENOTSUP'].includes(error.code))throw error;t.diagnostic('symlink creation denied by host');}
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('recovery of applied transaction requires matching intended outputs and watched inputs',t=>{
 const repo=mkdtempSync(join(tmpdir(),'tech-recovery-'));
 try{
  const child=spawnSync(process.execPath,['-e',''],{stdio:'ignore'});assert.equal(child.status,0);
  try{process.kill(child.pid,0);t.skip('cannot certify fixture PID terminated');return;}catch(error){if(error.code!=='ESRCH'){t.skip('cannot check terminated writer PID');return;}}
  const p=rel=>join(repo,rel),dir=p('.scratch/adoptions/interface-research'),lock=p('.scratch/interface.lock');
  mkdirSync(dir,{recursive:true});mkdirSync(p('references/technical-research'),{recursive:true});
  const item='references/technical-research/fixture.json';writeFileSync(p(item),'applied');writeFileSync(p('evidence.json'),'changed');writeFileSync(p('unchanged-output.json'),'tampered');
  writeFileSync(join(dir,'journal.json'),JSON.stringify({version:1,repo,status:'applied',operations:[{path:item,before:null,after:digest('applied')}],inputHashes:[['evidence.json',digest('before')]],intendedOutputs:[{path:item,sha256:digest('applied')},{path:'unchanged-output.json',sha256:digest('stable')}]}));
  writeFileSync(lock,JSON.stringify({pid:child.pid,journal:'.scratch/adoptions/interface-research/journal.json'}));
  assert.throws(()=>recoverInterface({repo}),/saídas alteradas/);assert.equal(existsSync(lock),true);
  writeFileSync(p('unchanged-output.json'),'stable');assert.throws(()=>recoverInterface({repo}),/insumos alterados/);assert.equal(existsSync(lock),true);
  writeFileSync(p('evidence.json'),'before');assert.equal(recoverInterface({repo}).status,'recovered');assert.equal(existsSync(lock),false);assert.equal(readFileSync(p(item),'utf8'),'applied');
 }finally{rmSync(repo,{recursive:true,force:true});}
});
test('R2 graph resync rejects tampered approval and preserves graph bytes',()=>{
 // Deliberately forged local packet is used ONLY to reach this negative graph
 // branch; it is never presented to productive collection, technology or UI gate.
 const x=synthetic(),repo=mkdtempSync(join(tmpdir(),'tech-graph-negative-'));
 try{
  x.technicalResearch.verification.transport='guarded-https-v1';approval(x,repo);
  const sha=hash(x.technicalResearch),path='references/technical-research/'+sha+'.json';mkdirSync(join(repo,'references/technical-research'));
  for(const [f,v]of Object.entries({'references/business-context.json':x.context,'references/project-state.json':{context_path:'references/business-context.json',technology_decision_path:'references/technology-decision.json',technical_research_path:path,technical_research_sha256:sha,plan_path:null},'references/technology-decision.json':x.decision,[path]:x.technicalResearch,'references/traceability-graph.json':{schema_version:1,nodes:[],edges:[]}}))writeFileSync(join(repo,f),JSON.stringify(v));
  const graph=join(repo,'references/traceability-graph.json'),before=readFileSync(graph);
  writeFileSync(join(repo,x.decision.approval.source_reference),'Synthetic changed approval.');
  const result=syncGraph({repo,acceptChanges:true});assert.equal(result.status,'blocked');assert.ok(result.errors.some(e=>e.code==='technical_approval_reference_mismatch'));assert.deepEqual(readFileSync(graph),before);
 }finally{rmSync(repo,{recursive:true,force:true});}
});
import {captureTechnicalResearchInputs} from '../scripts/lib/technical-research.mjs';
test('R3 asynchronous await boundary cannot mutate captured context, decision, domain receipts or technical work',async()=>{
 const x=synthetic(),captured=captureTechnicalResearchInputs(x),before=hash(x);
 await Promise.resolve().then(()=>{
  x.context.problem='Mutated fictional context';
  x.decision.drivers.push('Caller mutation');
  x.preparation.sources[0].receipt.content_sha256='c'.repeat(64);
  x.technicalResearch.sources[0].receipt.content_sha256='d'.repeat(64);
 });
 assert.equal(hash(captured),before);
 assert.notEqual(hash(x),before);
});
