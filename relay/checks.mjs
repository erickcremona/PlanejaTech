import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
export const need=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{reason_code:code});};
export const bytes=o=>Buffer.from(JSON.stringify(o,null,2)+'\n','utf8');
export const pin=(b,h,c)=>{need(sha(b)===h,c);return b;};
export function regular(p,max=2*1024*1024){
 const a=fs.lstatSync(p);need(a.isFile()&&!a.isSymbolicLink()&&a.nlink===1&&a.size>0&&a.size<=max,'regular_bound');
 const b=fs.readFileSync(p),z=fs.lstatSync(p);need(b.length===a.size&&z.dev===a.dev&&z.ino===a.ino&&z.size===a.size&&z.mtimeMs===a.mtimeMs&&z.ctimeMs===a.ctimeMs&&!z.isSymbolicLink(),'file_changed');return b;
}
export const safeRel=r=>typeof r==='string'&&r.length<=280&&!/[\\:\x00-\x1f]/.test(r)&&!r.startsWith('/')&&!r.split('/').some(s=>!s||s==='.'||s==='..'||/[. ]$/.test(s));
export function tree(root,{excluded=[]}={}){
 const rows=[];let total=0;root=fs.realpathSync(root);
 function walk(dir,prefix=''){for(const d of fs.readdirSync(dir,{withFileTypes:true})){const rel=prefix+d.name,p=path.join(dir,d.name);if(!prefix&&excluded.includes(d.name))continue;need(safeRel(rel),'tree_path');const s=fs.lstatSync(p);need(!s.isSymbolicLink(),'tree_link');if(s.isDirectory()){need(fs.realpathSync(p)===p,'tree_reparse');walk(p,rel+'/');}else{need(s.isFile()&&s.nlink===1&&s.size<=8*1024*1024,'tree_file');const b=fs.readFileSync(p),z=fs.lstatSync(p);need(b.length===s.size&&z.dev===s.dev&&z.ino===s.ino&&z.size===s.size&&z.mtimeMs===s.mtimeMs,'tree_size');total+=b.length;need(total<=96*1024*1024&&rows.length<1500,'tree_total');rows.push([rel,sha(b)]);}}}
 walk(root);rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);need(new Set(rows.map(x=>x[0].toLowerCase())).size===rows.length,'tree_windows_collision');return {count:rows.length,sha256:sha(Buffer.from(JSON.stringify(Object.fromEntries(rows))))};
}
export function verifyTree(root,count,digest,opts){const t=tree(root,opts);need(t.count===count&&t.sha256===digest,'tree_pin');return t;}
export function stripReceipts(value){const clone=structuredClone(value);need(Array.isArray(clone.sources)&&clone.sources.length===12,'source_count');for(const s of clone.sources)delete s.receipt;return clone;}
export function projectReceipts(value){need(value.sources.length===12&&new Set(value.sources.map(s=>s.id)).size===12,'receipt_count');return value.sources.map(s=>{const r=s.receipt;need(s.required===true&&r&&JSON.stringify(Object.keys(r).sort())===JSON.stringify(['accessed_at','bytes','content_sha256','final_url'])&&/^[a-f0-9]{64}$/.test(r.content_sha256)&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<=2*1024*1024&&typeof r.final_url==='string'&&r.final_url.startsWith('https://'),'receipt_shape');return {id:s.id,final_url:r.final_url,content_sha256:r.content_sha256,bytes:r.bytes};});}
export function compareCollected(draft,collected,prior){need(JSON.stringify(stripReceipts(collected))===JSON.stringify(draft),'declaration_drift');need(sha(Buffer.from(JSON.stringify(prior)))==='dad29d6dd0840b652bb153475d19459c779f3dae28a4afa96d5788030ab89cc9','prior_receipt_pin');const rows=projectReceipts(collected);const urlDrift=rows.filter((r,i)=>r.final_url!==prior[i].final_url).map(r=>r.id);return {match:JSON.stringify(rows)===JSON.stringify(prior),drift_ids:rows.filter((r,i)=>JSON.stringify(r)!==JSON.stringify(prior[i])).map(r=>r.id),url_drift_ids:urlDrift,raw_pair_publishable:urlDrift.length===0,receipt_projection:rows.map(({id,final_url,content_sha256,bytes})=>({id,final_url_sha256:sha(Buffer.from(final_url)),content_sha256,bytes}))};}
export function parseGitTreeRows(raw,count){const text=raw.toString('utf8');need(Buffer.from(text,'utf8').equals(raw)&&text.endsWith('\x00'),'git_tree_nul');const lines=text.slice(0,-1).split('\x00');need(lines.length===count,'git_tree_count');const rows=[];for(const l of lines){const match=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(l);need(match&&safeRel(match[3]),'git_tree_entry');rows.push({mode:match[1],id:match[2],path:match[3]});}need(new Set(rows.map(r=>r.path.toLowerCase())).size===rows.length,'git_tree_path_collision');return rows;}
export function verifyGitTree(raw,count){parseGitTreeRows(raw,count);}
export function parseGitBatch(raw,rows){
 need(Buffer.isBuffer(raw)&&raw.length<=100*1024*1024&&Array.isArray(rows)&&rows.length<=1500,'git_batch_bound');
 let pos=0,total=0;const result=[];
 for(const row of rows){
  const end=raw.indexOf(10,pos);need(end>=pos&&end-pos<=128,'git_batch_header');
  const header=raw.subarray(pos,end).toString('ascii'),m=/^([a-f0-9]{40}) blob (0|[1-9][0-9]{0,7})$/.exec(header);
  need(m&&m[1]===row.id,'git_batch_header');const size=Number(m[2]);need(size<=8*1024*1024&&total+size<=96*1024*1024,'git_batch_bound');
  const start=end+1,stop=start+size;need(stop<raw.length&&raw[stop]===10,'git_batch_truncated');const data=raw.subarray(start,stop);
  const actual=crypto.createHash('sha1').update(Buffer.from('blob '+size+'\0')).update(data).digest('hex');need(actual===row.id,'git_blob_hash');
  result.push({path:row.path,mode:row.mode,bytes:data});pos=stop+1;total+=size;
 }
 need(pos===raw.length,'git_batch_trailing');return result;
}
export function verifyPendingState(s){need(s.project_mode==='attached'&&s.scope_status==='pending'&&s.plan_gate==='pending'&&s.plan_path===null&&s.approval_path===null,'state_unexpected_gate');return true;}

export const evidenceAllowlist=new Set(['summary.json','guard.json','current-capability-check.json','research-diagnose-offline.json','route.json','research-diagnose-online.json','research-collect.json','historical-receipt-comparison.json','specialist-check.json','specialist-prepare.json','specialist-status.json','capability-report.json','capability-status.json','managed/project.json','managed/project-link.json','managed/references/business-context.json','managed/references/project-state-before.json','managed/references/project-state-after.json','managed/references/current-bussola-r3-draft.json','managed/references/current-bussola-r3-collected.json','managed/references/current-bussola-r3-collected.json.capability-binding.json','managed/references/domain-preparation.json','managed/references/domain-preparation.json.capability-binding.json','managed/references/domain-specialist.json','managed/references/capability-recommendations.md','managed/tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md','managed/.agents/skills/planejatech-especialista-dominio/SKILL.md']);
