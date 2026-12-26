// DIAGNOSTIC ONLY; not an SDD oracle. Run in dedicated GitHub Actions emulator.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {waveFixture,hash} from './b7-fixture.mjs';
import {boundedOperation,DeadlineError} from './b7-launch-deadline.mjs';
const mode=process.argv[2],out=resolve(process.argv[3]),root=process.cwd();
assert.ok(['A','B','C'].includes(mode));assert.equal(process.env.GITHUB_ACTIONS,'true');
mkdirSync(out,{recursive:true});
const pkg=JSON.parse(readFileSync(join(root,'android/release-identity.json'))).packageName+'.qa';
const here=dirname(fileURLToPath(import.meta.url));
const run=(bin,args,options={})=>execFileSync(bin,args,{encoding:'utf8',timeout:20000,maxBuffer:2*1024*1024,stdio:['pipe','pipe','pipe'],...options}).trim();
const adb=(...args)=>run('adb',['-s','emulator-5554',...args]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const emit=(kind,data={})=>appendFileSync(join(out,'stages.jsonl'),JSON.stringify({utc:new Date().toISOString(),monotonic:performance.now(),kind,...data})+'\n');
function safeError(e){
 // Do not include raw exception strings (headers, paths, command stdout possible).
 if(e instanceof DeadlineError)return {name:'DeadlineError',classification:'operation-deadline',code:null};
 const m=String(e?.message??'');
 return {name:['Error','AssertionError','TimeoutError'].includes(e?.name)?e.name:'Unknown',classification:/target page|context or browser has been closed/i.test(m)?'target-closed':/device offline|device.*not found/i.test(m)?'adb-transport':/timeout/i.test(m)?'timeout':'failed-or-unknown',code:Number.isInteger(e?.status)?e.status:null};
}
async function stage(name,fn,fields={}){
 emit('stage-start',{stage:name,...fields});
 try{const result=await fn();emit('stage-end',{stage:name,status:'observed-success'});return result;}
 catch(e){emit('stage-end',{stage:name,status:'failed',...safeError(e)});throw e;}
}
function witness(){
 try{
  const row=run('adb',['devices','-l']).split('\n').filter(x=>/^emulator-5554\s/.test(x));
  assert.equal(row.length,1);
  const m=row[0].match(/^emulator-5554\s+(\w+).*transport_id:(\d+)\s*$/);
  assert.ok(m); const online=m[1]==='device';
  let boot=null,appPid=null;if(online){boot=adb('shell','cat','/proc/sys/kernel/random/boot_id');try{const p=adb('shell','pidof',pkg);if(/^\d+$/.test(p))appPid=+p}catch{}}
  return {state:m[1],transportId:+m[2],boot:/^[a-f0-9-]{36}$/.test(boot??'')?boot:null,appPid};
 }catch(e){return {state:'unknown',...safeError(e)}}
}
function windowProof(){
 const f=adb('shell','dumpsys','window','windows');
 const path='/sdcard/b7-diagnostic-window.xml';adb('shell','uiautomator','dump',path);
 const xml=adb('shell','cat',path);
 const parsed=JSON.parse(run('python3',[join(here,'b7-window.py')],{input:JSON.stringify({xml,focus:f,pkg})}));
 // C observes the complete window dump only as a second, read-only
 // instrument when the original source is unknown; never substitutes it
 // into foreground/Save authorization or accepts resumed activity as focus.
 if(mode==='C'&&parsed.foreground==='unknown'){
  try{const full=adb('shell','dumpsys','window');const alternative=JSON.parse(run('python3',[join(here,'b7-window.py')],{input:JSON.stringify({xml,focus:full,pkg})}));parsed.completeWindowObservation={foreground:alternative.foreground,focusLineCount:alternative.focusLineCount,focusComponentMatches:alternative.focusComponentMatches}}
  catch(e){parsed.completeWindowObservation={status:'unavailable',...safeError(e)}}
 }
 return parsed;
}
function windowEvidence(name){try{const w=windowProof();emit('window',{stage:name,...w});return w}catch(e){emit('window',{stage:name,status:'unavailable',...safeError(e)});throw e}}
let device,page,expect,deadlineObserved=false;
async function finiteLaunch(name,ms,fn){
 return stage(name,async()=>{
  try{return await boundedOperation(name,ms,fn)}
  catch(e){if(e instanceof DeadlineError){deadlineObserved=true;emit('operation-deadline',{stage:name,deadlineMs:ms})}throw e}
 },{deadlineMs:ms});
}
async function start(){
 await finiteLaunch('launch-am-start',22000,()=>adb('shell','am','start','-n',pkg+'/br.com.planejatech.homologacao.MainActivity'));
 const pw=await finiteLaunch('launch-import-playwright',20000,()=>import(pathToFileURL(join(root,'frontend/node_modules/playwright/index.mjs')).href));
 const t=await finiteLaunch('launch-import-test',20000,()=>import(pathToFileURL(join(root,'frontend/node_modules/@playwright/test/index.mjs')).href));expect=t.expect;
 const devices=await finiteLaunch('launch-android-devices',30000,()=>pw._android.devices());assert.equal(devices.length,1);device=devices[0];const view=await finiteLaunch('launch-webview-discovery',95000,()=>device.webView({pkg},{timeout:90000}));page=await finiteLaunch('launch-webview-page',30000,()=>view.page());page.setDefaultTimeout(15000);
 page.on('close',()=>emit('webview-closed'));
 await finiteLaunch('launch-profile-or-dashboard',65000,()=>page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'})).waitFor({timeout:60000}));
}
const btn=n=>page.getByRole('button',{name:n,exact:true}),label=n=>page.getByLabel(n,{exact:true});
const click=n=>btn(n).click();
async function nav(n){let m=page.getByRole('navigation',{name:'Menu principal'});if(!await m.isVisible())await click('Menu de navegação');await m.getByRole('button',{name:n,exact:true}).click()}
async function api(name,path,body,fields={}){
 // No headers, payloads, response body or identifiers logged. Response status is measured.
 return stage(name,async()=>{
  const r=await page.evaluate(async({path,body})=>{const h={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const s=await(await fetch('/session',{headers:h})).json();const r=await fetch(path,{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,ok:r.ok,value:r.ok?await r.json():null}},{path,body});
  emit('http-status',{stage:name,status:r.status});assert.equal(r.ok,true);return r.value;
 },fields);
}
let classification='diagnostic-failure',completed=false;
try{
 assert.equal(run('adb',['devices']).split('\n').slice(1).filter(x=>x.trim()).join('').trim(),'emulator-5554\tdevice');assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');assert.equal(adb('shell','getprop','ro.build.type'),'user');assert.equal(adb('shell','getprop','ro.debuggable'),'0');
 emit('witness-before',witness());
 const wave=waveFixture(),sha=hash(wave);emit('fixture',{bytes:wave.length,sha256:sha});
 if(mode==='A'){
  await stage('disable-wifi',()=>adb('shell','svc','wifi','disable'));await stage('disable-data',()=>adb('shell','svc','data','disable'));
  windowEvidence('no-app-offline-before-transfer');const tmp=join(out,'fixture.tmp');writeFileSync(tmp,wave);
  await stage('push-wav',()=>adb('push',tmp,'/sdcard/Download/b7-fixture.wav'));
  await stage('pull-wav',()=>adb('pull','/sdcard/Download/b7-fixture.wav',join(out,'pulled.tmp')));
  assert.equal(hash(readFileSync(join(out,'pulled.tmp'))),sha);
  await sleep(5000);windowEvidence('no-app-after-transfer');classification='control-A-transport-observed';
 }else{
  const apk=resolve(process.argv[4]);await stage('install-fixture-qa',()=>adb('install','-r',apk));
  // Fresh disposable emulator, no pm clear or user data. Exact debug APK must use .qa.
  assert.ok(adb('shell','pm','path',pkg).startsWith('package:'));
  await stage('disable-wifi',()=>adb('shell','svc','wifi','disable'));await stage('disable-data',()=>adb('shell','svc','data','disable'));
  await stage('launch-qa-webview',start);windowEvidence('qa-profile-initial');
  await stage('profile',async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await label('Nome completo para os documentos').fill('Professora QA Fictícia');await label('Como prefere ser chamado(a)').fill('Professora QA');await click('Salvar perfil');await expect(btn('Começar planejamento')).toBeEnabled()});
  if(mode==='B'){
   const base=await api('project-create','/api/studio2',{action:'save',operationId:randomUUID(),projectId:randomUUID(),expectedRevision:0,draft:{title:'Vídeo EC04 Android 180s QA',age:'infantil-3',kind:'video',theme:'Experiência fictícia QA',objectives:'Escuta e imaginação',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
   const ap='/api/studio2/assets';let a=await api('wav-begin',ap,{action:'begin',operationId:randomUUID(),projectId:base.id,kind:'audio',mime:'audio/wav',bytes:wave.length,sha256:sha,authorization:'own',provenance:'Sinal e desenho fictícios QA'},{bytes:wave.length,sha256:sha});
   for(let offset=0;offset<wave.length;offset+=128*1024){const b=wave.subarray(offset,offset+128*1024);a=await api('wav-append',ap,{action:'append',assetId:a.id,offset,data:b.toString('base64')},{offset,bytes:b.length,sha256:hash(b)})}
   const done=await api('wav-complete',ap,{action:'complete',assetId:a.id});assert.equal(done.sha256,sha);assert.equal(done.bytes,wave.length);
   // This ends at the historical failure boundary. No derive, render, save or retry.
   windowEvidence('after-wav-complete');classification='control-B-upload-observed';
  }else{
   await stage('stop-app-before-restart',async()=>{adb('shell','am','force-stop',pkg);await finiteLaunch('close-app-before-restart',15000,()=>device.close());device=null});
   const old=witness();await stage('planned-cold-restart-same-image',()=>run('bash',['android/qa-media-checkpoint.sh'],{timeout:480000}));const current=witness();assert.ok(old.boot&&current.boot&&old.boot!==current.boot);emit('restart-witness',{before:old,after:current});writeFileSync(join(out,'restart-observed'),'planned-restart-complete');
   const wRestart=windowEvidence('post-restart-before-launch');if(wRestart.osAnr){classification=wRestart.pixelLauncherAnr?'control-C-pixel-launcher-anr':'control-C-os-anr';throw Error('observed OS ANR after planned restart')}await stage('launch-after-restart',start);
   // Exact actions and assertions are unchanged; only substage labels and
   // a read-only allowlisted DOM state capture on failure are added.
   const movie=()=>page.locator('.film-export video');
   async function legacyStep(name,fn){
    try{return await stage('legacy-'+name,fn)}catch(e){
     try{
      const state=await page.evaluate(()=>{
       const panel=document.querySelector('.film-export'),video=panel?.querySelector('video'),progress=panel?.querySelector('progress');
       const knownHeading=['Estúdio Criativo','Vídeos animados'];
       const headings=[...document.querySelectorAll('h1,h2')].map(h=>h.textContent.trim()).filter(h=>knownHeading.includes(h));
       const allowedStatus=['Projeto guardado','Gerando vídeo','Vídeo salvo'];
       const texts=[...document.querySelectorAll('.film-export [role=status]')].map(n=>n.textContent);
       return {headings,exportPanel:!!panel,progressPresent:!!progress,progressValue:progress&&Number.isFinite(progress.value)?progress.value:null,videoPresent:!!video,videoReady:video?.readyState??null,videoErrorCode:video?.error?.code??null,videoWidth:video?.videoWidth??null,videoHeight:video?.videoHeight??null,statusClasses:allowedStatus.filter(s=>texts.some(t=>t.includes(s))),alertPresent:!!panel?.querySelector('[role=alert]')};
      });
      emit('legacy-readonly-failure-state',{stage:name,...state})
     }catch(e2){emit('legacy-readonly-failure-state',{stage:name,status:'unavailable',...safeError(e2)})}
     throw e;
    }
   }
   await legacyStep('navigate-studio',()=>nav('Estúdio Criativo'));
   await legacyStep('open-films',()=>click('Vídeos animados'));
   await legacyStep('new-project',()=>click('Começar do zero'));
   await legacyStep('fill-title',()=>label('Título do filme').fill('Filme Android QA'));
   await legacyStep('fill-scene-1',()=>label('Texto da cena').fill('Amizade QA'));
   await legacyStep('duration-scene-1',()=>label('Duração').selectOption('1'));
   await legacyStep('add-scene',()=>click('Adicionar cena'));
   await legacyStep('fill-scene-2',()=>label('Texto da cena').fill('Brincar juntos QA'));
   await legacyStep('duration-scene-2',()=>label('Duração').selectOption('1'));
   await legacyStep('save-project',()=>click('Salvar projeto'));
   await legacyStep('save-confirmation',()=>expect(page.locator('.film-export [role=status]')).toContainText('Projeto guardado'));
   await legacyStep('teacher-review-check',()=>label('Conferi o filme para uso pedagógico').check());
   await legacyStep('confirm-review',()=>click('Confirmar revisão'));
   await legacyStep('export-enabled',()=>expect(btn('Exportar vídeo')).toBeEnabled());
   // Diagnostic observer only. Original actions/assertions remain identical.
   let installed=false;
   try{await page.evaluate(()=>{const events=[],start=performance.now();let overflow=false;window.__b7LegacyDiagnosticSink=record=>{if(events.length<240)events.push({ms:Math.round(performance.now()-start),...record});else overflow=true};window.__b7LegacyObservation={finish(){delete window.__b7LegacyDiagnosticSink;delete window.__b7LegacyObservation;return {events,overflow,telemetryPresent:events.some(e=>e.stage==='ui-render-begin')}}}});installed=true;emit('legacy-media-observer',{status:'installed'})}
   catch(e){emit('legacy-media-observer',{status:'unavailable',...safeError(e)})}
   try{
    await legacyStep('request-export',()=>click('Exportar vídeo'));
    await legacyStep('preview-visible',()=>expect(movie()).toBeVisible({timeout:30000}));
    await legacyStep('preview-ready',()=>expect.poll(()=>movie().evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2));
    await legacyStep('preview-dimensions',async()=>assert.ok(await movie().evaluate(v=>v.videoWidth>0&&v.videoHeight>0)));
   }finally{
    if(installed)try{const observation=await page.evaluate(()=>window.__b7LegacyObservation?.finish()??null);writeFileSync(join(out,'legacy-media-observation.json'),JSON.stringify({diagnosticOnly:true,observation},null,2));emit('legacy-media-observer',{status:observation?.telemetryPresent?'recorded':'missing'})}
    catch(e){emit('legacy-media-observer',{status:'unavailable',...safeError(e)})}
   }
   const pre=windowEvidence('pre-save-request');if(pre.osAnr){classification=pre.pixelLauncherAnr?'control-C-pixel-launcher-anr':'control-C-os-anr';throw Error('observed OS ANR before request');}assert.equal(pre.foreground,pkg);
   await stage('request-save-ui-once',()=>click('Salvar arquivo de vídeo'));
   // Observe only: no Save tap, no Wait/Close app, no recovery/mutation.
   let seen=null;for(let i=0;i<5;i++){await sleep(1000);const w=windowEvidence('save-dialog-observation-'+i);if(w.osAnr){classification=w.pixelLauncherAnr?'control-C-pixel-launcher-anr':'control-C-os-anr';throw Error('observed OS ANR')}if(w.saveForeground){seen=w;break}}
   assert.ok(seen,'diagnostic Save control not observed in effective foreground');classification='control-C-save-dialog-observed-no-save';
  }
 }
 completed=true;
}catch(e){emit('failure',{...safeError(e)});try{windowEvidence('failure')}catch{}process.exitCode=1}
finally{
 emit('witness-after',witness());
 if(device)try{await finiteLaunch('close-diagnostic-device',15000,()=>device.close())}catch{process.exitCode=1;completed=false}
 writeFileSync(join(out,'result.json'),JSON.stringify({classification,control:mode,completed,product_e2e:'NOT_RUN',sdd_approval:false,release:false,deadlineObserved},null,2));
 // A timed-out Playwright operation may leave a socket/handle alive. Evidence is
 // synchronously flushed before terminating this diagnostic-only Node process.
 if(deadlineObserved)process.exit(1);
}
