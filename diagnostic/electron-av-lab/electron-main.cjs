'use strict';
// Dedicated synthetic diagnostic host. Renderer has no Node/preload/bridge.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const origin=process.env.QA_LAB_ORIGIN,out=process.env.QA_LAB_OUTPUT;
if(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin??'')||!out||!path.isAbsolute(out))throw Error('bounded loopback origin and diagnostic output required');
app.setPath('userData',path.join(out,'profile'));
app.enableSandbox();
const allowedPaths=new Set(['/','/probe.mjs','/vendor/mediabunny.mjs']);
const allowed=url=>{try{const u=new URL(url);return u.origin===origin&&allowedPaths.has(u.pathname)&&!u.search||u.protocol==='blob:'&&u.origin===origin}catch{return false}};
const record=[];
app.whenReady().then(()=>{
 const s=session.defaultSession;
 s.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!allowed(details.url)}));
 s.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));s.setPermissionCheckHandler(()=>false);
 s.on('will-download',(event,item,webContents)=>{
  const name=item.getFilename();if(webContents.getURL()!==origin+'/'||!allowed(item.getURL())||!['candidate.webm','candidate.mp4','manifest.json'].includes(name)||record.some(r=>r.name===name)){event.preventDefault();return}
  const dest=path.join(out,name);if(fs.existsSync(dest)){event.preventDefault();return}
  const row={name,state:'started'};record.push(row);item.setSavePath(dest);
  item.once('done',(_e,state)=>{row.state=state;row.bytes=item.getReceivedBytes();fs.writeFileSync(path.join(out,'downloads.json'),JSON.stringify(record));});
 });
 const win=new BrowserWindow({show:true,width:900,height:700,webPreferences:{sandbox:true,contextIsolation:true,webSecurity:true,nodeIntegration:false,nodeIntegrationInWorker:false,nodeIntegrationInSubFrames:false,allowRunningInsecureContent:false,webviewTag:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(e,url)=>{if(url!==origin+'/')e.preventDefault()});
 win.webContents.on('will-redirect',(e,url)=>{if(url!==origin+'/')e.preventDefault()});
 win.webContents.on('will-attach-webview',e=>e.preventDefault());
 win.loadURL(origin+'/').catch(()=>app.exit(1));
});
app.on('window-all-closed',()=>app.quit());
