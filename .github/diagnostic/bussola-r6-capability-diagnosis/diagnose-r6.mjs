// One official guarded receipt re-observation, no report or recollection.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
const HEAD='3a1db8197365692de5845cb67af83a491df17f56',CTXRAW='21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45',PREPRAW='5766eb8355944911c443f6b787ef302361757b39c60799ffbb7df39e3abe0e20',RECEIPT='7a9865f5d2a833bde2ee2700fe26f44e98b6b54266be4ffd6829ddcab8c47df4',CTX='d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090',PREP='d60a147cabe79713dfdd8098efd2854f32ce3b587b00619e1cf3acbfaa8e722c',SKILL='234fe6638cc8f41c4e88278fac6e5c75ee9b0878f82cbab81a5dca1fdececb04',TRANSPORT='bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const SHA=b=>createHash('sha256').update(b).digest('hex');const req=v=>{if(!v)throw Error('revalidation_binding_failed');};
const filehash=p=>SHA(fs.readFileSync(p)),read=p=>JSON.parse(fs.readFileSync(p));
const run=(cmd,args,cwd,timeout)=>spawnSync(cmd,args,{cwd,timeout,maxBuffer:1024*1024,encoding:null,stdio:['ignore','pipe','pipe'],shell:false});
function git(repo,args){const r=run('git',args,repo,90000);req(!r.error&&!r.signal&&r.status===0);return r.stdout.toString('utf8').trim();}
function clean(repo,head){const h=git(repo,['rev-parse','HEAD']);req(!head||h===head);req(git(repo,['status','--porcelain=v1','--untracked-files=all'])==='');return h;}
const save=(out,n,x)=>fs.writeFileSync(path.join(out,n),JSON.stringify(x,null,2)+'\n',{flag:'wx'});
export function sanitizeDiagnostic(d,p,rc,offline=false){
 const ids=new Map(p.sources.map(s=>[s.id,new URL(s.url).hostname]));
 req(ids.size===12&&d.approval===false&&d.sources.length===12&&new Set(d.sources.map(s=>s.id)).size===12);
 const allowed=offline?['not_checked']:['unchanged','changed','blocked'];req(d.sources.every(s=>ids.get(s.id)===s.host&&s.required===true&&allowed.includes(s.status)));
 const bad=d.sources.some(s=>s.status==='blocked'||s.status==='changed');req(offline?d.status==='inputs_valid'&&d.network==='not_checked'&&rc===0:d.network==='attempted'&&d.status===(bad?'blocked':'observed')&&rc===(bad?2:0));
 return {status:d.status,approval:false,network:d.network,new_receipts:0,diagnostic_only:true,sources:d.sources.map(s=>({id:s.id,host:s.host,required:true,status:s.status,...(s.status==='changed'?{reason_code:'source_changed'}:s.status==='blocked'?{reason_code:'source_unavailable'}:{})}))};
}
function main(){
 req(process.argv.length===6&&process.platform==='win32'&&!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN);
 const [source,control,work,out]=process.argv.slice(2).map(x=>path.resolve(x));clean(source,HEAD);const ch=clean(control);
 const provenance=read(path.join(work,'artifact-verification.json'));req(provenance.verified&&provenance.context_sha256===CTX&&provenance.preparation_sha256===PREP&&provenance.skill_sha256===SKILL);
 const ctx=path.join(source,'.github/diagnostic/bussola-r6-content/context-candidate.json'),base=path.join(source,'.github/diagnostic/bussola-r6-content/research-preparation.preflight-draft.json'),receipt=path.join(work,'generated/references/domain-preparation.json'),tool=path.join(source,'tools/PlanejaTech.IA.Toolkit/scripts/toolkit.mjs'),transport=path.join(path.dirname(tool),'lib/domain-research.mjs');
 req(filehash(ctx)===CTXRAW&&filehash(base)===PREPRAW&&filehash(receipt)===RECEIPT&&filehash(transport)===TRANSPORT);
 const p=read(receipt),orig=read(base),copy=structuredClone(p);req(SHA(JSON.stringify(p))===PREP&&p.context_sha256===CTX&&p.sources.length===12);
 for(const s of copy.sources){req(s.required===true&&s.receipt);delete s.receipt;}req(JSON.stringify(copy)===JSON.stringify(orig));
 fs.mkdirSync(out);save(out,'artifact-verification.json',provenance);
 const protectedPaths=['references/project-state.json','references/capability-recommendations.md','references/traceability-graph.json','references/business-context.json','references/domain-preparation.json','references/domain-specialist.json'];
 const before=Object.fromEntries(protectedPaths.map(x=>[x,filehash(path.join(source,x))]));
 const args=['research-diagnose','--context-file',ctx,'--preparation-file',receipt];
 let r=run(process.execPath,[tool,...args,'--offline'],source,90000);req(!r.error&&!r.signal);save(out,'offline.json',sanitizeDiagnostic(JSON.parse(r.stdout),p,r.status,true));
 r=run(process.execPath,[tool,...args],source,480000);
 const after=Object.fromEntries(protectedPaths.map(x=>[x,filehash(path.join(source,x))]));req(JSON.stringify(before)===JSON.stringify(after)&&filehash(receipt)===RECEIPT&&clean(source,HEAD)===HEAD&&clean(control,ch)===ch);
 save(out,'invariants.json',{source_head:HEAD,control_head:ch,source_clean:true,control_clean:true,before,after,receipt_unchanged:true,graph_sync:false,capability_report_invocations:0,new_receipts:0,approval:false,prior_failure:{run:52016465666,artifact:17938887021,zip_sha256:'f55dcd94445af0be823a7eeabfec3ee30e791ea8f92a02d130d82264f9cb14b3',result:'blocked_unchanged',reason:'source_https_failure'}});
 if(r.error||r.signal){save(out,'outcome.json',{status:'official_diagnostic_unverified',reason:'execution_timeout_or_failure',approval:false,new_receipts:0});process.exitCode=2;return;}
 const safe=sanitizeDiagnostic(JSON.parse(r.stdout),p,r.status);save(out,'revalidation.json',safe);process.exitCode=r.status;
}
function finalize(source,control,out){
 clean(source,HEAD);const ch=clean(control);fs.mkdirSync(out,{recursive:true});save(out,'checkout-clean.json',{source_head:HEAD,control_head:ch,source_clean:true,control_clean:true});
 const allow=new Set(['artifact-verification.json','offline.json','invariants.json','outcome.json','revalidation.json','checkout-clean.json']);const rows=fs.readdirSync(out,{withFileTypes:true});req(rows.every(e=>e.isFile()&&!e.isSymbolicLink()&&allow.has(e.name)&&fs.statSync(path.join(out,e.name)).size<=131072));
 fs.writeFileSync(path.join(out,'SHA256SUMS'),rows.map(e=>[e.name,filehash(path.join(out,e.name))]).sort((a,b)=>a[0].localeCompare(b[0])).map(([n,h])=>h+'  '+n+'\n').join(''),{flag:'wx'});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1]))try{if(process.argv[2]==='--finalize'){req(process.argv.length===6);finalize(...process.argv.slice(3));}else main();}catch{console.error('revalidation_or_evidence_unverified');process.exitCode=2;}

