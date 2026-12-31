import fs from 'node:fs';import path from 'node:path';import cp from 'node:child_process';
import {sha,need,regular,safeRel} from './checks.mjs';
export const REPO='erickcremona/PlanejaTech',BRANCH='refs/heads/dot/bussola-public-raw-r4-research-once',RESERVATION='bussola-public-raw-r4-research-once-20261231';
export const WORKFLOW='.github/workflows/bussola-public-raw-r4-research-once.yml';
export const PARAM_SHA='002b3a439e01672c36904e6bd081045d553be230dc575561cf8e24d8ddd10d31';
const issha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s)&&s!=='0'.repeat(40);
const boundedImage=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(s);
export function eventContract(env,e,tr,parent,delta,workflows,manifest,platform,arch,node){
 need(platform==='win32'&&arch==='x64'&&node==='v24.24.0'&&env.GITHUB_ACTIONS==='true'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&env.RUNNER_OS==='Windows'&&env.RUNNER_ARCH==='X64','actual_windows_node');
 need(boundedImage(env.ImageOS)&&boundedImage(env.ImageVersion)&&env.GITHUB_REPOSITORY===REPO&&env.GITHUB_REF===BRANCH&&env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_JOB==='bussola_public_raw_r4_research','actual_event_env');
 need(e.repository?.full_name===REPO&&e.repository?.private===false&&String(e.repository?.id)==='1507899748'&&e.ref===BRANCH&&e.before==='0'.repeat(40)&&e.created===true&&e.deleted===false&&e.forced===false&&issha(parent)&&issha(e.after)&&e.after===env.GITHUB_SHA&&parent!==e.after,'one_use_event');
 need(JSON.stringify(delta)===JSON.stringify(['A\trelay/trigger.json'])&&JSON.stringify(workflows)===JSON.stringify([WORKFLOW]),'single_delta_workflow');
 need(JSON.stringify(tr)===JSON.stringify({reservation:RESERVATION,parent,relay_manifest_sha256:manifest,attempt:1}),'trigger_binding');
 need(/^[0-9]+$/.test(env.GITHUB_RUN_ID??''),'run_id');
 return {status:'hosted_windows_observed',run_id:env.GITHUB_RUN_ID,attempt:1,head:env.GITHUB_SHA,parent,relay_manifest_sha256:manifest,image_os_observed:env.ImageOS,image_version_observed:env.ImageVersion,node,external_reservation_required:true,authority:'none',approval:false,business_authorized:false,execution_authorized:false,gate_effect:'none',retry_allowed:false};
}
function git(root,...a){return cp.execFileSync('git',['-C',root,...a],{encoding:'utf8',timeout:10000,maxBuffer:1024*1024,windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();}
export function verifyGuard(root,pin,env=process.env){
 need(/^[a-f0-9]{64}$/.test(pin),'manifest_pin_format');const relay=path.join(root,'relay'),m=regular(path.join(relay,'RELAY-SHA256SUMS'),16384);need(sha(m)===pin,'manifest_pin');
 const expected=['checks.mjs','checks.test.mjs','controller.mjs','guard.mjs','guard.test.mjs','public-parameters.json','public-context.json','public-preparation.json','seal.mjs','seal.test.mjs'].sort();
 const rows=m.toString('utf8').trimEnd().split(/\r?\n/).map(l=>{const x=/^([a-f0-9]{64})  ([A-Za-z0-9._-]+)$/.exec(l);need(x&&safeRel(x[2]),'manifest_shape');return [x[2],x[1]];});
 need(JSON.stringify(rows.map(q=>q[0]).sort())===JSON.stringify(expected),'manifest_file_set');
 for(const [n,h] of rows)need(sha(regular(path.join(relay,n)))===h,'relay_file_pin');need(sha(regular(path.join(relay,'public-parameters.json')))===PARAM_SHA,'parameter_pin');
 need(git(root,'rev-parse','HEAD')===env.GITHUB_SHA,'head_mismatch');const parentRow=git(root,'rev-list','--parents','-n','1','HEAD').split(' ');need(parentRow.length===2&&parentRow[0]===env.GITHUB_SHA,'single_parent');const parent=parentRow[1];
 const delta=git(root,'diff','--name-status','--no-renames',parent,'HEAD').split(/\r?\n/);const w=git(root,'ls-tree','-r','--name-only','HEAD','.github/workflows').split(/\r?\n/);
 const full=git(root,'ls-tree','-r','--name-only','HEAD').split(/\r?\n/).sort();const exact=['.gitattributes',WORKFLOW,'relay/RELAY-SHA256SUMS','relay/trigger.json',...expected.map(n=>'relay/'+n)].sort();need(JSON.stringify(full)===JSON.stringify(exact),'exact_public_tree');
 const event=JSON.parse(regular(env.GITHUB_EVENT_PATH,4*1024*1024)),trigger=JSON.parse(regular(path.join(relay,'trigger.json'),4096));
 return eventContract(env,event,trigger,parent,delta,w,pin,process.platform,process.arch,process.version);
}
