import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const [model,input,out]=process.argv.slice(2);
const digest=b=>createHash('sha256').update(b).digest('hex');
const hash=v=>digest(JSON.stringify(v));
const expected={'context.json':'21af4b8cc49c73e048877bb91a1d700194bd201bdc5616ba443ef0065ea5be45','domain-actual.json':'7a9865f5d2a833bde2ee2700fe26f44e98b6b54266be4ffd6829ddcab8c47df4','technology-proposed.json':'1e4801e67a1590586d6b0519e845fdd930a249fb06374bac83aa11d3376017ca','technical-draft.json':'d851fa3b7e240d60d5608da7f5ab898d8f47fd6bdf38ae83c2f5cdcfe317a668','prior-collected.json':'8555d20be3bf5fb95ca335be2a73caf126445cf095459ae08129255b56e1401b'};
const base='624e222c872b17cc0f942ec7965c473588080cf8',tree='c8bf090942518a5a6cf1ba0fa0e9936730ed805e';
const report={schema:'bussola-supplement-research-v1',base,tree,classification:'research_proposal_only',approval:false,activation:false,provider_invoked:false,product_changed:false,domain_recollected:false,steps:[],result:'blocked',artifacts:{}};
const need=(c,reason='contract_mismatch')=>{if(!c)throw Object.assign(new Error('blocked'),{safe:reason});};
const read=(root,n)=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
const sha=(root,n)=>digest(fs.readFileSync(path.join(root,n)));
const files=Object.keys(expected);
const fromInput=n=>path.join(input,n);
let phase='preflight';
const permitted=new Set(['contract_mismatch','source_changed','network_blocked','source_unavailable','timeout','command_failed','input_changed','unsafe_output','transport_mismatch','unexpected_write','old_android_unchanged']);
function classify(msg){if(/proxy|rota de pesquisa/i.test(msg))return 'network_blocked';if(/mudou entre consultas|mudou; colete/i.test(msg))return 'source_changed';if(/DNS|HTTPS falhou|indisponível|redirecionamento|acima do limite/i.test(msg))return 'source_unavailable';return 'command_failed';}
function cli(name,args){phase=name;const p=spawnSync(process.execPath,[path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs'),name,...args],{cwd:model,encoding:'utf8',timeout:180000,maxBuffer:256*1024,stdio:['ignore','pipe','pipe']});const row={name,exit:Number.isInteger(p.status)?p.status:null,status:'blocked'};report.steps.push(row);need(p.status===0&&!p.error,p.error?.code==='ETIMEDOUT'?'timeout':classify(String(p.stderr??'')));let v;try{v=JSON.parse(p.stdout)}catch{need(false,'unsafe_output')}row.status='observed';row.official_status=v.status;return v;}
const safeRead=(root,n)=>{const p=path.join(root,n),s=fs.lstatSync(p);need(s.isFile()&&!s.isSymbolicLink()&&s.size<=131072,'unsafe_output');return read(root,n)};
const publish=(n,v)=>{const b=Buffer.from(JSON.stringify(v,null,2)+'\n');fs.writeFileSync(path.join(out,n),b,{flag:'wx',mode:0o600});report.artifacts[n]={sha256:digest(b),bytes:b.length};};
const snapshots=()=>Object.fromEntries(files.map(n=>[n,sha(input,n)]));
try{
 need(process.version==='v24.24.0'&&!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN,'network_blocked');need(JSON.stringify(snapshots())===JSON.stringify(expected),'input_changed');
 const c=read(input,'context.json'),d=read(input,'domain-actual.json'),t=read(input,'technology-proposed.json'),draft=read(input,'technical-draft.json');
 const lib=await import(pathToFileURL(path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/lib/technical-research.mjs')));
 const proof=lib.inspectTechnicalResearchDraft({context:c,preparation:d,decision:t,technicalResearch:draft});
 need(proof.status==='structure_only'&&proof.business_authorized===false&&d.sources.length===12&&draft.sources.length===6&&proof.source_map.filter(x=>x.origin==='domain').length===3&&proof.source_map.filter(x=>x.origin==='technical').length===6);
 need(lib.technologyBodyHash(t)==='8c7f93d64370bb0a789c8292b8096997db7bb3a169faa5d0916b86f0027570b5'&&t.context_sha256==='d2a24aae965e6568cb2750a8b380bac6575e8c4d0e0be269645245f0fbd07090'&&t.approval.status==='proposed');
 phase='targeted_android_drift_diagnostic';
 const previous=read(input,'prior-collected.json');
 const old=previous.sources.find(s=>s.id==='android-bridge');
 need(old?.url==='https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges'&&old.receipt?.content_sha256==='4b1f22dc41db3250d70c30671ff8e3cb3300b69c75732f566fa5b28e3edc6f2a');
 const network=await import(pathToFileURL(path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/lib/domain-research.mjs')));
 let observation;try{observation=await network.consult(old,network.httpsRequest);}catch(e){need(false,classify(String(e?.message??'')));}
 const changed=observation.content_sha256!==old.receipt.content_sha256||observation.bytes!==old.receipt.bytes||observation.final_url!==old.receipt.final_url;
 report.prior_android_diagnostic={id:old.id,old_receipt:old.receipt,observed_receipt:observation,changed,classification:'diagnostic_only_not_new_approval'};
 need(changed,'old_android_unchanged');
 const work=fs.mkdtempSync(path.join(path.dirname(out),'bussola-supplement-work-'));
 const common=['--context-file',fromInput('context.json'),'--decision-file',fromInput('technology-proposed.json'),'--preparation-file',fromInput('domain-actual.json')];
 const a=cli('technical-research-collect',[...common,'--technical-research-file',fromInput('technical-draft.json'),'--output',path.join(work,'collected.json')]);
 need(a.status==='collected'&&a.business_authorized===false);
 const collected=safeRead(work,'collected.json');
 need(collected.sources.length===6&&a.technical_research_sha256===hash(collected));
 // Exact original prepared draft content apart from official receipts.
 const strip=structuredClone(collected);delete strip.verification;for(const s of strip.sources)delete s.receipt;
 need(JSON.stringify(strip)===JSON.stringify(draft));
 for(const s of collected.sources){need(s.receipt&&s.receipt.bytes>0&&s.receipt.bytes<=2097152&&/^[a-f0-9]{64}$/.test(s.receipt.content_sha256));}
 publish('technical-collected.json',collected);
 const b=cli('technical-research-revalidate',[...common,'--technical-research-file',path.join(work,'collected.json'),'--output',path.join(work,'revalidated.json')]);
 need(b.status==='revalidated'&&b.business_authorized===false);
 const actual=safeRead(work,'revalidated.json');need(b.technical_research_sha256===hash(actual)&&actual.verification.transport==='guarded-https-v1'&&actual.verification.observations.length===6,'transport_mismatch');
 const {verification,...prior}=actual;need(JSON.stringify(prior)===JSON.stringify(collected),'source_changed');
 const check=cli('technical-research-check',[...common,'--technical-research-file',path.join(work,'revalidated.json')]);
 need(check.status==='verified_record'&&check.business_authorized===false&&check.authenticity==='local_record_not_authenticated'&&check.technical_research_sha256===hash(actual)&&check.technology_sha256===lib.technologyBodyHash(t)&&check.context_sha256===t.context_sha256&&check.source_map.filter(x=>x.origin==='technical').length===6&&check.source_map.filter(x=>x.origin==='domain').length===3);
 need(JSON.stringify(snapshots())===JSON.stringify(expected),'input_changed');
 report.context_sha256=t.context_sha256;report.technology_sha256=lib.technologyBodyHash(t);report.technical_research_sha256=hash(actual);report.source_map=check.source_map;report.domain_raw_sha256=expected['domain-actual.json'];report.domain_receipts=12;report.technical_receipts=6;report.transport=check.transport;report.authenticity=check.authenticity;
 publish('technical-revalidated.json',actual);report.result='verified_record_proposed_only';
}catch(e){report.failure={phase,reason:permitted.has(e?.safe)?e.safe:'command_failed'};}
finally{fs.writeFileSync(path.join(out,'status.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});}
process.exitCode=report.result==='verified_record_proposed_only'?0:2;
