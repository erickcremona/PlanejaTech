import { app, BrowserWindow, protocol, session } from 'electron';
import fs from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const folder=path.dirname(fileURLToPath(import.meta.url));
const ROOT=process.env.PT_FIXTURE_ROOT, MODE=process.env.PT_FIXTURE_MODE, SECONDS=Number(process.env.PT_FIXTURE_SECONDS);
const allowed=new Map([['/index.html','text/html'],['/probe.mjs','text/javascript'],['/ivf-lab.mjs','text/javascript'],['/playback.html','text/html'],['/playback.mjs','text/javascript']]);
const limit=16*1024*1024,base='pt-fixture://studio';
const sha=x=>createHash('sha256').update(x).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
if(process.platform!=='win32'||process.versions.electron!=='45.8.2'||!ROOT||!path.isAbsolute(ROOT)||!['encode','preview'].includes(MODE)||![1,2,10,60].includes(SECONDS))throw Error('fixture host, mode or runtime denied');
if(process.env.ELECTRON_RUN_AS_NODE||process.env.NODE_OPTIONS||process.argv.some(x=>/--(?:no-sandbox|disable-web-security|remote-debugging|inspect)/.test(x)))throw Error('forbidden startup context');
const out=path.join(ROOT,'out'),profile=path.join(ROOT,'profile-'+MODE+'-'+SECONDS);
mkdirSync(profile,{recursive:false});
app.setPath('userData',profile);app.setPath('sessionData',profile);
protocol.registerSchemesAsPrivileged([{scheme:'pt-fixture',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:false}}]);
let win,done=false;const denied=[],downloaded=new Map();
function invariant(ok,msg){if(!ok)throw Error(msg)}
function permitted(s){try{const u=new URL(s);return (u.origin===base||u.protocol==='pt-fixture:'&&u.host==='studio')&&!u.username&&!u.password&&!u.search&&!u.hash&&(allowed.has(u.pathname)||MODE==='preview'&&u.pathname==='/verified.webm')}catch{return false}}
function blob(s){return /^blob:pt-fixture:\/\/studio\/[a-f0-9-]{36}$/i.test(s)}
function recordDenied(){if(denied.length<10)denied.push('non-fixture-request')}
async function capture(name){const img=await win.webContents.capturePage();invariant(!img.isEmpty(),'capture empty');await fs.writeFile(path.join(out,name),img.toPNG(),{flag:'wx'})}
async function output(name,value){await fs.writeFile(path.join(out,name),JSON.stringify(value,null,2),{flag:'wx'})}
async function js(code){return win.webContents.executeJavaScript(code,false)}
async function waitFor(test,ms){let end=Date.now()+ms;while(Date.now()<end){const v=await test();if(v)return v;await sleep(100)}throw Error('fixture timeout')}
async function click(selector){
 const r=await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e||e.hidden||e.disabled)return null;const r=e.getBoundingClientRect();return {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2),visible:!document.hidden};})()');
 invariant(r?.visible&&r.x>0&&r.y>0&&win.isVisible(),'control invisible');
 win.webContents.sendInputEvent({type:'mouseMove',x:r.x,y:r.y});win.webContents.sendInputEvent({type:'mouseDown',x:r.x,y:r.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:r.x,y:r.y,button:'left',clickCount:1});
}
async function result(){const s=await js('document.querySelector("#result").textContent');try{return JSON.parse(s)}catch{return null}}
function fileFor(n){return path.join(out,n)}
app.on('window-all-closed',()=>{if(!done)app.exit(2)});
try{
 await app.whenReady();
 const ses=session.fromPartition('pt-fixture-ephemeral');
 ses.setPermissionRequestHandler((_wc,_p,cb)=>cb(false));ses.setPermissionCheckHandler(()=>false);
 ses.webRequest.onBeforeRequest((d,cb)=>{const accept=permitted(d.url)||blob(d.url);if(!accept)recordDenied();cb({cancel:!accept})});
 await ses.protocol.handle('pt-fixture',async req=>{
  if(!permitted(req.url))return new Response(null,{status:403});
  const u=new URL(req.url);let data,mime;
  if(u.pathname==='/verified.webm'){data=await fs.readFile(fileFor('verified-'+SECONDS+'.webm'));mime='video/webm';invariant(data.length>0&&data.length<=limit,'preview bytes')}
  else{data=await fs.readFile(path.join(folder,u.pathname.slice(1)));mime=allowed.get(u.pathname)}
  const headers={'Content-Type':mime,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Accept-Ranges':'bytes'};
  const range=req.headers.get('range');
  if(range){const m=/^bytes=(\d+)-(\d*)$/.exec(range);if(!m)return new Response(null,{status:416});const start=Number(m[1]),end=m[2]?Math.min(Number(m[2]),data.length-1):data.length-1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end)return new Response(null,{status:416});return new Response(data.subarray(start,end+1),{status:206,headers:{...headers,'Content-Range':`bytes ${start}-${end}/${data.length}`,'Content-Length':String(end-start+1)}})}
  return new Response(data,{headers:{...headers,'Content-Length':String(data.length)}})
 });
 ses.on('will-download',(e,item,wc)=>{
  const name=item.getFilename(),ext=name==='qa-interframe.ivf'?'ivf':name==='qa-interframe.json'?'json':null;
  if(MODE!=='encode'||wc!==win.webContents||!ext||!blob(item.getURL())||downloaded.has(ext)||item.getTotalBytes()>limit){e.preventDefault();recordDenied();return}
  const dest=fileFor('raw-'+SECONDS+'.'+ext);downloaded.set(ext,'started');item.setSavePath(dest);
  item.once('done',(_e,state)=>downloaded.set(ext,state));
 });
 win=new BrowserWindow({show:true,width:1000,height:820,webPreferences:{session:ses,sandbox:true,contextIsolation:true,webSecurity:true,nodeIntegration:false,devTools:false,webviewTag:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.webContents.on('will-attach-webview',e=>e.preventDefault());
 win.webContents.on('render-process-gone',()=>app.exit(3));
 await win.loadURL(base+(MODE==='encode'?'/index.html':'/playback.html'));
 win.focus();await waitFor(()=>js('!document.hidden&&document.readyState==="complete"'),10000);
 if(MODE==='encode'){
  await js('document.querySelector("#seconds").value='+JSON.stringify(String(SECONDS)));
  await click('#run');
  const r=await waitFor(result,130000);invariant(r.status==='raw-packets-not-product-webm','encoding failed');
  invariant(r.expectedFrames===SECONDS*24&&r.observedChunks===SECONDS*24&&r.audioTracks===0&&r.bytes<=limit,'result oracle');
  await click('#save');await waitFor(()=>downloaded.get('ivf')==='completed',15000);
  await click('#metadata');await waitFor(()=>downloaded.get('json')==='completed',15000);
  const raw=await fs.readFile(fileFor('raw-'+SECONDS+'.ivf'));const manifest=JSON.parse(await fs.readFile(fileFor('raw-'+SECONDS+'.json'),'utf8'));
  invariant(sha(raw)===manifest.sha256&&sha(raw)===r.sha256&&raw.length===manifest.rawBytes,'download integrity');
  await capture('encode-'+SECONDS+'.png');await output('encode-'+SECONDS+'.receipt.json',{classification:'standalone-synthetic-visible-renderer-download',runtime:process.versions.electron,seconds:SECONDS,mode:MODE,status:r.status,frames:r.observedChunks,sha256:sha(raw),bytes:raw.length,downloaded: [...downloaded.entries()],deniedRequests:denied.length,productE2E:'NOT_RUN'});
 }else{
  const verified=await fs.readFile(fileFor('verified-'+SECONDS+'.webm'));
  await click('#play');
  await sleep(500);if(await js('!document.querySelector("video").paused'))await capture('preview-playing-'+SECONDS+'.png');
  const r=await waitFor(result,80000);invariant(r.status==='visible-synthetic-preview-ended'&&Math.abs(r.duration-SECONDS)<=.001&&r.visible,'preview failed');
  await capture('preview-ended-'+SECONDS+'.png');await output('preview-'+SECONDS+'.receipt.json',{classification:'standalone-synthetic-visible-playback',runtime:process.versions.electron,seconds:SECONDS,sha256:sha(verified),...r,deniedRequests:denied.length,productE2E:'NOT_RUN'});
 }
 invariant(denied.length===0,'unexpected denied request');
 done=true;app.quit();
}catch(e){try{await output(MODE+'-'+SECONDS+'.failure.json',{classification:'standalone-fixture-failure',category:String(e?.message??'failure').slice(0,100),productE2E:'NOT_RUN'})}catch{};app.exit(1)}
