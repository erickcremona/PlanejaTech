import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const [model,input,out]=process.argv.slice(2);
const digest=b=>createHash('sha256').update(b).digest('hex');
const hash=v=>digest(JSON.stringify(v));
const expected={'context.json':'8c8d5473d5581992c9fb85921059c667aa47295dad7b2925e13e59d5e6e0cb13','domain-actual.json':'4909670f1b95bd2abb4d27aa05ab277e6f4d96437132f13c75b286e006ebf08d','technology-proposed.json':'3790896e5b788b990a518d1fe0ec2a42ce9f275e901b0b86ff8298f94d58a7c5','technical-draft.json':'08052340e57a2798da93eecc4edd89d6cdfdbbe3352ee235d3d22c1544a3d1ad'};
const base='624e222c872b17cc0f942ec7965c473588080cf8',tree='c8bf090942518a5a6cf1ba0fa0e9936730ed805e';
const report={schema:'studio-supplement-research-v1',base,tree,classification:'research_proposal_only',approval:false,activation:false,provider_invoked:false,product_changed:false,domain_recollected:false,steps:[],result:'blocked',artifacts:{}};
const need=(c,reason='contract_mismatch')=>{if(!c)throw Object.assign(new Error('blocked'),{safe:reason});};
const read=(root,n)=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
const sha=(root,n)=>digest(fs.readFileSync(path.join(root,n)));
const files=Object.keys(expected);
const fromInput=n=>path.join(input,n);
let phase='preflight';
const permitted=new Set(['contract_mismatch','source_changed','network_blocked','source_unavailable','timeout','command_failed','input_changed','unsafe_output','transport_mismatch','unexpected_write']);
function classify(msg){if(/proxy|rota de pesquisa/i.test(msg))return 'network_blocked';if(/mudou entre consultas|mudou; colete/i.test(msg))return 'source_changed';if(/DNS|HTTPS falhou|indisponível|redirecionamento|acima do limite/i.test(msg))return 'source_unavailable';return 'command_failed';}
function cli(name,args){phase=name;const p=spawnSync(process.execPath,[path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/toolkit.mjs'),name,...args],{cwd:model,encoding:'utf8',timeout:180000,maxBuffer:256*1024,stdio:['ignore','pipe','pipe']});const row={name,exit:Number.isInteger(p.status)?p.status:null,status:'blocked'};report.steps.push(row);if(p.status!==0){const match=String(p.stderr??'').match(/fonte ([a-z0-9-]+) mudou/);if(match&&read(input,'technical-draft.json').sources.some(s=>s.id===match[1]))row.changed_source_id=match[1];}need(p.status===0&&!p.error,p.error?.code==='ETIMEDOUT'?'timeout':classify(String(p.stderr??'')));let v;try{v=JSON.parse(p.stdout)}catch{need(false,'unsafe_output')}row.status='observed';row.official_status=v.status;return v;}
const safeRead=(root,n)=>{const p=path.join(root,n),s=fs.lstatSync(p);need(s.isFile()&&!s.isSymbolicLink()&&s.size<=131072,'unsafe_output');return read(root,n)};
const publish=(n,v)=>{const b=Buffer.from(JSON.stringify(v,null,2)+'\n');fs.writeFileSync(path.join(out,n),b,{flag:'wx',mode:0o600});report.artifacts[n]={sha256:digest(b),bytes:b.length};};
const snapshots=()=>Object.fromEntries(files.map(n=>[n,sha(input,n)]));
try{
 need(process.version==='v24.24.0'&&!process.env.GH_TOKEN&&!process.env.GITHUB_TOKEN,'network_blocked');need(JSON.stringify(snapshots())===JSON.stringify(expected),'input_changed');
 const c=read(input,'context.json'),d=read(input,'domain-actual.json'),t=read(input,'technology-proposed.json'),draft=read(input,'technical-draft.json');
 const lib=await import(pathToFileURL(path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/lib/technical-research.mjs')));
 const proof=lib.inspectTechnicalResearchDraft({context:c,preparation:d,decision:t,technicalResearch:draft});
 need(proof.status==='structure_only'&&proof.business_authorized===false&&d.sources.length===12&&draft.sources.length===11&&proof.source_map.filter(x=>x.origin==='domain').length===12&&proof.source_map.filter(x=>x.origin==='technical').length===11);
 need(lib.technologyBodyHash(t)==='fd1761d6e7f1fb4ee2376aba9cfc85432d059a8b4c085b4af292fd31717e7673'&&t.context_sha256==='91d3f913a17f8d9073c62e3aad2ee85c092a75d12a3451f664370b4b9c97b581'&&t.approval.status==='proposed');
 phase='source_availability_diagnostic';
 const network=await import(pathToFileURL(path.join(model,'tools/IntegraTech.IA.Toolkit/scripts/lib/domain-research.mjs')));
 report.availability=[];
 for(const source of draft.sources){
   try{const receipt=await network.consult(source,network.httpsRequest);report.availability.push({id:source.id,status:'observed',receipt});}
   catch(e){report.availability.push({id:source.id,status:'blocked',reason:classify(String(e?.message??''))});}
 }
 need(report.availability.length===11&&report.availability.every(x=>x.status==='observed'),'source_unavailable');
 const work=fs.mkdtempSync(path.join(path.dirname(out),'studio-supplement-work-'));
 const common=['--context-file',fromInput('context.json'),'--decision-file',fromInput('technology-proposed.json'),'--preparation-file',fromInput('domain-actual.json')];
 const a=cli('technical-research-collect',[...common,'--technical-research-file',fromInput('technical-draft.json'),'--output',path.join(work,'collected.json')]);
 need(a.status==='collected'&&a.business_authorized===false);
 const collected=safeRead(work,'collected.json');
 need(collected.sources.length===11&&a.technical_research_sha256===hash(collected));
 // Exact original prepared draft content apart from official receipts.
 const strip=structuredClone(collected);delete strip.verification;for(const s of strip.sources)delete s.receipt;
 need(JSON.stringify(strip)===JSON.stringify(draft));
 for(const s of collected.sources){need(s.receipt&&s.receipt.bytes>0&&s.receipt.bytes<=2097152&&/^[a-f0-9]{64}$/.test(s.receipt.content_sha256));}
 publish('technical-collected.json',collected);
 const b=cli('technical-research-revalidate',[...common,'--technical-research-file',path.join(work,'collected.json'),'--output',path.join(work,'revalidated.json')]);
 need(b.status==='revalidated'&&b.business_authorized===false);
 const actual=safeRead(work,'revalidated.json');need(b.technical_research_sha256===hash(actual)&&actual.verification.transport==='guarded-https-v1'&&actual.verification.observations.length===11,'transport_mismatch');
 const {verification,...prior}=actual;need(JSON.stringify(prior)===JSON.stringify(collected),'source_changed');
 const check=cli('technical-research-check',[...common,'--technical-research-file',path.join(work,'revalidated.json')]);
 need(check.status==='verified_record'&&check.business_authorized===false&&check.authenticity==='local_record_not_authenticated'&&check.technical_research_sha256===hash(actual)&&check.technology_sha256===lib.technologyBodyHash(t)&&check.context_sha256===t.context_sha256&&check.source_map.filter(x=>x.origin==='technical').length===11&&check.source_map.filter(x=>x.origin==='domain').length===12);
 need(JSON.stringify(snapshots())===JSON.stringify(expected),'input_changed');
 report.context_sha256=t.context_sha256;report.technology_sha256=lib.technologyBodyHash(t);report.technical_research_sha256=hash(actual);report.source_map=check.source_map;report.domain_raw_sha256=expected['domain-actual.json'];report.domain_receipts=12;report.technical_receipts=11;report.transport=check.transport;report.authenticity=check.authenticity;
 publish('technical-revalidated.json',actual);report.result='verified_record_proposed_only';
}catch(e){report.failure={phase,reason:permitted.has(e?.safe)?e.safe:'command_failed'};}
finally{fs.writeFileSync(path.join(out,'status.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});}
process.exitCode=report.result==='verified_record_proposed_only'?0:2;
