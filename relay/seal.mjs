import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {regular,sha,need,safeRel,evidenceAllowlist} from './checks.mjs';
export function checkSeal(out){
 const root=fs.realpathSync(out);const m=JSON.parse(regular(path.join(root,'manifest.json'),32*1024));need(Array.isArray(m)&&m.length>=2&&m.length<=40,'manifest_bound');const seen=new Set();let total=0;
 for(const r of m){need(Object.keys(r).length===3&&safeRel(r.path)&&evidenceAllowlist.has(r.path)&&!seen.has(r.path)&&Number.isInteger(r.bytes)&&r.bytes>0&&r.bytes<=256*1024&&/^[a-f0-9]{64}$/.test(r.sha256),'manifest_entry');seen.add(r.path);const b=regular(path.join(root,r.path),256*1024);need(b.length===r.bytes&&sha(b)===r.sha256,'evidence_file_pin');total+=b.length;need(total<=2*1024*1024,'evidence_total');}
 need(seen.has('summary.json')&&seen.has('guard.json'),'summary_guard_absent');const files=[];
 function walk(d,prefix=''){for(const e of fs.readdirSync(d,{withFileTypes:true})){const n=prefix+e.name,f=path.join(d,e.name);need(safeRel(n)&&!e.isSymbolicLink(),'seal_path');if(e.isDirectory()){need(fs.realpathSync(f)===f,'seal_reparse');walk(f,n+'/');}else{need(e.isFile(),'seal_file');files.push(n);}}}
 walk(root);need(JSON.stringify(files.sort())===JSON.stringify([...seen,'manifest.json'].sort()),'seal_extra_file');
 const summary=JSON.parse(regular(path.join(root,'summary.json')));need(summary.approval===false&&summary.business_authorized===false&&summary.execution_authorized===false&&summary.gate_effect==='none'&&summary.retry_allowed===false&&summary.consultations_executed===false&&summary.source_scope==='public_main_only'&&summary.private_candidate_included===false&&summary.transfer_to_private_candidate_authorized===false&&summary.source_files===724,'summary_authority');
 const cmpName='historical-receipt-comparison.json',pair=['managed/references/current-bussola-r3-collected.json','managed/references/current-bussola-r3-collected.json.capability-binding.json'];
 const cmp=seen.has(cmpName)?JSON.parse(regular(path.join(root,cmpName))):null;
 if(cmp?.raw_pair_withheld_unreviewed_url===true)need(pair.every(n=>!seen.has(n)),'unreviewed_url_exposure');
 if(summary.status==='research_prepared_current_structural_only')need(summary.source_and_model_preserved===true&&summary.cleanup_verified===true&&summary.product_changed===false&&summary.stage==='completed'&&summary.reason_code==='none'&&summary.network==='attempted'&&summary.source_scope==='public_main_only'&&summary.private_candidate_included===false&&summary.transfer_to_private_candidate_authorized===false&&summary.source_files===724&&cmp?.match===true&&cmp.raw_pair_publishable===true&&cmp.raw_pair_withheld_unreviewed_url===false&&[...evidenceAllowlist].every(n=>seen.has(n)),'summary_success_integrity');
 else need(summary.status==='blocked_or_inconclusive','summary_status');
 return {status:'sealed_sanitized_evidence',files:files.length,bytes:total,authority:'none'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(checkSeal(process.argv[2])));}catch{console.error('evidence seal invalid');process.exitCode=2;}}
