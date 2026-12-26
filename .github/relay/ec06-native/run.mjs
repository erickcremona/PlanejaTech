// Design-only focused installed native driver. No product/test oracle changes.
// Executable launch/install is authorized only on disposable CI runners.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {runNativeFlow,createBoundaryRecorder,mobileDataWitness,launchFailureWitness,nativeWindowsEnvironment,ordinaryWindowsEnvironment,ordinaryQualification} from './flow.mjs';
import {validateCrashEvidence} from './validate-crash-evidence.mjs';
const [kind,entryArg,outArg,localArg]=process.argv.slice(2);
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.ok(['android','desktop'].includes(kind));assert.ok(entryArg&&outArg);
const out=resolve(outArg),root=process.cwd(),temp=resolve(process.env.RUNNER_TEMP);
function inside(p){const r=relative(temp,p);return r&&!r.startsWith('..')&&!r.startsWith('/')}
assert.ok(inside(out));assert.ok(!existsSync(out),'fresh evidence path required');mkdirSync(out,{recursive:true});
const entry=resolve(entryArg);
const mark=stage=>appendFileSync(join(out,'stages.jsonl'),JSON.stringify({stage,utc:new Date().toISOString()})+'\n');
const witness=createBoundaryRecorder(e=>appendFileSync(join(out,'boundaries.jsonl'),JSON.stringify({...e,utc:new Date().toISOString()})+'\n'));
const step=witness.check;
const write=(name,data)=>writeFileSync(join(out,name),JSON.stringify(data,null,2));
const pw=await import(pathToFileURL(join(root,'frontend/node_modules/playwright/index.mjs')).href);
const {expect}=await import(pathToFileURL(join(root,'frontend/node_modules/@playwright/test/index.mjs')).href);
const result={classification:'EC06-only native installed diagnostic',status:'failed',formal_gate:'NOT_RUN',product_e2e:'NOT_RUN',release:false,provider_real:'NOT_RUN',network_isolation:'not_proven',kind};
let device,desktop,boot,installed=false;
const run=(cmd,args,options={})=>execFileSync(cmd,args,{encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024,stdio:['ignore','pipe','pipe'],...options}).trim();
const adb=(...args)=>run('adb',['-s','emulator-5554',...args]);
const pkg=JSON.parse(readFileSync(join(root,'android/release-identity.json'))).packageName+'.qa';
async function androidOpen(){
 await step('android-open-transport',()=>assert.equal(adb('get-state'),'device'));
 await step('android-start-activity',()=>adb('shell','am','start','-n',pkg+'/br.com.planejatech.homologacao.MainActivity'));
 const devices=await step('android-playwright-device',async()=>{const d=await pw._android.devices();assert.equal(d.length,1);return d});device=devices[0];
 const view=await step('android-webview',()=>device.webView({pkg},{timeout:90000}));const page=await step('android-webview-page',()=>view.page());page.setDefaultTimeout(15000);
 await step('android-profile-or-home',()=>expect(page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'}))).toBeVisible({timeout:60000}));
 await step('android-loopback-page',()=>assert.match(page.url(),/^http:\/\/127\.0\.0\.1:\d+\/$/));return page;
}
async function observeMobile(stage,globalValue){
 const name='android-mobile-observation-'+stage+'.json';
 const rows=[];
 try{const list=adb('shell','settings','list','global');rows.push(mobileDataWitness(globalValue,list))}
 catch{rows.push({global:mobileDataWitness(globalValue,'').global,subscriptionObservation:'unavailable'})}
 write(name,{samples:rows,network_isolation:'not_proven'});
}
async function androidBoundary(stage){
 await step('android-boundary-transport-'+stage,()=>assert.equal(adb('get-state'),'device'));
 await step('android-boundary-qemu-'+stage,()=>assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1'));
 await step('android-boundary-user-'+stage,()=>assert.equal(adb('shell','getprop','ro.build.type'),'user'));
 await step('android-boundary-debuggable-'+stage,()=>assert.equal(adb('shell','getprop','ro.debuggable'),'0'));
 await step('android-boot-identity-'+stage,()=>{const observedBoot=adb('shell','cat','/proc/sys/kernel/random/boot_id');assert.match(observedBoot,/^[a-f0-9-]{36}$/);if(boot)assert.equal(observedBoot,boot);else boot=observedBoot});
 await step('android-wifi-disabled-'+stage,()=>assert.equal(adb('shell','settings','get','global','wifi_on'),'0'));
 let data=adb('shell','settings','get','global','mobile_data');
 await observeMobile(stage+'-initial',data);
 // CTS waits for telephony's asynchronous state change. Poll the original
 // exact singleton guard; command exit, unset and per-sub observations
 // remain insufficient to authorize installation or UI actions.
 const sampled=[mobileDataWitness(data,'').global];
 const start=performance.now();
 while(data!=='0'&&sampled.length<6&&performance.now()-start<10000){
  await new Promise(resolve=>setTimeout(resolve,1000));
  data=adb('shell','settings','get','global','mobile_data');sampled.push(mobileDataWitness(data,'').global);
 }
 await observeMobile(stage+'-settled',data);
 write('android-mobile-poll-'+stage+'.json',{sampled,elapsedMs:Math.round(performance.now()-start),exactSingletonDisabled:data==='0'});
 if(data!=='0'){
  // Observational only: these witnesses do not replace the failing guard.
  try{
   const r=adb('shell','ip','route','show','table','all'),v6=adb('shell','ip','-6','route','show','table','all'),c=adb('shell','dumpsys','connectivity');
   write('android-mobile-route-observation-'+stage+'.json',{externalDefaultRouteCount:(r+'\n'+v6).split('\n').filter(l=>/^default\b/.test(l)&&!/^default (?:dev lo|via ::1)\b/.test(l)).length,activeDefaultNetworkNoneObserved:/Active default network:\s*(?:none|null|NO_ACTIVE_DEFAULT_NETWORK)\b/i.test(c),network_isolation:'not_proven'});
  }catch{write('android-mobile-route-observation-'+stage+'.json',{status:'unavailable',network_isolation:'not_proven'})}
 }
 await step('android-data-disabled-'+stage,()=>assert.equal(data,'0'));
 // Policy-routing info sampled; default route not equivalent to reachable network.
 const routes=await step('android-ipv4-routes-'+stage,()=>adb('shell','ip','route','show','table','all')),v6=await step('android-ipv6-routes-'+stage,()=>adb('shell','ip','-6','route','show','table','all'));
 const externalDefault=(routes+'\n'+v6).split('\n').filter(l=>/^default\b/.test(l)&&!/^default (?:dev lo|via ::1)\b/.test(l)).length;
 const c=await step('android-connectivity-'+stage,()=>adb('shell','dumpsys','connectivity'));
 const activeNone=/Active default network:\s*(?:none|null|NO_ACTIVE_DEFAULT_NETWORK)\b/i.test(c);
 write('android-boundary-'+stage+'.json',{wifiDisabled:true,mobileDataDisabled:true,externalDefaultRouteCount:externalDefault,activeDefaultNetworkNoneObserved:activeNone,bootSha256:createHash('sha256').update(boot).digest('hex'),network_isolation:'not_proven'});
 // No observed active/default route is a conservative precondition, not an OS-wide isolation certificate.
 await step('android-default-route-'+stage,()=>assert.equal(externalDefault,0,'external default routing remains'));await step('android-active-network-'+stage,()=>assert.equal(activeNone,true,'no active default network not established'));
}
let base,local;
async function desktopBoundary(stage){
 // Require effective host per-executable all-protocol block created by focal workflow.
 // Query policy only; no external connection test. OS-effective isolation not proven.
 const e=JSON.parse(run(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',"$r=Get-NetFirewallRule -PolicyStore ActiveStore -DisplayName 'PlanejaTech EC06 R2 QA outbound block' -ErrorAction Stop; $a=$r | Get-NetFirewallApplicationFilter; $p=$r | Get-NetFirewallPortFilter; $addr=$r | Get-NetFirewallAddressFilter; $f=Get-NetFirewallProfile -PolicyStore ActiveStore; [ordered]@{enabled=([string]$r.Enabled -eq 'True');action=([string]$r.Action -eq 'Block');direction=([string]$r.Direction -eq 'Outbound');programMatches=([IO.Path]::GetFullPath($a.Program) -eq [IO.Path]::GetFullPath($env:EC06_NATIVE_EXE));protocolAny=([string]$p.Protocol -eq 'Any');remoteAny=([string]$addr.RemoteAddress -eq 'Any');allProfiles=([string]$r.Profile -eq 'Any');profilesEnabled=(@($f | Where-Object { -not $_.Enabled }).Count -eq 0)} | ConvertTo-Json -Compress"]));
 write('desktop-boundary-'+stage+'.json',{...e,network_isolation:'not_proven',offlineFlag:true});
 assert.deepEqual(e,{enabled:true,action:true,direction:true,programMatches:true,protocolAny:true,remoteAny:true,allProfiles:true,profilesEnabled:true});
}

// No inspector, patch, remote debugging, simulated browser interception,
// direct API, key, AI request, UI click or account access. Read-only native
// preflight of the installed app in the same firewall-isolated fixture.
async function ordinaryLaunchQualification(){
 const systemPS=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const script=String.raw`
$ErrorActionPreference='Stop'
$pidExpected=[uint32]$env:EC06_ORDINARY_PID
$p=Get-Process -Id $pidExpected -ErrorAction Stop
$match=[IO.Path]::GetFullPath($p.Path) -ieq [IO.Path]::GetFullPath($env:EC06_NATIVE_EXE)
if(-not $match){throw 'ordinary-process-identity'}
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class EC06Window {
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
}
'@
$h=$p.MainWindowHandle
[uint32]$owner=0
if($h -ne [IntPtr]::Zero){[EC06Window]::GetWindowThreadProcessId($h,[ref]$owner) | Out-Null}
$visible=($h -ne [IntPtr]::Zero -and $owner -eq $pidExpected -and [EC06Window]::IsWindowVisible($h))
$count=0
if($visible){
 Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
 $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
 $condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'Cadastre seu perfil')
 $controls=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition)
 foreach($e in $controls){if(-not $e.Current.IsOffscreen){$count++}}
}
# Process-owned TCP witness only: not OS-wide isolation or evidence of all children.
$conns=@(Get-NetTCPConnection -OwningProcess $pidExpected -ErrorAction SilentlyContinue)
$loop=@($conns | Where-Object {$_.State -eq 'Listen' -and $_.LocalAddress -in @('127.0.0.1','::1')})
$other=@($conns | Where-Object {$_.State -eq 'Listen' -and $_.LocalAddress -notin @('127.0.0.1','::1')})
$outbound=@($conns | Where-Object {$_.State -ne 'Listen' -and $_.RemoteAddress -notin @('127.0.0.1','::1','0.0.0.0','::')})
[ordered]@{processMatch=$true;visible=$visible;titleMatch=($p.MainWindowTitle -ceq 'PlanejaTech');foreground=($visible -and [EC06Window]::GetForegroundWindow() -eq $h);profileHeadingCount=$count;loopbackListeners=$loop.Count;otherListeners=$other.Count;nonLoopbackConnections=$outbound.Count} | ConvertTo-Json -Compress
`;
 const launchUtc=new Date().toISOString();
 const child=spawn(entry,['--offline'],{env:ordinaryWindowsEnvironment(process.env,temp,local),stdio:'ignore',windowsHide:false});
 let failure=null,exitCode=null,exited=false,exitUtc=null;
 child.on('error',e=>{failure=['EPERM','EACCES','ENOENT'].includes(e.code)?e.code:'unclassified'});
 child.on('exit',code=>{exited=true;exitUtc=new Date().toISOString();exitCode=Number.isSafeInteger(code)?code:null});
 const samples=[];let success=false;
 try{
  const deadline=Date.now()+105000;
  while(Date.now()<deadline&&!exited&&!failure){
   await new Promise(r=>setTimeout(r,1000));
   if(!child.pid||exited||failure)break;
   try{
    const output=run(systemPS,['-NoProfile','-NonInteractive','-Command',
      '$env:EC06_ORDINARY_PID='+String(child.pid)+';'+script],{timeout:12000});
    const x=JSON.parse(output); // no raw UI, paths, address, PID or title emitted
    const keys=['processMatch','visible','titleMatch','foreground','profileHeadingCount','loopbackListeners','otherListeners','nonLoopbackConnections'];
    if(Object.keys(x).length!==keys.length||!keys.every(k=>Object.hasOwn(x,k)))throw Error('invalid native witness');
    if(!keys.slice(0,4).every(k=>typeof x[k]==='boolean')||!keys.slice(4).every(k=>Number.isInteger(x[k])&&x[k]>=0&&x[k]<=4096))throw Error('invalid native witness value');
    samples.push(x);
    if(ordinaryQualification(x)){success=true;break}
   }catch(e){samples.push({status:e?.code==='ETIMEDOUT'?'observation-timeout':'observation-unavailable'})}
   if(samples.length>=80)break;
  }
  write('ordinary-launch-witness.json',{attempted:true,started:Number.isInteger(child.pid),exited,exitCode,failure,samples,qualificationOnly:true,inspector:false,formalGate:'NOT_RUN',networkIsolation:'not_proven'});
  // One identical ordinary launch, now with read-only correlated Windows
  // event collection after observed exit. Never expose raw event or error.
  if(exited&&Number.isInteger(child.pid)&&exitUtc){
   try{
    const collector=join(root,'.github','relay','ec06-native','collect-crash-event.ps1');
    const raw=run(systemPS,['-NoProfile','-NonInteractive','-File',collector,'-Executable',entry,'-ExpectedPid',String(child.pid),'-LaunchUtc',launchUtc,'-ExitUtc',exitUtc],{timeout:45000,maxBuffer:32768});
    write('crash-event-witness.json',validateCrashEvidence(JSON.parse(raw)));
   }catch{write('crash-event-collection-status.json',{status:'unavailable-or-invalid',qualificationOnly:true,formalGate:'NOT_RUN',productE2E:'NOT_RUN',networkIsolation:'not_proven'});}
   await desktopBoundary('after-crash-event-collection');
  }
  assert.equal(success,true,'ordinary preflight did not prove exact native target');
  await desktopBoundary('ordinary-after-observation');
  return {status:'ordinary-launch-observed',fixtureTransport:'NOT_RUN',qualificationOnly:true};
 }finally{
  // Only original child process; disposable hosted job handles any descendants.
  if(!exited&&!failure){child.kill();const stop=Date.now()+5000;while(!exited&&Date.now()<stop)await new Promise(r=>setTimeout(r,100));if(!exited)throw Error('ordinary child cleanup not observed')}
 }
}
try{
 let page;
 if(kind==='android'){
  await step('android-apk-path',()=>assert.match(entry,/app-debug\.apk$/));
  await step('android-single-device',()=>assert.equal(run('adb',['devices']).split('\n').slice(1).filter(x=>x.trim()).join('').trim(),'emulator-5554\tdevice'));
  await step('android-image-qemu',()=>assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1'));
  await step('android-image-user',()=>assert.equal(adb('shell','getprop','ro.build.type'),'user'));
  await step('android-image-debuggable',()=>assert.equal(adb('shell','getprop','ro.debuggable'),'0'));
  const aapt=join(process.env.ANDROID_HOME,'build-tools','35.0.0','aapt');
  await step('android-apk-identity',()=>{const badging=run(aapt,['dump','badging',entry]);assert.ok(badging.includes("package: name='"+pkg+"' "))});
  await step('android-package-absent',()=>{const packages=adb('shell','pm','list','packages',pkg);assert.equal(packages,'','fresh QA package required')}); // no data reset.
  await step('android-disable-wifi',()=>adb('shell','svc','wifi','disable'));await step('android-disable-data',()=>adb('shell','svc','data','disable'));
  await androidBoundary('before-install');await step('android-install',()=>adb('install','-r',entry));installed=true;
  mark('qa-apk-installed');page=await androidOpen();
 }else{
  assert.ok(inside(entry)&&entry.endsWith('PlanejaTech.exe'));assert.ok(localArg);local=resolve(localArg);assert.ok(inside(local));assert.ok(!existsSync(local),'fresh local fixture required');mkdirSync(local,{recursive:true});
  const load=p=>import(pathToFileURL(join(root,p)).href);
  const {verifyPackageManifest}=await load('packaging/homologacao/catalog-online-launcher.mjs'),{desktopRequired}=await load('desktop/policy.mjs');
  assert.equal(verifyPackageManifest(join(resolve(entry,'..'),'resources','app'),desktopRequired),true);
  const {prepareHomologationBase}=await load('packaging/homologacao/private-storage.mjs');
  base=await prepareHomologationBase(local,async()=>true);assert.equal(base.status,'ready');await desktopBoundary('before-launch');
  mark('installed-executable-manifest');Object.assign(result,await step('desktop-ordinary-qualification',ordinaryLaunchQualification));mark('ordinary-launch-qualification-complete');
 }
 if(kind==='android'){
 const boundary=kind==='android'?androidBoundary:desktopBoundary;
 const reopen=async()=>{if(kind==='android'){adb('shell','am','force-stop',pkg);await device.close();device=null;return androidOpen()}throw Error('desktop fixture disabled for ordinary qualification')};
 const capture=async(p,name)=>{if(kind==='android'){const b=execFileSync('adb',['-s','emulator-5554','exec-out','screencap','-p'],{timeout:20000,maxBuffer:12*1024*1024});assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');writeFileSync(join(out,name+'.png'),b)}else await p.screenshot({path:join(out,name+'.png')})};
 const flow=await runNativeFlow({page,expect,reopen,mark,capture,boundary});
 Object.assign(result,flow,{status:'observed-pass',fixtureTransport:'contract_test',rendererOutboundRequests:flow.counts.outbound+flow.afterRestart.outbound});mark('diagnostic-complete');
 }
}catch(e){result.failedBoundary=witness.lastFailed();result.errorClass=['AssertionError','Error','TimeoutError'].includes(e?.name)?e.name:'unknown';process.exitCode=1}
finally{
 if(device){try{await device.close()}catch{}}
 if(kind==='android'&&installed)try{adb('shell','am','force-stop',pkg)}catch{}
 if(desktop)try{await desktop.close()}catch{}
 write('result.json',result);
}
