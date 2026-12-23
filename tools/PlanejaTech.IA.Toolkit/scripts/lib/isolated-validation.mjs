import { spawn } from 'node:child_process';
import { constants, lstatSync, accessSync } from 'node:fs';
import { lstat, readdir, opendir, realpath, open, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir, platform } from 'node:os';
import { join, dirname, isAbsolute, relative, resolve, delimiter } from 'node:path';
import { assertNoLinks } from './paths.mjs';
import { scanText } from './secret-scan.mjs';
import { symlinkCapability } from './host-capabilities.mjs';
import {uiPlan,prepareUiSource,executeUi,pendingUiDockerJournal,uiTestKind} from './ui-isolated-linux.mjs';
const MAX_FILE = 2 * 1024 * 1024, MAX_TOTAL = 32 * 1024 * 1024, MAX_FILES = 2048;
export const MINIMUM_NODE_VERSION='24.14.0';
export function nodeVersionSupported(version){
 const match=String(version??'').match(/^v?(\d+)\.(\d+)\.(\d+)$/);
 if(!match)return false;
 const [major,minor,patch]=match.slice(1).map(Number);
 return major>24||major===24&&(minor>14||minor===14&&patch>=0);
}
export const VALIDATION_INVENTORY_LIMITS=Object.freeze({file_bytes:MAX_FILE,total_bytes:MAX_TOTAL,file_count:MAX_FILES});
export function resolveValidationDotnet({repo,configured=process.env.DOTNET_ROOT,path=process.env.PATH,defaults=[process.platform==='win32'?'C:/Program Files/dotnet':'/usr/share/dotnet',join(repo,'.planejatech-dotnet')]}={}){
 const executableName=process.platform==='win32'?'dotnet.exe':'dotnet';
 const paths=typeof path==='string'?path.split(delimiter):[];
 for(const candidate of [configured,...defaults,...paths]){
  if(typeof candidate!=='string'||!isAbsolute(candidate))continue;
  const root=resolve(candidate),executable=join(root,executableName);
  // Treat PATH as host discovery only; do not execute a candidate-controlled shim.
  if(paths.includes(candidate)&&candidate!==configured&&!defaults.includes(candidate)){
   const rel=relative(resolve(repo),root);
   if(!rel||!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+(process.platform==='win32'?'\\':'/')))continue;
  }
  try{
   assertNoLinks(executable);
   if(!lstatSync(root).isDirectory()||!lstatSync(executable).isFile())continue;
   accessSync(executable,process.platform==='win32'?constants.F_OK:constants.X_OK);
   return {root,executable};
  }catch{}
 }
 return null;
}
const errorNames = new Set(['AssertionError', 'TypeError', 'ReferenceError', 'SyntaxError', 'RangeError', 'URIError', 'AggregateError', 'Error']);
const errorCodes = new Set(['ERR_TEST_FAILURE', 'ERR_ASSERTION', 'ERR_MODULE_NOT_FOUND', 'ERR_REQUIRE_ESM', 'ERR_INVALID_ARG_TYPE', 'ENOENT', 'EACCES', 'EPERM', 'ETIMEDOUT']);
function result(status, isolation, checks, reason_code) {
 return {status,isolation,execution_mode:'host_controlled',checks,environment:{platform:platform(),runtime:`node-${process.versions.node}`},...(reason_code?{reason_code}:{})};
}
function tapDiagnostics(output, oracleTests, fallbackKind) {
 const fileId=path=>`file-${createHash('sha256').update(path).digest('hex').slice(0,16)}`;
 const diagnostics=[];
 const lines=output.split(/\r?\n/);
 const occurrences=new Map();
 let activeFile=null;
 for(let index=0;index<lines.length&&diagnostics.length<10;index++){
  const subtest=lines[index].match(/^\s*# Subtest:\s*(.*?)\s*$/)?.[1];
  const failure=lines[index].match(/^\s*not ok \d+(?: - (.*))?\s*$/);
  if(subtest){activeFile=oracleTests.find(path=>subtest===path||subtest===path.split('/').at(-1)||subtest.endsWith(`/${path}`)||subtest.endsWith(`\\${path.replaceAll('/','\\')}`))??activeFile;continue;}
  if(!failure)continue;
  const title=failure[1]??'';
  const matchedFile=oracleTests.find(path=>{
   const basename=path.split('/').at(-1);
   return title===path||title===basename||title.endsWith(`/${path}`)||title.endsWith(`\\${path.replaceAll('/','\\')}`)||subtest===path||subtest===basename;
  })??activeFile;
  const nearby=lines.slice(index+1,index+20).join('\n');
  const nameMatch=nearby.match(/^\s*name:\s*['"]?([A-Za-z][A-Za-z0-9_]*)/m)?.[1];
  const codeMatch=nearby.match(/^\s*code:\s*['"]?([A-Z][A-Z0-9_]{1,63})/m)?.[1];
  const file=matchedFile??(oracleTests.length===1?oracleTests[0]:null);
  const identity=`${file??''}\0${title||'unnamed'}`;
  const occurrence=occurrences.get(identity)??0;occurrences.set(identity,occurrence+1);
  diagnostics.push({kind:matchedFile?'file_or_hook_failure':'test_failure',case_id:`case-${createHash('sha256').update(`${identity}\0${occurrence}`).digest('hex').slice(0,16)}`,
   file:file??null,file_id:file?fileId(file):null,error_name:errorNames.has(nameMatch)?nameMatch:'unknown',error_code:errorCodes.has(codeMatch)?codeMatch:null});
 }
 if(!diagnostics.length&&fallbackKind&&oracleTests.length){
  const files=oracleTests.length===1?[oracleTests[0]]:oracleTests.slice(0,10);
  for(const file of files)diagnostics.push({kind:fallbackKind,case_id:`case-${createHash('sha256').update(`${file}\0${fallbackKind}`).digest('hex').slice(0,16)}`,file,file_id:fileId(file),error_name:'unknown',error_code:fallbackKind==='timeout'?'ETIMEDOUT':null});
 }
 return diagnostics;
}
// Diagnostic only: report a bounded subset of NuGet's English messages.
// Never include source paths, locations, full lines or arbitrary output.
function nugetMissingDependencies(output){
 const records=[],seen=new Set();
 for(const line of output.split(/\r?\n/)){
  const code=line.match(/\b(NU110[12])\b/)?.[1];if(!code)continue;
  const record={code};
  const pkg=line.match(/\bNU1101: Unable to find package ([A-Za-z0-9][A-Za-z0-9_.-]{0,78}[A-Za-z0-9]|[A-Za-z0-9])\. No packages exist with this id in source\(s\):/)?.[1]
   ?? line.match(/\bNU1102: Unable to find package ([A-Za-z0-9][A-Za-z0-9_.-]{0,78}[A-Za-z0-9]|[A-Za-z0-9]) with version \(/)?.[1];
  if(pkg&&!scanText(pkg).length){
   record.package_id=pkg;
   if(code==='NU1102'){
    const requested=line.match(/\bNU1102: Unable to find package [A-Za-z0-9_.-]+ with version \(((?:>= |<= |>|<|= )?\d{1,8}(?:\.\d{1,8}){0,3}(?:-[A-Za-z0-9.-]{1,24})?)\)(?:\s|$)/)?.[1];
    if(requested&&requested.length<=64&&!scanText(requested).length)record.requested_version=requested;
   }
  }
  const key=JSON.stringify(record);if(seen.has(key))continue;
  seen.add(key);records.push(record);if(records.length>=5)break;
 }
 return records;
}
// This runner constrains commands, environment, output and time. It does not isolate
// candidate code from the current user's OS permissions, network or files.
async function runOnce(executable,args,deadline,oracleTests,{cwd,env,allowLeafTests=false,fileHandles}) {
 return new Promise(resolveRun => {
  if(Date.now()>=deadline){resolveRun({code:-1,timed:true,execution_started:false});return;}
  let bytes=0, timed=false, overflow=false, child, timer, poller, output="", stderr="", started=false, stopped=false, finished=false;
  const stop=()=>{
   if(stopped||finished||!Number.isInteger(child?.pid)||child.pid<=0)return;stopped=true;
   if(platform()==='win32'){
    try { const root=process.env.SystemRoot??process.env.WINDIR??'C:\\Windows';const killer=spawn(join(root,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{env:{SystemRoot:root,WINDIR:root},stdio:'ignore',windowsHide:true,shell:false}); killer.unref(); } catch {}
   } else { try {process.kill(-child.pid,'SIGKILL');}catch{} }
  };
  try { child=spawn(executable,args,{cwd,env,stdio:fileHandles?['ignore',...fileHandles.map(handle=>handle.fd)]:['ignore','pipe','pipe'],detached:platform()!=='win32',shell:false,windowsHide:true}); }
  catch(error) { resolveRun({code:-1,startError:true,execution_started:!['ENOENT','EPERM','EACCES'].includes(error?.code),fallbackAllowed:error?.code==='EPERM'}); return; }
  const count=(data,retain)=>{bytes+=data.length;if(bytes>65536){overflow=true;stop();}else if(retain)output+=data.toString('utf8');else stderr+=data.toString('utf8');};
  started=Number.isInteger(child.pid)&&child.pid>0;
  child.on('spawn',()=>{started=true;});
  if(fileHandles){
   const checkSize=async()=>{try{const sizes=await Promise.all(fileHandles.map(handle=>handle.stat()));if(sizes.reduce((sum,st)=>sum+st.size,0)>65536){overflow=true;stop();}}catch{overflow=true;stop();}};
   poller=setInterval(()=>void checkSize(),50);
  }else{child.stdout.on('data',data=>count(data,true)); child.stderr.on('data',data=>count(data,false));}
  timer=setTimeout(()=>{timed=true;stop();},Math.max(1,deadline-Date.now()));
  child.on('error',error=>{finished=true;clearTimeout(timer);clearInterval(poller);const execution_started=started||Number.isInteger(child.pid)&&child.pid>0||!['ENOENT','EPERM','EACCES'].includes(error?.code);resolveRun({code:-1,startError:true,execution_started,fallbackAllowed:error?.code==='EPERM'&&!execution_started});});
  child.on('close',async code=>{
   finished=true;clearTimeout(timer);clearInterval(poller);
   if(fileHandles&&!overflow){
    try{
     const sizes=await Promise.all(fileHandles.map(handle=>handle.stat()));
     if(sizes.reduce((sum,st)=>sum+st.size,0)>65536)overflow=true;
     else for(const [i,handle]of fileHandles.entries()){
      const size=sizes[i].size;const buffer=Buffer.alloc(size+1);
      const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
      if(bytesRead!==size){overflow=true;break;}
      count(buffer.subarray(0,bytesRead),i===0);
     }
    }catch{overflow=true;}
   }
   let passedTests=/^PASS:/m.test(output)?1:0,incomplete=false;
   if(oracleTests) {
    // Process-isolated Node's stock parent TAP reporter escapes child output.
    // Accept only its terminal aggregate, never a child's isolated '# pass'.
    const summary=output.match(/(?:^|\n)1\.\.(\d+)\n# tests (\d+)\n# suites (\d+)\n# pass (\d+)\n# fail (\d+)\n# cancelled (\d+)\n# skipped (\d+)\n# todo (\d+)\n# duration_ms [0-9.]+\n?$/);
   const fallback=oracleTests.some(path=>output.split(/\r?\n/).map(line=>line.replaceAll('\\#','#').replaceAll('\\','/')).some(line=>[path,join('/workspace',path),cwd?join(cwd,path).replaceAll('\\','/'):path].some(label=>line===`# Subtest: ${label}`||/^ok \d+ - /.test(line)&&line.replace(/^ok \d+ - /,'')===label)));
    const observedFiles=Number(summary?.[3]??0)+(allowLeafTests?Number(summary?.[4]??0)+Number(summary?.[7]??0):0);
    incomplete=!summary||fallback||Number(summary[4])<1||Number(summary[5])!==0||Number(summary[6])!==0||Number(summary[7])!==0||Number(summary[8])!==0||observedFiles<oracleTests.length||Number(summary[1])<1||Number(summary[1])>Number(summary[2])||Number(summary[4])+Number(summary[7])!==Number(summary[2]);
    passedTests=incomplete?0:Number(summary[4]);
   }
   const fallbackKind=timed?'timeout':overflow?'output_limit':incomplete?'incomplete_oracles':code!==0?'file_or_hook_failure':null;
   resolveRun({code:code??-1,timed,overflow,passedTests,incomplete,execution_started:true,restoreDependencies:args[0]==='restore'?nugetMissingDependencies(output+'\n'+stderr):[],frameworkProperties:args[0]==='msbuild'?(()=>{try{return JSON.parse(output).Properties;}catch{return null;}})():undefined,diagnostics:tapDiagnostics(output,oracleTests??[],fallbackKind)});
  });
 });
}
// A pipe EPERM with no PID and no spawn event is the sole retryable start failure.
async function run(executable,args,deadline,oracleTests,options){
 const first=await runOnce(executable,args,deadline,oracleTests,options);
 if(!first.fallbackAllowed||first.execution_started!==false||Date.now()>=deadline)return first;
 let handles=[],attempting=false;
 try{
  const folder=await mkdtemp(join(options.env.TEMP,'process-'));
  for(const name of ['stdout','stderr'])handles.push(await open(join(folder,name),'wx+',0o600));
  attempting=true;return await runOnce(executable,args,deadline,oracleTests,{...options,fileHandles:handles});
 }catch{return attempting?{code:-1,startError:true,execution_started:true}:first;}
 finally{await Promise.allSettled(handles.map(handle=>handle.close()));}
}
export async function safePath(root,path,{lstatPath=lstat}={}) {
 let current=root;
 for(const part of path.split('/')) { current=join(current,part); const st=await lstatPath(current); if(st.isSymbolicLink()) throw Error('unsafe_inventory'); }
 return current;
}
async function safeSdkTree(root,deadline) {
 const pending=[root];let count=0;
 while(pending.length) {
  if(Date.now()>=deadline) throw Error('timeout');
  for(const entry of await readdir(pending.pop(),{withFileTypes:true})) {
   if(++count>500000)throw Error('dotnet_sdk_entry_limit');
   if(entry.isSymbolicLink())throw Error('dotnet_sdk_link');
   if(/^(?:nuget\.config|\.env|credentials|secrets)$/i.test(entry.name))throw Error('dotnet_sdk_sensitive_path');
   if(!entry.isDirectory()&&!entry.isFile())throw Error('dotnet_sdk_nonregular');
   if(entry.isDirectory()) pending.push(join(entry.parentPath,entry.name));
  }
 }
}
// A local feed is not a global package cache. Inspect and copy only regular
// package archives; the caller must authorize this exact deterministic digest.
async function inspectDotnetFeed(root,deadline,destination) {
 if(typeof root!=='string'||!isAbsolute(root))throw Error('dotnet_feed_invalid');
 try{assertNoLinks(root);}catch{throw Error('dotnet_feed_invalid');}
 const pending=[root], records=[];let entries=0,total=0;
 while(pending.length){
  if(Date.now()>=deadline)throw Error('timeout');
  for(const entry of await readdir(pending.pop(),{withFileTypes:true})){
   if(Date.now()>=deadline)throw Error('timeout');
   if(++entries>8192)throw Error('dotnet_feed_limit');
   const full=join(entry.parentPath,entry.name);
   if(entry.isDirectory()){assertNoLinks(full);pending.push(full);continue;}
   if(!entry.isFile()||!entry.name.toLowerCase().endsWith('.nupkg'))throw Error('dotnet_feed_invalid');
   assertNoLinks(full);
   const handle=await open(full,constants.O_RDONLY|constants.O_NOFOLLOW);
   let bytes;
   try{
    const st=await handle.stat();
    if(!st.isFile()||st.nlink!==1||st.size<1)throw Error('dotnet_feed_invalid');
    if(records.length>=2048||st.size>64*1024*1024||(total+=st.size)>512*1024*1024)throw Error('dotnet_feed_limit');
    bytes=Buffer.alloc(st.size+1);
    const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
    if(bytesRead!==st.size)throw Error('dotnet_feed_invalid');
    bytes=bytes.subarray(0,bytesRead);
   }finally{await handle.close();}
   const path=relative(root,full).split(process.platform==='win32'?'\\':'/').join('/');
   if(path.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('dotnet_feed_invalid');
   records.push({path,sha256:createHash('sha256').update(bytes).digest('hex')});
   if(destination){const output=join(destination,...path.split('/'));await mkdir(dirname(output),{recursive:true});await writeFile(output,bytes,{flag:'wx'});}
  }
 }
 records.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return {sha256:createHash('sha256').update(JSON.stringify(records)).digest('hex'),packages:records.length,bytes:total};
}
export async function dotnetSourceDigest(path,{timeoutMs=120000}={}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>600000)throw Error('invalid_timeout');
 return inspectDotnetFeed(path,Date.now()+timeoutMs);
}
const architectureProject=path=>/^tests\/[^/]*(?:Architecture|Arquitetura)[^/]*\/[^/]+\.csproj$/i.test(path);
const mstestProject=(path,data)=>/(?:^|\/)tests?\/(?:[^/]+\/)*[^/]+\.csproj$/i.test(path)&&
 /<PackageReference\b[^>]*\bInclude\s*=\s*["']MSTest(?:\.TestAdapter|\.TestFramework)?["']/i.test(data?.toString('utf8')??'');
// Prevent ordinary project declarations from triggering remote NuGet SDK resolution.
// This is a narrow admission check, NOT an MSBuild sandbox: imports, custom tasks,
// candidate code and host permissions can still access the user's files/network.
function supportedSdkDeclarations(entries){
 const supported=new Set(['Microsoft.NET.Sdk','Microsoft.NET.Sdk.WindowsDesktop','Microsoft.NET.Sdk.Web']);
 for(const [path,data] of entries){
  if(!/(?:^|\/)global\.json$/i.test(path)&&!/\.(?:[a-z]*proj|props|targets)$/i.test(path))continue;
  let source;
  try{source=new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{return false;}
  if(/(?:^|\/)global\.json$/i.test(path)){
   try{const value=JSON.parse(source);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>key.toLowerCase()==='msbuild-sdks'))return false;}catch{return false;}
   continue;
  }
  if(source.includes('\0')||/<!DOCTYPE|<!ENTITY/i.test(source))return false;
  source=source.replace(/<!--[\s\S]*?-->/g,'');
  if(/<\s*(?:[\w.-]+:)?Sdk\b/i.test(source))return false;
  const tags=source.matchAll(/<([\w.:-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g);
  for(const [,name,attrs]of tags){
   const sdk=[...attrs.matchAll(/(?:^|\s)(?:[\w.-]+:)?Sdk\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)];
   if(sdk.length&&(name!=='Project'||sdk.length!==1||!supported.has(sdk[0][1]??sdk[0][2])))return false;
  }
 }
 return true;
}
// TRX is generated in an empty directory by the actual test command. Do not
// accept an arbitrary PASS banner, zero rows, skipped, failed or malformed counts.
export function mstestCount(xml){
 // Restricted XML subset emitted by VSTest; fail closed on unsupported constructs.
 if(typeof xml!=='string'||xml.length>2*1024*1024||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(xml))return 0;
 xml=xml.replace(/^\uFEFF/,'').replace(/^<\?xml version="1\.0"(?: encoding="utf-8")?(?: standalone="(?:yes|no)")?\?>/i,'');
 if(/<!|<\?/.test(xml))return 0;
 const validEntities=value=>!/&(?!amp;|lt;|gt;|apos;|quot;|#\d+;|#x[\da-fA-F]+;)/.test(value)&&[...value.matchAll(/&#(x[\da-fA-F]+|\d+);/g)].every(([,literal])=>{
  const cp=literal.startsWith('x')?Number.parseInt(literal.slice(1),16):Number(literal);
  return [9,10,13].includes(cp)||cp>=0x20&&cp<=0xd7ff||cp>=0xe000&&cp<=0xfffd||cp>=0x10000&&cp<=0x10ffff;
 });
 const stack=[];let pos=0,root=false,closed=false,results=0,summary=0,counters=0,rows=0,total=0;
 const token=/(?:<\/?[A-Za-z_][\w.-]*(?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*\/?\s*>|[^<]+)/y;
 while(pos<xml.length){
  token.lastIndex=pos;const match=token.exec(xml);if(!match)return 0;pos=token.lastIndex;const value=match[0];
  if(!value.startsWith('<')){if(!validEntities(value)||value.includes(']]>')||(!stack.length&&value.trim())||(['TestRun','Results','ResultSummary','Counters'].includes(stack.at(-1))&&value.trim()))return 0;continue;}
  const tag=value.match(/^<(\/?)([A-Za-z_][\w.-]*)([\s\S]*?)(\/?)>$/);if(!tag)return 0;
  const [,end,name,raw,self]=tag;
  if(end){if(raw.trim()||self||stack.pop()!==name)return 0;if(!stack.length)closed=true;continue;}
  const attributes=Object.create(null);
  for(const attr of raw.matchAll(/\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){
   const v=attr[2]??attr[3];if(Object.hasOwn(attributes,attr[1])||!validEntities(v)||attr[1].includes(':')||attr[1]==='xmlns'&&(name!=='TestRun'||v!=='http://microsoft.com/schemas/VisualStudio/TeamTest/2010'))return 0;
   attributes[attr[1]]=v;
  }
  const parent=stack.at(-1);
  if(!parent){
   if(root||name!=='TestRun'||self||closed)return 0;root=true;
  }else if(name==='TestRun')return 0;
  if(name==='Results'){if(parent!=='TestRun'||++results!==1||summary||self)return 0;}
  if(name==='ResultSummary'){if(parent!=='TestRun'||results!==1||++summary!==1||self||!['Completed','Passed'].includes(attributes.outcome))return 0;}
  if(name==='Counters'){
   if(parent!=='ResultSummary'||++counters!==1||!self)return 0;
   for(const [key,v] of Object.entries(attributes))if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||(!['total','executed','passed'].includes(key)&&Number(v)!==0))return 0;
   total=Number(attributes.total);
   if(!Number.isSafeInteger(total)||total<1||total!==Number(attributes.executed)||total!==Number(attributes.passed)||Number(attributes.failed)!==0)return 0;
  }
  if(name==='UnitTestResult'){if(parent!=='Results'||attributes.outcome!=='Passed')return 0;rows++;}
  if(!self){stack.push(name);if(stack.length>256)return 0;}
 }
 return root&&closed&&!stack.length&&results===1&&summary===1&&counters===1&&rows===total?total:0;
}
async function readTrx(path){
 try{
  const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{const st=await handle.stat();if(!st.isFile()||st.nlink!==1||st.size>2*1024*1024)return 0;
   const bytes=Buffer.alloc(st.size+1);const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
   return bytesRead===st.size?mstestCount(bytes.subarray(0,bytesRead).toString('utf8')):0;
  }finally{await handle.close();}
 }catch{return 0;}
}
async function inventoryBytes(root,entries,deadline) {
 const buffers=[];let total=0;
 const blocked=code=>{throw Error(code);};
  for(const [path,hash] of entries) {
   if(!path||/[\x00-\x1f\x7f]/.test(path)||isAbsolute(path)||path.includes('\\')||path.split('/').some(x=>!x||x==='.'||x==='..')||!/^([a-f0-9]{64})$/.test(hash)) return blocked('invalid_inventory');
   if(Date.now()>=deadline) return blocked('timeout');
   const absolute=await safePath(root,path);
   const handle=await open(absolute,constants.O_RDONLY|constants.O_NOFOLLOW);
   let data;
   try {const st=await handle.stat(); if(!st.isFile()||st.size>MAX_FILE||total+st.size>MAX_TOTAL) return blocked('inventory_limit');
    // Limit the read even if an untrusted writer grows the inode after stat.
    data=Buffer.alloc(st.size+1); const {bytesRead}=await handle.read(data,0,data.length,0); data=data.subarray(0,bytesRead); if(bytesRead!==st.size) return blocked('inventory_mismatch');
   } finally {await handle.close();}
   total+=data.length;
   if(createHash('sha256').update(data).digest('hex')!==hash) return blocked('inventory_mismatch');
   if(/(^|\/)\.env(?:\.|$)|(^|\/)(?:\.aws|\.ssh|\.git|secrets)(\/|$)|\.(pem|pfx|key)$/i.test(path)||scanText(data.toString('utf8')).length) return blocked('secret_detected');
   buffers.push([path,data]);
  }
 return buffers;
}
// Recheck durable staging mutations before and after each fixed command. This
// catches accidental/persistent cross-oracle writes, not hostile code that
// changes and restores bytes between observations or escapes the host sandbox.
function stagedFailure(category,relativePath){
 const error=Error('staged_inventory_changed');
 error.staged_inventory_diagnostic={category,...(relativePath?{entry_id:createHash('sha256').update(relativePath).digest('hex').slice(0,16)}:{})};
 return error;
}
async function verifyStagedFile(path,expected,relativePath){
 let handle;
 try{
  handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  const st=await handle.stat();
  if(!st.isFile())throw stagedFailure('file_type',relativePath);
  if(st.nlink!==1)throw stagedFailure('file_links',relativePath);
  if(st.size!==expected.length)throw stagedFailure('file_size',relativePath);
  const bytes=Buffer.alloc(expected.length+1);
  const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
  if(bytesRead!==expected.length||!bytes.subarray(0,bytesRead).equals(expected))throw stagedFailure('file_bytes',relativePath);
 }catch(error){throw error.staged_inventory_diagnostic?error:stagedFailure('file_access',relativePath);}
 finally{if(handle)await handle.close();}
}
async function verifyStagedInputs(cwd,expected,outputPaths,deadline){
 const outputs=new Set(outputPaths.map(path=>path.replaceAll('\\','/'))),parents=new Set(['']);
 for(const path of [...expected.keys(),...outputs]){
  const parts=path.split('/');
  while(parts.length>1){parts.pop();parents.add(parts.join('/'));}
 }
 const observed=new Set(),pending=[''];
 let activePath;
 try{
  for(const path of [dirname(cwd),cwd]){
   const st=await lstat(path);if(st.isSymbolicLink()||!st.isDirectory())throw stagedFailure('root_type');
  }
  while(pending.length){
   if(Date.now()>=deadline)throw Error('timeout');
   const parent=pending.pop();activePath=parent;const directory=await opendir(join(cwd,parent));
   for await(const entry of directory){
    if(Date.now()>=deadline)throw Error('timeout');
    const rel=parent?parent+'/'+entry.name:entry.name,full=join(cwd,rel);activePath=rel;
    if(entry.isSymbolicLink())throw stagedFailure('entry_link',rel);
    if(outputs.has(rel)){
     if(!entry.isDirectory())throw stagedFailure('output_type',rel);
     continue;
    }
    if(parents.has(rel)){
     if(!entry.isDirectory())throw stagedFailure('directory_type',rel);
     pending.push(rel);continue;
    }
    if(!expected.has(rel))throw stagedFailure('unexpected_entry',rel);
    if(!entry.isFile())throw stagedFailure('file_type',rel);
    await verifyStagedFile(full,expected.get(rel),rel);observed.add(rel);
   }
  }
  if(observed.size!==expected.size)throw stagedFailure('missing_entry',[...expected.keys()].find(path=>!observed.has(path)));
 }catch(error){throw error.message==='timeout'||error.staged_inventory_diagnostic?error:stagedFailure('directory_access',activePath);}
}
// Constrain environment, not OS access. Windows NuGet computes machine-wide config
// paths from these variables even with an explicit configfile. Supply fresh empty
// directories instead of inheriting the host's package configuration roots.
export async function validationEnvironment({staging,dotnetRoot,hostPlatform=process.platform,systemRoot=process.env.SystemRoot??process.env.WINDIR??'C:\\Windows'}) {
  const pathEntries=hostPlatform==='win32'?[dirname(process.execPath),join(systemRoot,'System32'),...(dotnetRoot?[dotnetRoot]:[])]:[dirname(process.execPath),'/usr/bin','/bin',...(dotnetRoot?[dotnetRoot]:[])];
  const safeEnv={PATH:pathEntries.join(hostPlatform==='win32'?';':':'),SystemRoot:systemRoot,WINDIR:systemRoot,TEMP:staging,TMP:staging};
  if(dotnetRoot) Object.assign(safeEnv,{DOTNET_ROOT:dotnetRoot,DOTNET_CLI_HOME:join(staging,'dotnet-home'),NUGET_PACKAGES:join(staging,'nuget'),DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_NOLOGO:'1',DOTNET_CLI_UI_LANGUAGE:'en-US',DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true',NUGET_HTTP_CACHE_PATH:join(staging,'nuget-http'),HOME:staging,USERPROFILE:staging,APPDATA:join(staging,'appdata'),LOCALAPPDATA:join(staging,'localappdata'),MSBUILDDISABLENODEREUSE:'1'});
  if(dotnetRoot&&hostPlatform==='win32'){
   const programFiles=join(staging,'program-files'),programFilesX86=join(staging,'program-files-x86'),programData=join(staging,'program-data');
   for(const path of [programFiles,programFilesX86,programData])await mkdir(path);
   Object.assign(safeEnv,{PROGRAMFILES:programFiles,'PROGRAMFILES(X86)':programFilesX86,PROGRAMDATA:programData,ALLUSERSPROFILE:programData,
    APPDATA:join(staging,'AppData','Roaming'),LOCALAPPDATA:join(staging,'AppData','Local')});
  }
  // NuGet's Windows first-run migration asks for LocalApplicationData via
  // Environment.GetFolderPath. A nonexistent special folder can resolve to
  // the empty string and create a marker relative to the candidate directory.
  // Materialize private profile/cache directories before command execution.
  // No candidate output allowance is added for NuGet/Migrations.
  if(dotnetRoot)for(const path of [safeEnv.DOTNET_CLI_HOME,safeEnv.NUGET_PACKAGES,safeEnv.NUGET_HTTP_CACHE_PATH,safeEnv.APPDATA,safeEnv.LOCALAPPDATA]) await mkdir(path,{recursive:true});
  return safeEnv;
}
// Node retries EPERM/EBUSY/ENOTEMPTY etc. with bounded linear backoff.
export async function cleanupValidationStaging(staging,{remove=rm}={}){
 try{await remove(staging,{recursive:true,force:true,maxRetries:3,retryDelay:100});return true;}
 catch{return false;}
}
export async function validateIsolated({repo,files,profile,timeoutMs=120000,oracles,requestedTests=[],requiredUiChecks=[],uiFramework,allowSyntheticFixture=false,uiJournal,symlinkProbe=symlinkCapability,dotnetPackageSource}={}) {
 const checks=[]; let staging, executionStarted=false,preserveStaging=false;
 const blocked=(code,diagnostics=[])=>({...result('blocked','unverified',checks,code),execution_started:executionStarted,...(diagnostics.length?{diagnostics}: {}),...(code==='inventory_limit'?{inventory_limits:VALIDATION_INVENTORY_LIMITS}:{})});
 if(!['node-tests-v1','dotnet-offline-v1','dotnet-mstest-offline-v1'].includes(profile)) return blocked('unsupported_profile');
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>600000) return blocked('invalid_timeout');
 const deadline=Date.now()+timeoutMs;
 try {
  if(!files||typeof files!=='object'||Array.isArray(files)||Object.keys(files).length>MAX_FILES) return blocked('invalid_inventory');
  const entries=Object.entries(files);
  const root=await realpath(repo);
  const buffers=await inventoryBytes(root,entries,deadline);
  const nodeTest=path=>/(?:^|\/)(?:[^/]+\.)?(?:test|spec)\.(?:mjs|cjs|js)$/.test(path);
  const architecture=architectureProject;
  const mstest=profile==='dotnet-mstest-offline-v1';
  const dotnet=profile!=='node-tests-v1';
  const originalMap=new Map(buffers);
  const runnable=path=>profile==='node-tests-v1'?nodeTest(path):mstest?mstestProject(path,originalMap.get(path)):architecture(path);
  if(!oracles) return blocked(entries.some(([path])=>runnable(path))?'oracle_unavailable':'no_tests');
  if(!oracles.root||!isAbsolute(oracles.root)||!oracles.files||typeof oracles.files!=='object'||Array.isArray(oracles.files)||Object.keys(oracles.files).length>MAX_FILES) return blocked('oracle_unavailable');
  const frozenEntries=Object.entries(oracles.files);
  if(!mstest&&!frozenEntries.some(([path])=>runnable(path))) return blocked('no_tests');
  if(frozenEntries.some(([path])=>!/(^|\/)tests?\//i.test(path)&&!nodeTest(path))) return blocked('invalid_oracles');
  const frozen=await inventoryBytes(await realpath(oracles.root),frozenEntries,deadline);
  const originals=new Map(buffers);
  if(dotnet&&(!supportedSdkDeclarations(buffers)||!supportedSdkDeclarations(frozen)))return blocked('dotnet_sdk_declaration_unsupported');
  const ui=uiPlan({buffers,frozen,requestedTests,requiredUiChecks});
  let uiSource;
  if(ui.required){
   if(dotnet||uiFramework!=='react-vite')return blocked('isolated_ui_executor_unavailable');
   uiSource=await prepareUiSource({repo,deadline,allowSyntheticFixture});
   if(uiSource.status!=='ready')return blocked(uiSource.reason_code);
   if(ui.reason)return blocked(ui.reason);
   if(!uiJournal?.root)return blocked('ui_journal_required');
   if(pendingUiDockerJournal(uiJournal.root))return blocked('ui_cleanup_unconfirmed');
  }
  const frozenMap=new Map(frozen);
  const dotnetProjects=mstest?frozenEntries.map(([p])=>p).filter(p=>mstestProject(p,frozenMap.get(p))).sort():frozenEntries.map(([p])=>p).filter(architecture).sort();
  if(dotnet&&!dotnetProjects.length)return blocked('no_tests');
  if(mstest&&requestedTests.some(p=>!mstestProject(p,originals.get(p))))return blocked('requested_tests_invalid');
  const merged=new Map(buffers);for(const [path,data] of frozen)merged.set(path,data);
  if(merged.size>MAX_FILES||[...merged.values()].reduce((sum,data)=>sum+data.length,0)>MAX_TOTAL) return blocked('inventory_limit');
  buffers.splice(0,buffers.length,...merged.entries());
  entries.splice(0,entries.length,...[...merged.keys()].map(path=>[path,'frozen-or-candidate']));
  checks.push({id:'frozen_oracles',code:0});
  const outputPaths=['qa-artifacts','.scratch'];
  const uiOutputs=['frontend/node_modules','frontend/dist','frontend/test-results','frontend/playwright-report'];
  if(ui.required&&entries.some(([p])=>uiOutputs.some(out=>p===out||p.startsWith(out+'/'))))return blocked('unsafe_inventory');
  if(dotnet) for(const [path] of entries) if(path.endsWith('.csproj')) for(const output of ['bin','obj']) outputPaths.push(join(dirname(path),output));
  if(entries.some(([path])=>(dotnet&&/(?:^|\/)(?:obj|bin)(?:\/|$)/i.test(path))||outputPaths.some(output=>path===output||path.startsWith(output+'/')))) return blocked('unsafe_inventory');
  const tests=frozenEntries.map(([p])=>p).filter(p=>nodeTest(p)&&uiTestKind(p,frozenMap.get(p))==='node').sort();
  const requestedNodeTests=requestedTests.filter(path=>uiTestKind(path,originals.get(path))==='node');
  if(!dotnet&&requestedTests.some(path=>!originals.has(path)||!['node','browser','accessibility'].includes(uiTestKind(path,originals.get(path)))))return blocked('requested_tests_invalid');
  const symlinkTests=[...frozen,...buffers].filter(([path,data])=>tests.includes(path)&&/\b(?:symlinkSync|symlink)\s*\(/.test(data.toString('utf8')));
  if(symlinkTests.length){const capability=await symlinkProbe();if(capability.status==='unavailable'||capability.available===false)return blocked('symlink_unavailable');}
  let commands, dotnetRoot;
  if(profile==='node-tests-v1') { if(!tests.length)return blocked('no_tests');if(!nodeVersionSupported(process.versions.node))return blocked('node_runtime_incompatible'); commands=tests.map(path=>[process.execPath,'--test','--test-reporter=tap','--test-isolation=process',path]); }
  else {
   const sdk=resolveValidationDotnet({repo});
   if(!sdk)return blocked('dotnet_sdk_unavailable');
   dotnetRoot=sdk.root;
   try {assertNoLinks(dotnetRoot);await safeSdkTree(dotnetRoot,deadline);}catch(error){return blocked(['timeout','dotnet_sdk_entry_limit','dotnet_sdk_link','dotnet_sdk_sensitive_path','dotnet_sdk_nonregular'].includes(error.message)?error.message:'dotnet_sdk_access_denied');}
  }
  checks.push({id:'inventory',code:0});
  staging=await mkdtemp(join(ui.required?uiSource.staging:tmpdir(),'planejatech-validation-')); const candidate=join(staging,'candidate'); await mkdir(candidate);
  for(const [path,data] of buffers) {if(Date.now()>=deadline)return blocked('timeout');const dest=join(candidate,path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data,{flag:'wx',mode:0o600});}
  const safeEnv=await validationEnvironment({staging,dotnetRoot});
  let localFeed, config, configBytes, feedSha256=createHash('sha256').update('[]').digest('hex');
  if(dotnet){
   localFeed=join(staging,'local-nuget-source');await mkdir(localFeed);
   if(mstest&&dotnetPackageSource===undefined)return blocked('dotnet_feed_approval_required');
   if(dotnetPackageSource!==undefined){
    if(!/^[a-f0-9]{64}$/.test(dotnetPackageSource?.sha256??''))return blocked('dotnet_feed_approval_required');
    try{const source=await inspectDotnetFeed(dotnetPackageSource.path,deadline,localFeed);
     if(source.sha256!==dotnetPackageSource.sha256)return blocked('dotnet_feed_digest_mismatch');
     feedSha256=source.sha256;
     if(mstest&&!source.packages)return blocked('dotnet_feed_empty');
    }catch(error){return blocked(['timeout','dotnet_feed_invalid','dotnet_feed_limit'].includes(error.message)?error.message:'dotnet_feed_access_denied');}
   }
   config=join(staging,'nuget.config');
   const escape=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
   configBytes=Buffer.from(`<configuration><packageSources><clear/><add key="offline" value="${escape(localFeed)}"/></packageSources><fallbackPackageFolders><clear/></fallbackPackageFolders></configuration>`);
   await writeFile(config,configBytes,{flag:'wx'});
  }
  for(const path of outputPaths) await mkdir(join(candidate,path),{recursive:true});
  checks.push({id:'host_controls',code:0});
  if(Date.now()>=deadline) return blocked('timeout');
  if(ui.required){
   // For UI tasks no candidate program may run on the host, including Node
   // regressions. Build a separate current snapshot and let the Docker
   // backend execute fixed commands with immutable inputs.
   const supplement=join(staging,'supplement');await mkdir(supplement);
   for(const [path,data]of originals){if(Date.now()>=deadline)return blocked('timeout');const full=join(supplement,path);await mkdir(dirname(full),{recursive:true});await writeFile(full,data,{flag:'wx',mode:0o600});}
   for(const path of outputPaths)await mkdir(join(supplement,path),{recursive:true});
   await verifyStagedInputs(candidate,merged,outputPaths,deadline);
   await verifyStagedInputs(supplement,originals,outputPaths,deadline);
   const hashes=map=>createHash('sha256').update(JSON.stringify([...map.entries()].sort(([a],[b])=>a.localeCompare(b,'en')).map(([p,b])=>[p,createHash('sha256').update(b).digest('hex')]))).digest('hex');
   const browserResult=await executeUi({source:uiSource,staging,candidate,supplement,plan:ui,deadline,inputsHash:hashes(originals),oraclesHash:hashes(new Map(frozen)),nodeFrozen:tests.map(path=>({path,sha256:oracles.files[path]})),nodeRequested:requestedNodeTests.map(path=>({path,sha256:files[path]})),journal:uiJournal});
   executionStarted ||= browserResult.execution_started===true;
   if(browserResult.reason_code==='ui_cleanup_unconfirmed'||pendingUiDockerJournal(uiJournal.root)){preserveStaging=true;executionStarted=true;return {...blocked('ui_cleanup_unconfirmed'),execution_mode:'isolated',test_files:[]};}
   for(const cwd of [candidate,supplement])await verifyStagedInputs(cwd,cwd===candidate?merged:originals,[...outputPaths,...uiOutputs],deadline);
   if(browserResult.status!=='passed')return {...result(browserResult.status,'unverified',checks,browserResult.reason_code),execution_mode:'isolated',execution_started:executionStarted,test_files:[]};
   const uiExecution=browserResult.evidence;
   checks.push({id:profile,code:0},...requiredUiChecks.map(id=>({id,code:0})));
   const browserFiles=[...uiExecution.frozen_test_files,...uiExecution.candidate_test_files].map(({path,sha256,test_count})=>({path,sha256,test_count}));
   const executed=[...new Map([...browserResult.nodeResults,...browserFiles].map(item=>[item.path,item])).values()];
   return {...result('passed','verified',checks),execution_mode:'isolated',execution_started:executionStarted,test_files:executed,ui_execution:uiExecution};
  }
  const executeStaged=async(executable,args,deadline,oracleTests,options)=>{
   const expected=options.cwd===candidate?merged:originals;
   const verify=async(when)=>{
    try{await verifyStagedInputs(options.cwd,expected,outputPaths,deadline);
    if(dotnet&&args[0]==='restore'){
     try{const st=await lstat(config);if(st.isSymbolicLink())throw stagedFailure('entry_link','nuget.config');
      await verifyStagedFile(config,configBytes,'nuget.config');
      const feed=await inspectDotnetFeed(localFeed,deadline);
      if(feed.sha256!==feedSha256)throw stagedFailure('feed_digest','local-nuget-source');
     }catch(error){throw error.message==='timeout'||error.staged_inventory_diagnostic?error:stagedFailure('feed_or_config_access','local-nuget-source');}
    }
    }catch(error){if(error.staged_inventory_diagnostic)Object.assign(error.staged_inventory_diagnostic,{when,stage:dotnet?args[0]:'node-test'});throw error;}
   };
   await verify('before');
   const observation=await run(executable,args,deadline,oracleTests,options);
   executionStarted ||= observation.execution_started===true;
   // On timeout there is no successful attestation and no further command.
   if(!observation.timed)await verify('after');
   return observation;
  };
  if(dotnet){
   const executable=join(dotnetRoot,process.platform==='win32'?'dotnet.exe':'dotnet');
   const executed=new Map();let restoreDependencies=[];
   const runProjects=async(cwd,projects,hashes)=>{
    for(const [index,project] of projects.entries()){
     const results=join(staging,cwd===candidate?'trx-frozen':'trx-candidate',String(index));
     let framework;
     if(mstest){
      await mkdir(results,{recursive:true});
      const evaluation=await executeStaged(executable,['msbuild',project,'-getProperty:TargetFramework,TargetFrameworks','-p:UseSharedCompilation=false'],deadline,undefined,{cwd,env:safeEnv});
      executionStarted ||= evaluation.execution_started===true;
      if(evaluation.startError)return 'host_execution_unavailable';
      if(evaluation.timed)return 'timeout';
      if(evaluation.overflow)return 'output_limit';
      const properties=evaluation.frameworkProperties;
      if(evaluation.code!==0||!properties||properties.TargetFrameworks!==''||typeof properties.TargetFramework!=='string'||!/^net(?:standard|coreapp)?\d+(?:\.\d+)*(?:-[a-zA-Z][a-zA-Z0-9.]+)?$/.test(properties.TargetFramework))return 'dotnet_single_target_required';
      framework=properties.TargetFramework;
     }
     const argsList=[
      ['restore',project,'--source',localFeed,'--configfile',config,'--disable-build-servers','-p:UseSharedCompilation=false','-p:NuGetAudit=false','-p:RestoreAdditionalProjectSources=','-p:RestoreFallbackFolders='],
      ['build',project,'--no-restore','--disable-build-servers','-p:UseSharedCompilation=false'],
      mstest?['test',project,'--no-build','--no-restore','--framework',framework,'--disable-build-servers','-p:UseSharedCompilation=false','--logger','trx;LogFileName=result.trx','--results-directory',results]:['run','--project',project,'--no-build','--no-restore','--disable-build-servers','--property','UseSharedCompilation=false']
     ];
     let count=0;
     for(const args of argsList){
      const observation=await executeStaged(executable,args,deadline,undefined,{cwd,env:safeEnv});
      executionStarted ||= observation.execution_started===true;
      if(observation.startError)return 'host_execution_unavailable';
      if(observation.timed)return 'timeout';
      if(observation.overflow)return 'output_limit';
      if(observation.code!==0){
       if(args[0]==='restore'){restoreDependencies=observation.restoreDependencies??[];return restoreDependencies.length?'dotnet_restore_package_unavailable':'dotnet_restore_failed';}
       return args[0]==='build'?'dotnet_build_failed':'dotnet_tests_failed';
      }
      if(args[0]==='test'||args[0]==='run'){
       count=mstest?await readTrx(join(results,'result.trx')):observation.passedTests;
       if(!count)return 'incomplete_oracles';
      }
     }
     executed.set(project,{path:project,sha256:hashes[project],...(mstest?{test_count:count}:{})});
    }
    return null;
   };
   let error=await runProjects(candidate,dotnetProjects,oracles.files);
   if(!error&&requestedTests.length){
    if(!mstest){
     if(requestedTests.some(p=>executed.get(p)?.sha256!==files[p]))return blocked('requested_tests_not_observed');
    }else{
     const supplement=join(staging,'supplement');await mkdir(supplement);
     for(const [p,data]of originals){if(Date.now()>=deadline)return blocked('timeout');const dest=join(supplement,p);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,data,{flag:'wx'});}
     error=await runProjects(supplement,[...new Set(requestedTests)].sort(),files);
    }
   }
   if(error==='host_execution_unavailable'||error==='timeout'&&!executionStarted)return blocked(error);
   checks.push({id:profile,code:error==='timeout'?124:error==='output_limit'?125:error?1:0});
   if(['dotnet_restore_package_unavailable','dotnet_single_target_required'].includes(error))return {...blocked(error),test_files:[],...(restoreDependencies.length?{restore_dependencies:restoreDependencies}:{})};
   return {...result(error?'failed':'passed','unverified',checks,error??undefined),execution_started:executionStarted,test_files:error?[]:[...executed.values()]};
  }
  let observed;
  const nodeCounts=new Map();
  for(const command of commands) {
   observed=await executeStaged(command[0],command.slice(1),deadline,[command.at(-1)],{cwd:candidate,env:safeEnv,allowLeafTests:true});
   executionStarted ||= observed.execution_started===true;
   if(observed.timed&&!executionStarted)return blocked('timeout');
   if(observed.startError) return blocked('host_execution_unavailable',tapDiagnostics('',profile==='node-tests-v1'?tests:[], 'host_execution_unavailable'));
   if(observed.code!==0||observed.timed||observed.overflow||observed.passedTests===0) break;
   nodeCounts.set(command.at(-1),observed.passedTests);
  }
  let executed=tests.map(path=>({path,sha256:oracles.files[path],test_count:nodeCounts.get(path)}));
  let supplement;
  if(observed.code===0&&observed.passedTests>0&&!observed.timed&&!observed.overflow&&requestedNodeTests.length){
   {
    supplement=join(staging,'supplement');await mkdir(supplement);
    for(const [path,data]of originals){if(Date.now()>=deadline)return blocked('timeout');const full=join(supplement,path);await mkdir(dirname(full),{recursive:true});await writeFile(full,data,{flag:'wx',mode:0o600});}
    for(const path of outputPaths)await mkdir(join(supplement,path),{recursive:true});
    // Each approved file must register at least one passing leaf test itself.
    // Aggregate counts could otherwise hide an empty suite behind another file.
    for(const path of requestedNodeTests){
     observed=await executeStaged(process.execPath,['--test','--test-reporter=tap','--test-isolation=process',path],deadline,[path],{cwd:supplement,env:safeEnv,allowLeafTests:true});
     executionStarted ||= observed.execution_started===true;
     if(observed.startError) return blocked('host_execution_unavailable',tapDiagnostics('',requestedNodeTests,'host_execution_unavailable'));
     if(observed.code!==0||observed.timed||observed.overflow||observed.passedTests===0)break;
     nodeCounts.set(path,observed.passedTests);
    }
    executed=executed.filter(item=>!requestedNodeTests.includes(item.path)).concat(requestedNodeTests.map(path=>({path,sha256:files[path],test_count:nodeCounts.get(path)})));
   }
  }
  checks.push({id:profile,code:observed.timed?124:observed.overflow?125:observed.code===0&&observed.passedTests>0?0:observed.passedTests===0?2:1});
  const finalResult=result(observed.code===0&&observed.passedTests>0&&!observed.timed&&!observed.overflow?'passed':'failed','unverified',checks,observed.timed?'timeout':observed.overflow?'output_limit':observed.incomplete?'incomplete_oracles':undefined);
  return {...finalResult,execution_started:executionStarted,test_files:finalResult.status==='passed'?executed:[],...(observed.diagnostics?.length?{diagnostics:observed.diagnostics}:{})};
 } catch(error) {if(uiJournal?.root&&pendingUiDockerJournal(uiJournal.root)){preserveStaging=true;executionStarted=true;return {...blocked('ui_cleanup_unconfirmed'),execution_mode:'isolated',test_files:[]};}return {...blocked(['unsafe_inventory','invalid_inventory','inventory_limit','inventory_mismatch','secret_detected','timeout','staged_inventory_changed'].includes(error.message)?error.message:'host_execution_unavailable'),...(error.message==='staged_inventory_changed'?{test_files:[],...(error.staged_inventory_diagnostic?{staged_inventory_diagnostic:error.staged_inventory_diagnostic}:{})}: {})};}
 finally {if(staging&&!preserveStaging&&!await cleanupValidationStaging(staging))return {...blocked('cleanup_failed'),test_files:[]};}
}
