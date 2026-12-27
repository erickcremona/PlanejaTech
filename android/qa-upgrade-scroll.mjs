// Observe genuine non-debuggable APK replacement by Android on a disposable emulator.
// No pm clear, uninstall, run-as or DevTools; the old package and data remain untouched.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {identity,validateUpgradeReceipt} from './release-identity.mjs';
import {shouldRetryLaunch} from './qa-upgrade-launch.mjs';
import {findAccessibleControl} from './qa-upgrade-scroll-control.mjs';
const root=resolve(process.argv[2]),out=join(root,'planeja-android-evidence');
const baseline=JSON.parse(readFileSync(join(out,'upgrade-base.json'),'utf8'));
const file=join(out,'PlanejaTech-Android-v6.5-Homologacao.apk');
const manifest=JSON.parse(readFileSync(file+'.manifest.json','utf8'));
const pkg=identity.packageName,component=pkg+'/br.com.planejatech.homologacao.MainActivity';
const adb=(...a)=>execFileSync('adb',a,{encoding:'utf8',timeout:90000}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function poll(fn,timeout=90000){const end=Date.now()+timeout;let lastError;while(Date.now()<end){try{const r=fn();if(r)return r}catch(e){lastError=e}await sleep(1500)}throw Error('upgrade UI condition not observed',{cause:lastError});}
function dump(){adb('shell','rm','-f','/sdcard/planeja-upgrade.xml');adb('shell','uiautomator','dump','/sdcard/planeja-upgrade.xml');return adb('shell','cat','/sdcard/planeja-upgrade.xml')}
function bounds(node){const b=node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);if(!b||+b[3]<=+b[1]||+b[4]<=+b[2])return null;return [Math.round((+b[1]+ +b[3])/2),Math.round((+b[2]+ +b[4])/2)]}
async function tapNode(predicate){const p=await poll(()=>dump().match(/<node\b[^>]*>/g)?.filter(predicate).map(bounds).find(Boolean));adb('shell','input','tap',...p.map(String));}
// The R2 emulator proved the legal controls exist but have zero bounds before scrolling.
async function tapLegal(marker, match){
 const p=await findAccessibleControl({dump,swipe:p=>adb('shell','input','swipe',...p.map(String),'420'),settle:()=>sleep(700),marker,match});
 adb('shell','input','tap',...p.map(String));
}
const legalButton=label=>n=>n.includes('text="'+label+'"')&&n.includes('class="android.widget.Button"');
const enabledButton=label=>n=>legalButton(label)(n)&&n.includes('enabled="true"');
// Use only actual accessible controls, never edit app storage to accept Terms.
async function acceptVersionTerms({required=false,version=null,existing=false}={}){
 const isGate=x=>x.includes('Antes de começar')||x.includes('Antes de continuar');
 const xml=await poll(()=>{const x=dump();return isGate(x)||(!required&&x.includes('Cadastre seu perfil'))?x:false});
 if(!isGate(xml))return false;
 if(version)assert.ok(xml.includes(version),'versioned acceptance does not show the installed version');
 if(required){
  await tapLegal(legalButton('Não aceito — sair'),enabledButton('Não aceito — sair'));
  await poll(()=>{const x=dump();return x.includes('Você escolheu não aceitar')&&!x.includes('Começar planejamento')?x:false});
  await tapLegal(legalButton('Voltar aos Termos de uso'),enabledButton('Voltar aos Termos de uso'));
  await poll(()=>isGate(dump()));
 }
 await tapLegal(n=>/Li e aceito os Termos/u.test(n)&&n.includes('class="android.widget.CheckBox"'),n=>/Li e aceito os Termos/u.test(n)&&n.includes('checkable="true"')&&n.includes('checked="false"')&&n.includes('enabled="true"'));
 await poll(()=>dump().match(/<node\b[^>]*>/g)?.some(n=>/Li e aceito os Termos/u.test(n)&&n.includes('checkable="true"')&&n.includes('checked="true"')));
 const target=existing?'Aceitar e voltar ao meu Estúdio':'Aceitar e cadastrar meu perfil';
 await tapLegal(legalButton(target),enabledButton(target));
 return true;
}
function screenshot(name){writeFileSync(join(out,name),execFileSync('adb',['exec-out','screencap','-p'],{timeout:30000,maxBuffer:12*1024*1024}))}
function packageState(){const text=adb('shell','dumpsys','package',pkg);const v=text.match(/\bversionCode=(\d+)/),first=text.match(/\bfirstInstallTime=([^\r\n]+)/);assert.ok(v&&first,'package state missing');return {versionCode:Number(v[1]),firstInstallTime:first[1].trim()};}
function install(path,replace){const output=adb('install',...(replace?['-r']:[]),path);assert.match(output,/Success/);}
let stage='prepare';
function failureEvidence(name){
 let xml='',crashes='';
 try{xml=dump();writeFileSync(join(out,name+'.xml'),xml)}catch(e){console.error('UI dump failed:',e.message)}
 try{crashes=adb('logcat','-d','-b','crash','-t','100');writeFileSync(join(out,name+'-crash.log'),crashes)}catch(e){console.error('Crash buffer unavailable:',e.message);return {xml,crashes:null}}
 try{screenshot(name+'.png')}catch(e){console.error('Screenshot unavailable:',e.message)}
 return {xml,crashes};
}
async function openAndObserve(name,predicate){
 stage=name;
 for(let attempt=1;attempt<=2;attempt++){
  const launch=adb('shell','am','start','-W','-n',component);
  writeFileSync(join(out,'upgrade-'+name+'-launch-'+attempt+'.txt'),launch);
  assert.doesNotMatch(launch,/Error:|Exception|Status: timeout/);
  try{return await poll(()=>{const xml=dump();return predicate(xml)?xml:false})}
  catch(e){
   const {xml,crashes}=failureEvidence('upgrade-'+name+'-attempt-'+attempt);
   if(attempt!==1||crashes===null||!shouldRetryLaunch(xml,crashes,pkg))throw e;
   console.log('Observed launcher still in foreground; retrying opening exactly once.');
  }
 }
}

const profile='QAAtualizacao';
try{
 const all=adb('devices');assert.match(all,/^List of devices attached\r?\n\s*emulator-\d+\s+device\s*$/m);assert.equal(all.trim().split(/\r?\n/).length,2);assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
 assert.doesNotMatch(adb('shell','pm','list','packages',pkg),new RegExp('^package:'+pkg.replaceAll('.','\\.')+'$','m'),'upgrade must start clean, never delete installed app');
 adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
 adb('shell','wm','size','900x2400');adb('shell','wm','density','320');
 install(baseline.path,false);const first=packageState();assert.equal(first.versionCode,baseline.before.versionCode);
 await openAndObserve('baseline-profile',xml=>xml.includes('Cadastre seu perfil')||xml.includes('Antes de começar'));
 await acceptVersionTerms();
 stage='enter-profile';
 // The actual WebView exposes the first two EditText nodes on the new-profile screen.
 await tapNode(n=>n.includes('class="android.widget.EditText"')&&n.includes('enabled="true"'));
 adb('shell','input','text',profile);
 adb('shell','input','keyevent','4');await poll(()=>dump().includes(profile));
 const xml=await poll(()=>{const x=dump();return x.includes('Salvar perfil')?x:false});
 writeFileSync(join(out,'upgrade-before-profile.xml'),xml);
 stage='save-profile';
 await tapNode(n=>n.includes('text="Salvar perfil"')&&n.includes('enabled="true"'));
 const dashboard=await poll(()=>{const x=dump();return x.includes(profile)&&!x.includes('Cadastre seu perfil')&&x.includes('Começar planejamento')?x:false});
 writeFileSync(join(out,'upgrade-before.xml'),dashboard);screenshot('upgrade-before.png');
 stage='replace-apk';
 adb('shell','am','force-stop',pkg);await sleep(1500);install(file,true);
 const after=packageState();assert.equal(after.versionCode,manifest.androidIdentity.versionCode);assert.equal(after.firstInstallTime,first.firstInstallTime,'device did not retain installation');
 await openAndObserve('updated-terms',x=>x.includes('Antes de continuar'));
 const termsReaccepted=await acceptVersionTerms({required:true,version:manifest.version,existing:true});assert.equal(termsReaccepted,true);
 const restored=await poll(()=>{const x=dump();return x.includes(profile)&&!x.includes('Cadastre seu perfil')&&x.includes('Começar planejamento')?x:false});
 assert.ok(restored.includes('Versão '+manifest.version),'candidate version not shown in app UI');
 writeFileSync(join(out,'upgrade-after.xml'),restored);screenshot('upgrade-after.png');
 adb('shell','am','force-stop',pkg);await sleep(1500);
 const reopened=await openAndObserve('same-version-reopen',x=>x.includes('Antes de continuar')||x.includes('Antes de começar')||(x.includes(profile)&&x.includes('Começar planejamento')));
 assert.doesNotMatch(reopened,/Antes de (começar|continuar)/,'same installed version requested new acceptance');
 assert.ok(reopened.includes(profile)&&reopened.includes('Começar planejamento')&&reopened.includes('Versão '+manifest.version));
 assert.deepEqual(packageState(),after,'reopen changed installed package identity');
 writeFileSync(join(out,'upgrade-same-version-reopened.xml'),reopened);screenshot('upgrade-same-version-reopened.png');
 const r={status:'passed',mode:baseline.mode,baselineSource:baseline.baselineSource,before:baseline.before,after:manifest.androidIdentity,installedWithoutUninstall:true,firstInstallTimePreserved:true,profilePreserved:true,versionVisible:true,termsReaccepted,sameVersionReopened:true};
 validateUpgradeReceipt(r,manifest.androidIdentity,{permanent:manifest.signingMode==='permanent'});writeFileSync(join(out,'upgrade-result.json'),JSON.stringify(r,null,2));
}catch(e){
 console.error('Android upgrade failed in stage:',stage);failureEvidence('upgrade-failure-'+stage);throw e;
}finally{
 try{adb('shell','am','force-stop',pkg);adb('shell','wm','size','900x1600');adb('shell','wm','density','360')}catch{}
}
