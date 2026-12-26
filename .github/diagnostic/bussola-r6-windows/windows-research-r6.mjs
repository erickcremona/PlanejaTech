// One guarded official research attempt on a different hosted runner pool.
// No remote writes, proxy/certificate overrides, manual credentials or retries.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const CTX='21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45', PREP='5766eb8355944911c443f6b787ef302361757b39c60799ffbb7df39e3abe0e20', CONTEXT='d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090', TRANSPORT='bb0ba715da55e1a09119fe90938f1ce5abe998c99ad8259a56f97bcc8317648f';
const required=(ok)=>{if(!ok)throw Error('preflight_or_contract_mismatch');};
export function checkDiagnostic(d,prep,rc,offline=false){
  const ids=new Map(prep.sources.map(s=>[s.id,new URL(s.url).hostname]));
  required(ids.size===12&&d.approval===false&&Array.isArray(d.sources)&&d.sources.length===12&&new Set(d.sources.map(s=>s.id)).size===12);
  const state=offline?new Set(['not_checked']):new Set(['accessible','blocked']);
  required(d.sources.every(s=>ids.get(s.id)===s.host&&s.required===true&&state.has(s.status)));
  const blocked=d.sources.some(s=>s.status==='blocked');
  required(offline?d.status==='inputs_valid'&&d.network==='not_checked'&&rc===0:d.network==='attempted'&&d.status===(blocked?'blocked':'observed')&&rc===(blocked?2:0));
  return {status:d.status,approval:false,network:d.network,sources:d.sources.map(s=>({id:s.id,host:s.host,required:true,status:s.status}))};
}
export function validateReceipts(receipt,prep){
  const copy=structuredClone(receipt);
  required(copy.context_sha256===CONTEXT&&copy.sources.length===12);
  for(const s of copy.sources){const r=s.receipt;required(s.required===true&&r&&/^[a-f0-9]{64}$/.test(r.content_sha256)&&Number.isInteger(r.bytes)&&r.bytes>0&&r.bytes<=2*1024*1024);delete s.receipt;}
  required(JSON.stringify(copy)===JSON.stringify(prep));
}
function step(repo,tool,args,timeout=480000){
  const r=spawnSync(process.execPath,[tool,...args],{cwd:repo,encoding:null,timeout,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe'],shell:false});
  if(r.error||r.signal||!Number.isInteger(r.status))throw Error('tool_execution_unverified');
  return {rc:r.status,stdout:r.stdout,stderr:r.stderr};
}
function main(){
  required(process.argv.length===4);
  const repo=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);
  const relay=path.join(repo,'.github','diagnostic','bussola-r6-content');
  const context=path.join(relay,'context-candidate.json'),prepFile=path.join(relay,'research-preparation.preflight-draft.json');
  const tool=path.join(repo,'tools','PlanejaTech.IA.Toolkit','scripts','toolkit.mjs'),transport=path.join(path.dirname(tool),'lib','domain-research.mjs');
  required(process.platform==='win32');
  required(sha(fs.readFileSync(context))===CTX&&sha(fs.readFileSync(prepFile))===PREP&&sha(fs.readFileSync(transport))===TRANSPORT);
  const p=JSON.parse(fs.readFileSync(prepFile));required(p.context_sha256===CONTEXT&&p.sources.length===12&&p.sources.every(s=>s.required&&!s.receipt));
  fs.mkdirSync(out,{recursive:false});const write=(name,data)=>fs.writeFileSync(path.join(out,name),data,{flag:'wx'});
  const record=(name,value)=>write(name+'.json',JSON.stringify(value,null,2)+'\n');
  // Platform and curl actual executable availability only; no claim region/route.
  const curl=spawnSync('curl',['--version'],{encoding:'utf8',timeout:10000,maxBuffer:4096,stdio:['ignore','pipe','pipe'],shell:false});
  record('runtime',{platform:process.platform,arch:process.arch,node:process.version,curl_available:curl.status===0&&!curl.error,curl_version:curl.status===0?/^curl [0-9.]+/.exec(curl.stdout)?.[0]??'unverified':'unverified'});
  required(curl.status===0&&!curl.error);
  const base=['--context-file',context,'--preparation-file',prepFile];
  let r=step(repo,tool,['research-diagnose',...base,'--offline']);
  record('offline',checkDiagnostic(JSON.parse(r.stdout.toString('utf8')),p,r.rc,true));write('offline.exit',String(r.rc)+'\n');
  r=step(repo,tool,['research-diagnose',...base]);
  const diag=checkDiagnostic(JSON.parse(r.stdout.toString('utf8')),p,r.rc);record('network-diagnose',diag);write('network-diagnose.exit',String(r.rc)+'\n');
  if(r.rc!==0){record('outcome',{status:'required_source_blocked',collected:false,approval:false,next:'stop_no_automatic_retry'});process.exitCode=2;return;}
  const receiptPath=path.join(out,'domain-preparation-with-receipts.json');
  r=step(repo,tool,['research-collect',...base,'--output',receiptPath]);write('collect.exit',String(r.rc)+'\n');
  if(r.rc!==0){required(!fs.existsSync(receiptPath));record('outcome',{status:'collection_failed',collected:false,approval:false,next:'stop_no_automatic_retry'});process.exitCode=r.rc;return;}
  const receipt=JSON.parse(fs.readFileSync(receiptPath));validateReceipts(receipt,p);
  // Standard toolkit specialist-check re-fetches receipts; no manual acceptance.
  r=step(repo,tool,['specialist-check','--context-file',context,'--preparation-file',receiptPath]);write('specialist-check.exit',String(r.rc)+'\n');
  if(r.rc!==0){
    const m=r.stderr.toString('utf8').match(/^Fonte ([a-z0-9-]+) \(([^)]+)\) mudou entre consultas:/);
    const s=m&&p.sources.find(s=>s.id===m[1]&&new URL(s.url).hostname===m[2]);
    record('outcome',{status:'specialist_check_failed',collected:true,receipt_count:12,approval:false,...(s?{reason:'source_changed',source:s.id}:{reason:'unclassified_official_check_failure'}),next:'stop_no_automatic_retry'});
    process.exitCode=r.rc;return;
  }
  const special=JSON.parse(r.stdout.toString('utf8'));required(special.status==='ready');
  // Original sanitized tool output, not product approval. Do not invent receipts.
  write('specialist-check.json',r.stdout);
  record('outcome',{status:'research_candidate_revalidated',collected:true,receipt_count:12,approval:false});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1]))try{main();}catch{console.error('research_route_preflight_or_execution_unverified');process.exitCode=2;}

