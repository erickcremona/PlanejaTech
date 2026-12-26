// Diagnostic runner only. Uses explicitly provisioned pinned full Chromium
// and Playwright; no auto-install, no product paths, no secrets or external IO.
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url)),out=resolve(process.argv[2]??root+'/results'),format=process.argv[3],seconds=process.argv[4],resolution=process.argv[5];
const sizes={'720p':[1280,720],'1080p':[1920,1080]};
if(!['webm','mp4'].includes(format)||!['4','180'].includes(seconds)||!Object.hasOwn(sizes,resolution)||resolution==='1080p'&&seconds!=='4')throw Error('usage: run.mjs output-directory webm|mp4 4|180 720p|1080p');
const [width,height]=sizes[resolution];
await mkdir(out,{recursive:true});
const evidence={format,seconds:Number(seconds),resolution,width,height,classification:'standalone-diagnostic',productE2E:'NOT_RUN',status:'NOT_RUN'};
const save=()=>writeFile(out+'/run.json',JSON.stringify(evidence,null,2));
let server,browser;
try{
 const executable=process.env.QA_CHROMIUM_EXECUTABLE;
 if(!executable||!process.env.QA_PLAYWRIGHT_MODULE)throw Error('qualified pinned full browser and Playwright module paths required');
 const require=createRequire(import.meta.url),{chromium}=require(process.env.QA_PLAYWRIGHT_MODULE);
 const buffer=await readFile(root+'/vendor/mediabunny.mjs');if(createHash('sha256').update(buffer).digest('hex')!=='1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf')throw Error('bundle hash divergent');
 const routes={'/':'index.html','/probe.mjs':'probe.mjs','/vendor/mediabunny.mjs':'vendor/mediabunny.mjs'};
 server=createServer(async(req,res)=>{try{const file=routes[req.url];if(req.method!=='GET'||!file){res.writeHead(404).end();return}res.writeHead(200,{'content-type':file.endsWith('.html')?'text/html':'text/javascript','cache-control':'no-store'}).end(await readFile(root+'/'+file))}catch{res.writeHead(500).end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 evidence.executable=executable;evidence.node=process.version;await save();
 // Chromium sandbox must actually be enabled. Never remove it to pass.
 browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true,timeout:30000});
 evidence.browser=browser.version();const ctx=await browser.newContext({acceptDownloads:true}),page=await ctx.newPage(),external=[];await ctx.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url.startsWith('blob:'))return route.continue();external.push(url);return route.abort()});
 await page.goto(origin,{waitUntil:'load'});await page.selectOption('#format',format);await page.selectOption('#seconds',seconds);await page.selectOption('#resolution',resolution);
 await page.click('#run');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('{'),null,{timeout:540000});
 const status=JSON.parse(await page.locator('#status').textContent());evidence.browserResult=status;
 if(status.status!=='ENCODED_NOT_INDEPENDENTLY_VERIFIED')throw Error(status.firstFailure??'browser did not produce candidate');
 for(const [id,name] of [['download','candidate.'+format],['manifest','manifest.json']]){const [download]=await Promise.all([page.waitForEvent('download'),page.click('#'+id)]);await download.saveAs(out+'/'+name);if(await download.failure())throw Error('download failed');}
 const bytes=await readFile(out+'/candidate.'+format),manifest=JSON.parse(await readFile(out+'/manifest.json','utf8'));
 if(createHash('sha256').update(bytes).digest('hex')!==status.sha256||manifest.sha256!==status.sha256||manifest.bytes!==bytes.length||manifest.resolution!==resolution||manifest.width!==width||manifest.height!==height||manifest.seconds!==Number(seconds)||manifest.format!==format)throw Error('download digest divergent');
 await page.waitForFunction(()=>document.querySelector('#preview').readyState>=2,null,{timeout:20000});evidence.preview=await page.locator('#preview').evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration,readyState:v.readyState}));
 if(evidence.preview.width!==width||evidence.preview.height!==height||Math.abs(evidence.preview.duration-Number(seconds))>.2)throw Error('actual preview metadata divergent');
 if(external.length)throw Error('unexpected network requests');evidence.externalRequests=external;evidence.status='ENCODED_DOWNLOAD_AND_PREVIEW_METADATA_ONLY';await save();
}catch(e){evidence.status='FAILED_OR_NOT_RUN';evidence.firstFailure=String(e?.stack??e).slice(0,2500);await save();process.exitCode=1;}finally{await browser?.close();server?.close()}
