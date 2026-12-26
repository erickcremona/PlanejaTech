import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url)),lab=resolve(process.argv[2]??''),out=resolve(process.argv[3]??''),format=process.argv[4],seconds=Number(process.argv[5]??4),resolution=process.argv[6];
const sizes={'720p':[1280,720],'1080p':[1920,1080]};
if(!['webm','mp4'].includes(format)||![4,180].includes(seconds)||!process.argv[2]||!process.argv[3]||!Object.hasOwn(sizes,resolution)||resolution==='1080p'&&seconds!==4)throw Error('usage: run-electron.mjs exact-lab-directory new-output-directory webm|mp4 4|180 720p|1080p');
const [width,height]=sizes[resolution];
await mkdir(out,{recursive:false});
const hash=b=>createHash('sha256').update(b).digest('hex');
const evidence={classification:'standalone-raw-Electron-diagnostic',format,seconds,resolution,width,height,productE2E:'NOT_RUN',installedApplication:false,status:'NOT_RUN'};
const save=()=>writeFile(out+'/run.json',JSON.stringify(evidence,null,2));
let server,electron;
try{
 const exe=process.env.QA_ELECTRON_EXECUTABLE,mod=process.env.QA_PLAYWRIGHT_MODULE;
 if(!exe||!mod)throw Error('exact provisioned Electron executable and Playwright module required');
 const require=createRequire(import.meta.url),{_electron}=require(mod);
 const bundle=await readFile(lab+'/vendor/mediabunny.mjs');
 if(hash(bundle)!=='1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf')throw Error('bundle hash divergent');
 evidence.executableSHA256=hash(await readFile(exe));evidence.probeSHA256=hash(await readFile(lab+'/probe.mjs'));if(evidence.probeSHA256!=='ab086caa5f478e73e30f06a9740b8a9f1c8efde87eab98129aa94f6b0a1db0b9')throw Error('exact 1080p successor probe hash divergent');evidence.node=process.version;
 const routes={'/':'index.html','/probe.mjs':'probe.mjs','/vendor/mediabunny.mjs':'vendor/mediabunny.mjs'};
 server=createServer(async(req,res)=>{try{const file=routes[req.url];if(req.method!=='GET'||!file){res.writeHead(404).end();return}res.writeHead(200,{'content-type':file.endsWith('.html')?'text/html':'text/javascript','cache-control':'no-store'}).end(await readFile(lab+'/'+file))}catch{res.writeHead(500).end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const env={};for(const key of ['SystemRoot','WINDIR','PATH','Path','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','SystemDrive','COMSPEC'])if(process.env[key])env[key]=process.env[key];
 env.QA_LAB_ORIGIN=origin;env.QA_LAB_OUTPUT=out;
 // Explicit sandbox launch, never append --no-sandbox or use a renderer preload.
 electron=await _electron.launch({executablePath:exe,args:[root+'/electron-main.cjs'],env,timeout:30000,chromiumSandbox:true});
 const page=await electron.firstWindow();await page.waitForURL(origin+'/');
 evidence.runtime=await electron.evaluate(({app,BrowserWindow})=>({electron:process.versions.electron,chrome:process.versions.chrome,candidateAppVersion:app.getVersion(),preferences:BrowserWindow.getAllWindows()[0]?.webContents.getLastWebPreferences()}));
 const p=evidence.runtime.preferences;
 if(evidence.runtime.electron!=='45.8.2'||!p||p.sandbox!==true||p.contextIsolation!==true||p.webSecurity!==true||p.nodeIntegration!==false||p.preload)throw Error('runtime or actual webPreferences divergent');
 evidence.capabilities=await page.evaluate(async({width,height})=>{
  const checks={};for(const [name,api,config] of [['vp8','VideoEncoder',{codec:'vp8',width,height,framerate:24,bitrate:1500000,hardwareAcceleration:'prefer-software',latencyMode:'realtime'}],['avc','VideoEncoder',{codec:'avc1.420028',width,height,framerate:24,bitrate:1500000,hardwareAcceleration:'prefer-software',latencyMode:'realtime',avc:{format:'avc'}}],['opus','AudioEncoder',{codec:'opus',sampleRate:48000,numberOfChannels:1,bitrate:64000}],['aac','AudioEncoder',{codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:1,bitrate:64000}]]){try{checks[name]=typeof globalThis[api]==='function'?await globalThis[api].isConfigSupported(config):{supported:false,reason:'API absent'}}catch(e){checks[name]={supported:false,reason:String(e.message)}}}
  return {secureContext:isSecureContext,nodeVisible:typeof window.require!=='undefined'||typeof window.process!=='undefined',checks};
 },{width,height});
 if(!evidence.capabilities.secureContext||evidence.capabilities.nodeVisible)throw Error('renderer confinement/capability divergent');
 await save();await page.selectOption('#format',format);await page.selectOption('#seconds',String(seconds));await page.selectOption('#resolution',resolution);await page.click('#run');
 await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('{'),null,{timeout:seconds===180?540000:90000});
 const result=JSON.parse(await page.locator('#status').textContent());evidence.browserResult=result;
 if(result.status!=='ENCODED_NOT_INDEPENDENTLY_VERIFIED')throw Error(result.firstFailure??'encoder failed');
 await page.click('#download');await page.click('#manifest');
 let receipts;const start=Date.now();while(Date.now()-start<20000){try{receipts=JSON.parse(await readFile(out+'/downloads.json','utf8'));if(receipts.length===2&&receipts.every(r=>r.state==='completed'))break;}catch{}await new Promise(r=>setTimeout(r,100))}
 if(!receipts||receipts.length!==2||receipts.some(r=>r.state!=='completed'))throw Error('native download not completed');
 const bytes=await readFile(out+'/candidate.'+format),manifest=JSON.parse(await readFile(out+'/manifest.json','utf8'));
 if(hash(bytes)!==result.sha256||manifest.sha256!==result.sha256||manifest.bytes!==bytes.length||manifest.resolution!==resolution||manifest.width!==width||manifest.height!==height||manifest.seconds!==seconds||manifest.format!==format)throw Error('download digest divergent');
 evidence.downloads=receipts;
 await page.waitForFunction(()=>document.querySelector('#preview').readyState>=2,null,{timeout:20000});
 evidence.preview=await page.locator('#preview').evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration,readyState:v.readyState}));
 if(evidence.preview.width!==width||evidence.preview.height!==height||Math.abs(evidence.preview.duration-seconds)>.2)throw Error('actual preview metadata divergent');
 evidence.status='ENCODED_DOWNLOAD_AND_PREVIEW_METADATA_ONLY';await save();
}catch(e){evidence.status='FAILED_OR_NOT_RUN';evidence.firstFailure=String(e?.stack??e).slice(0,2500);await save();process.exitCode=1;}finally{await electron?.close();server?.close()}
