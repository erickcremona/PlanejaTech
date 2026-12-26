// One official specialist-prepare/status in a disposable archive copy, no recollect.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import {pathToFileURL,fileURLToPath} from 'node:url';
const HEAD='3a1db8197365692de5845cb67af83a491df17f56',CTX='21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45',PREP='5766eb8355944911c443f6b787ef302361757b39c60799ffbb7df39e3abe0e20',RECEIPT='7a9865f5d2a833bde2ee2700fe26f44e98b6b54266be4ffd6829ddcab8c47df4',CONTEXT='d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090',BOUND='d60a147cabe79713dfdd8098efd2854f32ce3b587b00619e1cf3acbfaa8e722c',TRANSPORT='bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const PATHS=['references/domain-specialist.json','references/domain-preparation.json','tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md','.agents/skills/planejatech-especialista-dominio/SKILL.md'];
const SHA=b=>createHash('sha256').update(b).digest('hex');const req=v=>{if(!v)throw Error('binding_or_materialization_preflight_failed');};
const read=p=>JSON.parse(fs.readFileSync(p));
const run=(cmd,args,cwd,timeout=480000)=>{const r=spawnSync(cmd,args,{cwd,timeout,maxBuffer:1024*1024,encoding:null,stdio:['ignore','pipe','pipe'],shell:false});req(!r.error&&!r.signal&&Number.isInteger(r.status));return r;};
const git=(repo,args)=>{const r=run('git',args,repo,120000);req(r.status===0);return r.stdout.toString('utf8').trim();};
function clean(repo,head){const h=git(repo,['rev-parse','HEAD']);req(!head||h===head);req(git(repo,['status','--porcelain=v1','--untracked-files=all'])==='');return h;}
const save=(out,name,value)=>fs.writeFileSync(path.join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const copyFile=(base,out,rel)=>{const src=path.join(base,rel),dst=path.join(out,'generated',rel);const st=fs.lstatSync(src);req(st.isFile()&&!st.isSymbolicLink()&&st.size<=512*1024);const data=fs.readFileSync(src);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,data,{flag:'wx'});return SHA(data);};
export function verifyMeta(meta,status){
 for(const x of [meta,status])req(x.status==='ready'&&x.context_sha256===CONTEXT&&x.preparation_sha256===BOUND&&x.skill_path===PATHS[2]&&x.preparation_path===PATHS[1]&&JSON.stringify(x.adapter_paths)===JSON.stringify([PATHS[3]])&&/^[a-f0-9]{64}$/.test(x.skill_sha256));
 req(meta.skill_sha256===status.skill_sha256);
}
async function main(){
 req(process.argv.length===6);req(process.platform==='win32');req(!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN);
 const source=path.resolve(process.argv[2]),control=path.resolve(process.argv[3]),work=path.resolve(process.argv[4]),out=path.resolve(process.argv[5]);
 req(clean(source,HEAD)===HEAD);const controlHead=clean(control);
 const relay=path.join(source,'.github','diagnostic','bussola-r6-content'),ctx=path.join(relay,'context-candidate.json'),base=path.join(relay,'research-preparation.preflight-draft.json'),receipt=path.join(work,'receipt.json');
 req(SHA(fs.readFileSync(ctx))===CTX&&SHA(fs.readFileSync(base))===PREP&&SHA(fs.readFileSync(receipt))===RECEIPT);
 const provenance=read(path.join(out,'original-verification.json'));req(provenance.verified===true&&provenance.receipts===12&&provenance.head===HEAD);
 const transport='tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs';req(SHA(fs.readFileSync(path.join(source,transport)))===TRANSPORT);
 const archive=path.join(work,'source.tar'),copy=path.join(work,'disposable');fs.mkdirSync(copy);
 req(run('git',['archive','--format=tar','-o',archive,'HEAD'],source,120000).status===0);
 req(run('tar.exe',['-xf',archive,'-C',copy],source,120000).status===0);
 req(SHA(fs.readFileSync(path.join(copy,transport)))===TRANSPORT);
 // Generated skill explicitly instructs reading references/business-context.json.
 // Bind that exact canonical path only inside throwaway copy, keeping source unchanged.
 const cp=path.join(copy,'references','business-context.json'),stateFile=path.join(copy,'references','project-state.json'),identity=read(path.join(copy,'project.json'));
 req(identity.name==='PlanejaTech'&&identity.provider==='codex'&&identity.is_model===false);
 const priorState=fs.readFileSync(stateFile),priorContext=fs.readFileSync(cp),st=JSON.parse(priorState);
 fs.writeFileSync(cp,fs.readFileSync(ctx));st.context_path='references/business-context.json';fs.writeFileSync(stateFile,JSON.stringify(st,null,2)+'\n');
 save(out,'copy-context-binding.json',{scope:'disposable_only',prior_state_sha256:SHA(priorState),prior_business_context_sha256:SHA(priorContext),candidate_context_sha256:SHA(fs.readFileSync(cp)),copy_context_path:st.context_path,historical_gates:'not candidate acceptance'});
 const lib=await import(pathToFileURL(path.join(copy,'tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-specialist.mjs')).href);
 const research=await import(pathToFileURL(path.join(copy,transport)).href);
 const p=read(receipt),c=read(cp),binding=lib.inspectPreparation({context:c,preparation:p});research.inspectReceipts(p);
 req(binding.status==='ready'&&binding.context_sha256===CONTEXT&&binding.preparation_sha256===BOUND&&p.sources.length===12&&p.sources.every(x=>x.required&&x.receipt));
 save(out,'preparation-binding.json',binding);
 const tool=path.join(copy,'tools/PlanejaTech.IA.Toolkit/scripts/toolkit.mjs');
 let r=run(process.execPath,[tool,'specialist-prepare','--repo',copy,'--preparation-file',receipt],copy,480000);
 fs.writeFileSync(path.join(out,'specialist-prepare.exit'),String(r.status)+'\n',{flag:'wx'});
 if(r.status!==0){const m=r.stderr.toString('utf8').match(/^Fonte ([a-z0-9-]+) \(([^)]+)\) mudou entre consultas:/),s=m&&p.sources.find(x=>x.id===m[1]&&new URL(x.url).hostname===m[2]);save(out,'outcome.json',{status:'specialist_prepare_failed',approval:false,...(s?{reason:'source_changed',source:s.id}:{reason:'official_failure_unclassified'})});process.exitCode=r.status;return;}
 const prepared=JSON.parse(r.stdout);req(prepared.status==='prepared'&&typeof prepared.journal==='string');
 // Raw tool output may include private ephemeral paths, so export only safe fields and digest.
 save(out,'specialist-prepare.json',{status:prepared.status,tool_stdout_sha256:SHA(r.stdout),journal_recorded:true});
 r=run(process.execPath,[tool,'specialist-status','--repo',copy],copy,90000);
 fs.writeFileSync(path.join(out,'specialist-status.exit'),String(r.status)+'\n',{flag:'wx'});
 if(r.status!==0){save(out,'outcome.json',{status:'specialist_status_failed',approval:false});process.exitCode=r.status;return;}
 const status=JSON.parse(r.stdout),meta=read(path.join(copy,PATHS[0]));verifyMeta(meta,status);
 req(JSON.stringify(read(path.join(copy,PATHS[1])))===JSON.stringify(p));
 req(SHA(fs.readFileSync(cp))===CTX&&read(stateFile).context_path==='references/business-context.json');
 const generated={};for(const rel of PATHS){generated[rel]=copyFile(copy,out,rel);if(rel===PATHS[2]||rel===PATHS[3])req(generated[rel]===meta.skill_sha256);}
 const traceability=status.traceability?.status;
 save(out,'specialist-status.json',{status:status.status,context_sha256:status.context_sha256,preparation_sha256:status.preparation_sha256,skill_sha256:status.skill_sha256,skill_path:status.skill_path,preparation_path:status.preparation_path,adapter_paths:status.adapter_paths,traceability_status:['blocked','ready','valid','stale'].includes(traceability)?traceability:'unverified',tool_stdout_sha256:SHA(r.stdout)});
 req(clean(source,HEAD)===HEAD&&clean(control,controlHead)===controlHead);
 save(out,'materialization-result.json',{status:'materialized-in-disposable-copy',generated,context_sha256:CONTEXT,preparation_sha256:BOUND,skill_sha256:meta.skill_sha256,consultation:'not recorded',implementation:'not authorized',historical_state:'not candidate approval'});
}
const allowed=['original-verification.json','copy-context-binding.json','preparation-binding.json','specialist-prepare.exit','specialist-prepare.json','specialist-status.exit','specialist-status.json','outcome.json','materialization-result.json','checkout-clean.json'];
function finalize(source,control,out){
 const controlHead=clean(control);clean(source,HEAD);
 fs.mkdirSync(out,{recursive:true});
 save(out,'checkout-clean.json',{source_head:HEAD,control_head:controlHead,source_clean:true,control_clean:true,disposable_only:true});
 const entries=[];
 function walk(dir,prefix=''){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const rel=prefix+e.name,full=path.join(dir,e.name);req(!e.isSymbolicLink());if(e.isDirectory()){req(PATHS.some(x=>('generated/'+x).startsWith(rel+'/')));walk(full,rel+'/');}else{req(e.isFile()&&(allowed.includes(rel)||PATHS.map(x=>'generated/'+x).includes(rel))&&fs.statSync(full).size<=512*1024);entries.push([rel,SHA(fs.readFileSync(full))]);}}}
 walk(out);
 const names=new Set(entries.map(x=>x[0])),complete=names.has('materialization-result.json');
 if(complete){req(PATHS.every(x=>names.has('generated/'+x)));const m=read(path.join(out,'materialization-result.json'));req(Object.keys(m.generated).length===4&&PATHS.every(x=>m.generated[x]===entries.find(y=>y[0]==='generated/'+x)?.[1]));}
 else req(!entries.some(x=>x[0].startsWith('generated/')));
 entries.sort((a,b)=>a[0].localeCompare(b[0]));
 fs.writeFileSync(path.join(out,'SHA256SUMS'),entries.map(([n,h])=>h+'  '+n+'\n').join(''),{flag:'wx'});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 try{if(process.argv[2]==='--finalize'){req(process.argv.length===6);finalize(...process.argv.slice(3));}else await main();}catch{console.error('specialist_materialization_or_evidence_unverified');process.exitCode=2;}
}

