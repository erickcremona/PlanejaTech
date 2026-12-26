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
const rendered=new Set(),downloads=new Map();
const allowed=new Map([['/index.html','text/html'],['/probe.mjs','text/javascript'],['/ivf-lab.mjs','text/javascript']]);
const rendererStages=new Set(['renderer-module','renderer-ready','click-handler','capability-start','capability-ok','encode-start','flush-start','flush-ok','raw-ready','renderer-failure']);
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
async function click(selector){const r=await timeout(win.webContents.executeJavaScript('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.hidden||e.disabled)return null;const r=e.getBoundingClientRect();return {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2),visible:!document.hidden&&document.elementFromPoint(Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2))===e};})()',false),3000);
 invariant(r?.visible&&r.x>0&&r.y>0&&win.isVisible()&&win.isFocused());
 win.webContents.sendInputEvent({type:'mouseMove',x:r.x,y:r.y});
 win.webContents.sendInputEvent({type:'mouseDown',x:r.x,y:r.y,button:'left',clickCount:1});
 win.webContents.sendInputEvent({type:'mouseUp',x:r.x,y:r.y,button:'left',clickCount:1});
}
record('main-entry');
process.on('uncaughtException',()=>fail('uncaught'));
process.on('unhandledRejection',()=>fail('unhandled'));
const overall=setTimeout(()=>fail('main-overall-deadline'),140000);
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
 const p=new URL(req.url).pathname;record('scheme-request',{kind:p==='/index.html'?'document':p==='/probe.mjs'?'probe':'packet-helper'});
 const data=await fs.readFile(path.join(folder,p.slice(1)));
 return new Response(data,{headers:{'Content-Type':allowed.get(p),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
 });record('protocol-ready');
 ses.on('will-download',(e,item,wc)=>{
 const name=item.getFilename(),ext=name==='qa-interframe.ivf'?'ivf':name==='qa-interframe.json'?'json':null;
 if(wc!==win.webContents||!ext||!blob(item.getURL())||downloads.has(ext)||item.getTotalBytes()>limit){e.preventDefault();denied++;return}
 downloads.set(ext,'started');record('download-start',{kind:ext});item.setSavePath(path.join(out,'raw-1.'+ext));
 item.once('done',(_e,state)=>{downloads.set(ext,state);record('download-end',{kind:ext,completed:state==='completed'})});
 });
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
 phase='click';record('click-dispatch');await click('#run');await waitFor(()=>rendered.has('click-handler'),5000);
 phase='capability';await waitFor(()=>rendered.has('capability-ok'),15000);
 phase='encode';await waitFor(()=>rendered.has('raw-ready'),30000);
 phase='result';const result=JSON.parse(await timeout(win.webContents.executeJavaScript('document.querySelector("#result").textContent',false),3000));invariant(result.status==='raw-packets-not-product-webm'&&result.expectedFrames===24&&result.observedChunks===24&&result.audioTracks===0&&result.bytes<=limit);record('raw-result',{frames:24,bytes:result.bytes});
 phase='download-ivf';await click('#save');await waitFor(()=>downloads.get('ivf')==='completed',10000);
 phase='download-json';await click('#metadata');await waitFor(()=>downloads.get('json')==='completed',10000);
 phase='integrity';const raw=await fs.readFile(path.join(out,'raw-1.ivf')),manifest=JSON.parse(await fs.readFile(path.join(out,'raw-1.json'),'utf8'));invariant(digest(raw)===manifest.sha256&&digest(raw)===result.sha256&&raw.length===manifest.rawBytes&&denied===0);
 record('success',{sha256:digest(raw),bytes:raw.length,frames:24,deniedRequests:denied});done=true;clearTimeout(overall);app.quit();
}catch(e){clearTimeout(overall);fail(e?.message==='deadline'?'stage-deadline':'stage-failure')}
}
void boot();
record('module-continuation-scheduled');
