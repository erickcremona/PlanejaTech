// Fixed web/React-Vite Linux profile. No external installation or model dispatch.
// The candidate is copied into an immutable input; only designated temporary
// output mounts are writable. The caller still reports Node tests separately.
import {lstatSync,existsSync,readFileSync,writeFileSync,mkdirSync,readdirSync,createReadStream,realpathSync,chmodSync,constants,openSync,fstatSync,closeSync,readlinkSync,copyFileSync,rmSync,statfsSync,writeSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname,join,relative,isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertNoLinks,contained,assertSanitized} from './paths.mjs';
import {owns} from './candidate.mjs';
import {parseUiReport} from './ui-report.mjs';
import {atomicFileWrite} from './adoption-recovery.mjs';
export const DOCKER_BACKEND='linux-docker-network-none-v1';
const digest=value=>createHash('sha256').update(value).digest('hex');
const executableDir=dirname(fileURLToPath(import.meta.url));
const browserMarker=/['"](?:@playwright\/test|playwright(?:-core)?|@axe-core\/playwright)(?:\/[^'"]*)?['"]/;
export function uiTestKind(path,bytes){
 const declared=/(?:^|\/)frontend\/tests?\/(?:.*\/)?[^/]+\.spec\.(?:mjs|cjs|js|ts|mts|cts)$/i.test(path);
 const jsTest=/(?:^|\/)(?:[^/]+\.)?(?:test|spec)\.(?:mjs|cjs|js|ts|mts|cts)$/.test(path);
 if(/^frontend\/tests\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.a11y\.spec\.mjs$/.test(path))return 'accessibility';
 if(/^frontend\/tests\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.spec\.mjs$/.test(path))return 'browser';
 if(declared || jsTest && (browserMarker.test(bytes?.toString('utf8')??'') || /(?:^|\/)frontend\/tests?\/browser\.test\./.test(path)))return 'unsupported_browser';
 return jsTest&&/\.(?:mjs|cjs|js)$/.test(path)?'node':null;
}
export {parseUiReport} from './ui-report.mjs';
export function uiPlan({buffers,frozen,requestedTests,requiredUiChecks}){
 const kinds=new Map([...buffers,...frozen].map(([p,b])=>[p,uiTestKind(p,b)]));
 const browserKinds=new Set(['browser','accessibility','unsupported_browser']);
 const requestedUi=requestedTests.filter(p=>browserKinds.has(kinds.get(p)));
 const frozenUi=frozen.filter(([p,b])=>browserKinds.has(uiTestKind(p,b))).map(([p,b])=>({path:p,kind:uiTestKind(p,b),sha256:digest(b)}));
 const uiRequired=requiredUiChecks.length>0||requestedUi.length>0||frozenUi.length>0||[...kinds.values()].some(k=>browserKinds.has(k));
 if(!uiRequired)return {required:false};
 if(JSON.stringify([...requiredUiChecks].sort())!==JSON.stringify(['ui_accessibility','ui_browser','ui_build']))return {required:true,reason:'isolated_ui_executor_unavailable'};
 if([...kinds.values()].includes('unsupported_browser'))return {required:true,reason:'unsupported_ui_test_runner'};
 const original=new Map(buffers);
 const candidateUi=requestedUi.map(path=>({path,kind:uiTestKind(path,original.get(path)),sha256:original.has(path)?digest(original.get(path)):null}));
 if(!frozenUi.some(x=>x.kind==='browser')||!frozenUi.some(x=>x.kind==='accessibility'))return {required:true,reason:'ui_frozen_oracles_missing'};
 if(!candidateUi.some(x=>x.kind==='browser')||!candidateUi.some(x=>x.kind==='accessibility')||candidateUi.some(x=>!x.sha256))
  return {required:true,reason:'ui_tests_not_declared'};
 return {required:true,frozenUi,candidateUi};
}
// Read fresh, separately prepared, bounded public cache/browser trees. Do
// not mount host home, global npm cache or arbitrary user-supplied paths.
// Links, hardlinks, private-looking paths and special files are rejected.
const TMPFS_MAGIC=0x01021994n;
const MAX_STAGING=1536n*1024n*1024n;
function mountRows(){
 return readFileSync('/proc/self/mountinfo','utf8').split('\n').filter(Boolean).map(line=>{
  const fields=line.split(' ');return fields[4].replace(/\\([0-7]{3})/g,(_,code)=>String.fromCharCode(Number.parseInt(code,8)));
 });
}
function rejectSubmounts(root,{allowRoot=false}={}){
 const absolute=realpathSync(root);
 if(mountRows().some(path=>path.startsWith(absolute+'/')||!allowRoot&&path===absolute))throw Error('ui_source_mount_invalid');
}
function boundedStaging(root){
 assertNoLinks(root);
 const path=realpathSync(root),st=lstatSync(path),fs=statfsSync(path,{bigint:true});
 if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o022))throw Error('ui_staging_quota_required');
 if(!mountRows().includes(path)||BigInt(fs.type)!==TMPFS_MAGIC||fs.blocks*fs.bsize>MAX_STAGING||fs.blocks*fs.bsize<=0n||fs.bavail*fs.bsize<256n*1024n*1024n)throw Error('ui_staging_quota_required');
 rejectSubmounts(path,{allowRoot:true});return path;
}
async function sourceDigest(root,deadline,{copyTo}={}){
 rejectSubmounts(root);
 assertNoLinks(root);
 const rows=[];let total=0,count=0;
 async function walk(dir,prefix=''){
  for(const name of readdirSync(dir).sort()){
   if(Date.now()>=deadline)throw Error('timeout');
   const rel=prefix?prefix+'/'+name:name;
   if(/(^|\/)(?:\.git|\.ssh|\.aws|\.npmrc|secrets?|credentials|auth\.json|\.env(?:\.|$)|_logs)(?:\/|$)|\.(?:pem|pfx|key)$/i.test(rel))throw Error('ui_dependency_source_invalid');
   const file=contained(root,rel),stat=lstatSync(file);
   if(++count>20000)throw Error('ui_dependency_source_invalid');
   if(stat.isDirectory()){if(copyTo)mkdirSync(contained(copyTo,rel),{mode:0o755});await walk(file,rel);continue;}
   if(!stat.isFile()||stat.nlink!==1||stat.size>512*1024*1024||(total+=stat.size)>1536*1024*1024)throw Error('ui_dependency_source_invalid');
   const hash=createHash('sha256');let seen=0;
   const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
   let output;
   try{
    if(copyTo)output=openSync(contained(copyTo,rel),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL,0o444|(stat.mode&0o111));
    const before=fstatSync(fd);
    if(!before.isFile()||before.nlink!==1||before.size!==stat.size||before.ino!==stat.ino||before.dev!==stat.dev)throw Error('ui_dependency_source_invalid');
    for await(const chunk of createReadStream(file,{fd,autoClose:false})){seen+=chunk.length;if(seen>stat.size||Date.now()>=deadline)throw Error('ui_dependency_source_invalid');hash.update(chunk);if(output!==undefined){let offset=0;while(offset<chunk.length){const n=writeSync(output,chunk,offset,chunk.length-offset);if(n<=0)throw Error('ui_dependency_source_invalid');offset+=n;}}}
    const after=fstatSync(fd);
    if(seen!==stat.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('ui_dependency_source_invalid');
   }finally{closeSync(fd);if(output!==undefined)closeSync(output);}
   rows.push([rel,hash.digest('hex'),stat.mode&0o111]);
  }
 }
 await walk(root);rejectSubmounts(root);
 if(!rows.length)throw Error('ui_dependency_source_invalid');
 return digest(JSON.stringify(rows));
}
const blocked=(reason,started=false)=>({status:'blocked',reason_code:reason,execution_started:started});
const officialPackages=[['react','19.3.1'],['react-dom','19.3.1'],['vite','8.3.7'],['@playwright/test','1.65.0'],['playwright','1.65.0'],['playwright-core','1.65.0'],['@axe-core/playwright','4.14.0']];
export function verifyUiPackage(pkg,lock){
 if(!['vite build','tsc --noEmit && vite build'].includes(pkg?.scripts?.build)||lock?.lockfileVersion!==3||!lock.packages)return false;
 for(const [name,version]of officialPackages){
  const entry=lock.packages['node_modules/'+name];
  if(entry?.version!==version||entry.resolved!=='https://registry.npmjs.org/'+name+'/-/'+name.split('/').at(-1)+'-'+version+'.tgz')return false;
 }
 for(const [path,entry] of Object.entries(lock.packages)){
  if(path==='')continue;
  try{const url=new URL(entry.resolved);if(!path.startsWith('node_modules/')||url.origin!=='https://registry.npmjs.org'||url.username||url.password||url.search||url.hash||!/^sha512-[A-Za-z0-9+/=]+$/.test(entry.integrity??'')||entry.link)return false;}catch{return false;}
 }
 return true;
}
const docker='/usr/bin/docker';
const sourceRecipe='planejatech-ui-node24.24-playwright1.65-official-runtime-v1';
const recipeSha=()=>digest(readFileSync(new URL('../../fabrica/ui/runtime/Dockerfile',import.meta.url)));
const runtimeLockSha=()=>digest(readFileSync(new URL('../../fabrica/ui/react-vite/package-lock.json',import.meta.url)));
export function allowedRuntimeEnv(rows){
 if(!Array.isArray(rows))return false;
 const allowed=new Set(['PATH','NODE_VERSION','YARN_VERSION','HOME']);const seen=new Set();
 for(const row of rows){
  if(typeof row!=='string'||row.includes('\n')||!row.includes('='))return false;
  const key=row.slice(0,row.indexOf('=')),value=row.slice(row.indexOf('=')+1);
  if(!allowed.has(key)||seen.has(key)||value.length>256||key==='NODE_VERSION'&&value!=='24.24.0')return false;
  seen.add(key);
 }
 return seen.has('PATH')&&seen.has('NODE_VERSION');
}
const env={PATH:'/usr/bin:/bin',DOCKER_CONFIG:'/nonexistent-planejatech-local-docker-config'};
const hostArgs=['--host','unix:///var/run/docker.sock'];
// Stock Playwright JSON includes base64 attachments and formatting. Use a
// fixed 4 MiB capture per stream for that reporter only; all other Docker
// commands keep their previous limits, and Docker log rotation stays 4m.
export function uiAttachedCaptureLimit(browserReport=false){return (browserReport===true?4:2)*1024*1024;}
export function uiAttachedOutputReason(result,browserReport=false){return browserReport===true&&result.error?.code==='ENOBUFS'?'ui_browser_output_limit':null;}
function dockerCommand(args,options={}){
 return spawnSync(docker,[...hostArgs,...args],{env,encoding:'utf8',timeout:5000,maxBuffer:uiAttachedCaptureLimit(),killSignal:'SIGKILL',...options});
}
function inspectImage(id){
 const result=dockerCommand(['image','inspect',id,'--format','{{json .}}']);
 if(result.status!==0||result.error)throw Error('isolated_ui_executor_unavailable');
 const image=JSON.parse(result.stdout);
 const labels=image.Config?.Labels??{};
 if(image.Id!==id||image.Os!=='linux'||image.Config?.Volumes&&Object.keys(image.Config.Volumes).length||!allowedRuntimeEnv(image.Config?.Env)||labels['org.planejatech.ui.recipe']!==sourceRecipe||labels['org.planejatech.ui.recipe-sha256']!==recipeSha()||labels['org.planejatech.ui.runtime-lock-sha256']!==runtimeLockSha()||!/^sha256:[a-f0-9]{64}$/.test(labels['org.planejatech.ui.base']??''))throw Error('ui_dependency_source_invalid');
 return {base_image_digest:labels['org.planejatech.ui.base'],recipe:sourceRecipe,recipe_sha256:recipeSha(),runtime_lock_sha256:runtimeLockSha()};
}
// Full Chromium is an explicit, pinned alternative in the same backend.
// A shell-only or mixed tree keeps the legacy shell behavior: it never
// falls back to a full browser when the shell is absent/unavailable at launch.
// Only the new full-only mode adds fields to the authorization manifest.
const fullBrowserDescriptor=Object.freeze({name:'chromium',revision:'1254',browserVersion:'158.0.8127.18',executable:'chromium-1254/chrome-linux64/chrome'});
export function selectUiBrowserSource(names){
 if(!Array.isArray(names)||!names.every(name=>typeof name==='string'&&/^(?:chromium_headless_shell|chromium|ffmpeg)-\d+$/.test(name))||new Set(names).size!==names.length)throw Error('ui_dependency_source_invalid');
 if(names.some(name=>name.startsWith('chromium_headless_shell-')))return {};
 if(!names.includes('chromium-'+fullBrowserDescriptor.revision)||!names.every(name=>name==='chromium-'+fullBrowserDescriptor.revision||name==='ffmpeg-1013'))throw Error('ui_dependency_source_invalid');
 return {browser_distribution:'chromium-full-v1',browser_descriptor:fullBrowserDescriptor};
}
export function validFullBrowserFile(stat){
 return stat.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=512*1024*1024&&(stat.mode&0o111)!==0;
}
export function uiBrowserUse(manifest){
 if(manifest.browser_distribution===undefined&&manifest.browser_descriptor===undefined)return {headless:true};
 if(manifest.browser_distribution!=='chromium-full-v1'||JSON.stringify(manifest.browser_descriptor)!==JSON.stringify(fullBrowserDescriptor))throw Error('ui_dependency_source_invalid');
 return {headless:true,channel:'chromium'};
}
export function uiBrowserConfig(manifest){
 const use=uiBrowserUse(manifest);
 return "export default {testDir:'/candidate/frontend/tests',timeout:120000,retries:0,workers:1,forbidOnly:true,use:"+(use.channel?"{headless:true,channel:'chromium'}":"{headless:true}")+",outputDir:'/tmp/test-results'};";
}
async function computeSourceManifest(repo,deadline){
 const root=contained(repo,'qa-artifacts/ui-executor'),cache=contained(root,'npm-cache'),browsers=contained(root,'browsers');
 if(!existsSync(cache)||!existsSync(browsers))throw Error('isolated_ui_executor_unavailable');
 if(readdirSync(cache).some(name=>name!=='_cacache')||!existsSync(join(cache,'_cacache')))throw Error('ui_dependency_source_invalid');
 const browserSelection=selectUiBrowserSource(readdirSync(browsers));
 if(browserSelection.browser_descriptor&&!validFullBrowserFile(lstatSync(contained(browsers,browserSelection.browser_descriptor.executable))))throw Error('ui_dependency_source_invalid');
 const idFile=contained(root,'docker-image-id');if(!existsSync(idFile)||lstatSync(idFile).size>128)throw Error('isolated_ui_executor_unavailable');
 const image_id=readFileSync(idFile,'utf8').trim();if(!/^sha256:[a-f0-9]{64}$/.test(image_id))throw Error('ui_dependency_source_invalid');
 const image=inspectImage(image_id);
 const pkg=readFileSync(contained(repo,'frontend/package.json')),lock=readFileSync(contained(repo,'frontend/package-lock.json'));
 if(!verifyUiPackage(JSON.parse(pkg),JSON.parse(lock)))throw Error('ui_package_contract');
 return {schema_version:1,backend:DOCKER_BACKEND,source_preparation:'explicit_public_lockfile_and_official_playwright',image_id,...image,package_sha256:digest(pkg),lock_sha256:digest(lock),cache_sha256:await sourceDigest(cache,deadline),browser_sha256:await sourceDigest(browsers,deadline),...browserSelection};
}
// Explicit operator/CI recording of prepared public sources. This is local
// observed identity, not an externally authenticated provenance attestation.
export async function recordUiSources(repo){
 if(process.platform!=='linux'||!existsSync(docker)||process.getuid()===0)throw Error('isolated_ui_executor_unavailable');
 const manifest=await computeSourceManifest(repo,Date.now()+120000);
 const target=contained(repo,'qa-artifacts/ui-executor/source-manifest.json');
 const bytes=JSON.stringify(manifest,null,2)+'\n';writeFileSync(target,bytes,{flag:'wx',mode:0o600});
 return {status:'recorded',sha256:digest(bytes),manifest};
}
// This technical authorization is separate from the business plan and must
// be recorded by the operator after independently verifying the trusted CI
// source/artifact or local preparation. No candidate command creates it.
function validApprovalEvidence(record,manifestSha256,scope){
 if(record?.manifest_sha256!==manifestSha256||record.scope!==scope||typeof record.reference!=='string'||!record.reference.trim()||record.reference.length>1000)return false;
 if(scope==='synthetic_fixture')return record.source_type==='synthetic_fixture_ci';
 if(scope!=='product'||typeof record.verified_by!=='string'||!record.verified_by.trim()||typeof record.verified_at!=='string'||!Number.isFinite(Date.parse(record.verified_at)))return false;
 if(record.source_type==='operator_verified_preparation')return true;
 return record.source_type==='verified_ci_artifact'&&/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+(?:\/job\/\d+)?$/.test(record.run_url??'')&&[record.workflow_sha256,record.artifact_sha256].every(hash=>/^[a-f0-9]{64}$/.test(hash??''));
}
export function authorizeUiSource({repo,manifestSha256,sourceReference,approvedBy,scope='product'}){
 const root=contained(repo,'qa-artifacts/ui-executor');
 if(!/^[a-f0-9]{64}$/.test(manifestSha256??'')||typeof approvedBy!=='string'||approvedBy.trim().length<1||approvedBy.length>100||!['product','synthetic_fixture'].includes(scope))throw Error('ui_source_approval_required');
 if(!/^evidence\/[A-Za-z0-9_.-]+\.json$/.test(sourceReference??''))throw Error('ui_source_approval_required');
 const manifest=readFileSync(contained(root,'source-manifest.json'));
 if(digest(manifest)!==manifestSha256)throw Error('ui_dependency_source_changed');
 const path=contained(root,sourceReference);
 if(lstatSync(path).size>8192)throw Error('ui_source_approval_required');
 const evidence=readFileSync(path),record=JSON.parse(evidence);
 if(!validApprovalEvidence(record,manifestSha256,scope))throw Error('ui_source_approval_required');
 const approval={schema_version:1,decision:'approved',scope,manifest_sha256:manifestSha256,source_reference:sourceReference,evidence_sha256:digest(evidence),approved_by:approvedBy,approved_at:new Date().toISOString()};
 writeFileSync(contained(root,'source-approval.json'),JSON.stringify(approval,null,2)+'\n',{flag:'wx',mode:0o600});
 return {status:'authorized',manifest_sha256:manifestSha256};
}
function verifyUiSourceApproval(root,manifestHash,{allowSyntheticFixture=false}={}){
 const path=contained(root,'source-approval.json');
 if(!existsSync(path)||lstatSync(path).size>8192)throw Error('ui_source_approval_required');
 const approval=JSON.parse(readFileSync(path,'utf8'));
 if(approval.schema_version!==1||approval.decision!=='approved'||approval.manifest_sha256!==manifestHash||approval.scope!=='product'&&!(allowSyntheticFixture&&approval.scope==='synthetic_fixture')||typeof approval.approved_by!=='string'||!approval.approved_by.trim()||!/^evidence\/[A-Za-z0-9_.-]+\.json$/.test(approval.source_reference??''))throw Error('ui_source_approval_required');
 const evidencePath=contained(root,approval.source_reference);
 if(lstatSync(evidencePath).size>8192)throw Error('ui_source_approval_required');
 const evidence=readFileSync(evidencePath),record=JSON.parse(evidence);
 if(digest(evidence)!==approval.evidence_sha256||!validApprovalEvidence(record,manifestHash,approval.scope))throw Error('ui_source_approval_required');
 return {approval_hash:digest(readFileSync(path)),evidence_hash:approval.evidence_sha256};
}
export async function prepareUiSource({repo,deadline,allowSyntheticFixture=false}){
 if(process.platform!=='linux'||!existsSync(docker)||process.getuid()===0)return blocked('isolated_ui_executor_unavailable');
 try{
  const root=contained(repo,'qa-artifacts/ui-executor'),manifestFile=contained(root,'source-manifest.json');
  if(!existsSync(manifestFile)||lstatSync(manifestFile).size>8192)return blocked('isolated_ui_executor_unavailable');
  const bytes=readFileSync(manifestFile),manifestHash=digest(bytes);
  const approval=verifyUiSourceApproval(root,manifestHash,{allowSyntheticFixture});
  const staging=boundedStaging(contained(root,'staging'));
  const actual=await computeSourceManifest(repo,deadline);
  if(JSON.stringify(JSON.parse(bytes))!==JSON.stringify(actual))return blocked('ui_dependency_source_changed');
  return {status:'ready',repo:realpathSync(repo),staging,cache:contained(root,'npm-cache'),browsers:contained(root,'browsers'),manifest:actual,manifest_sha256:manifestHash,approval_sha256:approval.approval_hash,evidence_sha256:approval.evidence_hash,allowSyntheticFixture};
 }catch(error){return blocked(['timeout','isolated_ui_executor_unavailable','ui_dependency_source_invalid','ui_package_contract','ui_staging_quota_required','ui_source_approval_required','ui_source_mount_invalid'].includes(error.message)?error.message:'ui_dependency_source_invalid');}
}
async function snapshotUiInputs(source,staging,deadline){
 boundedStaging(source.staging);
 const cache=join(staging,'npm-source-snapshot'),browsers=join(staging,'browser-source-snapshot');mkdirSync(cache);mkdirSync(browsers);
 if(await sourceDigest(source.cache,deadline,{copyTo:cache})!==source.manifest.cache_sha256||await sourceDigest(source.browsers,deadline,{copyTo:browsers})!==source.manifest.browser_sha256||await sourceDigest(cache,deadline)!==source.manifest.cache_sha256||await sourceDigest(browsers,deadline)!==source.manifest.browser_sha256)throw Error('ui_dependency_source_changed');
 return {...source,cache,browsers};
}
// Preserve exact local source authorization evidence in each completed run;
// later source preparation cannot invalidate an older historical receipt.
export function archiveUiAuthorization(repo,loopDirectory,evidence){
 const root=contained(repo,'qa-artifacts/ui-executor');
 const manifest=readFileSync(contained(root,'source-manifest.json'));
 const approval=readFileSync(contained(root,'source-approval.json')),record=JSON.parse(approval);
 if(!/^evidence\/[A-Za-z0-9_.-]+\.json$/.test(record.source_reference??''))throw Error('ui_source_approval_required');
 const source=readFileSync(contained(root,record.source_reference));
 if(digest(manifest)!==evidence.source_manifest_sha256||digest(approval)!==evidence.source_approval_sha256||digest(source)!==evidence.source_evidence_sha256||record.manifest_sha256!==evidence.source_manifest_sha256||record.evidence_sha256!==evidence.source_evidence_sha256)throw Error('ui_source_approval_changed');
 const dir=contained(loopDirectory,'ui-source');mkdirSync(dir,{recursive:true});
 for(const [bytes,sha]of [[manifest,evidence.source_manifest_sha256],[approval,evidence.source_approval_sha256],[source,evidence.source_evidence_sha256]]){
  if(bytes.length>8192)throw Error('ui_source_approval_required');assertSanitized(bytes.toString('utf8'));
  const path=contained(dir,sha+'.json');
  if(existsSync(path)){if(digest(readFileSync(path))!==sha)throw Error('ui_source_approval_changed');}
  else writeFileSync(path,bytes,{flag:'wx'});
 }
}
export function verifyUiAuthorizationArchive(loopDirectory,evidence){
 try{
  const files=['source_manifest_sha256','source_approval_sha256','source_evidence_sha256'].map(key=>{
   const sha=evidence[key];if(!/^[a-f0-9]{64}$/.test(sha??''))throw Error();
   const bytes=readFileSync(contained(contained(loopDirectory,'ui-source'),sha+'.json'));
   if(digest(bytes)!==sha)throw Error();return JSON.parse(bytes.toString('utf8'));
  });
  return files[1].manifest_sha256===evidence.source_manifest_sha256&&files[1].evidence_sha256===evidence.source_evidence_sha256&&files[2].manifest_sha256===evidence.source_manifest_sha256;
 }catch{return false;}
}
const pairDigest=rows=>digest(JSON.stringify(rows.map(r=>[r.path,r.sha256]).sort(([a],[b])=>a.localeCompare(b,'en'))));
export function validUiExecution(value){
 if(value?.backend!==DOCKER_BACKEND||value.isolation!=='verified'||!/^sha256:[a-f0-9]{64}$/.test(value.image_id??'')||!['cache_sha256','browser_sha256','source_manifest_sha256','source_approval_sha256','source_evidence_sha256','inputs_sha256','oracles_sha256','frozen_dependencies_sha256','candidate_dependencies_sha256','frozen_dist_sha256','candidate_dist_sha256'].every(k=>/^[a-f0-9]{64}$/.test(value[k]??'')))return false;
 return Array.isArray(value.frozen_test_files)&&Array.isArray(value.candidate_test_files)&&['browser','accessibility'].every(kind=>value.candidate_test_files.some(x=>x.kind===kind)&&value.frozen_test_files.some(x=>x.kind===kind))&&[...value.frozen_test_files,...value.candidate_test_files].every(x=>typeof x.path==='string'&&/^[a-f0-9]{64}$/.test(x.sha256??'')&&Number.isSafeInteger(x.test_count)&&x.test_count>0&&['browser','accessibility'].includes(x.kind));
}
export function uiExecutionMatchesState(value,state){
 if(!validUiExecution(value))return false;
 const roots=[...state.ownership.read,...state.ownership.write],owned=state.engineering.files.filter(f=>owns(roots,f.path));
 if(value.inputs_sha256!==pairDigest(owned)||value.oracles_sha256!==pairDigest(state.oracle_files??[]))return false;
 const uiRows=rows=>rows.filter(r=>['browser','accessibility'].includes(uiTestKind(r.path))).map(r=>[r.path,r.sha256,uiTestKind(r.path)]).sort(([a],[b])=>a.localeCompare(b,'en'));
 const observed=rows=>rows.map(r=>[r.path,r.sha256,r.kind]).sort(([a],[b])=>a.localeCompare(b,'en'));
 const requested=new Set(state.delegation.evidence_required??[]);
 return JSON.stringify(uiRows(state.oracle_files??[]))===JSON.stringify(observed(value.frozen_test_files))&&JSON.stringify(uiRows(owned.filter(r=>requested.has(r.path))))===JSON.stringify(observed(value.candidate_test_files));
}
// npm creates internal relative symlinks under node_modules/.bin. Permit
// links only within that prepared tree, validate targets, reject special,
// hardlinked or setuid/setgid paths, and hash both file bytes and link
// targets. The tree is subsequently mounted readonly to candidate processes.
function treeDigest(root,deadline,{links=false}={}){
 const rows=[];let count=0,total=0;
 function visit(dir,prefix=''){
  for(const name of readdirSync(dir).sort()){
   if(Date.now()>=deadline)throw Error('timeout');
   const path=prefix?prefix+'/'+name:name,full=join(dir,name),st=lstatSync(full);
   if(++count>20000||(st.mode&0o6000))throw Error('ui_generated_inventory_invalid');
   if(st.isSymbolicLink()){
    const to=readlinkSync(full),resolved=relative(root,realpathSync(full));
    if(!links||isAbsolute(to)||isAbsolute(resolved)||resolved==='..'||resolved.startsWith('../')||!resolved)throw Error('ui_generated_inventory_invalid');
    rows.push([path,'link',to]);continue;
   }
   if(st.isDirectory()){visit(full,path);continue;}
   if(!st.isFile()||st.nlink!==1||st.size>128*1024*1024||(total+=st.size)>768*1024*1024)throw Error('ui_generated_inventory_invalid');
   const bytes=readFileSync(full);if(bytes.length!==st.size)throw Error('ui_generated_inventory_invalid');rows.push([path,'file',digest(bytes),st.mode&0o111]);
  }
 }
 visit(root);
 if(!rows.length)throw Error('ui_generated_inventory_invalid');
 return digest(JSON.stringify(rows));
}
export function parseUiNodeTap(output,path){
 const summary=output.match(/(?:^|\n)1\.\.(\d+)\n# tests (\d+)\n# suites (\d+)\n# pass (\d+)\n# fail (\d+)\n# cancelled (\d+)\n# skipped (\d+)\n# todo (\d+)\n# duration_ms [0-9.]+\n?$/);
 if(!summary||Number(summary[4])<1||Number(summary[5])!==0||Number(summary[6])!==0||Number(summary[7])!==0||Number(summary[8])!==0||Number(summary[4])!==Number(summary[2])||Number(summary[1])<1)return 0;
 if(output.split(/\r?\n/).some(line=>['# Subtest: '+path,'# Subtest: /candidate/'+path].includes(line)))return 0;
 return Number(summary[4]);
}
function readonlyStage(dir){
 for(const name of readdirSync(dir)){
  const file=join(dir,name),st=lstatSync(file);
  if(st.isDirectory())readonlyStage(file);
  else if(st.isFile())chmodSync(file,0o444);
  else throw Error('ui_generated_inventory_invalid');
 }
}
// A controller may die while Docker is still creating/running a container.
// Reserve its identity outside the writable staging tree before contacting
// Docker. An ambiguous, corrupt, orphaned or unclosed record is not absence.
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hex64=/^[a-f0-9]{64}$/;
export function pendingUiDockerJournal(runDir){
 try{
  const dir=contained(runDir,'ui-docker-journal');
  if(!existsSync(dir))return false;
  assertNoLinks(dir);
  const names=readdirSync(dir);
  if(names.length>1024)return true;
  const ids=new Set();
  for(const name of names){
   const match=/^([a-f0-9-]+)\.(reserved|created|closed)\.json$/.exec(name);
   if(!match||!uuidPattern.test(match[1]))return true;
   ids.add(match[1]);
  }
  const read=(id,kind)=>{
   const path=contained(dir,id+'.'+kind+'.json'),st=lstatSync(path);
   if(!st.isFile()||st.nlink!==1||st.size>16384)throw Error('ui_cleanup_unconfirmed');
   const bytes=readFileSync(path);
   return {bytes,value:JSON.parse(bytes.toString('utf8'))};
  };
  for(const id of ids){
   const reserved=read(id,'reserved'),created=read(id,'created'),closed=read(id,'closed'),r=reserved.value,c=created.value,k=closed.value;
   if(r.schema_version!==1||typeof r.run_id!=='string'||!r.run_id||!hex64.test(r.candidate_sha256??'')||r.name!=='planejatech-ui-'+id||r.label!=='org.planejatech.ui-run='+id||!/^sha256:[a-f0-9]{64}$/.test(r.image_id??'')||typeof r.staging!=='string'||!isAbsolute(r.staging)||!Number.isFinite(Date.parse(r.created_at)))return true;
   const hash=digest(reserved.bytes);
   if(c.reservation_sha256!==hash||k.reservation_sha256!==hash||!hex64.test(c.container_id??'')||k.container_id!==c.container_id||k.confirmed_absent!==true||!Number.isFinite(Date.parse(k.closed_at)))return true;
  }
  return false;
 }catch{return true;}
}
function validUiJournal(journal,staging){
 if(!journal||typeof journal.root!=='string'||!isAbsolute(journal.root)||typeof journal.run_id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(journal.run_id)||!hex64.test(journal.candidate_sha256??''))return false;
 try{
  assertNoLinks(journal.root);const root=realpathSync(journal.root),rel=relative(realpathSync(staging),root);
  return lstatSync(root).isDirectory()&&(isAbsolute(rel)||rel==='..'||rel.startsWith('../'))&&!pendingUiDockerJournal(root);
 }catch{return false;}
}
function noMountInjection(path){return !/[,\r\n]/.test(path);}
function dockerRun({source,staging,mounts,entry,args,deadline,uid,gid,journal,workingDir='/candidate/frontend',browserReport=false}){
 const identity=randomUUID(),name='planejatech-ui-'+identity,label='org.planejatech.ui-run='+identity;
 let id;
 boundedStaging(source.staging);
 const expectedUser=uid+':'+gid;
 if(mounts.some(([path])=>!noMountInjection(path)))throw Error('ui_dependency_source_invalid');
 const create=['create','--pull','never','--name',name,'--label',label,'--network','none','--ipc','private','--read-only','--user',expectedUser,'--cap-drop','ALL','--security-opt','no-new-privileges','--cgroupns','private','--pids-limit','256','--memory','3g','--memory-swap','3g','--cpus','2','--shm-size','256m','--log-driver','local','--log-opt','max-size=4m','--log-opt','max-file=1','--log-opt','compress=false','--tmpfs','/tmp:rw,nosuid,nodev,size=768m,mode=1777','--env','HOME=/tmp/home','--env','PLAYWRIGHT_BROWSERS_PATH=/browsers','--workdir',workingDir];
 for(const [path,target,writable=false]of mounts)create.push('--mount','type=bind,source='+path+',target='+target+(writable?'':',readonly'));
 create.push('--entrypoint',entry,source.manifest.image_id,...args);
 const inspect=()=>dockerCommand(['container','inspect',id,'--format','{{json .}}']);
 const list=()=>dockerCommand(['ps','-aq','--filter','label='+label],{maxBuffer:4096});
 let started=false,createUncertain=false,createdRecorded=false;
 const pre=deadline-Date.now();if(pre<1)return blocked('timeout');
 const journalDir=contained(journal.root,'ui-docker-journal');
 mkdirSync(journalDir,{recursive:true});assertNoLinks(journalDir);
 const reservation={schema_version:1,run_id:journal.run_id,candidate_sha256:journal.candidate_sha256,name,label,image_id:source.manifest.image_id,staging,created_at:new Date().toISOString()};
 const reservationBytes=JSON.stringify(reservation,null,2)+'\n',reservationHash=digest(reservationBytes);
 atomicFileWrite(contained(journalDir,identity+'.reserved.json'),reservationBytes,{exclusive:true});
 try{
  const created=dockerCommand(create,{cwd:staging,timeout:Math.min(10000,pre)});
  if(created.status!==0||created.error||!/^[a-f0-9]{64}$/.test(created.stdout.trim())){createUncertain=true;throw Error('ui_cleanup_unconfirmed');}
  id=created.stdout.trim();
  atomicFileWrite(contained(journalDir,identity+'.created.json'),JSON.stringify({reservation_sha256:reservationHash,container_id:id},null,2)+'\n',{exclusive:true});createdRecorded=true;
  const inspected=inspect();if(inspected.status!==0||inspected.error)return blocked('ui_backend_probe');
  const config=JSON.parse(inspected.stdout),host=config.HostConfig;
  const binds=config.Mounts.filter(m=>m.Type==='bind');
  if(config.Id!==id||config.Image!==source.manifest.image_id||config.Config.User!==expectedUser||config.Config.Labels?.['org.planejatech.ui-run']!==identity||
     host.NetworkMode!=='none'||host.IpcMode!=='private'||!['','private'].includes(host.PidMode)||host.CgroupnsMode!=='private'||host.Memory!==3*1024*1024*1024||host.MemorySwap!==3*1024*1024*1024||host.NanoCpus!==2000000000||host.PidsLimit!==256||host.ShmSize!==256*1024*1024||host.LogConfig?.Type!=='local'||host.LogConfig?.Config?.['max-size']!=='4m'||host.LogConfig?.Config?.['max-file']!=='1'||host.LogConfig?.Config?.compress!=='false'||!Object.hasOwn(host.Tmpfs??{},'/tmp')||Object.keys(host.Tmpfs).length!==1||!host.Tmpfs['/tmp'].split(',').some(x=>['size=768m','size=805306368'].includes(x))||host.Privileged||host.ReadonlyRootfs!==true||!host.CapDrop?.includes('ALL')||!host.SecurityOpt?.some(x=>x.startsWith('no-new-privileges'))||
     binds.length!==mounts.length||mounts.some(([path,target,writable=false])=>!binds.some(m=>m.Source===path&&m.Destination===target&&m.RW===writable)))return blocked('ui_backend_probe');
  const left=deadline-Date.now();if(left<1)return blocked('timeout');
  started=true;
  const executed=dockerCommand(['start','-a',id],{cwd:staging,timeout:left,maxBuffer:uiAttachedCaptureLimit(browserReport)});
  const finished=inspect();
  if(finished.status!==0||finished.error)return blocked('ui_cleanup_unconfirmed',true);
  const state=JSON.parse(finished.stdout).State;
  if(executed.error||state.Running||state.OOMKilled||executed.status!==state.ExitCode){
   // Fixed categories only; Docker diagnostics may contain host paths.
   const detail=String(executed.stderr??'')+' '+String(state.Error??'');
   const reason=uiAttachedOutputReason(executed,browserReport)??(executed.error?.code==='ETIMEDOUT'?'timeout':state.Running?'ui_container_running':state.OOMKilled?'ui_container_oom':/no such file or directory/i.test(detail)?'ui_container_file_missing':/permission denied|operation not permitted/i.test(detail)?'ui_container_permission':/read-only file system/i.test(detail)?'ui_container_readonly':/mount/i.test(detail)?'ui_container_mount':/failed to create task|failed to start|runtime create failed/i.test(detail)?'ui_container_start_failed':'ui_container_exit_mismatch');
   return blocked(reason,true);
  }
  return {status:state.ExitCode===0?'passed':'failed',stdout:executed.stdout,stderr:executed.stderr,exit_code:state.ExitCode,execution_started:true};
 }finally{
  // Creation timeout may still have created a stopped container. Resolve only
  // this unpredictable label, then remove our exact ID and confirm absence.
  let alive=list();if(alive.status!==0||alive.error)throw Error('ui_cleanup_unconfirmed');
  const ids=alive.stdout.trim().split(/\s+/).filter(Boolean);
  if(ids.length>1||ids.some(value=>!/^[a-f0-9]{12,64}$/.test(value))||id&&ids.length&&!id.startsWith(ids[0]))throw Error('ui_cleanup_unconfirmed');
  if(ids.length){const removed=dockerCommand(['rm','-f',id??ids[0]]);if(removed.status!==0||removed.error)throw Error('ui_cleanup_unconfirmed');}
  alive=list();if(alive.status!==0||alive.error||alive.stdout.trim())throw Error('ui_cleanup_unconfirmed');
  const queries=[dockerCommand(['ps','-aq','--filter','name=^/'+name+'$'],{maxBuffer:4096})];
  if(id)queries.push(dockerCommand(['ps','-aq','--filter','id='+id],{maxBuffer:4096}));
  if(createUncertain||!createdRecorded||queries.some(q=>q.status!==0||q.error||q.stdout.trim()))throw Error('ui_cleanup_unconfirmed');
  try{atomicFileWrite(contained(journalDir,identity+'.closed.json'),JSON.stringify({reservation_sha256:reservationHash,container_id:id,confirmed_absent:true,closed_at:new Date().toISOString()},null,2)+'\n',{exclusive:true});}
  catch{throw Error('ui_cleanup_unconfirmed');}
 }
}
// Probe output is never returned verbatim; include stage markers regardless of
// line ordering or stream, and distinguish an unexplained exit from a
// successful process that failed to produce the expected attestation.
export function trustedProbeReason(result,prefix){
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 const matches=[...output.matchAll(/^trusted_probe_failed:([a-z_]{1,48})\s*$/gm)];
 const valid=new Set(['browser_executable','browser_capture','job','cgroup','readonly','host_inaccessible','external_network','loopback','temporary_home','dependencies_mount','npm_cache','npm_ci','npm_ci_erofs','npm_ci_eacces','npm_ci_ebusy','npm_ci_enotcached','npm_ci_eintegrity','npm_ci_enospc','npm_ci_etimedout','npm_ci_eai_again','npm_ci_enetunreach','browser_mount','browser_import','browser_server_listen','browser_launch','browser_version','browser_local_page','browser_close','browser_server_close']);
 const stage=matches.find(m=>valid.has(m[1]))?.[1];
 if(stage)return prefix+'_'+stage;
 if(result.reason_code&&/^[a-z_]{1,60}$/.test(result.reason_code))return prefix+'_'+result.reason_code;
 if(/(?:cannot find module|ERR_MODULE_NOT_FOUND)/i.test(output))return prefix+'_module_missing';
 if(result.status==='failed'&&Number.isInteger(result.exit_code)&&result.exit_code>=0&&result.exit_code<=255)return prefix+'_exit_'+result.exit_code;
 return prefix+'_unexpected_output';
}
const node='/usr/local/bin/node';
const outputs=['node_modules','dist','test-results','playwright-report'];
function prepareMounts(root,stage){
 readonlyStage(root);
 for(const dir of outputs)mkdirSync(join(root,'frontend',dir),{recursive:false});
 const deps=join(stage,'dependencies'),dist=join(stage,'dist');mkdirSync(deps);mkdirSync(dist);
 return {deps,dist};
}
export async function executeUi({source,staging,candidate,supplement,plan,deadline,inputsHash,oraclesHash,nodeFrozen,nodeRequested,journal}){
 if(!validUiJournal(journal,staging))return blocked('ui_journal_required');
 let started=false;
 const originalSource=source;
 const uid=process.getuid(),gid=process.getgid();
 const sentinel=join(staging,'host-only-sentinel');writeFileSync(sentinel,'synthetic sentinel only');
 const probe=join(executableDir,'ui-sandbox-driver.mjs');
 const status=(reason,productFailure=false)=>({status:productFailure?'failed':'blocked',reason_code:reason,execution_started:started});
 const cfg=join(staging,'playwright.config.mjs');
 const run=(root,files,nodeFiles,label)=>{
  const stage=join(staging,'ui-'+label);mkdirSync(stage);
  const {deps,dist}=prepareMounts(root,stage),pkgDir=join(stage,'metadata');mkdirSync(pkgDir);mkdirSync(join(pkgDir,'node_modules'));
  for(const path of ['package.json','package-lock.json'])copyFileSync(join(root,'frontend',path),join(pkgDir,path));
  const pkg=JSON.parse(readFileSync(join(pkgDir,'package.json'))),lock=readFileSync(join(pkgDir,'package-lock.json'));
  if(!verifyUiPackage(pkg,JSON.parse(lock))||digest(lock)!==source.manifest.lock_sha256||digest(readFileSync(join(pkgDir,'package.json')))!==source.manifest.package_sha256)return status('ui_dependency_source_changed');
  readonlyStage(pkgDir);
  const job=join(stage,'probe.json');writeFileSync(job,JSON.stringify({checkout_path:source.repo,sentinel,uid,backend:DOCKER_BACKEND,...(source.manifest.browser_distribution?{browser_distribution:source.manifest.browser_distribution,browser_descriptor:source.manifest.browser_descriptor}:{})}),{mode:0o444});
  const runner=(mounts,args,workdir='/candidate/frontend',browserReport=false)=>{
   const r=dockerRun({source,staging,mounts,entry:node,args,deadline,uid,gid,journal,workingDir:workdir,browserReport});started ||= r.execution_started===true;return r;
  };
  // Restore sees only lock/package metadata, immutable public cache, and
  // one writable staging dependency directory; it never sees candidate code.
  let r=runner([[pkgDir,'/candidate/frontend'],[deps,'/candidate/frontend/node_modules',true],[source.cache,'/npm-source'],[job,'/job.json'],[probe,'/runner/driver.mjs']],['/runner/driver.mjs','restore']);
  if(r.status!=='passed'||r.stdout.trim()!=='restore_passed')return status(trustedProbeReason(r,'ui_dependency_restore'));
  const depsHash=treeDigest(deps,deadline,{links:true});
  const base=[[root,'/candidate'],[deps,'/candidate/frontend/node_modules']];
  // The trusted browser probe runs with metadata only, before Vite/candidate
  // code and with verified readonly packages. It cannot be modified by tests.
  r=runner([[pkgDir,'/candidate/frontend'],[deps,'/candidate/frontend/node_modules'],[source.browsers,'/browsers'],[job,'/job.json'],[probe,'/runner/driver.mjs']],['/runner/driver.mjs','browser']);
  if(r.status!=='passed'||r.stdout.trim()!=='browser_probe_passed')return status(trustedProbeReason(r,'ui_browser_unavailable'));
  // No host-controlled candidate code precedes UI validation. Node tests run
  // with immutable source and isolated loopback/storage in each container.
  const nodeResults=[];
  for(const f of nodeFiles){
   r=runner(base,['--test','--test-reporter=tap','--test-isolation=process','/candidate/'+f.path],'/candidate');
   const count=r.status==='passed'?parseUiNodeTap(r.stdout,f.path):0;
   if(!count)return status('ui_node_tests_failed',r.status==='failed');
   nodeResults.push({...f,test_count:count});
  }
  const buildMounts=[...base,[dist,'/candidate/frontend/dist',true]];
  if(pkg.scripts.build.startsWith('tsc ')){r=runner(buildMounts,['/candidate/frontend/node_modules/typescript/bin/tsc','--noEmit']);if(r.status!=='passed')return status('ui_build_failed',r.status==='failed');}
  r=runner(buildMounts,['/candidate/frontend/node_modules/vite/bin/vite.js','build','--configLoader','runner']);
  if(r.status!=='passed'||!existsSync(join(dist,'index.html')))return status('ui_build_failed',r.status==='failed');
  const distHash=treeDigest(dist,deadline);
  const browserResults=[];
  const testMounts=[...base,[dist,'/candidate/frontend/dist'],[source.browsers,'/browsers'],[cfg,'/runner/playwright.config.mjs']];
  for(const f of files){
   const path=f.path.slice('frontend/tests/'.length),regex=path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$';
   r=runner(testMounts,['/candidate/frontend/node_modules/@playwright/test/cli.js','test','--config','/runner/playwright.config.mjs','--reporter=json','--workers=1','--retries=0','--forbid-only',regex],'/candidate/frontend',true);
   let count=0;
   if(r.status==='passed'){try{count=parseUiReport(JSON.parse(r.stdout),path,f.kind==='accessibility');}catch{}}
   if(!count)return status(r.reason_code==='ui_browser_output_limit'?r.reason_code:f.kind==='accessibility'?'ui_accessibility_failed':'ui_browser_failed',r.status==='failed');
   browserResults.push({...f,test_count:count});
  }
  if(treeDigest(deps,deadline,{links:true})!==depsHash||treeDigest(dist,deadline)!==distHash)return status('ui_generated_inventory_changed');
  if(outputs.some(dir=>readdirSync(join(root,'frontend',dir)).length))return status('ui_output_escaped');
  return {status:'passed',browserResults,nodeResults,depsHash,distHash};
 };
 try{
  source=await snapshotUiInputs(originalSource,staging,deadline);
  writeFileSync(cfg,uiBrowserConfig(source.manifest),{flag:'wx',mode:0o444});
  const frozen=run(candidate,plan.frozenUi,nodeFrozen,'frozen');if(frozen.status!=='passed')return frozen;
  const current=run(supplement,plan.candidateUi,nodeRequested,'candidate');if(current.status!=='passed')return current;
  const again=await prepareUiSource({repo:originalSource.repo,deadline,allowSyntheticFixture:source.allowSyntheticFixture});
  if(again.status!=='ready'||again.manifest_sha256!==source.manifest_sha256||again.approval_sha256!==source.approval_sha256||await sourceDigest(source.cache,deadline)!==source.manifest.cache_sha256||await sourceDigest(source.browsers,deadline)!==source.manifest.browser_sha256)return status('ui_dependency_source_changed');
  const evidence={backend:DOCKER_BACKEND,isolation:'verified',image_id:source.manifest.image_id,cache_sha256:source.manifest.cache_sha256,browser_sha256:source.manifest.browser_sha256,source_manifest_sha256:source.manifest_sha256,source_approval_sha256:source.approval_sha256,source_evidence_sha256:source.evidence_sha256,inputs_sha256:inputsHash,oracles_sha256:oraclesHash,frozen_dependencies_sha256:frozen.depsHash,candidate_dependencies_sha256:current.depsHash,frozen_dist_sha256:frozen.distHash,candidate_dist_sha256:current.distHash,frozen_test_files:frozen.browserResults,candidate_test_files:current.browserResults};
  if(!validUiExecution(evidence))return status('ui_evidence_invalid');
  return {status:'passed',execution_started:started,evidence,nodeResults:[...frozen.nodeResults,...current.nodeResults]};
 }catch(error){if(error.message==='ui_cleanup_unconfirmed')started=true;return status(['ui_cleanup_unconfirmed','timeout','ui_generated_inventory_invalid','ui_staging_quota_required','ui_dependency_source_changed','ui_source_mount_invalid'].includes(error.message)?error.message:'ui_executor_failed');}
}
