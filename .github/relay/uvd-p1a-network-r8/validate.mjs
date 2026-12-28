import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const statuses=['passed','failed','not_observed'];
const enums=(v,x)=>typeof v==='string'&&x.includes(v);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.sort().join('|');
const require=(v)=>{if(!v)throw Error('closed evidence rejected')};
export function classify(r,route){
 if(r.listener==='connection'||r.socket==='connected')return 'connection_observed';
 return r.before==='passed'&&r.after==='passed'&&r.listener==='none'&&r.process==='passed'&&(r.socket==='timed_out'||r.socket==='access_denied'||r.socket==='socket_error')&&['verified_loopback','verified_package_default'].includes(r.event)?'denied':'inconclusive';
}
function route(r,kind){
 require(exact(r,['before','after','listener','process','socket','code','event','decision']));
 require([r.before,r.after,r.process].every(x=>enums(x,statuses)));
 require(enums(r.listener,['none','connection','not_observed']));
 require(enums(r.socket,['connected','access_denied','socket_error','timed_out','unexpected_error','not_observed']));
 require(Number.isInteger(r.code)&&r.code>=0&&r.code<=65535);
 require(r.socket==='access_denied'?r.code===10013:r.socket==='socket_error'?r.code>0&&r.code!==10013:r.code===0);
 require(enums(r.event,['not_checked','unavailable','not_found','matched_block','identity_mismatch','filter_unverified','verified_loopback','verified_package_default']));
 require(r.decision===classify(r,kind));
}
export function validate(o){
 require(exact(o,['schema','commit','run_id','host','qualification','gate_effect','candidate_execution','product_compilation','environment_binding','launch_stage','launch_code','token','zero_capabilities','low_integrity','no_loopback_exemption','job_limits','loopback','local_interface','timeout','cleanup','netevents_before','netevents_after']));
 require(o.schema==='uvd-p1a-network-r8'&&/^[a-f0-9]{40}$/.test(o.commit)&&/^[0-9]{1,20}$/.test(o.run_id)&&o.host==='windows-server-2025-x64-ci'&&o.qualification==='not_established'&&o.gate_effect==='none'&&o.candidate_execution==='not_performed'&&o.product_compilation==='not_performed');
 require(enums(o.environment_binding,['not_checked','profile_path_verified','profile_and_temp_verified']));
 require(enums(o.launch_stage,['not_attempted','attribute_size','attribute_init','security_caps','job_create','job_limits','process_suspended','job_assignment','token_check','network_exemptions','resume_synthetic','wait_process','timeout_cleanup','timeout_finished']));
 require(Number.isInteger(o.launch_code)&&o.launch_code>=0&&o.launch_code<=4294967295);
 const controls=[o.token,o.zero_capabilities,o.low_integrity,o.no_loopback_exemption,o.job_limits];require(controls.every(x=>enums(x,statuses)));
 route(o.loopback,"loopback");route(o.local_interface,"local_interface");require(enums(o.timeout,statuses));require(enums(o.cleanup,['confirmed','inconclusive','not_run']));
 require([o.netevents_before,o.netevents_after].every(x=>enums(x,["enabled","disabled","unavailable","not_checked"])));
 if(o.netevents_before!=="enabled")require(o.loopback.process==="not_observed"&&o.local_interface.process==="not_observed"&&o.timeout==="not_observed");
 if(o.timeout!=='not_observed'){require(o.netevents_before==="enabled"&&o.loopback.decision==='denied'&&o.local_interface.decision==='denied' );}
 if(o.timeout==='passed'){require(controls.every(x=>x==='passed')&&o.launch_stage==='timeout_finished'&&o.launch_code===0&&o.environment_binding==='profile_and_temp_verified');}
 return o;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const b=readFileSync(process.argv[2]);require(b.length<=32768);validate(JSON.parse(b));console.log('bounded report schema validated; no qualification')}
