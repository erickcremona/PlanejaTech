// One official R6 capability-report refresh, isolated archive only. No new collection or graph sync.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import {pathToFileURL,fileURLToPath} from 'node:url';
const HEAD='3a1db8197365692de5845cb67af83a491df17f56',CTXRAW='21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45',CTX='d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090',PREP='d60a147cabe79713dfdd8098efd2854f32ce3b587b00619e1cf3acbfaa8e722c',RECEIPT='7a9865f5d2a833bde2ee2700fe26f44e98b6b54266be4ffd6829ddcab8c47df4',SKILL='234fe6638cc8f41c4e88278fac6e5c75ee9b0878f82cbab81a5dca1fdececb04',META='35633278463226a4d064c05b37bb0c9445de3f237849d8e3f21a2e507da351c1',EXPECTED='1b335cd7384a64e0531b922834eda1d91ed29edf9ecd80c12911cac8c09b0156',PRIOR='ced881ffef4ea8e65c76fe67ef2fbe3f31166c9897ef96374fdb8e3f2698f96b',TRANSPORT='bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const STATE='references/project-state.json',REPORT='references/capability-recommendations.md',GRAPH='references/traceability-graph.json',CONTEXT='references/business-context.json',LOCK='references/.capability-report.lock',HISTORY='references/history/capability-recommendations/'+PRIOR+'.md';
const PATHS={'references/domain-specialist.json':META,'references/domain-preparation.json':RECEIPT,'tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md':SKILL,'.agents/skills/planejatech-especialista-dominio/SKILL.md':SKILL};
const PROTECTED=[GRAPH,CONTEXT,'project.json',...Object.keys(PATHS)];
const sha=b=>createHash('sha256').update(b).digest('hex'),req=v=>{if(!v)throw Error('capability_refresh_binding_failed');},read=p=>JSON.parse(fs.readFileSync(p));
function run(cmd,args,cwd,timeout=480000){const r=spawnSync(cmd,args,{cwd,timeout,maxBuffer:1024*1024,encoding:null,stdio:['ignore','pipe','pipe'],shell:false});return r;}
function git(repo,args){const r=run('git',args,repo,120000);req(!r.error&&!r.signal&&r.status===0);return r.stdout.toString('utf8').trim();}
function clean(repo,head){const h=git(repo,['rev-parse','HEAD']);req(!head||h===head);req(git(repo,['status','--porcelain=v1','--untracked-files=all'])==='');return h;}
const save=(out,n,x)=>fs.writeFileSync(path.join(out,n),JSON.stringify(x,null,2)+'\n',{flag:'wx'});
function hashPath(root,rel){const p=path.join(root,rel);if(!fs.existsSync(p))return null;const st=fs.lstatSync(p);req(st.isFile()&&!st.isSymbolicLink());return sha(fs.readFileSync(p));}
function hashes(root){return Object.fromEntries([STATE,REPORT,...PROTECTED,HISTORY,LOCK].map(rel=>[rel,hashPath(root,rel)]));}
export function classify(stderr,rc,sourceIds=[],hosts=[]){
 if(rc===124)return {reason:'official_timeout',phase:'unknown'};
 const m=String(stderr).trim();
 const operational=m.match(/^Comando capability-report: erro operacional ([A-Z0-9_]{2,24});/);
 if(operational){const known=['EPERM','EACCES','EROFS','EEXIST','ENOENT','ENOSPC','ELOOP','EBUSY','EXDEV','EIO','ENAMETOOLONG'];return {reason:'official_operational_error',operational_code:known.includes(operational[1])?operational[1]:'UNKNOWN',phase:'unspecified'};}
 const map=[
 [/^Fonte ([a-z0-9-]+) \(([^)]*)\) mudou entre consultas:/,'source_changed'],
 [/^Fonte ([a-z0-9-]+) indisponível, vazia ou acima do limite/,'source_unavailable_or_size'],
 [/^Falha de DNS/,'source_dns_failure'],[/^Consulta HTTPS falhou/,'source_https_failure'],
 [/^Proxy configurado|^Proxy inválido/,'research_proxy_rejected'],[/^Destino rejeitado|^Pesquisa exige destino HTTPS público|^Pesquisa não aceita credencial/,'research_destination_rejected'],
 [/^Pesquisa bloqueada|^Evidência de consulta inválida/,'receipt_invalid'],
 [/^Pesquisa de domínio diverge do contexto/,'context_mismatch'],
 [/^Histórico de recomendações conflitante/,'history_conflict'],
 [/^Avalie plugins|^A avaliação deve cobrir|^IDs de recomendação duplicados|^Identificador interno inválido|^Capacidade interna|^Recomendação .+ exige|^Recomendação .+ aponta/,'capability_validation'],
 [/^Documento da operação inválido/,'input_invalid']
 ];
 for(const [re,reason] of map){const match=m.match(re);if(match){const o={reason,phase:'message_classification_only'};if(sourceIds.includes(match[1]))o.source_id=match[1];if(hosts.includes(match[2]))o.source_host=match[2];return o;}}
 return {reason:'official_failure_unclassified',phase:'unknown'};
}
function safeStatus(r){if(r.error||r.signal||r.status!==0)return {exit_code:Number.isInteger(r.status)?r.status:null,status:'unverified'};try{const j=JSON.parse(r.stdout);req(['current','stale','blocked','missing','unbound','context_unavailable','not_applicable'].includes(j.status));const x={exit_code:0,status:j.status};for(const k of ['report_context_sha256','current_context_sha256'])if(/^[a-f0-9]{64}$/.test(j[k]))x[k]=j[k];if(typeof j.integrity_matches==='boolean')x.integrity_matches=j.integrity_matches;return x;}catch{return {exit_code:0,status:'unverified'};}}
export function checkAfter(before,after,initial,current,refreshStatus,afterStatus){
 const changed=Object.keys({...initial,...current}).filter(k=>JSON.stringify(initial[k])!==JSON.stringify(current[k])).sort();
 const protectedUnchanged=PROTECTED.every(rel=>before[rel]===after[rel]);
 const success=refreshStatus==='refreshed'&&afterStatus==='current'&&protectedUnchanged&&JSON.stringify(changed)===JSON.stringify(['capability_recommendations_sha256'])&&before[REPORT]===PRIOR&&after[REPORT]===EXPECTED&&current.capability_recommendations_sha256===EXPECTED&&after[HISTORY]===PRIOR&&after[LOCK]===null;
 const unchanged=refreshStatus!=='refreshed'&&protectedUnchanged&&Object.keys(before).every(k=>before[k]===after[k])&&changed.length===0&&after[LOCK]===null;
 return {success,unchanged,protectedUnchanged,changed};
}
async function main(){
 req(process.argv.length===6&&process.platform==='win32'&&!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN);
 const [source,control,work,out]=process.argv.slice(2).map(x=>path.resolve(x));
 clean(source,HEAD);const controlHead=clean(control);
 const verification=read(path.join(work,'artifact-verification.json'));req(verification.verified&&verification.context_sha256===CTX&&verification.preparation_sha256===PREP&&verification.skill_sha256===SKILL);
 fs.mkdirSync(out);save(out,'artifact-verification.json',verification);
 const copy=path.join(work,'disposable'),archive=path.join(work,'source.tar');fs.mkdirSync(copy);
 const transport='tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs';
 req(hashPath(source,transport)===TRANSPORT&&run('git',['archive','--format=tar','-o',archive,'HEAD'],source,120000).status===0&&run('tar.exe',['-xf',archive,'-C',copy],source,120000).status===0&&hashPath(copy,transport)===TRANSPORT);
 const original=read(path.join(copy,STATE));req(hashPath(copy,STATE)==='ed3ba267d0b468f12d5dc2de22feb89f287e42ece2a1e959ca8e592f3fdf959f'&&hashPath(copy,CONTEXT)==='91cf9a97ed7a3217b783971f174c59de07c52f4fbce6fd5af9eeab58c42a62c7'&&hashPath(copy,REPORT)===PRIOR&&original.capability_recommendations_sha256===PRIOR);
 const contextFile=path.join(source,'.github/diagnostic/bussola-r6-content/context-candidate.json');req(sha(fs.readFileSync(contextFile))===CTXRAW);
 fs.writeFileSync(path.join(copy,CONTEXT),fs.readFileSync(contextFile));
 for(const [rel,h] of Object.entries(PATHS)){const src=path.join(work,'generated',rel),dest=path.join(copy,rel);req(sha(fs.readFileSync(src))===h);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,fs.readFileSync(src));req(hashPath(copy,rel)===h);}
 const stage={...original,context_path:CONTEXT,specialist_path:'references/domain-specialist.json',workflow_status:'materialized'};fs.writeFileSync(path.join(copy,STATE),JSON.stringify(stage,null,2)+'\n');
 const lib=path.join(copy,'tools/PlanejaTech.IA.Toolkit/scripts/lib'),tool=path.join(copy,'tools/PlanejaTech.IA.Toolkit/scripts/toolkit.mjs');
 const sp=await import(pathToFileURL(path.join(lib,'domain-specialist.mjs')).href),research=await import(pathToFileURL(path.join(copy,transport)).href),cap=await import(pathToFileURL(path.join(lib,'capability-recommendations.mjs')).href),bc=await import(pathToFileURL(path.join(lib,'business-context.mjs')).href);
 const c=read(path.join(copy,CONTEXT)),p=read(path.join(copy,'references/domain-preparation.json')),binding=sp.inspectPreparation({context:c,preparation:p});research.inspectReceipts(p);cap.inspectCapabilityRecommendations({repo:copy,preparation:p});
 req(binding.status==='ready'&&binding.context_sha256===CTX&&binding.preparation_sha256===PREP&&p.sources.length===12&&p.capability_recommendations.items.length===20);
 const rendered=cap.renderCapabilityRecommendations({name:'PlanejaTech',context:bc.normalizeInitialContext(c),preparation:p});req(sha(rendered)===EXPECTED&&Buffer.byteLength(rendered)===10012);
 const before=hashes(copy);req(before[GRAPH]&&before[LOCK]===null&&[null,PRIOR].includes(before[HISTORY]));
 const call=(args,timeout)=>run(process.execPath,[tool,...args],copy,timeout);
 const statusBefore=safeStatus(call(['capability-status','--repo',copy],90000));req(statusBefore.status==='stale'&&statusBefore.current_context_sha256===CTX);
 save(out,'before.json',{context_sha256:CTX,preparation_sha256:PREP,skill_sha256:SKILL,expected_report_sha256:EXPECTED,expected_bytes:10012,pre_hashes:before,capability_before:statusBefore,report_only:true});
 const r=call(['capability-report','--repo',copy,'--preparation-file',path.join(copy,'references/domain-preparation.json')],480000);
 const rc=r.error?.code==='ETIMEDOUT'?124:Number.isInteger(r.status)?r.status:125;let refresh='unverified';
 if(rc===0){try{const j=JSON.parse(r.stdout);if(j.status==='refreshed'&&j.context_sha256===CTX&&j.path===REPORT&&j.history_preserved===true)refresh='refreshed';}catch{}}
 const statusAfter=safeStatus(call(['capability-status','--repo',copy],90000)),after=hashes(copy),current=read(path.join(copy,STATE));
 const gate=checkAfter(before,after,stage,current,refresh,statusAfter.status);
 const classification=rc===0?null:classify(r.stderr?.toString('utf8')??'',rc,p.sources.map(s=>s.id),p.sources.map(s=>new URL(s.url).hostname));
 if(gate.success){
   fs.copyFileSync(path.join(copy,REPORT),path.join(out,'capability-recommendations.md'),fs.constants.COPYFILE_EXCL);
   fs.copyFileSync(path.join(copy,HISTORY),path.join(out,'prior-capability-report.md'),fs.constants.COPYFILE_EXCL);
 }
 req(clean(source,HEAD)===HEAD&&clean(control,controlHead)===controlHead);
 save(out,'result.json',{result:gate.success?'current_report_not_approval':gate.unchanged?'blocked_unchanged':'blocked_partial_or_unexpected',official_refresh_invocations:1,new_receipts:0,graph_sync:false,plan_activated:false,approval:false,pre_hashes:before,post_hashes:after,state_changed_keys:gate.changed,expected_report_sha256:EXPECTED,prior_report_sha256:PRIOR,history_matches:after[HISTORY]===PRIOR,graph_unchanged:before[GRAPH]===after[GRAPH],capability_after:statusAfter,official_refresh_exit:rc,failure:classification,...(gate.success?{state_delta:{capability_recommendations_sha256:EXPECTED}}:{})});
 if(!gate.success)process.exitCode=2;
}
function finalize(source,control,out){
 clean(source,HEAD);const controlHead=clean(control);fs.mkdirSync(out,{recursive:true});save(out,'checkout-clean.json',{source_head:HEAD,control_head:controlHead,source_clean:true,control_clean:true});
 const allow=new Set(['artifact-verification.json','before.json','result.json','capability-recommendations.md','prior-capability-report.md','checkout-clean.json']);
 const names=fs.readdirSync(out,{withFileTypes:true});req(names.every(e=>e.isFile()&&!e.isSymbolicLink()&&allow.has(e.name)&&fs.statSync(path.join(out,e.name)).size<=131072));
 const r=fs.existsSync(path.join(out,'result.json'))?read(path.join(out,'result.json')):null;
 const report=names.some(x=>x.name==='capability-recommendations.md'),history=names.some(x=>x.name==='prior-capability-report.md');
 if(r?.result==='current_report_not_approval')req(report&&history&&hashPath(out,'capability-recommendations.md')===EXPECTED&&hashPath(out,'prior-capability-report.md')===PRIOR);
 else req(!report&&!history);
 fs.writeFileSync(path.join(out,'SHA256SUMS'),names.map(e=>[e.name,hashPath(out,e.name)]).sort((a,b)=>a[0].localeCompare(b[0])).map(([n,h])=>h+'  '+n+'\n').join(''),{flag:'wx'});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1]))try{if(process.argv[2]==='--finalize'){req(process.argv.length===6);finalize(...process.argv.slice(3));}else await main();}catch{console.error('capability_refresh_or_evidence_unverified');process.exitCode=2;}

