// Design-only focused installed native driver. No product/test oracle changes.
// Executable launch/install is authorized only on disposable CI runners.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {runNativeFlow} from './flow.mjs';
const [kind,entryArg,outArg,localArg]=process.argv.slice(2);
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.ok(['android','desktop'].includes(kind));assert.ok(entryArg&&outArg);
const out=resolve(outArg),root=process.cwd(),temp=resolve(process.env.RUNNER_TEMP);
function inside(p){const r=relative(temp,p);return r&&!r.startsWith('..')&&!r.startsWith('/')}
assert.ok(inside(out));assert.ok(!existsSync(out),'fresh evidence path required');mkdirSync(out,{recursive:true});
const entry=resolve(entryArg);
const mark=stage=>appendFileSync(join(out,'stages.jsonl'),JSON.stringify({stage,utc:new Date().toISOString()})+'\n');
const write=(name,data)=>writeFileSync(join(out,name),JSON.stringify(data,null,2));
const pw=await import(pathToFileURL(join(root,'frontend/node_modules/playwright/index.mjs')).href);
const {expect}=await import(pathToFileURL(join(root,'frontend/node_modules/@playwright/test/index.mjs')).href);
const result={classification:'EC06-only native installed diagnostic',status:'failed',formal_gate:'NOT_RUN',product_e2e:'NOT_RUN',release:false,provider_real:'NOT_RUN',network_isolation:'not_proven',kind};
let device,desktop,boot,installed=false;
const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024,stdio:['ignore','pipe','pipe']}).trim();
const adb=(...args)=>run('adb',['-s','emulator-5554',...args]);
const pkg=JSON.parse(readFileSync(join(root,'android/release-identity.json'))).packageName+'.qa';
async function androidOpen(){
 assert.equal(adb('get-state'),'device');
 adb('shell','am','start','-n',pkg+'/br.com.planejatech.homologacao.MainActivity');
 const devices=await pw._android.devices();assert.equal(devices.length,1);device=devices[0];
 const view=await device.webView({pkg},{timeout:90000});const page=await view.page();page.setDefaultTimeout(15000);
 await expect(page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'}))).toBeVisible({timeout:60000});
 assert.match(page.url(),/^http:\/\/127\.0\.0\.1:\d+\/$/);return page;
}
async function androidBoundary(stage){
 assert.equal(adb('get-state'),'device');assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');assert.equal(adb('shell','getprop','ro.build.type'),'user');assert.equal(adb('shell','getprop','ro.debuggable'),'0');
 const observedBoot=adb('shell','cat','/proc/sys/kernel/random/boot_id');assert.match(observedBoot,/^[a-f0-9-]{36}$/);if(boot)assert.equal(observedBoot,boot);else boot=observedBoot;
 const wifi=adb('shell','settings','get','global','wifi_on'),data=adb('shell','settings','get','global','mobile_data');
 assert.equal(wifi,'0');assert.equal(data,'0');
 // Policy-routing info sampled; default route not equivalent to reachable network.
 const routes=adb('shell','ip','route','show','table','all'),v6=adb('shell','ip','-6','route','show','table','all');
 const externalDefault=(routes+'\n'+v6).split('\n').filter(l=>/^default\b/.test(l)&&!/^default (?:dev lo|via ::1)\b/.test(l)).length;
 const c=adb('shell','dumpsys','connectivity');
 const activeNone=/Active default network:\s*(?:none|null|NO_ACTIVE_DEFAULT_NETWORK)\b/i.test(c);
 write('android-boundary-'+stage+'.json',{wifiDisabled:true,mobileDataDisabled:true,externalDefaultRouteCount:externalDefault,activeDefaultNetworkNoneObserved:activeNone,bootSha256:createHash('sha256').update(boot).digest('hex'),network_isolation:'not_proven'});
 // No observed active/default route is a conservative precondition, not an OS-wide isolation certificate.
 assert.equal(externalDefault,0,'external default routing remains');assert.equal(activeNone,true,'no active default network not established');
}
let base,local;
async function desktopOpen(){
 desktop=await pw._electron.launch({executablePath:entry,args:['--offline'],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:process.env.SystemRoot+'\\System32;'+process.env.SystemRoot,TEMP:temp,TMP:temp,USERPROFILE:local,APPDATA:local,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1'},timeout:120000});
 const page=await desktop.firstWindow({timeout:120000});page.setDefaultTimeout(30000);
 await expect(page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'}))).toBeVisible({timeout:90000});
 const e=await desktop.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0],p=w.webContents.getLastWebPreferences();return {electron:process.versions.electron,visible:w.isVisible(),sandbox:p.sandbox,contextIsolation:p.contextIsolation,nodeIntegration:p.nodeIntegration,webSecurity:p.webSecurity,webviewTag:p.webviewTag}});
 assert.deepEqual(e,{electron:'45.8.2',visible:true,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false});assert.equal(await page.evaluate(()=>typeof require),'undefined');assert.match(page.url(),/^http:\/\/127\.0\.0\.1:\d+\/$/);return page;
}
async function desktopBoundary(stage){
 // Require effective host per-executable all-protocol block created by focal workflow.
 // Query policy only; no external connection test. OS-effective isolation not proven.
 const e=JSON.parse(run(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',"$r=Get-NetFirewallRule -PolicyStore ActiveStore -DisplayName 'PlanejaTech EC06 R2 QA outbound block' -ErrorAction Stop; $a=$r | Get-NetFirewallApplicationFilter; $p=$r | Get-NetFirewallPortFilter; $addr=$r | Get-NetFirewallAddressFilter; $f=Get-NetFirewallProfile -PolicyStore ActiveStore; [ordered]@{enabled=([string]$r.Enabled -eq 'True');action=([string]$r.Action -eq 'Block');direction=([string]$r.Direction -eq 'Outbound');programMatches=([IO.Path]::GetFullPath($a.Program) -eq [IO.Path]::GetFullPath($env:EC06_NATIVE_EXE));protocolAny=([string]$p.Protocol -eq 'Any');remoteAny=([string]$addr.RemoteAddress -eq 'Any');allProfiles=([string]$r.Profile -eq 'Any');profilesEnabled=(@($f | Where-Object { -not $_.Enabled }).Count -eq 0)} | ConvertTo-Json -Compress"]));
 write('desktop-boundary-'+stage+'.json',{...e,network_isolation:'not_proven',offlineFlag:true});
 assert.deepEqual(e,{enabled:true,action:true,direction:true,programMatches:true,protocolAny:true,remoteAny:true,allProfiles:true,profilesEnabled:true});
}
try{
 let page;
 if(kind==='android'){
  assert.match(entry,/app-debug\.apk$/);assert.equal(run('adb',['devices']).split('\n').slice(1).filter(x=>x.trim()).join('').trim(),'emulator-5554\tdevice');
  assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');assert.equal(adb('shell','getprop','ro.build.type'),'user');assert.equal(adb('shell','getprop','ro.debuggable'),'0');
  const aapt=join(process.env.ANDROID_HOME,'build-tools','35.0.0','aapt');
  const badging=run(aapt,['dump','badging',entry]);assert.ok(badging.includes("package: name='"+pkg+"' "));
  const packages=adb('shell','pm','list','packages',pkg);assert.equal(packages,'','fresh QA package required'); // no data reset.
  adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
  await androidBoundary('before-install');adb('install','-r',entry);installed=true;
  mark('qa-apk-installed');page=await androidOpen();
 }else{
  assert.ok(inside(entry)&&entry.endsWith('PlanejaTech.exe'));assert.ok(localArg);local=resolve(localArg);assert.ok(inside(local));assert.ok(!existsSync(local),'fresh local fixture required');mkdirSync(local,{recursive:true});
  const load=p=>import(pathToFileURL(join(root,p)).href);
  const {verifyPackageManifest}=await load('packaging/homologacao/catalog-online-launcher.mjs'),{desktopRequired}=await load('desktop/policy.mjs');
  assert.equal(verifyPackageManifest(join(resolve(entry,'..'),'resources','app'),desktopRequired),true);
  const {prepareHomologationBase}=await load('packaging/homologacao/private-storage.mjs');
  base=await prepareHomologationBase(local,async()=>true);assert.equal(base.status,'ready');await desktopBoundary('before-launch');
  mark('installed-executable-manifest');page=await desktopOpen();
 }
 const boundary=kind==='android'?androidBoundary:desktopBoundary;
 const reopen=async()=>{if(kind==='android'){adb('shell','am','force-stop',pkg);await device.close();device=null;return androidOpen()}await desktop.close();desktop=null;return desktopOpen()};
 const capture=async(p,name)=>{if(kind==='android'){const b=execFileSync('adb',['-s','emulator-5554','exec-out','screencap','-p'],{timeout:20000,maxBuffer:12*1024*1024});assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');writeFileSync(join(out,name+'.png'),b)}else await p.screenshot({path:join(out,name+'.png')})};
 const flow=await runNativeFlow({page,expect,reopen,mark,capture,boundary});
 Object.assign(result,flow,{status:'observed-pass',fixtureTransport:'contract_test',rendererOutboundRequests:flow.counts.outbound+flow.afterRestart.outbound});mark('diagnostic-complete');
}catch(e){result.errorClass=['AssertionError','Error','TimeoutError'].includes(e?.name)?e.name:'unknown';process.exitCode=1}
finally{
 if(device){try{await device.close()}catch{}}
 if(kind==='android'&&installed)try{adb('shell','am','force-stop',pkg)}catch{}
 if(desktop)try{await desktop.close()}catch{}
 write('result.json',result);
}
