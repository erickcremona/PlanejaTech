// Trusted probe and package preparation only. Candidate source is NOT mounted
// when this program runs. Candidate tsc/Vite/Node/Playwright are separate
// containers whose output and exit status the outer controller observes.
import assert from 'node:assert/strict';
import {readFile,writeFile,access,mkdir,cp,unlink,lstat,readlink,readdir} from 'node:fs/promises';
import {createServer,connect} from 'node:net';
import {createServer as createHttpServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
let stage='job',completed=false;
process.on('uncaughtException',()=>{console.log('trusted_probe_failed:'+stage);process.exitCode=2;});
// Node can exit with an unsettled top-level await (code 13) without an
// exception. Report only the last trusted stage, never exception content.
process.on('beforeExit',()=>{if(!completed)console.log('trusted_probe_failed:'+stage);});
const mode=process.argv[2],job=JSON.parse(await readFile('/job.json','utf8'));
assert.ok(['restore','browser'].includes(mode));
assert.equal(process.versions.node,'24.24.0');
assert.equal(process.getuid(),job.uid);assert.notEqual(process.getuid(),0);
stage='cgroup';
const proc=await readFile('/proc/self/status','utf8');
const cgroup=async name=>(await readFile('/sys/fs/cgroup/'+name,'utf8')).trim();
assert.equal(Number(await cgroup('memory.max')),3*1024*1024*1024);
assert.equal(Number(await cgroup('memory.swap.max')),0);
assert.ok(Number(await cgroup('pids.max'))>0&&Number(await cgroup('pids.max'))<=256);
const [quota,period]=(await cgroup('cpu.max')).split(' ').map(Number);assert.ok(quota>0&&period>0&&quota<=2*period);
assert.match(proc,/^CapEff:\s+0+$/m);assert.match(proc,/^CapBnd:\s+0+$/m);assert.match(proc,/^NoNewPrivs:\s+1$/m);
stage='readonly';
for(const path of ['/candidate/frontend/package.json','/job.json','/runner/driver.mjs','/usr/share/probe','/etc/hosts'])
 await assert.rejects(writeFile(path,'invalid'),e=>['EROFS','EACCES','EPERM'].includes(e.code));
stage='host_inaccessible';
await assert.rejects(access(job.checkout_path));await assert.rejects(access(job.sentinel));await assert.rejects(access('/var/run/docker.sock'));
assert.deepEqual(Object.keys(process.env).filter(k=>!['PATH','NODE_VERSION','YARN_VERSION','HOME','HOSTNAME','PLAYWRIGHT_BROWSERS_PATH','PWD','TERM'].includes(k)),[]);
const networks=(await readFile('/proc/net/dev','utf8')).split('\n').filter(line=>line.includes(':')).map(line=>line.split(':')[0].trim());
assert.deepEqual(networks,['lo']);
stage='external_network';
await new Promise((resolve,reject)=>{
 const conn=connect({host:'192.0.2.1',port:443});
 const timer=setTimeout(()=>{conn.destroy();reject(Error('network probe inconclusive'));},3000);
 conn.on('connect',()=>{clearTimeout(timer);conn.destroy();reject(Error('external network'));});
 conn.on('error',error=>{clearTimeout(timer);if(['ENETUNREACH','EHOSTUNREACH','EACCES','EPERM'].includes(error.code))resolve();else reject(error);});
});
stage='loopback';
const server=createServer(s=>s.end('ok'));
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
try{
 await new Promise((resolve,reject)=>{let data='';const conn=connect({host:'127.0.0.1',port:server.address().port});conn.on('data',s=>data+=s);conn.on('end',()=>{assert.equal(data,'ok');resolve();});conn.on('error',reject);});
}finally{await new Promise(resolve=>server.close(resolve));}
stage='temporary_home';
await mkdir('/tmp/home',{recursive:true});
if(mode==='restore'){
 stage='dependencies_mount';
 await assert.rejects(writeFile('/npm-source/probe','invalid'),e=>['EROFS','EACCES','EPERM'].includes(e.code));
 await writeFile('/candidate/frontend/node_modules/.probe','temp');await unlink('/candidate/frontend/node_modules/.probe');
 await writeFile('/tmp/npm-user.conf','');await writeFile('/tmp/npm-global.conf','');
 stage='npm_cache';
 await cp('/npm-source','/tmp/npm-cache',{recursive:true,dereference:false});
 stage='npm_ci';
 const result=spawnSync(process.execPath,['/usr/local/lib/node_modules/npm/bin/npm-cli.js','ci','--offline','--ignore-scripts','--no-audit','--no-fund','--registry','https://registry.npmjs.org'],{cwd:'/candidate/frontend',encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024,killSignal:'SIGKILL',env:{...process.env,NPM_CONFIG_USERCONFIG:'/tmp/npm-user.conf',NPM_CONFIG_GLOBALCONFIG:'/tmp/npm-global.conf',NPM_CONFIG_CACHE:'/tmp/npm-cache',NPM_CONFIG_OFFLINE:'true',CI:'1'}});
 if(result.error||result.status!==0||result.signal){const codes=['EROFS','EACCES','EBUSY','ENOTCACHED','EINTEGRITY','ENOSPC','ETIMEDOUT','EAI_AGAIN','ENETUNREACH'];const code=codes.find(x=>(result.stderr??'').includes(x)||result.error?.code===x);console.log('trusted_probe_failed:npm_ci'+(code?'_'+code.toLowerCase():''));process.exitCode=2;}
 else {completed=true;console.log('restore_passed');}
}else{
 stage='browser_mount';
 await assert.rejects(writeFile('/browsers/probe','invalid'),e=>['EROFS','EACCES','EPERM'].includes(e.code));
 await assert.rejects(writeFile('/candidate/frontend/node_modules/playwright-core/package.json','invalid'),e=>['EROFS','EACCES','EPERM'].includes(e.code));
 stage='browser_import';
 const {chromium}=await import(pathToFileURL('/candidate/frontend/node_modules/playwright-core/index.mjs'));
 const full=job.browser_distribution==='chromium-full-v1';
 assert.ok(full||job.browser_distribution===undefined&&job.browser_descriptor===undefined);
 const descriptors=JSON.parse(await readFile('/candidate/frontend/node_modules/playwright-core/browsers.json','utf8'));
 const expected=descriptors.browsers.find(b=>b.name===(full?'chromium':'chromium-headless-shell'));
 let actualExecutable;
 if(full){
  stage='browser_executable';
  // Playwright is pinned by the verified lock. The operator-selected
  // descriptor must match the installed official package and immutable tree,
  // not a channel provided by candidate code or a host-installed executable.
  assert.deepEqual(job.browser_descriptor,{name:'chromium',revision:'1254',browserVersion:'158.0.8127.18',executable:'chromium-1254/chrome-linux64/chrome'});
  assert.equal(expected?.revision,job.browser_descriptor.revision);
  assert.equal(expected?.browserVersion,job.browser_descriptor.browserVersion);
  actualExecutable='/browsers/'+job.browser_descriptor.executable;
  assert.equal(chromium.executablePath(),actualExecutable);
  const executable=await lstat(actualExecutable);
  assert.ok(executable.isFile()&&executable.nlink===1&&executable.size>0&&(executable.mode&0o111)!==0);
 }
 stage='browser_server_listen';
 const html='<h1>browser</h1>'+(full?'<button>Capture synthetic input</button>':''),sockets=new Set();
 const smoke=createHttpServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':Buffer.byteLength(html),'Connection':'close',...(full?{'Permissions-Policy':'microphone=(self), camera=()'}:{})});res.end(html);});
 smoke.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
 await new Promise((resolve,reject)=>smoke.listen(0,'127.0.0.1',resolve).once('error',reject));
 let browser;
 try{
  stage='browser_launch';
  browser=await chromium.launch({headless:true,timeout:10000,...(full?{channel:'chromium',args:['--use-fake-device-for-media-stream']}:{})});
  stage='browser_version';
  assert.ok(expected?.browserVersion);assert.equal(browser.version(),expected.browserVersion);
  if(full){
   stage='browser_executable';
   // The trusted controller is the sole launcher here. Observe the actual
   // browser child in the container PID namespace, not just a filename or
   // a version string from a process which could be the legacy shell.
   const children=[];
   for(const pid of (await readdir('/proc')).filter(x=>/^\d+$/.test(x))){
    try{
     const status=await readFile('/proc/'+pid+'/status','utf8');
     if(Number(status.match(/^PPid:\s+(\d+)$/m)?.[1])===process.pid)
      children.push(await readlink('/proc/'+pid+'/exe'));
    }catch{} // ephemeral processes can disappear; missing proof blocks
   }
   assert.ok(children.includes(actualExecutable));
  }
  stage='browser_local_page';
  const page=await browser.newPage(),origin='http://127.0.0.1:'+smoke.address().port;
  await page.goto(origin,{timeout:10000});
  assert.equal(await page.locator('h1').textContent(),'browser');
  if(full){
   stage='browser_capture';
   // A synthetic input is requested ONLY by this trusted local smoke,
   // with permission and a real click. No fake recorder, remote media,
   // physical microphone, or product test substitution.
   await page.context().grantPermissions(['microphone'],{origin});
   await page.evaluate(()=>{
    window.captureResult=new Promise((resolve,reject)=>{
     document.querySelector('button').addEventListener('click',async()=>{
      let stream;
      try{
       stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
       const track=stream.getAudioTracks()[0];
       if(stream.getAudioTracks().length!==1||stream.getVideoTracks().length!==0||track?.readyState!=='live')throw Error();
       const result=await new Promise((resolve,reject)=>{
        const recorder=new MediaRecorder(stream);let bytes=0,started=false;
        const timeout=setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop();reject(Error());},5000);
        recorder.addEventListener('start',()=>{started=true;},{once:true});
        recorder.addEventListener('error',()=>{clearTimeout(timeout);reject(Error());},{once:true});
        recorder.addEventListener('dataavailable',event=>{bytes+=event.data.size;if(bytes>0&&recorder.state==='recording')recorder.stop();});
        recorder.addEventListener('stop',()=>{clearTimeout(timeout);resolve({bytes,started,inactive:recorder.state==='inactive'});},{once:true});
        recorder.start(100);
       });
       stream.getTracks().forEach(t=>t.stop());
       resolve({...result,released:track.readyState==='ended'});
      }catch(error){stream?.getTracks().forEach(t=>t.stop());reject(error);}
     },{once:true});
    });
   });
   await page.locator('button').click({timeout:5000});
   const result=await page.evaluate(()=>Promise.race([window.captureResult,new Promise((_,reject)=>setTimeout(()=>reject(Error()),7000))]));
   assert.equal(result.started,true);assert.equal(result.inactive,true);assert.equal(result.released,true);assert.ok(result.bytes>0);
  }
 }catch(error){console.log('trusted_probe_failed:'+stage);throw error;}
 finally{
  stage='browser_close';
  try{await browser?.close();}
  finally{
   stage='browser_server_close';
   // Chromium may leave speculative/idle sockets. Stop accepting new
   // connections, destroy only sockets owned by this synthetic server, and
   // require its close callback. An unresolved close never attests success.
   await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('browser_server_close_timeout')),5000);
    smoke.close(error=>{clearTimeout(timeout);if(error)reject(error);else resolve();});
    for(const socket of sockets)socket.destroy();
   });
  }
 }
 completed=true;console.log('browser_probe_passed');
}
