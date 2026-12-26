// DIAGNOSTIC ONLY; not an SDD oracle. Run in dedicated GitHub Actions emulator.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createHash} from 'node:crypto';
const hash=b=>createHash('sha256').update(b).digest('hex');
import {boundedOperation,DeadlineError} from './b7-launch-deadline.mjs';
const apk=resolve(process.argv[2]),out=resolve(process.argv[3]),root=process.cwd();
assert.ok(apk.endsWith('/app-debug.apk'));assert.equal(process.env.GITHUB_ACTIONS,'true');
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
// Read observer stream without injecting adb calls into the mutation boundary.
const records=()=>{const raw=readFileSync(join(out,'observer.jsonl'),'utf8');return raw.slice(0,raw.lastIndexOf('\n')+1).trim().split('\n').filter(Boolean).map(JSON.parse)};
let baseline,cursor=0,outstanding=null,lastAck=0,completed=false;
function observeStable(){const xs=records();assert.ok(xs.length>=cursor);for(const r of xs.slice(cursor)){
 if(r.kind==='sample'){assert.equal(r.qemuAlive,true);assert.equal(r.boot,baseline.boot);assert.deepEqual(r.rows,[['device',baseline.transportId]]);assert.equal(r.deviceExit,0);assert.equal(r.bootExit,0);}
 if(r.kind==='transport-frame')assert.deepEqual(r.rows,[['device',baseline.transportId]]);
 assert.ok(!['track-exit','track-error','observer-error','observer-stop'].includes(r.kind),'observer must remain live');
 if(r.kind==='guest-event'&&r.tag==='am_proc_died'&&r.package===pkg)throw Error('observed app process death during fixture');
 }cursor=xs.length;}
async function writeOnce(name,path,body,meta={}){
 observeStable();outstanding={name,...meta};emit('write-start',outstanding);
 const r=await boundedOperation(name,30000,()=>page.evaluate(async({path,body})=>{const h={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const s=await(await fetch('/session',{headers:h})).json();const r=await fetch(path,{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,ok:r.ok,value:r.ok?await r.json():null}},{path,body}));
 assert.equal(r.ok,true);if(name==='append'){assert.equal(r.value.received,meta.offset+meta.bytes);lastAck=r.value.received;}if(name==='begin')assert.equal(r.value.received,0);
 emit('write-ack',{name,...meta,status:r.status,confirmedReceived:name==='append'||name==='begin'?r.value.received:null});outstanding=null;observeStable();return r.value;
}
let classification='failed-or-blocked';
try{
 assert.equal(run('adb',['devices']).split('\n').slice(1).filter(x=>x.trim()).join('').trim(),'emulator-5554\tdevice');assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');assert.equal(adb('shell','getprop','ro.build.type'),'user');assert.equal(adb('shell','getprop','ro.debuggable'),'0');assert.equal(adb('shell','pm','list','packages',pkg),'');
 await finiteLaunch('install-fixture',30000,()=>adb('install','-r',apk));await finiteLaunch('wifi-disable',20000,()=>adb('shell','svc','wifi','disable'));await finiteLaunch('mobile-disable',20000,()=>adb('shell','svc','data','disable'));await start();
 const proof=JSON.parse(adb('shell','run-as',pkg,'cat','no_backup/qa-proof.json'));assert.equal(proof.runtime,'v24.24.0');assert.equal(proof.platform,'android');assert.equal(proof.live,false);assert.equal(proof.vaultVerified,true);
 await finiteLaunch('fictional-profile',60000,async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await label('Nome completo para os documentos').fill('Professora QA Fictícia');await label('Como prefere ser chamado(a)').fill('Professora QA');await click('Salvar perfil');await expect(btn('Começar planejamento')).toBeEnabled()});
 baseline=witness();assert.equal(baseline.state,'device');assert.ok(baseline.boot&&baseline.appPid);emit('fixture-identity',baseline);
 const xs=records(),last=xs.filter(x=>x.kind==='sample').at(-1);assert.ok(last?.qemuAlive&&last.boot===baseline.boot);assert.deepEqual(last.rows,[['device',baseline.transportId]]);cursor=0;observeStable();
 const duration=4,samples=duration*48000,wave=Buffer.alloc(44+samples*2);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(48000,24);wave.writeUInt32LE(96000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)wave.writeInt16LE((i%48<24?1:-1)*(i<samples/2?1500:9000),44+i*2);
 const sha256=hash(wave);assert.equal(wave.length,384044);assert.equal(sha256,'4f12e0652beab3c29bdab8f819962d95d7a78a75dd6e8fb0a05120800246c45d');emit('fixture',{bytes:wave.length,sha256});
 const base=await writeOnce('project-create','/api/studio2',{action:'save',operationId:randomUUID(),projectId:randomUUID(),expectedRevision:0,draft:{title:'Vídeo EC04 Android 180s QA',age:'infantil-3',kind:'video',theme:'Experiência fictícia QA',objectives:'Escuta e imaginação',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const ap='/api/studio2/assets';let q=await writeOnce('begin',ap,{action:'begin',operationId:randomUUID(),projectId:base.id,kind:'audio',mime:'audio/wav',bytes:wave.length,sha256,authorization:'own',provenance:'Sinal e desenho fictícios QA'},{bytes:wave.length,sha256});
 for(let offset=0;offset<wave.length;offset+=128*1024){const b=wave.subarray(offset,offset+128*1024);q=await writeOnce('append',ap,{action:'append',assetId:q.id,offset,data:b.toString('base64')},{index:offset/(128*1024),offset,bytes:b.length,sha256:hash(b)});}
 const ready=await writeOnce('complete',ap,{action:'complete',assetId:q.id});assert.equal(ready.sha256,sha256);assert.equal(ready.received,wave.length);assert.equal(ready.bytes,wave.length);assert.equal(ready.status,'ready');classification='exact-wav-upload-observed';completed=true;
}catch(e){emit('failure',{...safeError(e),outstanding,lastAck});if(outstanding)classification='uncertain-write-no-replay';process.exitCode=1;}
finally{
 // Independent observer continues recording after terminal operation. No guest mutation,
 // no reconnect, no reset, no uncertain read of a partially committed staging row.
 await sleep(30000);try{if(baseline){observeStable();const now=witness();assert.equal(now.boot,baseline.boot);assert.equal(now.transportId,baseline.transportId);assert.equal(now.appPid,baseline.appPid);emit('post-observation',now);}}catch(e){completed=false;process.exitCode=1;emit('post-observation-failed',safeError(e));}
 if(device)try{await boundedOperation('client-close',15000,()=>device.close())}catch(e){emit('client-close-failed',safeError(e));process.exitCode=1;completed=false;}
 writeFileSync(join(out,'result.json'),JSON.stringify({classification,completed,outstanding,lastAck,product_e2e:'NOT_RUN',formal_gate:'NOT_RUN',release:false,provider_real:'NOT_RUN'},null,2));process.exit(process.exitCode??0);
}
