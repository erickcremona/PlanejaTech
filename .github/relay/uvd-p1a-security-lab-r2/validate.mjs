import {readFileSync,statSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const ids=['msvc-cl','msvc-link','msvc-c1xx','msvc-c2'];
const checks=['appcontainer_token','zero_capabilities','low_integrity','no_loopback_exemption','job_limits','allowed_read','allowed_write','outside_read_denied','outside_write_denied','loopback_denied','local_interface_denied','local_listener_positive','process_exit','outside_preserved','job_timeout_cleanup'];
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
export function validate(x){
 if(!exact(x,['schema','commit','run_id','host','qualification','gate_effect','candidate_execution','product_compilation','status','stop_stage','trust','unsigned_control','containment','cleanup'])||x.schema!=='uvd-p1a-security-lab-v2'||typeof x.commit!=='string'||!/^[a-f0-9]{40}$/.test(x.commit)||typeof x.run_id!=='string'||!/^[0-9]{1,20}$/.test(x.run_id)||x.host!=='windows-server-2025-x64-ci'||x.qualification!=='not_established'||x.gate_effect!=='none'||x.candidate_execution!=='not_performed'||x.product_compilation!=='not_performed'||x.status!=='bounded_observations'||!['initialize','temporary-canary-label','compile-synthetic-verifier-only','unsigned-control','containment','candidate-local-policy','completed'].includes(x.stop_stage)||!['not_run','rejected','unexpected_pass','inconclusive'].includes(x.unsigned_control)||!['not_run','confirmed','inconclusive'].includes(x.cleanup))return false;
 if(!Array.isArray(x.trust)||x.trust.length!==ids.length||new Set(x.trust.map(t=>t?.tool_id)).size!==ids.length)return false;
 for(const t of x.trust){if(!exact(t,['tool_id','identity','local_policy'])||!ids.includes(t.tool_id)||!['not_checked','exact_match','mismatch','blocked'].includes(t.identity)||!['not_run','cache_policy_pass','cache_policy_rejected_or_unavailable'].includes(t.local_policy)||t.identity!=='exact_match'&&t.local_policy!=='not_run')return false;}
 const c=x.containment;if(!exact(c,['status','checks'])||!['not_run','blocked_or_partial','all_probes_passed'].includes(c.status)||!Array.isArray(c.checks)||c.checks.length>checks.length||new Set(c.checks.map(v=>v?.id)).size!==c.checks.length)return false;
 const attempted=x.trust.some(t=>t.identity!=='not_checked');
 if(c.status==='not_run')return c.checks.length===0&&!attempted&&x.stop_stage!=='completed';
 if(c.checks.length!==checks.length||!c.checks.every(v=>exact(v,['id','status'])&&checks.includes(v.id)&&['passed','failed','not_observed'].includes(v.status)))return false;
 const all=c.checks.every(v=>v.status==='passed')&&x.unsigned_control==='rejected';
 if(attempted&&!all)return false;
 if(x.stop_stage==='completed'&&(!all||c.status!=='all_probes_passed'||!x.trust.every(t=>t.identity==='exact_match'&&t.local_policy==='cache_policy_pass')))return false;
 return c.status!=='all_probes_passed'||(all&&x.cleanup==='confirmed');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{if(process.argv.length!==3||statSync(process.argv[2]).size>32768||!validate(JSON.parse(readFileSync(process.argv[2],'utf8'))))throw Error();console.log('Bounded evidence accepted. No trust/qualification promotion.')}catch{console.error('Evidence rejected.');process.exitCode=2}}
