import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const expected=Object.freeze({
'msvc-cl':'d8c46a127d398eba987caecda686ec54f8563774535d364a784aaffac7daadee',
'msvc-link':'5aaf9365fabd86eb2a7f3fccd85c835e1453c462a93d44270058ba583414c276',
'msvc-c1xx':'b81dee743af12f5447d091b132a15613e3ab28aeae69b3c16c708101a7926691',
'msvc-c2':'edec5bd39cd78cf31137e7a387f94753dc69b5a1ed5a16725a61aa1bfbe67580'
});
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const safe=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
export function validateEvidence(x){
  if(!exact(x,['schema','status','host','imageOS','imageVersion','commit','runId','execution','qualification','networkIsolation','gateEffect','candidates'])||
     x.schema!=='uvd-p1a-identity-lab-v1'||x.status!=='metadata_only'||x.host!=='windows-server-2025-x64-ci'||!safe(x.imageOS)||!safe(x.imageVersion)||
     typeof x.commit!=='string'||!/^[a-f0-9]{40}$/.test(x.commit)||typeof x.runId!=='string'||!/^[0-9]{1,20}$/.test(x.runId)||
     x.execution!=='not_performed'||x.qualification!=='not_established'||x.networkIsolation!=='not_asserted'||x.gateEffect!=='none'||
     !Array.isArray(x.candidates)||x.candidates.length!==4)return false;
  const seen=new Set();
  for(const c of x.candidates){
   if(!c||typeof c.tool_id!=='string'||!Object.hasOwn(expected,c.tool_id)||seen.has(c.tool_id))return false;
   seen.add(c.tool_id);
   if(c.status==='exact_match'){
    if(c.sha256!==expected[c.tool_id]||c.trust!=='not_verified')return false;
    if(c.signature==='embedded_cms_signature_math_valid'){
     if(!exact(c,['tool_id','status','sha256','signature','certificate_sha256','trust'])||!digest(c.certificate_sha256))return false;
    }else if(!exact(c,['tool_id','status','sha256','signature','trust'])||!['no_embedded_certificate','cms_unavailable_or_unverified'].includes(c.signature))return false;
   }else if(!exact(c,['tool_id','status'])||!['identity_mismatch','not_available','path_or_read_blocked'].includes(c.status))return false;
  }
  return seen.size===4;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const b=readFileSync(process.argv[2]);if(b.length>32768)throw Error('bounds');
  const x=JSON.parse(b.toString('utf8'));if(!validateEvidence(x))throw Error('schema');
  if(process.env.GITHUB_SHA&&x.commit!==process.env.GITHUB_SHA)throw Error('commit');
  if(process.env.GITHUB_RUN_ID&&x.runId!==process.env.GITHUB_RUN_ID)throw Error('run');
  console.log('Metadata schema verified; no execution, qualification or trust assertion.');
 }catch{console.error('Bounded evidence rejected.');process.exitCode=2}
}
