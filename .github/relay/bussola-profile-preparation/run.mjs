import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const [model,relay,out]=process.argv.slice(2);
const h=b=>createHash('sha256').update(b).digest('hex'),hash=v=>h(JSON.stringify(v));
const tech='8c7f93d64370bb0a789c8292b8096997db7bb3a169faa5d0916b86f0027570b5',packet='791f5ce36cd304935ee44458886853764e51c249c960e3705def94fc544c7119';
const expected=JSON.parse(fs.readFileSync(path.join(relay,'candidate-inventory.json'),'utf8'));
const report={schema:'bussola-isolated-profile-v1',classification:'authorized_isolated_profile_only',technology_sha256:tech,technical_research_sha256:packet,product_activation:false,business_authorized:false,provider_invoked:false,product_source_changed:false,steps:[],result:'blocked',artifacts:{}};
let phase='preflight';
const need=(c,s='contract_mismatch')=>{if(!c)throw Object.assign(new Error('blocked'),{safe:s});};
const known=new Set(['input_mismatch','contract_mismatch','source_changed','network_blocked','source_unavailable','command_failed','timeout','unexpected_write','profile_not_ready','unsafe_output']);
const names=['tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-interface-contextual/SKILL.md','.agents/skills/planejatech-interface-contextual/SKILL.md','references/interface-validation-plan.json','references/interface-profile.json','references/technical-research/'+packet+'.json','references/project-state.json'];
function inventory(){
 const map={};let total=0;function walk(dir,rel=''){for(const name of fs.readdirSync(dir).sort()){const n=rel?rel+'/'+name:name;if(n==='.scratch'||n.startsWith('.scratch/'))continue;const p=path.join(dir,name),s=fs.lstatSync(p);need(!s.isSymbolicLink(),'unsafe_output');if(s.isDirectory())walk(p,n);else{need(s.isFile()&&s.size<=32*1024*1024,'unsafe_output');total+=s.size;need(total<=128*1024*1024,'unsafe_output');map[n]=h(fs.readFileSync(p));}}}walk(model);return Object.fromEntries(Object.entries(map).sort(([a],[b])=>a.localeCompare(b,'en')));
}
function same(a,b){return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]);}
function classify(s){if(/proxy|rota de pesquisa/i.test(s))return 'network_blocked';if(/mudou entre consultas|mudou; colete/i.test(s))return 'source_changed';if(/DNS|HTTPS falhou|indisponível|redirecionamento/i.test(s))return 'source_unavailable';return 'command_failed';}
function cli(label,args,negative=false){phase=label;const p=spawnSync(process.execPath,[path.join(model,'tools/PlanejaTech.IA.Toolkit/scripts/toolkit.mjs'),...args],{cwd:model,encoding:'utf8',timeout:180000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});const row={label,exit:Number.isInteger(p.status)?p.status:null,status:'blocked'};report.steps.push(row);if(negative)need(p.status===2,'contract_mismatch');else need(p.status===0&&!p.error,p.error?.code==='ETIMEDOUT'?'timeout':classify(String(p.stderr??'')));let v;try{v=JSON.parse(p.stdout)}catch{need(false,'unsafe_output')}row.status=negative?'expected_rejected':'observed';row.official_status=v.status;return v;}
function read(n){return JSON.parse(fs.readFileSync(path.join(model,n),'utf8'));}
try{
 need(process.version==='v24.24.0'&&!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN,'input_mismatch');const before=inventory();need(Object.keys(before).length===775&&same(before,expected),'input_mismatch');report.before_count=775;report.before_state_sha256=before['references/project-state.json'];report.before_graph_sha256=before['references/traceability-graph.json'];const p=path.join(relay,'technical-revalidated.json');need(h(fs.readFileSync(p))==='d61b05463d66e2f133dfad648f8d6e8d4ca81c20aa729947743f6db68d18874d','input_mismatch');
 need(before['references/technology-decision.json']==='7e747bbb1a718a7bcd703e03da070855a1745f6b03c52d09286aa4daa5a5d539'&&before['references/approvals/bussola-technology-supplement-r2.md']==='2f05f3121bf73242f32925c418b9b98ab0342288d8bc00fa61989a3caec8b271','input_mismatch');
 const oldState=read('references/project-state.json');
 const args=['ui-prepare','--repo',model,'--technical-research-file',p];
 const dry=cli('profile_dry_run',[...args,'--dry-run']);need(dry.status==='planned'&&dry.files.length===6&&dry.files.every(n=>names.includes(n))&&same(before,inventory()));
 const done=cli('profile_apply',args);need(done.status==='prepared'&&done.files.length===6&&done.files.every(n=>names.includes(n)));
 const after=inventory();const changes=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>before[k]!==after[k]);need(changes.length===6&&changes.every(n=>names.includes(n)),'unexpected_write');
 const state=read('references/project-state.json');need(JSON.stringify(state)===JSON.stringify({...oldState,technical_research_path:'references/technical-research/'+packet+'.json',technical_research_sha256:packet})&&state.external_actions_authorized===false,'unexpected_write');
 need(after['references/traceability-graph.json']===before['references/traceability-graph.json']&&after['references/domain-preparation.json']===before['references/domain-preparation.json']&&after['references/domain-specialist.json']===before['references/domain-specialist.json']&&after['references/capability-recommendations.md']===before['references/capability-recommendations.md'],'unexpected_write');
 const ui=cli('profile_status',['ui-status','--repo',model]);need(ui.status==='ready'&&ui.business_authorized===false,'profile_not_ready');report.profile_sha256=ui.profile_sha256;
 const cap=cli('capability_status',['capability-status','--repo',model]);need(cap.status==='current');
 const consultations=Object.keys(before).filter(n=>n.startsWith('references/domain-consultations/bap-')&&n.endsWith('.json'));need(consultations.length===10);
 for(const n of consultations){const v=cli('consultation_check_'+path.basename(n,'.json'),['consultation-check','--repo',model,'--file',path.join(model,n)]);need(v.status==='ready');}
 const graph=cli('historical_graph_blocked',['graph','validate','--repo',model],true);need(graph.status==='blocked');
 need(same(after,inventory()),'unexpected_write');
 const j=JSON.parse(fs.readFileSync(done.journal,'utf8'));need(j.status==='applied'&&j.operations.length===6&&j.inputHashes.length>0&&j.intendedOutputs.length>=6,'contract_mismatch');
 report.journal={status:j.status,operations:j.operations.length,input_hashes:j.inputHashes.length,intended_outputs:j.intendedOutputs.length,sha256:h(fs.readFileSync(done.journal))};
 report.after_count=Object.keys(after).length;report.protected_count=Object.keys(before).length-5;report.after_state_sha256=after['references/project-state.json'];report.after_graph_sha256=after['references/traceability-graph.json'];report.consultations_ready=10;report.graph_historical_still_blocked=true;report.changed_paths=changes;
 for(const n of names){const b=fs.readFileSync(path.join(model,n));need(h(b)===after[n]&&b.length<=131072,'unsafe_output');const fn='output__'+n.replaceAll('/','__');fs.writeFileSync(path.join(out,fn),b,{flag:'wx',mode:0o600});report.artifacts[fn]={path:n,sha256:h(b),bytes:b.length};}
 report.result='profile_prepared_isolated_no_business';
}catch(e){report.failure={phase,reason:known.has(e?.safe)?e.safe:'command_failed'};}
finally{fs.writeFileSync(path.join(out,'status.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});}
process.exitCode=report.result==='profile_prepared_isolated_no_business'?0:2;
