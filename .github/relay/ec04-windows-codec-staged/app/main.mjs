import { app, BrowserWindow, protocol, session } from 'electron';
import fs from 'node:fs/promises';
import { mkdirSync,openSync,writeFileSync,fsyncSync,closeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const folder=path.dirname(fileURLToPath(import.meta.url)),root=process.env.PT_FIXTURE_ROOT;
if(!root||!path.isAbsolute(root))throw Error('root required');
const out=path.join(root,'out'),start=Date.now(),limit=16*1024*1024,base='pt-fixture://studio';
let sequence=0,phase='bootstrap',done=false,win,denied=0;
const rendered=new Set();
const allowed=new Map([['/index.html','text/html'],['/probe.mjs','text/javascript'],['/input/candidate-unpromoted.webm','video/webm']]);
const rendererStages=new Set(['renderer-module','source-start','source-verified','metadata-verified','renderer-ready','play-handler','playing','frame-start','frame-progress-1','frame-progress-15','frame-progress-30','frame-progress-45','frame-progress-59','preview-ended','renderer-failure']);
function record(stage,fields={}) {
 const name='app-'+String(++sequence).padStart(2,'0')+'-'+stage+'.json';
 const fd=openSync(path.join(out,name),'wx');
 try{writeFileSync(fd,JSON.stringify({classification:'standalone-synthetic-electron-staged',stage,sequence,elapsedMs:Date.now()-start,productE2E:'NOT_RUN',...fields}));fsyncSync(fd)}finally{closeSync(fd)}
}
function fail(category){if(done)return;done=true;try{record('failure',{phase,category})}finally{app.exit(1)}}
function invariant(ok){if(!ok)throw Error('invariant')}
function timeout(p,ms){let t;return Promise.race([p,new Promise((_,reject)=>t=setTimeout(()=>reject(Error('deadline')),ms))]).finally(()=>clearTimeout(t))}
async function waitFor(test,ms){const end=Date.now()+ms;while(Date.now()<end){const v=await timeout(Promise.resolve().then(test),Math.min(1500,Math.max(1,end-Date.now())));if(v)return v;await new Promise(r=>setTimeout(r,100))}throw Error('deadline')}
const permitted=s=>{try{const u=new URL(s);return u.protocol==='pt-fixture:'&&u.host==='studio'&&!u.username&&!u.password&&!u.search&&!u.hash&&allowed.has(u.pathname)}catch{return false}};
const blob=s=>/^blob:pt-fixture:\/\/studio\/[a-f0-9-]{36}$/i.test(s);
const digest=x=>createHash('sha256').update(x).digest('hex');
async function click(selector){
 const kind=selector==='#play'?'play':null;
 invariant(kind!==null);
 const inspect=(sel,scroll)=>{
  const e=document.querySelector(sel),exists=!!e,hidden=!!e?.hidden,disabled=!!e?.disabled,documentVisible=!document.hidden;
  if(scroll&&exists&&!hidden&&!disabled&&documentVisible)e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  const rect=e?.getBoundingClientRect(),x=rect?Math.floor(rect.x+rect.width/2):0,y=rect?Math.floor(rect.y+rect.height/2):0;
  const geometry=!!rect&&Number.isFinite(x)&&Number.isFinite(y)&&rect.width>0&&rect.height>0;
  const centerPositive=geometry&&x>0&&y>0,insideViewport=centerPositive&&x<innerWidth&&y<innerHeight;
  const hitTarget=exists&&insideViewport&&document.elementFromPoint(x,y)===e;
  return {exists,hidden,disabled,documentVisible,geometry,centerPositive,insideViewport,hitTarget,x,y};
 };
 async function probe(scroll){
  record('click-probe-start',{kind,scroll});
  let r;
  try{r=await timeout(win.webContents.executeJavaScript('('+inspect.toString()+')('+JSON.stringify(selector)+','+JSON.stringify(scroll)+')',false),3000)}
  catch(e){record('click-probe-error',{kind,scroll,category:e?.message==='deadline'?'deadline':'execute-js-failure'});throw e}
  const fields={kind,scroll};
  for(const key of ['exists','hidden','disabled','documentVisible','geometry','centerPositive','insideViewport','hitTarget'])fields[key]=r?.[key]===true;
  fields.windowVisible=win.isVisible();fields.windowFocused=win.isFocused();
  record('click-probe-result',fields);
  return {r,fields};
 }
 const usable=f=>f.exists&&!f.hidden&&!f.disabled&&f.documentVisible&&f.geometry&&f.windowVisible&&f.windowFocused;
 let {r,fields}=await probe(false);
 // Scroll once only when the independently measured center is outside the viewport,
 // never for an obscured in-viewport target or unavailable/unfocused window.
 if(usable(fields)&&!fields.insideViewport){
  record('click-scroll',{kind,reason:'measured-center-outside-viewport'});
  ({r,fields}=await probe(true));
 }
 invariant(usable(fields)&&fields.centerPositive&&fields.insideViewport&&fields.hitTarget&&win.isVisible()&&win.isFocused());
 record('click-inject-start',{kind});
 try{
  win.webContents.sendInputEvent({type:'mouseMove',x:r.x,y:r.y});
  win.webContents.sendInputEvent({type:'mouseDown',x:r.x,y:r.y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseUp',x:r.x,y:r.y,button:'left',clickCount:1});
 }catch(e){record('click-inject-error',{kind});throw e}
 record('click-inject-end',{kind});
}
record('main-entry');
process.on('uncaughtException',()=>fail('uncaught'));
process.on('unhandledRejection',()=>fail('unhandled'));
const overall=setTimeout(()=>fail('main-overall-deadline'),125000);
// Electron waits for ESM module evaluation before signalling app readiness.
// Start the async continuation without awaiting it at module scope.
async function boot(){
try {
 invariant(process.platform==='win32'&&process.versions.electron==='45.8.2'&&!process.env.ELECTRON_RUN_AS_NODE&&!process.env.NODE_OPTIONS&&!process.argv.some(x=>/--(?:no-sandbox|disable-web-security|remote-debugging|inspect)/.test(x)));
 phase='profile';const profile=path.join(root,'profile');mkdirSync(profile,{recursive:false});app.setPath('userData',profile);app.setPath('sessionData',profile);record('profile-ready');
 phase='scheme-register';protocol.registerSchemesAsPrivileged([{scheme:'pt-fixture',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:false}}]);record('scheme-registered');
 phase='app-ready';record('app-ready-wait');await timeout(app.whenReady(),15000);record('app-ready');
 phase='session';const ses=session.fromPartition('pt-fixture-ephemeral');
 ses.setPermissionRequestHandler((_wc,_p,cb)=>cb(false));ses.setPermissionCheckHandler(()=>false);
 ses.webRequest.onBeforeRequest((d,cb)=>{const accept=permitted(d.url)||blob(d.url);if(!accept)denied++;cb({cancel:!accept})});
 ses.protocol.handle('pt-fixture',async req=>{
 if(!permitted(req.url))return new Response(null,{status:403});
 const p=new URL(req.url).pathname;record('scheme-request',{kind:p==='/index.html'?'document':p==='/probe.mjs'?'probe':'candidate-webm'});
 const data=await fs.readFile(path.join(folder,p.slice(1)));
 if(p==='/input/candidate-unpromoted.webm')invariant(data.length===6510643&&digest(data)==='b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f');
 return new Response(data,{headers:{'Content-Type':allowed.get(p),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
 });record('protocol-ready');
 ses.on('will-download',e=>{e.preventDefault();denied++;record('unexpected-download')});
 phase='window';record('window-create');win=new BrowserWindow({show:true,width:1000,height:820,webPreferences:{session:ses,sandbox:true,contextIsolation:true,webSecurity:true,nodeIntegration:false,devTools:false,webviewTag:false}});record('window-created');
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.webContents.on('will-attach-webview',e=>e.preventDefault());
 win.webContents.on('render-process-gone',()=>fail('renderer-gone'));
 win.webContents.on('did-fail-load',(_e,_code,_desc,_url,isMain)=>{if(isMain)fail('main-load-failed')});
 win.webContents.on('dom-ready',()=>record('dom-ready'));
 win.webContents.on('console-message',(_e,details,...legacy)=>{
 const message=typeof details==='object'?details.message:legacy[0];
 if(typeof message!=='string'||!message.startsWith('PT-STAGE:'))return;
 const s=message.slice(9);if(!rendererStages.has(s)||rendered.has(s))return;
 rendered.add(s);record(s);if(s==='renderer-failure')fail('renderer-failure');
 });
 app.on('window-all-closed',()=>{if(!done)fail('window-closed-early')});
 phase='load';record('load-start');await timeout(win.loadURL(base+'/index.html'),15000);record('load-resolved');
 phase='renderer-ready';win.focus();await waitFor(()=>rendered.has('renderer-ready')&&win.isVisible()&&win.isFocused(),10000);record('visible-ready');
 phase='origin-integrity';const input=await fs.readFile(path.join(folder,'input/candidate-unpromoted.webm'));
 invariant(input.length===6510643&&digest(input)==='b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f');
 record('exact-preview-source',{sha256:digest(input),bytes:input.length,encode:'NOT_RUN',mux:'NOT_RUN'});
 phase='play';await click('#play');await waitFor(()=>rendered.has('play-handler')&&rendered.has('playing'),10000);
 phase='playback';await waitFor(()=>{invariant(win.isVisible()&&win.isFocused());return rendered.has('preview-ended')},85000);
 const result=JSON.parse(await timeout(win.webContents.executeJavaScript('document.querySelector("#result").textContent',false),3000));
 invariant(result.classification==='standalone-exact-candidate-preview'&&result.sha256===digest(input)&&result.bytes===input.length&&result.duration>=59.999&&result.duration<=60.001&&result.currentTime>=59.99&&result.currentTime<=60.01&&result.wallMs>=59000&&result.wallMs<=80000&&result.playbackRate===1&&result.videoWidth===640&&result.videoHeight===360&&result.visibilityConfirmed===true&&result.ended===true&&result.observedCallbacks>=60&&result.firstObservedMediaTime>=0&&result.firstObservedMediaTime<=.25&&result.lastObservedMediaTime>=59.75&&result.maxObservedMediaGap<=1&&result.lastPresentedFrames-result.firstPresentedFrames>=59&&result.allFiveMilestonesObserved===true&&denied===0);
 record('success',{sha256:digest(input),bytes:input.length,duration:result.duration,currentTime:result.currentTime,wallMs:result.wallMs,playbackRate:result.playbackRate,width:result.videoWidth,height:result.videoHeight,ended:true,visible:true,observedCallbacks:result.observedCallbacks,firstObservedMediaTime:result.firstObservedMediaTime,lastObservedMediaTime:result.lastObservedMediaTime,maxObservedMediaGap:result.maxObservedMediaGap,firstPresentedFrames:result.firstPresentedFrames,lastPresentedFrames:result.lastPresentedFrames,allFiveMilestonesObserved:true,deniedRequests:denied,preview:'VISIBLE_FULL_PLAYBACK',encode:'NOT_RUN',mux:'NOT_RUN'});done=true;clearTimeout(overall);app.quit();
}catch(e){clearTimeout(overall);fail(e?.message==='deadline'?'stage-deadline':'stage-failure')}
}
void boot();
record('module-continuation-scheduled');
