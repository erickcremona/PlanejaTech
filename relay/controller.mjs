import fs from 'node:fs';import path from 'node:path';import cp from 'node:child_process';import {pathToFileURL,fileURLToPath} from 'node:url';
import {sha,need,bytes,pin,regular,verifyTree,parseGitTreeRows,parseGitBatch,compareCollected,verifyPendingState,safeRel,evidenceAllowlist} from './checks.mjs';
import {verifyGuard,PARAM_SHA} from './guard.mjs';
const ID='planeja-bussola-public-raw-r3-remote',D='references/current-bussola-r3-draft.json',P='references/current-bussola-r3-collected.json',C='references/domain-preparation.json',S='references/project-state.json',R='references/capability-recommendations.md',H='references/domain-specialist.json';
const SKILL='tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md',ADAPTER='.agents/skills/planejatech-especialista-dominio/SKILL.md';

function native(cmd,args,maxBuffer=2*1024*1024,timeout=120000){return cp.execFileSync(cmd,args,{maxBuffer,timeout,windowsHide:true,stdio:['ignore','pipe','pipe']});}
function git(dir,...args){return native('git',['-C',dir,...args]).toString('utf8').trim();}
function archive(checkout,ref,lab,name,pinInfo){
 need(git(checkout,'rev-parse','HEAD')===ref,'checkout_pin');
 const rows=parseGitTreeRows(native('git',['-C',checkout,'ls-tree','-r','-z','--full-tree',ref]),pinInfo.files);
 // Raw object bytes avoid platform-specific archive/autocrlf conversion.
 const raw=cp.execFileSync('git',['-C',checkout,'cat-file','--batch'],{input:Buffer.from(rows.map(r=>r.id+'\n').join('')),maxBuffer:100*1024*1024,timeout:120000,windowsHide:true,stdio:['pipe','pipe','pipe']});
 const material=parseGitBatch(raw,rows),target=path.join(lab,name);fs.mkdirSync(target);
 for(const f of material){const p=path.join(target,...f.path.split('/'));fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,f.bytes,{flag:'wx'});}
 const real=fs.realpathSync(target);verifyTree(real,pinInfo.files,pinInfo.canonical_inventory_sha256);return real;
}
function showBlob(checkout,ref,p,blob,hash){
 need(git(checkout,'rev-parse','HEAD')===ref&&git(checkout,'rev-parse',ref+':'+p)===blob,'prior_blob_pin');
 return pin(native('git',['-C',checkout,'show',ref+':'+p],256*1024,30000),hash,'prior_raw_pin');
}
function json(b){return JSON.parse(b.toString('utf8'));}
function picked(v,keys){return Object.fromEntries(keys.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));}
function flags(v){need(v.approval===false&&v.business_authorized===false&&v.execution_authorized===false&&v.gate_effect==='none','unexpected_authority');}
function ownDir(parent,name){const d=path.join(parent,name);need(!fs.existsSync(d),'preexisting_directory');fs.mkdirSync(d);need(fs.realpathSync(d)===d,'new_directory_reparse');return d;}
async function run(){
 const [rootArg,manifest]=process.argv.slice(2);need(rootArg&&manifest&&process.argv.length===4,'usage');
 const root=fs.realpathSync(rootArg),temp=fs.realpathSync(process.env.RUNNER_TEMP);const initial=verifyGuard(root,manifest),out=ownDir(temp,'bussola-public-raw-r3-evidence'),lab=ownDir(temp,'bussola-public-raw-r3-isolated-20261228');let stage='guard',source,manager,ctl,integrity=false,cleanup=false,total=0,summary={status:'blocked_or_inconclusive',stage,reason_code:'unspecified',approval:false,business_authorized:false,execution_authorized:false,gate_effect:'none',network:'not_attempted',source_files:724,model_files:460,independent_review_required:true,source_scope:'public_main_only',private_candidate_included:false,transfer_to_private_candidate_authorized:false};
 const written=new Set();
 function evidence(name,data){need(evidenceAllowlist.has(name)&&!written.has(name)&&safeRel(name)&&Buffer.isBuffer(data)&&data.length>0&&data.length<=256*1024&&total+data.length<=2*1024*1024,'evidence_bound');const p=path.join(out,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data,{flag:'wx'});total+=data.length;written.add(name);}
 const ev=(n,o)=>evidence(n,bytes(o));
 const copy=(n,alias=n)=>evidence('managed/'+alias,regular(path.join(ctl,n),256*1024));
 const params=json(pin(regular(path.join(root,'relay','public-parameters.json')),PARAM_SHA,'parameters_pin'));
 need(params.historical_receipts.length===12&&sha(Buffer.from(JSON.stringify(params.historical_receipts)))==='dad29d6dd0840b652bb153475d19459c779f3dae28a4afa96d5788030ab89cc9','prior_receipt_pin');
 const initialSource=()=>verifyTree(source,params.source.files,params.source.canonical_inventory_sha256);
 const initialModel=()=>verifyTree(manager,params.model.files,params.model.canonical_inventory_sha256,{excluded:['.integratech']});
 const verifyAfter=()=>{initialSource();initialModel();};
 const mark=s=>{stage=s;summary.stage=s;};
 function saveManagedState(alias){const st=regular(path.join(ctl,S));verifyPendingState(json(st));evidence('managed/references/'+alias,st);return json(st);}
 ev('guard.json',initial);
 try{
  mark('public_source_raw_blobs');source=archive(path.join(root,'.relay-inputs','source'),params.source.commit,lab,'source',params.source);mark('public_model_raw_blobs');manager=archive(path.join(root,'.relay-inputs','model'),params.model.commit,lab,'manager',params.model);verifyAfter();
  mark('public_input_reconstruction');const old=path.join(root,'.relay-inputs','prior');
  const cx=showBlob(old,params.public_input.commit,params.public_input.context_path,'d4192b406c3cf24272df202d54268df20a935a63',params.public_input.context_sha256);
  const raw=showBlob(old,params.public_input.commit,params.public_input.previous_prep_path,'ea3a6d2d48de6c8dae3100399a02bf4e5dca82b1',params.public_input.previous_prep_sha256);
  const draft=json(raw);need(draft.sources.length===12&&draft.sources.every(q=>q.required===true&&!q.receipt),'prior_declarations');
  draft.capability_recommendations=params.current_capability_recommendations;const db=pin(bytes(draft),params.public_input.draft_sha256,'draft_raw_pin');
  need(sha(Buffer.from(JSON.stringify(draft)))===params.public_input.draft_semantic_sha256,'draft_semantic_pin');
  const contextFile=path.join(lab,'public-context.json');fs.writeFileSync(contextFile,cx,{flag:'wx'});
  // The current model is public, exact and independently checked. No request/test injection.
  const T=path.join(manager,'tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs');const {main}=await import(pathToFileURL(T));process.chdir(manager);
  const call=(cmd,...args)=>main([cmd,...args]);const selected=(cmd,...args)=>call(cmd,'--project',ID,...args);
  ctl=path.join(manager,'.integratech','projects',ID);need(!fs.existsSync(ctl),'preexisting_management');
  mark('attach_dry_run');const attachArgs=['--id',ID,'--source',source,'--name','PlanejaTech','--provider','codex','--context-file',contextFile];need((await call('attach-project',...attachArgs,'--dry-run')).status==='planned','attach_dry');verifyAfter();
  mark('attach_official');need((await call('attach-project',...attachArgs)).status==='attached','attach');verifyAfter();
  pin(regular(path.join(ctl,'references/business-context.json')),params.public_input.context_sha256,'attached_context');
  const before=saveManagedState('project-state-before.json');need(before.specialist_path===null,'preexisting_specialist');
  const link=regular(path.join(ctl,'project-link.json')),linkObj=json(link);need(Object.keys(linkObj).length===5&&linkObj.mode==='attached'&&linkObj.id===ID&&linkObj.source_root===source&&sha(link)===before.source_binding_sha256,'attached_link');
  copy('project-link.json');copy('project.json');copy('references/business-context.json');
  fs.writeFileSync(path.join(ctl,D),db,{flag:'wx'});copy(D);
  mark('current_capability_check');const c=await selected('current-capability-check','--preparation-file',D);
  need(c.status==='needs_review'&&c.not_assessed===1&&c.deferred===1&&c.preparation_sha256===params.public_input.draft_sha256&&c.preparation_semantic_sha256===params.public_input.draft_semantic_sha256&&c.context_raw_sha256===params.public_input.context_sha256&&c.source_binding_sha256===before.source_binding_sha256,'current_preflight');flags(c);ev('current-capability-check.json',c);
  mark('offline_diagnose');const off=await selected('research-diagnose','--preparation-file',D,'--offline');
  need(off&&off.status==='inputs_valid'&&off.network==='not_checked'&&off.sources.length===12&&off.sources.every(s=>s.status==='not_checked'&&s.required)&&off.approval===false,'offline_inputs');ev('research-diagnose-offline.json',off);
  mark('research_route');const {inspectResearchRoute}=await import(pathToFileURL(path.join(path.dirname(T),'lib/domain-research.mjs')));const route=inspectResearchRoute();ev('route.json',route);
  need(route.reason_code==='research_network_not_checked'&&!Object.entries(process.env).some(([k,v])=>/^(http|https|all)_proxy$/i.test(k)&&v),'research_proxy_unverified');verifyAfter();
  mark('online_diagnose');summary.network='attempted';const net=await selected('research-diagnose','--preparation-file',D);ev('research-diagnose-online.json',net);
  need(net.status==='observed'&&net.network==='attempted'&&net.sources.length===12&&net.sources.every(s=>s.status==='accessible'&&s.required)&&net.approval===false,'source_unavailable');
  mark('collect_once');const col=await selected('research-collect','--preparation-file',D,'--output',P);
  need(col.status==='collected'&&col.current_binding==='structural_match_only','collect');flags(col);ev('research-collect.json',col);
  mark('compare_historical_receipts');const collectedRaw=regular(path.join(ctl,P)),companionRaw=regular(path.join(ctl,P+'.capability-binding.json'));const collected=json(collectedRaw);const cmp=compareCollected(draft,collected,params.historical_receipts);ev('historical-receipt-comparison.json',{...cmp,raw_pair_withheld_unreviewed_url:!cmp.raw_pair_publishable,collected_raw_sha256:sha(collectedRaw),companion_raw_sha256:sha(companionRaw)});
  if(cmp.raw_pair_publishable){evidence('managed/'+P,collectedRaw);evidence('managed/'+P+'.capability-binding.json',companionRaw);}
  need(cmp.match,'historical_source_drift');verifyAfter();
  mark('specialist_check');const chk=await selected('specialist-check','--preparation-file',P);need(chk.status==='ready'&&chk.current_binding==='structural_match_only'&&chk.not_assessed===1&&chk.deferred===1,'specialist_check');flags(chk);ev('specialist-check.json',chk);
  mark('specialist_prepare');const prep=await selected('specialist-prepare','--preparation-file',P);need(prep.status==='prepared','specialist_prepare');ev('specialist-prepare.json',{status:prep.status});
  mark('specialist_status');const meta=await selected('specialist-status');need(meta.status==='ready'&&meta.context_sha256===c.context_sha256&&meta.preparation_sha256===chk.preparation_sha256&&meta.skill_path===SKILL&&meta.preparation_path===C&&JSON.stringify(meta.adapter_paths)===JSON.stringify([ADAPTER]),'specialist_current');
  ev('specialist-status.json',picked(meta,['status','context_sha256','preparation_sha256','skill_sha256','skill_path','preparation_path','adapter_paths']));
  mark('capability_report');const report=await selected('capability-report','--preparation-file',P);need(['refreshed','unchanged'].includes(report.status),'report');ev('capability-report.json',picked(report,['status','context_sha256']));
  const rs=await selected('capability-status');need(rs.status==='current'&&rs.integrity_matches===true,'report_stale');ev('capability-status.json',rs);
  mark('final_exact_binding');verifyAfter();const after=saveManagedState('project-state-after.json');
  need(after.source_binding_sha256===before.source_binding_sha256&&after.specialist_path===H,'state_binding');
  const canonical=regular(path.join(ctl,C)),collectedBytes=regular(path.join(ctl,P));
  need(canonical.equals(collectedBytes),'canonical_preparation');const cb=regular(path.join(ctl,C+'.capability-binding.json')),pb=regular(path.join(ctl,P+'.capability-binding.json')),cbo=json(cb),pbo=json(pb);
  need(cbo.collection_id===pbo.collection_id&&typeof cbo.collection_id==='string'&&cbo.source_binding_sha256===before.source_binding_sha256&&pbo.source_binding_sha256===before.source_binding_sha256,'companion_identity');
  flags(cbo);flags(pbo);need(sha(cb)===after.current_capability_binding_sha256&&sha(cb)===after.capability_recommendations_current_binding_sha256,'state_current_pointer');
  need(sha(regular(path.join(ctl,R)))===after.capability_recommendations_sha256&&sha(regular(path.join(ctl,SKILL)))===meta.skill_sha256&&sha(regular(path.join(ctl,ADAPTER)))===meta.skill_sha256,'report_and_skill_pins');
  for(const n of [C,C+'.capability-binding.json',H,R,SKILL,ADAPTER])copy(n);
  integrity=true;summary.status='research_prepared_current_structural_only';summary.reason_code='none';summary.stage='completed';summary.context_sha256=c.context_sha256;summary.preparation_sha256=chk.preparation_sha256;summary.source_binding_sha256=before.source_binding_sha256;summary.collection_id=cbo.collection_id;
 }catch(e){summary.status='blocked_or_inconclusive';summary.reason_code=typeof e?.reason_code==='string'&&/^[a-z_]{1,64}$/.test(e.reason_code)?e.reason_code:'stage_failed';summary.stage=stage;}
 finally{
  try{if(source&&manager){verifyAfter();summary.source_and_model_preserved=true;}else summary.source_and_model_preserved=false;}catch{summary.source_and_model_preserved=false;summary.status='blocked_or_inconclusive';summary.reason_code='source_or_model_drift';}
  if(ctl&&fs.existsSync(path.join(ctl,S))&&!written.has('managed/references/project-state-after.json')){try{saveManagedState('project-state-after.json');}catch{summary.status='blocked_or_inconclusive';summary.reason_code='state_not_preserved';}}
  process.chdir(root);
  try{need(fs.realpathSync(lab)===lab&&path.dirname(lab)===temp&&path.basename(lab)==='bussola-public-raw-r3-isolated-20261228','cleanup_scope');fs.rmSync(lab,{recursive:true,force:false});cleanup=!fs.existsSync(lab);}catch{cleanup=false;}
  summary.cleanup_verified=cleanup;if(!cleanup){summary.status='blocked_or_inconclusive';summary.reason_code='cleanup_unverified';}
  summary.approval=false;summary.business_authorized=false;summary.execution_authorized=false;summary.gate_effect='none';summary.product_changed=summary.source_and_model_preserved===true?false:null;summary.consultations_executed=false;summary.retry_allowed=false;
  ev('summary.json',summary);
  const entries=[...written].sort().map(n=>{const b=regular(path.join(out,n));return {path:n,bytes:b.length,sha256:sha(b)};});fs.writeFileSync(path.join(out,'manifest.json'),bytes(entries),{flag:'wx'});
  if(summary.status!=='research_prepared_current_structural_only'||!integrity)process.exitCode=2;
 }
}
run().catch(()=>{console.error('isolated research setup blocked');process.exitCode=2;});
