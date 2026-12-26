// End-to-end on the actual Android Debug APK via Android WebView DevTools.
// Only the dedicated .qa package (never a user's app or data) may be reset.
import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';import {join,resolve} from 'node:path';import {randomUUID,createHash} from 'node:crypto';import {expect} from '../frontend/node_modules/@playwright/test/index.mjs';import {_android} from '../frontend/node_modules/playwright/index.mjs';
import {artFileMatch} from './qa-picker.mjs';
import {identity} from './release-identity.mjs';
import {releaseVersion} from '../packaging/releases/version.mjs';
const pkg=identity.packageName+'.qa',apk=process.argv[2],out=resolve(process.argv[3]||'qa-artifacts/android');if(!apk)throw Error('usage: node android/qa-e2e.mjs DEBUG_APK EVIDENCE_DIR');mkdirSync(out,{recursive:true});
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:60000}).trim();const sleep=ms=>new Promise(r=>setTimeout(r,ms));async function poll(fn,ms=60000){const end=Date.now()+ms;for(;;){try{const r=await fn();if(r)return r}catch{}if(Date.now()>end)throw Error('Android wait timeout');await sleep(500)}};
function capture(name){const png=execFileSync('adb',['exec-out','screencap','-p'],{timeout:20000,maxBuffer:12*1024*1024});assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a','native screenshot PNG signature');writeFileSync(join(out,name),png)}
let device,page;const results={platform:'Android emulator',provider:'fixture-only',scenarios:[],modelReal:'not_run',production:'blocked'};
async function start(){await ensureDevice();adb('shell','am','start','-n',pkg+'/br.com.planejatech.homologacao.MainActivity');const devices=await _android.devices();assert.equal(devices.length,1,'QA requires one emulator');device=devices[0];const view=await device.webView({pkg},{timeout:90000});page=await view.page();page.setDefaultTimeout(15000);await page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'})).waitFor({timeout:60000});}
async function ensureDevice(){let state='';try{state=adb('get-state')}catch{}if(state!=='device'){adb('reconnect','offline');await poll(()=>{try{return adb('get-state')==='device'}catch{return false}},30000)}}
async function stop(){try{await ensureDevice();adb('shell','am','force-stop',pkg)}finally{if(device){await device.close();device=null}}};
const displayedButtons={'Salvar aluno':'✓ Salvar aluno','Fechar chamada':'✓ Fechar chamada','Marcar todos presentes':'✓ Marcar todos presentes','Guardar avaliação':'✓ Guardar avaliação','Nova tarefa':'+ Nova tarefa','Novo recurso':'+ Novo recurso','Atualizar prévia':'✓ Atualizar prévia','Voltar aos alunos':'← Voltar aos alunos'};
const button=name=>page.getByRole('button',{name:displayedButtons[name]??name,exact:true});const label=name=>page.getByLabel(name,{exact:true});const click=async name=>button(name).click();const fill=async(name,v)=>label(name).fill(v);const select=async(name,v)=>label(name).selectOption(v);const text=async v=>expect(page.getByText(v,{exact:true}).first()).toBeVisible();
async function nav(name){let menu=page.getByRole('navigation',{name:'Menu principal'});if(!await menu.isVisible())await page.getByRole('button',{name:'Menu de navegação'}).click();await menu.getByRole('button',{name,exact:true}).click()}
async function api(path,body){return page.evaluate(async({path,body})=>{const h={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const s=await(await fetch('/session',{headers:h})).json();const r=await fetch(path,{method:body?'POST':'GET',headers:body?{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'}:h,...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('fixture '+r.status+' '+(await r.text()).slice(0,180));return r.json()},{path,body});}
async function scenario(name,fn){console.log('START '+name);try{assert.equal(adb('get-state'),'device','emulator is offline before the scenario');await fn();results.scenarios.push({name,status:'passed'});console.log('PASS '+name)}catch(e){results.scenarios.push({name,status:'failed'});try{writeFileSync(join(out,'media-host-failure.txt'),execFileSync('bash',['-c','free -m; cat /sys/fs/cgroup/memory.events 2>/dev/null || true; ps -eo pid,comm,rss,vsz | grep -E "qemu|emulator|node|java" || true'],{encoding:'utf8',timeout:5000}))}catch{}try{writeFileSync(join(out,'device-state.txt'),adb('devices','-l'))}catch{}try{writeFileSync(join(out,'android-crash.log'),adb('logcat','-d','-b','crash','-t','100'))}catch{}try{await page?.screenshot({path:join(out,'failure.png')})}catch{}try{writeFileSync(join(out,'native-failure.png'),execFileSync('adb',['exec-out','screencap','-p']));writeFileSync(join(out,'native-failure.xml'),await uiDump())}catch{}throw e}finally{writeFileSync(join(out,'result.json'),JSON.stringify(results,null,2))}}
// QA-only diagnostic observer. Install before clicking legacy export.
// No fake events, no altered recorder args, no forced mime, no retries,
// no suppression; native methods retain original receiver and arguments.
// Calls wrap the method boundary, so independently re-run without observer
// to ensure observation itself did not change timing. Never include in product.
function installLegacyFinalizationObserver(){
 const events=[],chunks=[],streams=[],elements=[],restores=[],blobs=[];
 const start=performance.now(),cap=16*1024*1024;let retained=0,overflow=false;
 const log=(event,data={})=>{if(events.length<240)events.push({ms:Math.round(performance.now()-start),event,...data});};
 const number=v=>Number.isNaN(v)?'NaN':v===Infinity?'Infinity':v===-Infinity?'-Infinity':v;
 const safeText=v=>String(v??'').slice(0,180).replace(/(?:https?:|blob:)[^\s]+/gi,'[url]');
 function observe(obj,name,wrapper){
  const original=obj[name];if(typeof original!=='function')throw Error(name+' absent');
  const wrapped=function(...args){return wrapper.call(this,original,args)};
  obj[name]=wrapped;if(obj[name]!==wrapped)throw Error(name+' not writable');
  restores.push(()=>{if(obj[name]===wrapped)obj[name]=original});
 }
 function listen(target,event,fn){target.addEventListener(event,fn);restores.push(()=>target.removeEventListener(event,fn));}
 const recorders=new WeakSet(),videos=new WeakSet();
 const recorderState=r=>({state:r.state,mime:r.mimeType});
 const mediaState=v=>({ready:v.readyState,network:v.networkState,error:v.error?.code??null,width:v.videoWidth,height:v.videoHeight,duration:number(v.duration),srcType:v.currentSrc.startsWith('blob:')?'blob':v.currentSrc?'other':'none',detached:!v.isConnected});
 try{
  observe(HTMLCanvasElement.prototype,'captureStream',function(original,args){
   try{const stream=Reflect.apply(original,this,args);streams.push(stream);log('captureStream',{fps:args[0]??null,width:this.width,height:this.height,tracks:stream.getTracks().map(t=>({kind:t.kind,state:t.readyState}))});
    for(const track of stream.getTracks())listen(track,'ended',()=>log('track.ended',{kind:track.kind,state:track.readyState}));
    return stream;
   }catch(e){log('captureStream.throw',{name:e?.name,message:safeText(e?.message)});throw e;}
  });
  observe(MediaRecorder.prototype,'start',function(original,args){
   const r=this;if(!recorders.has(r)){
    recorders.add(r);for(const type of ['start','stop','pause','resume','error','dataavailable'])listen(r,type,e=>{
     const d={...recorderState(r)};
     if(type==='error'){d.error=e.error?.name??null;d.message=safeText(e.error?.message)}
     if(type==='dataavailable'){d.bytes=e.data?.size??0;d.chunkMime=e.data?.type??null;d.timecode=number(e.timecode);if(d.bytes>0){if(retained+d.bytes<=cap){retained+=d.bytes;chunks.push(e.data)}else overflow=true}}
     log('recorder.'+type,d);
    });
   }
   log('recorder.start.call',{...recorderState(r),timeslice:args[0]??null});
   try{return Reflect.apply(original,r,args)}catch(e){log('recorder.start.throw',{name:e?.name,message:safeText(e?.message)});throw e}
  });
  observe(MediaRecorder.prototype,'stop',function(original,args){log('recorder.stop.call',recorderState(this));try{return Reflect.apply(original,this,args)}catch(e){log('recorder.stop.throw',{name:e?.name,message:safeText(e?.message)});throw e}});
  observe(MediaStreamTrack.prototype,'stop',function(original,args){const before=this.readyState;try{return Reflect.apply(original,this,args)}finally{if(streams.some(s=>s.getTracks().includes(this)))log('track.stop',{kind:this.kind,before,after:this.readyState})}});
  observe(URL,'createObjectURL',function(original,args){const url=Reflect.apply(original,this,args);const b=args[0];if(b instanceof Blob&&/^video\//i.test(b.type)){log('blob.url',{bytes:b.size,mime:b.type});if(!blobs.includes(b)&&blobs.length<2&&b.size<=cap)blobs.push(b)}return url});
  observe(HTMLMediaElement.prototype,'load',function(original,args){
   const v=this;if(v instanceof HTMLVideoElement){
    if(!videos.has(v)){videos.add(v);elements.push(v);for(const name of ['loadstart','loadedmetadata','durationchange','loadeddata','canplay','error','abort','emptied','ended','stalled','suspend'])listen(v,name,()=>log('video.'+name,mediaState(v)))}
    log('video.load',mediaState(v));
   }
   return Reflect.apply(original,v,args);
  });
 }catch(e){for(const fn of restores.reverse())try{fn()}catch{}throw e}
 window.__legacyFinalizationQA={
  async finish(){
   // Detach immediately. Read encoded bytes only after renderer outcome.
   for(const fn of restores.reverse())try{fn()}catch{}
   const metadata=[];const all=blobs.length?blobs:chunks.length&&!overflow?[new Blob(chunks,{type:chunks[0].type})]:[];
   for(const b of all){const head=new Uint8Array(await b.slice(0,4096).arrayBuffer());const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),v=>v.toString(16).padStart(2,'0')).join('');
    metadata.push({bytes:b.size,mime:b.type,sha256:digest,head:Array.from(head.slice(0,32)),webmMagic:[0x1a,0x45,0xdf,0xa3].every((v,i)=>head[i]===v),webmString:Array.from(head).some((_,i)=>head[i]===0x77&&head[i+1]===0x65&&head[i+2]===0x62&&head[i+3]===0x6d),mp4Ftyp:String.fromCharCode(...head.slice(4,8))==='ftyp'});
   }
   const result={events,metadata,retained,overflow,blobObserved:blobs.length>0,trackedFinalStates:streams.flatMap(s=>s.getTracks().map(t=>({kind:t.kind,state:t.readyState}))),detachedVideos:elements.map(mediaState)};
   chunks.length=0;blobs.length=0;delete window.__legacyFinalizationQA;return result;
  }
 };
}

// Observe the unchanged legacy renderer, not another recording or codec.
// Diagnostics must never suppress or convert a failed product assertion.
async function observeLegacyVideo(){
 const messages=[],start=Date.now();
 const safe=text=>String(text).slice(0,500).replace(/https?:\/\/[^\s]+/gi,'[url]').replace(/[A-Za-z0-9_-]{40,}/g,'[opaque]');
 const consoleMessage=m=>{const text=m.text();if(messages.length<120&&['error','warning'].includes(m.type())&&/media|codec|recorder|video|canvas|decode|gpu|surface|webm|mp4/i.test(text))messages.push({ms:Date.now()-start,type:m.type(),message:safe(text)});};
 page.on('console',consoleMessage);
 let setupError=null,finalizationSetupError=null;
 try{await page.evaluate(installLegacyFinalizationObserver)}catch(e){finalizationSetupError=safe(e?.message??e)}
 try{await page.evaluate(()=>{
  const panel=document.querySelector('.film-export'),samples=[],longTasks=[],start=performance.now();
  const record=()=>{if(!panel||samples.length>=120)return;const progress=panel.querySelector('progress'),video=panel.querySelector('video'),state={hidden:document.hidden,visibility:document.visibilityState,progress:progress?Number(progress.value):null,alert:panel.querySelector('[role=alert]')?.textContent??null,status:panel.querySelector('.film-progress')?.textContent??null,video:video?{ready:video.readyState,error:video.error?.code??null,width:video.videoWidth,height:video.videoHeight}:null};const key=JSON.stringify(state);if(samples.at(-1)?.key!==key)samples.push({ms:Math.round(performance.now()-start),key,...state});};
  const mutation=new MutationObserver(record);if(panel)mutation.observe(panel,{subtree:true,attributes:true,childList:true,characterData:true});document.addEventListener('visibilitychange',record);
  let observer;try{observer=new PerformanceObserver(list=>{for(const e of list.getEntries())if(longTasks.length<50)longTasks.push({ms:Math.round(e.startTime-start),duration:Math.round(e.duration)});});observer.observe({entryTypes:['longtask']});}catch{}
  const types=['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm','video/mp4;codecs=avc1.42001E','video/mp4'];
  const capability={recorder:typeof globalThis.MediaRecorder==='function',captureStream:typeof globalThis.HTMLCanvasElement?.prototype?.captureStream==='function',mime:Object.fromEntries(types.map(mime=>[mime,typeof globalThis.MediaRecorder?.isTypeSupported==='function'&&globalThis.MediaRecorder.isTypeSupported(mime)])),userAgent:navigator.userAgent};
  record();window.__planejaLegacyVideoObserve={finish(){record();mutation.disconnect();observer?.disconnect();document.removeEventListener('visibilitychange',record);return {capability,samples:samples.map(({key,...rest})=>rest),longTasks};}};
 });}catch(e){setupError=safe(e?.message??e);}
 return async passed=>{
  page.off('console',consoleMessage);let observed=null,readError=null;
  try{observed=await page.evaluate(()=>{const o=window.__planejaLegacyVideoObserve;delete window.__planejaLegacyVideoObserve;return o?.finish()??null;});}catch(e){readError=safe(e?.message??e);}
  try{writeFileSync(join(out,'media-legacy-video-observation.json'),JSON.stringify({diagnosticOnly:true,passed,setupError,readError,observed,messages},null,2));}catch{}
  // Additional read-only diagnostic after actual assertion has resolved.
  let finalization=null,finalizationReadError=null;
  try{finalization=await page.evaluate(()=>window.__legacyFinalizationQA?.finish()??null)}catch(e){finalizationReadError=safe(e?.message??e)}
  try{writeFileSync(join(out,'media-legacy-finalization-events.json'),JSON.stringify({diagnosticOnly:true,passed,finalizationSetupError,finalizationReadError,finalization},null,2));}catch{}
  if(!passed)try{
   const raw=adb('shell','logcat','-d','-t','3000','-s','MediaCodec','CCodec','Codec2Client','ACodec','OMXClient','MediaRecorder','VideoEncoder','SurfaceUtils');
   writeFileSync(join(out,'media-legacy-video-codec-log.txt'),raw.split('\n').slice(-300).map(safe).join('\n'));
  }catch{}
 };
}
const classes={};let students=[];
async function newPlan(stage,grade,name,title,selectRef){await nav('Início');await click('Começar planejamento');await select('Ano letivo','2027');await select('Segmento de ensino',stage);const infant=stage==='infantil';await select(infant?'Grupo etário':'Ano / série',grade);await fill('Nome da turma',name);await selectRef();await click('Salvar e continuar');await select('Periodicidade',infant?'semanal':'bimestral');await fill('Data inicial','2027-03-01');await fill('Data final','2027-03-31');await fill(infant?'Objetivos de aprendizagem e desenvolvimento':'Objetivos do período','Objetivo QA: reconhecer e explorar');await fill(infant?'Propostas e rotina':'Conteúdos do período','Conteúdo fictício para prática e avaliação');await click('Salvar período');await click(infant?'Planejar vivência':'Planejar aula');await fill(infant?'Título da vivência':'Título da aula',title);await fill(infant?'Data da vivência':'Data da aula','2027-03-05');if(!infant)await fill('Duração (minutos)','50');for(const l of infant?['Mediação','Interações e brincadeiras','Espaços e materiais','Observação e registro pedagógico']:['Metodologia','Atividades','Recursos','Avaliação'])await fill(l,'Registro QA '+l);await click(infant?'Salvar vivência':'Salvar aula');await expect(page.getByRole('heading',{name:infant?'Plano de vivência salvo':'Plano de aula salvo'})).toBeVisible();const c=(await api('/api/classes')).find(x=>x.className===name);assert.ok(c);classes[stage+(name.includes('Itinerário')?'-ifa':'')]=c}
const scope=c=>({classId:c.classId,subjectId:c.subjectId}),key=c=>c.classId+'|'+c.subjectId;
async function uiDump(path='/sdcard/planeja-qa-window.xml'){adb('shell','uiautomator','dump',path);return adb('shell','cat',path)}
// A unique QA path prevents a failed dump from returning earlier contents.
async function freshPickerDump(){const path='/sdcard/planeja-qa-picker-'+randomUUID()+'.xml';try{return await uiDump(path);}finally{adb('shell','rm','-f',path);}}
// uiDump is Android's actual visible window hierarchy. Match complete node
// tags and package attributes, never text/resource-id descriptions.
function classifyPickerWindow(xml,appPackage){
 const packages=new Set();let nodeCount=0;
 const result=(kind,reason)=>({kind,reason,packages:[...packages].sort(),nodeCount});
 if(typeof xml!=='string')return result('indeterminate','not_xml');
 const document=xml.trim().replace(/^<\?xml[^?]*\?>\s*/,'');
 const hierarchy=/^<hierarchy(?:\s+[A-Za-z_][\w.-]*="[^"<]*")*\s*>([\s\S]*)<\/hierarchy>$/.exec(document);
 if(!hierarchy)return result('indeterminate','invalid_hierarchy');
 const body=hierarchy[1],tags=/<node\b(?:\s+[A-Za-z_][\w:.-]*="[^"<]*")+\s*\/?>|<\/node>/g;
 let cursor=0,depth=0,roots=0;
 for(const match of body.matchAll(tags)){
  if(body.slice(cursor,match.index).trim())return result('indeterminate','unsupported_markup');
  const tag=match[0];cursor=match.index+tag.length;
  if(tag==='</node>'){if(depth===0)return result('indeterminate','unbalanced_nodes');depth--;continue;}
  if(depth===0&&++roots!==1)return result('indeterminate','multiple_roots');
  nodeCount++;
  const attributes=new Map();
  for(const [,name,value] of tag.matchAll(/\s+([A-Za-z_][\w:.-]*)="([^"<]*)"/g)){
   if(attributes.has(name))return result('indeterminate','duplicate_attribute');
   attributes.set(name,value);
  }
  const name=attributes.get('package');
  if(!name||!(/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/).test(name))return result('indeterminate','missing_or_invalid_package');
  packages.add(name);if(!tag.endsWith('/>'))depth++;
 }
 if(body.slice(cursor).trim()||depth!==0||roots!==1||!nodeCount)return result('indeterminate','incomplete_hierarchy');
 if(packages.size!==1)return result('indeterminate','mixed_packages');
 const [name]=packages;
 if(name===appPackage)return result('app','exclusive_app_package');
 if(name==='com.android.documentsui'||name==='com.google.android.documentsui')return result('documents','exclusive_documentsui_package');
 return result('indeterminate','unexpected_package');
}
// End of picker foreground classifier

async function nativeClick(match){let xml=await poll(async()=>{let x=await uiDump();return x.match(match)},25000);let b=xml[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);assert.ok(b,'native bounds');adb('shell','input','tap',String((+b[1]+ +b[3])>>1),String((+b[2]+ +b[4])>>1));}
 // EC04 new composer: actual Android MediaCodec file, independent decoded
 // native receipt, genuine SAF copy and backend/original identity on reopen.
 async function nativeVideoScenario({title,profile,width,height,scenes,seconds,key,save=true,allowCancel=false}){
  const endpoint='/api/studio2',assetPath=endpoint+'/assets';
  const base=await api(endpoint,{action:'save',operationId:randomUUID(),projectId:randomUUID(),expectedRevision:0,draft:{title,age:'infantil-3',kind:'video',theme:'Experiência fictícia QA',objectives:'Escuta e imaginação',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
  async function upload(bytes,kind,mime){const sha256=createHash('sha256').update(bytes).digest('hex');let q=await api(assetPath,{action:'begin',operationId:randomUUID(),projectId:base.id,kind,mime,bytes:bytes.length,sha256,authorization:'own',provenance:'Sinal e desenho fictícios QA'});for(let offset=0;offset<bytes.length;offset+=128*1024)q=await api(assetPath,{action:'append',assetId:q.id,offset,data:bytes.subarray(offset,offset+128*1024).toString('base64')});return api(assetPath,{action:'complete',assetId:q.id});}
  const duration=Math.min(seconds,4),samples=duration*48000,wave=Buffer.alloc(44+samples*2);
  wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(48000,24);wave.writeUInt32LE(96000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(samples*2,40);
  for(let i=0;i<samples;i++)wave.writeInt16LE((i%48<24?1:-1)*(i<samples/2?1500:9000),44+i*2);
  const original=await upload(wave,'audio','audio/wav'),derived=await api(assetPath,{action:'deriveAudio',originalAssetId:original.id,profile:'speech-mono-48k',operationId:randomUUID()}),imageBytes=readFileSync(resolve('tests/fixtures/arte-ficticia-qa.png')),photo=await upload(imageBytes,'image','image/png');
  const c={id:randomUUID(),revision:1,name:'Personagem fictício QA',description:'Personagem de calibração QA',style:'Próprio',approvedAssetId:photo.id};
  const sceneList=scenes.map((n,i)=>({id:randomUUID(),text:i%2?'Segundo quadro fictício':'Primeiro quadro fictício',duration:n,background:i%2?'sea':'forest',characterVersionId:c.id,imageAssetId:null,motion:'still',transition:'none'}));
  const track=(startMs)=>({id:randomUUID(),assetId:derived.id,kind:'narration',startMs,durationMs:duration*1000,volume:80,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false});
  const tracks=[track(0)];if(seconds>duration)tracks.push(track((seconds-duration)*1000));
  const project=await api(endpoint,{action:'save',operationId:randomUUID(),projectId:base.id,expectedRevision:base.revision,draft:{...base.draft,scenes:sceneList,characters:[c],tracks}});
  await nav('Início');await nav('Estúdio Criativo');await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);await click('Vídeo');
  const panel=()=>page.getByRole('region',{name:'Vídeo do projeto',exact:true});
  await expect(panel()).toBeVisible();await panel().getByLabel('Resolução do vídeo',{exact:true}).selectOption(profile);await expect(panel().getByRole('button',{name:'Compor vídeo',exact:true})).toBeDisabled();
  await label('Conferi o projeto para uso pedagógico').check();await click('Confirmar revisão');const accepted=await poll(async()=>{const s=await api(endpoint,{action:'get',projectId:project.id});return s.reviewed?s:false},30000);
  await panel().getByLabel('Formato do vídeo',{exact:true}).selectOption('mp4-avc-aac');await expect(panel().getByLabel('Formato do vídeo',{exact:true})).toHaveValue('mp4-avc-aac');
  if(allowCancel){
   await click('Compor vídeo');await expect(panel().getByRole('button',{name:'Cancelar composição',exact:true})).toBeVisible();await click('Cancelar composição');await expect(panel().getByText(/Composição cancelada/)).toBeVisible({timeout:30000});await expect(panel().getByRole('button',{name:'Salvar cópia',exact:true})).toHaveCount(0);assert.deepEqual(await api(endpoint,{action:'get',projectId:project.id}),accepted);
  }
  await page.evaluate(()=>{window.qaNativeVideoReceipt=null;const f=({detail:d})=>{if(d?.state!=='encoded')return;window.qaNativeVideoReceipt={format:d.format,bytes:d.bytes,sha256:d.sha256,width:d.width,height:d.height,frameCount:d.frameCount,durationMs:d.durationMs,videoDecodedFrames:d.videoDecodedFrames,audioDecodedFrames:d.audioDecodedFrames,videoFirstPtsUs:d.videoFirstPtsUs,videoLastPtsUs:d.videoLastPtsUs,audioFirstPtsUs:d.audioFirstPtsUs,audioLastPtsUs:d.audioLastPtsUs,audioPeak:d.audioPeak,audioRms:d.audioRms};window.removeEventListener('planeja-android-studio-video',f);};window.addEventListener('planeja-android-studio-video',f);});
  if(allowCancel){await click('Retomar composição');}else await click('Compor vídeo');
  await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:seconds>4?1800000:240000});
  const completed=(await api(endpoint,{action:'jobs',projectId:project.id,limit:10})).find(j=>j.status==='completed');assert.ok(completed);
  const native=await page.evaluate(()=>window.qaNativeVideoReceipt);assert.ok(native);assert.equal(native.format,'mp4-avc-aac');assert.equal(native.width,width);assert.equal(native.height,height);assert.equal(native.videoDecodedFrames,seconds*24);assert.ok(Math.abs(native.audioDecodedFrames-seconds*48000)<=2048&&native.audioRms>.001&&native.audioPeak<1);assert.equal(native.sha256,completed.result.sha256);assert.equal(native.bytes,completed.result.bytes);
  assert.equal(completed.result.format,'mp4-avc-aac');assert.equal(completed.result.width,width);assert.equal(completed.result.height,height);assert.equal(completed.result.frameCount,seconds*24);assert.match(completed.result.videoCodec,/avc1|h264/i);assert.match(completed.result.audioCodec,/mp4a|aac/i);
  const movie=panel().locator('video');await expect(movie).toBeVisible();await expect.poll(()=>movie.evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);
  assert.deepEqual(await movie.evaluate(v=>[v.videoWidth,v.videoHeight]),[width,height]);assert.ok(Math.abs(await movie.evaluate(v=>v.duration)-seconds)<.25);capture('android-ec04-'+key+'-preview.png');
  if(seconds<=4){await click('Reproduzir prévia');await expect.poll(()=>movie.evaluate(v=>v.ended),{timeout:15000}).toBe(true);}
  const preview=await movie.evaluate(async v=>{const b=await(await fetch(v.currentSrc||v.src)).arrayBuffer();return {bytes:b.byteLength,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('')};});
  assert.equal(preview.sha256,native.sha256);assert.equal(preview.bytes,native.bytes);
  const artifact='media-ec04-android-'+key+'.mp4';
  if(save){
   await click('Salvar cópia');const picker=await poll(async()=>{const x=await freshPickerDump();return classifyPickerWindow(x,pkg).kind==='documents'?x:false},120000);
   const expectedFile='PlanejaTech-video-'+completed.id+'.mp4';assert.ok(picker.includes(expectedFile)||picker.includes(expectedFile.slice(0,-4)),'Exact native copy filename');
   writeFileSync(join(out,'media-ec04-android-'+key+'-picker.xml'),picker);capture('android-ec04-'+key+'-picker.png');
   const saveNodes=(picker.match(/<node\b[^>]*>/g)??[]).filter(x=>/(?=[^>]*class="android.widget.Button")(?=[^>]*text="(?:Save|SAVE|Salvar|SALVAR)")(?=[^>]*resource-id="(?:android:id\/button1|[^"]*:id\/action_menu_save)")/.test(x)&&/enabled="true"/.test(x));assert.equal(saveNodes.length,1);
   const b=saveNodes[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);assert.ok(b);adb('shell','input','tap',String((+b[1]+ +b[3])>>1),String((+b[2]+ +b[4])>>1));
   const found=await poll(()=>{const paths=[];for(const dir of ['/sdcard/Download','/sdcard/Documents','/sdcard/Music','/sdcard/Movies'])try{const matches=adb('shell','find',dir,'-maxdepth','3','-type','f','-name',expectedFile).split('\n').filter(p=>p.startsWith(dir+'/')&&p.endsWith('/'+expectedFile));paths.push(...matches);}catch{}if(paths.length!==1)return false;return paths[0];},120000);
   adb('pull',found,join(out,artifact));const copied=readFileSync(join(out,artifact));assert.equal(copied.length,native.bytes);assert.equal(createHash('sha256').update(copied).digest('hex'),native.sha256);
   await expect(panel().getByText('Cópia local salva.',{exact:true})).toBeVisible({timeout:30000});await expect(panel().getByRole('button',{name:'Salvar cópia',exact:true})).toBeEnabled({timeout:30000});capture('android-ec04-'+key+'-copied.png');
  }
  await stop();await start();await nav('Estúdio Criativo');await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);await click('Vídeo');await panel().getByRole('button',{name:'Conferir vídeo guardado',exact:true}).click();await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:120000});assert.deepEqual(await api(endpoint,{action:'get',projectId:project.id}),accepted);
  const restored=await api(endpoint,{action:'status',jobId:completed.id});assert.equal(restored.result.sha256,native.sha256);
  async function originalHash(q){const hash=createHash('sha256');for(let offset=0;offset<q.bytes;offset+=128*1024){const length=Math.min(128*1024,q.bytes-offset),v=await api(assetPath,{action:'read',assetId:q.id,offset,length});assert.equal(v.offset,offset);const bytes=Buffer.from(v.data,'base64');assert.equal(bytes.length,length);hash.update(bytes);}return hash.digest('hex');}
  assert.equal(await originalHash(original),createHash('sha256').update(wave).digest('hex'));assert.equal(await originalHash(photo),createHash('sha256').update(imageBytes).digest('hex'));
  capture('android-ec04-'+key+'-reopened.png');writeFileSync(join(out,'media-ec04-android-'+key+'.json'),JSON.stringify({format:'mp4-avc-aac',artifact:save?artifact:null,jobId:completed.id,snapshotHash:completed.snapshotHash,revision:accepted.revision,native,preview,bytes:native.bytes,sha256:native.sha256,reopened:true,originalsPreserved:true},null,2));
 }

try{
 adb('install','-r',apk);adb('shell','pm','clear',pkg);adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await start();
 if(process.env.PLANEJA_EC04_NATIVE_LONG_ONLY==='1'){
  results.mode='ec04-native-long-only';
  await scenario('perfil fictício da execução longa independente',async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await fill('Nome completo para os documentos','Professora QA Fictícia');await fill('Como prefere ser chamado(a)','Professora QA');await click('Salvar perfil');await expect(button('Começar planejamento')).toBeEnabled();});
  await scenario('EC04: resolução Android 1080p curta comprovada',()=>nativeVideoScenario({title:'Vídeo EC04 Android 1080p QA',profile:'1080p',width:1920,height:1080,scenes:[2,2],seconds:4,key:'1080p-short'}));
  await scenario('EC04: Android 720p real 24 cenas / 180s',()=>nativeVideoScenario({title:'Vídeo EC04 Android 180s QA',profile:'720p',width:1280,height:720,scenes:Array.from({length:24},(_,i)=>i%2?8:7),seconds:180,key:'720p-180s'}));
  results.longNative={status:'passed',profile:'720p',scenes:24,seconds:180,independentDecode:'pending'};
 }else{
 results.longNative={status:'not_run',reason:'Dedicated opt-in PLANEJA_EC04_NATIVE_LONG_ONLY=1 required; short CI is not long proof'};
 await scenario('Node 24, cofre nativo e nenhum provedor real',async()=>{const proof=JSON.parse(adb('shell','run-as',pkg,'cat','no_backup/qa-proof.json'));assert.equal(proof.runtime,'v24.24.0');assert.equal(proof.platform,'android');assert.equal(proof.vaultVerified,true);assert.equal(proof.live,false);results.nativeVault=proof;});
 await scenario('perfil obrigatório e saudação',async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await fill('Nome completo para os documentos','Professora QA Fictícia');await fill('Como prefere ser chamado(a)','Professora QA');await click('Salvar perfil');await expect(button('Começar planejamento')).toBeEnabled();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));capture('android-dashboard.png')});
 await scenario('cadastros iniciais e personalização',async()=>{await nav('Cadastros');await text('Matemática');await click('Adicionar opção');await fill('Nome da opção','Projeto interdisciplinar QA');await click('Salvar opção');await text('Projeto interdisciplinar QA')});
 await scenario('fundamental, escola e turno na lista, período e aula',async()=>{await newPlan('fundamental','5','Turma Fundamental QA','Aula frações QA',async()=>{await select('Disciplina','Matemática');await click('Buscar / adicionar Escola');const d=page.getByRole('dialog');await d.getByLabel('Adicionar opção personalizada').fill('Escola fictícia QA');await d.getByRole('button',{name:'Adicionar e selecionar'}).click();await expect(d).not.toBeVisible();await label('Turno (opcional)').selectOption({label:'Manhã'})})});
 await scenario('educação infantil, médio FGB e itinerário',async()=>{await newPlan('infantil','2','Creche QA','Vivência de sons QA',()=>select('Campo de experiências','Campos de experiências integrados'));await newPlan('medio','2','Turma Médio QA','Aula Física QA',async()=>{await select('Tipo de planejamento','fgb');await select('Área do conhecimento','Ciências da Natureza');await select('Componente curricular','Física')});await newPlan('medio','3','Itinerário QA','Projeto Médio QA',async()=>{await select('Tipo de planejamento','ifa');await select('Área do conhecimento','Ciências da Natureza')})});
 const a=classes.fundamental;
 await scenario('matrículas e massa de 24 estudantes fictícios',async()=>{await nav('Alunos');await select('Turma',key(a));await fill('Nome do aluno','Estudante QA 01');await fill('Número de chamada','1');await fill('Ingresso na turma','2027-02-01');await click('Salvar aluno');await text('Estudante QA 01');for(const [name,c] of Object.entries(classes)){for(let n=name==='fundamental'?2:1;n<=6;n++){await api('/api/students',{action:'save',...scope(c),operationId:randomUUID(),enrollmentId:randomUUID(),studentId:randomUUID(),expectedRevision:0,name:name==='fundamental'?'Estudante QA '+String(n).padStart(2,'0'):'Estudante '+name+' QA '+n,rollNo:n,validFrom:'2027-02-01',validTo:null})}}students=await api('/api/students',{action:'list',...scope(a)});assert.equal(students.length,6);await nav('Início');await nav('Alunos');await select('Turma',key(a));await text('Estudante QA 06');for(const [name,c] of Object.entries(classes)){if(name==='fundamental')continue;for(const date of ['2027-03-05','2027-03-12']){const occurrenceId=randomUUID();const row=await api('/api/diary',{action:'open',...scope(c),operationId:randomUUID(),occurrenceId,date,sequence:1,lessonId:null});await api('/api/diary',{action:'save',...scope(c),operationId:randomUUID(),occurrenceId,expectedRevision:row.revision,content:'Atividade QA '+name,status:'closed',marks:row.marks.map((m,i)=>({enrollmentId:m.enrollmentId,status:i===0?'justified':i===1?'absent':'present'}))});}}results.mass={classes:Object.keys(classes).length,students:24,plans:4,additionalDiaries:6}});
 await scenario('diário de classe, presença, fechamento e correção',async()=>{await nav('Diário de classe');await select('Turma',key(a));await fill('Data da aula','2027-03-05');await click('Iniciar chamada');await click('Fechar chamada');await expect(page.getByRole('alert')).toContainText('pendente');await click('Marcar todos presentes');await click('Estudante QA 02: Justificada');await fill('Conteúdo e atividade realizada','Aula fictícia realizada');await click('Fechar chamada');await text('Fechada');await click('Reabrir chamada');await fill('Motivo da alteração','Correção QA');await click('Confirmar reabertura');await text('Em preenchimento');await click('Fechar chamada');await text('Fechada')});
 await scenario('nota zero, ficha individual e isolamento',async()=>{await click('Avaliações e notas');await fill('Título da avaliação','Avaliação fictícia QA');await fill('Resultado de Estudante QA 01','0');await fill('Resultado de Estudante QA 02','8');await click('Guardar avaliação');await text('Avaliação fictícia QA');await nav('Alunos');await select('Turma',key(a));await click('Ver ficha de Estudante QA 01');await click('Avaliações');await text('0/10');await expect(page.getByRole('region',{name:'Resultados do aluno'}).getByText('Estudante QA 02',{exact:true})).toHaveCount(0);await click('Voltar aos alunos');});
 await scenario('acompanhamento pedagógico',async()=>{const x=students.find(s=>s.name==='Estudante QA 01');await api('/api/followup',{action:'saveAction',...scope(a),operationId:randomUUID(),recordId:randomUUID(),expectedRevision:0,enrollmentId:x.enrollmentId,date:'2027-03-05',focus:'Leitura QA',content:'Acompanhar leitura fictícia',due:'2027-03-08'});await click('Ver ficha de Estudante QA 01');await click('Acompanhamento');await click('Concluir ação Leitura QA');await fill('Resultado da ação','Resultado fictício');await click('Confirmar conclusão');await text('Resultado: Resultado fictício');await click('Voltar aos alunos')});
 await scenario('agenda e materiais reutilizáveis',async()=>{await nav('Agenda');await click('Nova tarefa');await select('Turma da tarefa',key(a));await fill('Data da tarefa','2027-03-05');await fill('Título da tarefa','Preparação QA');await click('Salvar tarefa');await text('Preparação QA');await nav('Materiais');await select('Turma',key(a));await click('Novo recurso');await fill('Título do recurso','Material QA');await fill('Conteúdo do recurso','Texto original QA');await click('Salvar recurso');await text('Material QA');await click('Duplicar Material QA');await text('Material QA — cópia')});
 await scenario('relatório individual revisado, exportações em diálogos Android',async()=>{await nav('Relatórios');await select('Turma',key(a));await select('Tipo de relatório','individual');await select('Aluno',students.find(s=>s.name==='Estudante QA 01').enrollmentId);await click('Atualizar prévia');await expect(page.locator('.report-paper')).toContainText('Estudante QA 01');await expect(page.locator('.report-paper')).not.toContainText('Estudante QA 02');await expect(button('Baixar CSV')).toBeDisabled();await label('Conferi o conteúdo do relatório').check();await click('Confirmar revisão');for(const fmt of ['CSV','DOCX']){await click('Baixar '+fmt);await nativeClick(/<node[^>]*(?:text="(?:Save|Salvar)"|resource-id="[^\"]*:id\/action_menu_save")[^>]*>/i);await expect(page.getByText(/Arquivo preparado:/)).toBeVisible({timeout:30000});capture('report-'+fmt.toLowerCase()+'.png')}await click('Imprimir / salvar PDF');await poll(async()=>{const x=await uiDump();if(/Print|Imprimir|Save as PDF|Salvar como PDF/i.test(x)){writeFileSync(join(out,'print-dialog.xml'),x);return true}return false},30000);adb('shell','input','keyevent','4')});
 await scenario('IA opcional, catálogo e confirmação contextual simulados',async()=>{await nav('Configurações');await click('Configurar IA');await click('Simular entrada com ChatGPT');await expect(label('Modelo disponível no plano').locator('option')).toHaveCount(3);await select('Modelo disponível no plano','fixture-plan-a');await click('Ativar plano nos campos');await expect(button('Desativar plano nos campos')).toBeVisible();await nav('Assistente de IA');await click('Ajuda de IA para sugestão pedagógica');await select('Tema da ajuda','math');await click('Conferir solicitação pelo plano');const preview=label('Texto exato da ajuda contextual');await expect(preview).toHaveValue(/Matemática e raciocínio/);assert.doesNotMatch(await preview.inputValue(),/Estudante QA|Professora QA|Turma Fundamental QA/);const generate=button('Gerar ajuda pelo plano');await expect(generate).toBeDisabled();await label('Autorizo este pedido pelo plano ChatGPT').check();await expect(generate).toBeDisabled();await label('Conferi que os créditos adicionais estão desativados').check();await generate.click();await expect(label('Sugestão contextual para sugestão pedagógica')).toHaveValue(/Demonstração/);await click('Fechar ajuda');await click('Configurar IA');await expect(label('Modelo disponível no plano')).toHaveValue('fixture-plan-a');await click('Chave de API própria');await expect(label('Provedor do catálogo')).toBeVisible();await click('Preencher chave fictícia');await label('Autorizo a consulta de modelos').check();await click('Guardar chave e consultar modelos');await expect(label('Modelo do catálogo').locator('option')).toHaveCount(4);await click('Plano ChatGPT (recomendado)');await expect(label('Modelo disponível no plano')).toHaveValue('fixture-plan-a');await click('Desativar plano nos campos')});
 await scenario('reduzir animações, conforto e retomada após encerramento',async()=>{await nav('Configurações');await label('Reduzir animações').check();await label('Componentes confortáveis').check();await expect(label('Componentes confortáveis')).toBeEnabled();await stop();await start();await nav('Meus planos');for(const v of ['Aula frações QA','Vivência de sons QA','Aula Física QA','Projeto Médio QA'])await text(v);await nav('Configurações');await expect(label('Reduzir animações')).toBeChecked();await expect(label('Componentes confortáveis')).toBeChecked();await expect(page.locator('html')).toHaveAttribute('data-motion','reduce');await nav('Alunos');await select('Turma',key(a));await text('Estudante QA 06');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));capture('android-alunos.png')});
 await scenario('estudio criativo offline, revisão e impressão',async()=>{
 await expect(page.locator('.studio-sidebar .brand img')).toBeVisible();await expect.poll(()=>page.locator('.studio-sidebar .brand img').evaluate(i=>i.complete&&i.naturalWidth>0)).toBe(true);
 await nav('Estúdio Criativo');await click('Preparar arte com IA');await select('Tema da arte','cores');await select('Estilo da arte','outline');await expect(label('Instrução para a IA de imagens')).toHaveValue(/Formas e cores.*Contorno para colorir/);await click('Copiar instrução de arte');await expect(page.getByRole('region',{name:'Preparar criação de arte'}).getByRole('status')).toContainText('Nenhuma solicitação foi enviada');await click('Fechar criação de arte');await click('Criar kit pedagógico');await fill('Tema','Animais da floresta Android QA');await click('Preparar kit offline');
 await expect(page.getByRole('heading',{name:'Kit pedagógico: Animais da floresta Android QA'})).toBeVisible();await click('Editar texto');await fill('Texto do material','História Android QA.');
 // A raw adb push into Downloads was not indexed: the actual DocumentsUI
 // evidence showed Recent images / No items. Seed the disposable emulator's
 // MediaStore before opening the *real* system picker; never inject an app URI.
 const artFile='/sdcard/Pictures/arte-ficticia-qa.png';
 adb('shell','mkdir','-p','/sdcard/Pictures');adb('push',resolve('tests/fixtures/arte-ficticia-qa.png'),artFile);
 adb('shell','am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+artFile);
 const queryArt=()=>adb('shell','content','query','--uri','content://media/external/images/media','--projection','_display_name:mime_type');
 try{await poll(()=>queryArt().split('\n').find(row=>row.includes('arte-ficticia-qa.png')&&row.includes('image/png')),15000)}catch{
  const inserted=adb('shell','content','insert','--uri','content://media/external/images/media','--bind','_display_name:s:arte-ficticia-qa.png','--bind','mime_type:s:image/png','--bind','relative_path:s:Pictures/PlanejaTechQA/','--bind','is_pending:i:1');
  const uri=inserted.match(/content:\/\/media\/external\/images\/media\/\d+/)?.[0];assert.ok(uri,'MediaStore fixture insert URI');
  execFileSync('adb',['shell','-T','content','write','--uri',uri],{input:readFileSync(resolve('tests/fixtures/arte-ficticia-qa.png')),timeout:30000});
  adb('shell','content','update','--uri',uri,'--bind','is_pending:i:0');
 }
 const indexed=await poll(()=>queryArt().split('\n').find(row=>row.includes('arte-ficticia-qa.png')&&row.includes('image/png')),30000);writeFileSync(join(out,'image-fixture-index.txt'),indexed);
 await click('Importar ilustração PNG ou JPEG');
 const fileMatch=artFileMatch;
 const picker=await poll(async()=>{const x=await uiDump();return /documentsui/i.test(x)?x:false},30000);writeFileSync(join(out,'image-picker-initial.xml'),picker);
 if(!fileMatch.test(picker)){
   await nativeClick(/<node[^>]*content-desc="(?:Show roots|Open navigation drawer|Mostrar raízes|Abrir menu de navegação)"[^>]*>/i);
   const roots=await uiDump();writeFileSync(join(out,'image-picker-roots.xml'),roots);
   await nativeClick(/<node[^>]*text="(?:Images|Imagens)"[^>]*>/i);
   // MediaDocumentsProvider groups items by folder, so open Pictures if needed.
   const imageRoot=await uiDump();writeFileSync(join(out,'image-picker-root.xml'),imageRoot);
   if(!fileMatch.test(imageRoot)){await nativeClick(/<node[^>]*text="(?:Pictures|PlanejaTechQA)"[^>]*>/i);}
 }
 await nativeClick(fileMatch);await expect(page.locator('.creative-print-preview canvas')).toBeVisible({timeout:30000});

 await page.locator('.creative-tabs').getByRole('button',{name:'Rotina visual',exact:true}).click();await click('Mover cartão 1 para baixo');await fill('Nome do cartão 1','Roda Android QA');await expect(page.locator('.creative-print-preview .creative-routine-cards')).toContainText('Roda Android QA');await click('Salvar na biblioteca');await expect(page.locator('.creative-export [role=status]')).toContainText('Kit guardado');await expect(button('Imprimir / salvar PDF')).toBeDisabled();
 await label('Conferi os materiais para uso pedagógico').check();await click('Confirmar revisão');await expect(button('Imprimir / salvar PDF')).toBeEnabled();capture('android-creative.png');
 await click('Imprimir / salvar PDF');await poll(async()=>{const x=await uiDump();if(/Print|Imprimir|Save as PDF|Salvar como PDF/i.test(x)){writeFileSync(join(out,'creative-print-dialog.xml'),x);return true}return false},30000);adb('shell','input','keyevent','4');
 await stop();await start();await nav('Estúdio Criativo');await click('Minha biblioteca');await click('Abrir Animais da floresta Android QA');await expect(page.locator('.creative-print')).toContainText('História Android QA.');await expect(page.locator('.creative-print-preview canvas')).toBeVisible();await expect(button('Imprimir / salvar PDF')).toBeEnabled();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));});

 // EC02's independent native PNG journey precedes the old media export.
 // Keep the actual legacy video assertion and the pre-video emulator
 // checkpoint unchanged; an old-film failure still fails the global job.
 await scenario('Estúdio 2.2: seletor Android PNG original, cancelamento e acervo após restart',async()=>{
  await click('Voltar ao Estúdio');await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await click('Estúdio Criativo 2.2');await click('Criação rápida');
  await fill('Título do projeto','Acervo EC02 Android QA');await fill('Tema','Bosque Android QA');await fill('Objetivos pedagógicos','Imaginar');await click('Guardar rascunho');await text('Rascunho guardado.');
  const initial=(await api('/api/studio2',{action:'list'})).find(x=>x.title==='Acervo EC02 Android QA');assert.ok(initial);
  await fill('Nome do personagem','Luna Android QA');await fill('Como você imagina o personagem?','Raposa fictícia');await click('Criar proposta de personagem');await select('Autorização da imagem','own');await fill('Proveniência da imagem','Desenho fictício QA');
  await click('Importar desenho de referência');await poll(async()=>/documentsui/i.test(await uiDump()),30000);capture('android-studio2-picker-cancel.png');
  // BACK may move up a DocumentsUI folder before cancelling. Inspect the
  // actual visible XML immediately before each bounded BACK and after it.
  // Ambiguous, mixed, missing or unexpected packages fail closed.
  let cancelBacks=0,returnedToApp=false;const cancelWindows=[],steps=[];
  const saveCancelEvidence=()=>writeFileSync(join(out,'media-ec02-android-picker-cancel.json'),JSON.stringify({cancelBacks,cancelWindows,returnedToApp,steps},null,2));
  try{
   for(let i=0;i<=4;i++){
    const xmlFile='media-ec02-android-picker-cancel-step-'+i+'.xml';let xml;
    const step={step:i,kind:'indeterminate',reason:'reading_window',action:'none',readAttempts:[]};steps.push(step);
    // uiautomator can exit during a window transition. Retry only failed
    // fresh reads, never ambiguity from a successful read and never BACK
    // while an observation is missing. Each failure remains in evidence.
    for(let read=1;read<=3;read++){
     try{xml=await freshPickerDump();step.readAttempts.push({attempt:read,result:'read'});break;}
     catch(e){step.reason='ui_dump_failed';step.readAttempts.push({attempt:read,result:'failed',status:Number.isInteger(e?.status)?e.status:null,signal:typeof e?.signal==='string'?e.signal:null});saveCancelEvidence();if(read===3)throw e;await sleep(1000*read);}
    }
    writeFileSync(join(out,xmlFile),xml);
    const observed=classifyPickerWindow(xml,pkg);Object.assign(step,{xmlFile,...observed});cancelWindows.push(observed.packages);
    saveCancelEvidence();
    if(observed.kind==='app'){returnedToApp=true;step.action='stop';break;}
    assert.equal(observed.kind,'documents','BACK denied: visible window is not exclusively DocumentsUI ('+observed.reason+')');
    assert.ok(i<4,'DocumentsUI did not return to app after four bounded BACK presses');
    step.action='back_requested';saveCancelEvidence();adb('shell','input','keyevent','4');cancelBacks++;step.action='back_sent';saveCancelEvidence();await sleep(600);
   }
   assert.ok(returnedToApp&&cancelBacks>=1&&cancelBacks<=4,'picker must return to app after one to four BACK presses');
  }finally{saveCancelEvidence();}
  await text('Importação cancelada.');
  assert.deepEqual(await api('/api/studio2/assets',{action:'list',projectId:initial.id}),[]);
  await click('Importar desenho de referência');
  const picker=await poll(async()=>{const x=await uiDump();return /documentsui/i.test(x)?x:false},30000);writeFileSync(join(out,'media-ec02-android-studio2-picker.xml'),picker);
  if(!artFileMatch.test(picker)){await nativeClick(/<node[^>]*content-desc="(?:Show roots|Open navigation drawer|Mostrar raízes|Abrir menu de navegação)"[^>]*>/i);await nativeClick(/<node[^>]*text="(?:Images|Imagens)"[^>]*>/i);if(!artFileMatch.test(await uiDump()))await nativeClick(/<node[^>]*text="(?:Pictures|PlanejaTechQA)"[^>]*>/i);}
  capture('android-studio2-picker.png');await nativeClick(artFileMatch);await text('Imagem pronta para revisão');
  const fixtureBytes=readFileSync(resolve('tests/fixtures/arte-ficticia-qa.png')),hash=createHash('sha256').update(fixtureBytes).digest('hex'),assets=await api('/api/studio2/assets',{action:'list',projectId:initial.id});assert.equal(assets.length,1);const asset=assets[0];
  assert.equal(asset.status,'ready');assert.equal(asset.sha256,hash);assert.equal(asset.bytes,fixtureBytes.length);
  const read=await api('/api/studio2/assets',{action:'read',assetId:asset.id,offset:0,length:asset.bytes});assert.deepEqual(Buffer.from(read.data,'base64'),fixtureBytes);
  await click('Usar personagem');await click('Adicionar cena');await label('Personagem da cena 1').selectOption({label:'Luna Android QA · versão 1'});await click('Adicionar slide');await label('Personagem do slide 1').selectOption({label:'Luna Android QA · versão 1'});await click('Guardar rascunho');await text('Rascunho guardado.');
  const saved=await api('/api/studio2',{action:'get',projectId:initial.id}),c=saved.draft.characters[0];assert.equal(c.approvedAssetId,asset.id);assert.equal(saved.draft.scenes[0].characterVersionId,c.id);assert.equal(saved.draft.slides[0].characterVersionId,c.id);capture('android-studio2-character.png');
  await stop();await start();await nav('Estúdio Criativo');await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir Acervo EC02 Android QA');await expect(label('Personagem da cena 1')).toHaveValue(c.id);await expect(label('Personagem do slide 1')).toHaveValue(c.id);assert.deepEqual(await api('/api/studio2',{action:'get',projectId:initial.id}),saved);
  const restored=await api('/api/studio2/assets',{action:'read',assetId:asset.id,offset:0,length:asset.bytes});assert.deepEqual(Buffer.from(restored.data,'base64'),fixtureBytes);writeFileSync(join(out,'media-ec02-android-studio2-original.json'),JSON.stringify({bytes:fixtureBytes.length,sha256:hash,assetId:asset.id,characterVersionId:c.id,cancelledNoAsset:true,reopened:true},null,2));capture('android-studio2-reopened.png');
 });


 // EC03: independent, actual Android WAV SAF picker and real PCM preview.
 // The emulator is deliberately launched with -no-audio; never equate a
 // successful runtime permission grant with a physical microphone recording.
 let ec03AudioProof;
 await scenario('Estúdio 2.2: Android WAV autorizado, mistura real e retomada do rascunho',async()=>{
  assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1','Audio QA only on isolated emulator');
  await click('Voltar ao Estúdio');await click('Estúdio Criativo 2.2');await click('Criação rápida');await fill('Título do projeto','Áudio EC03 Android QA');await fill('Tema','Escuta fictícia');await fill('Objetivos pedagógicos','Imaginar');await select('Tipo de projeto','video');await click('Adicionar cena');await click('Guardar rascunho');await text('Rascunho guardado.');await click('Áudio');
  const project=(await api('/api/studio2',{action:'list'})).find(x=>x.title==='Áudio EC03 Android QA');assert.ok(project);
  const before=await api('/api/studio2',{action:'get',projectId:project.id}),assets=()=>api('/api/studio2/assets',{action:'list',projectId:project.id}),panel=()=>page.getByRole('region',{name:'Áudio do projeto',exact:true});
  // Cancel the in-app consent before requesting the native device.
  await click('Gravar minha voz');await panel().getByRole('dialog').getByRole('button',{name:'Cancelar',exact:true}).click();assert.deepEqual(await assets(),[]);
  const microscope={device:'emulator - no physical microphone proof',nativeConfirmation:false,osPrompt:false,osGrant:false,captureObserved:false,deniedOrUnavailable:false};
  async function micObservation(name){
   return poll(async()=>{
    if(await panel().getByRole('alert').isVisible())return 'alert';
    if(await panel().getByRole('status').filter({hasText:/Gravando/}).isVisible())return 'recording';
    if(await panel().getByText(/Gravação cancelada/).isVisible())return 'cancelled';
    let x;try{x=await freshPickerDump();}catch{return false;}
    if(/text="Microfone do PlanejaTech"/i.test(x)&&x.includes('package="'+pkg+'"')){writeFileSync(join(out,name+'.xml'),x);return 'native';}
    if(/package="(?:com.android.permissioncontroller|com.google.android.permissioncontroller)"/.test(x)&&/microphone|microfone|record audio/i.test(x)){writeFileSync(join(out,name+'.xml'),x);return 'runtime';}
    return false;
   },30000);
  }
  await click('Gravar minha voz');await click('Autorizar e iniciar');let observed=await micObservation('media-ec03-native-mic-deny');
  if(observed==='native'){
   microscope.nativeConfirmation=true;capture('android-ec03-native-mic-deny.png');await nativeClick(/<node[^>]*text="(?:Cancelar|Cancel)"[^>]*>/i);
   await expect(panel().getByRole('alert')).toContainText(/microfone.*(?:negad|indisponível)/i);microscope.deniedOrUnavailable=true;
   // A second gesture authorizes this specific native request. Android may
   // still deny or expose no capture hardware, which is recorded as such.
   await click('Gravar minha voz');await click('Autorizar e iniciar');observed=await micObservation('media-ec03-native-mic-authorize');
   if(observed==='native'){
    capture('android-ec03-native-mic-authorize.png');await nativeClick(/<node[^>]*text="Autorizar gravação"[^>]*>/i);observed=await micObservation('media-ec03-runtime-mic');
    if(observed==='runtime'){
     microscope.osPrompt=true;capture('android-ec03-runtime-mic.png');await nativeClick(/<node[^>]*text="(?:While using the app|Only this time|Durante o uso do app|Durante o uso do aplicativo|Só desta vez)"[^>]*>/i);
     microscope.osGrant=/android\.permission\.RECORD_AUDIO:\s+granted=true/.test(adb('shell','dumpsys','package',pkg));observed=await micObservation('media-ec03-after-runtime-mic');
    }
   }
   if(observed==='recording'){microscope.captureObserved=true;await click('Cancelar gravação');await expect(panel().getByText(/Gravação cancelada/)).toBeVisible();}
   else if(observed==='alert'){await expect(panel().getByRole('alert')).toContainText(/microfone.*(?:negad|indisponível)/i);}
   else assert.equal(observed,'cancelled','No unnoticed or silently granted microphone request');
  }else{
   assert.equal(observed,'alert','No native consent may be bypassed');await expect(panel().getByRole('alert')).toContainText(/microfone.*(?:negad|indisponível)/i);microscope.deniedOrUnavailable=true;
  }
  assert.deepEqual(await assets(),[]);assert.deepEqual(await api('/api/studio2',{action:'get',projectId:project.id}),before);writeFileSync(join(out,'media-ec03-mic-capability.json'),JSON.stringify(microscope,null,2));
  // A nonmusical, one-second QA calibration wave including JUNK requires
  // canonical derivation; bytes never enter the app through adb or JS injection.
  const waveform=Buffer.alloc(96056);waveform.write('RIFF');waveform.writeUInt32LE(waveform.length-8,4);waveform.write('WAVEfmt ',8);waveform.writeUInt32LE(16,16);waveform.writeUInt16LE(1,20);waveform.writeUInt16LE(1,22);waveform.writeUInt32LE(48000,24);waveform.writeUInt32LE(96000,28);waveform.writeUInt16LE(2,32);waveform.writeUInt16LE(16,34);waveform.write('JUNK',36);waveform.writeUInt32LE(4,40);waveform.write('QA!!',44);waveform.write('data',48);waveform.writeUInt32LE(96000,52);for(let i=0;i<48000;i++)waveform.writeInt16LE(i%32<16?5000:-5000,56+i*2);
  const name='calibracao-ec03-'+randomUUID()+'.wav',path=join(out,name),sdPath='/sdcard/Music/'+name;writeFileSync(path,waveform);adb('shell','mkdir','-p','/sdcard/Music');adb('push',path,sdPath);adb('shell','am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+sdPath);
  const query=()=>adb('shell','content','query','--uri','content://media/external/audio/media','--projection','_id:_display_name:mime_type');
  try{await poll(()=>query().split('\n').find(row=>row.includes(name)&&/audio\/(?:x-)?wav|audio\/wave/.test(row)),15000)}catch{
   const inserted=adb('shell','content','insert','--uri','content://media/external/audio/media','--bind','_display_name:s:'+name,'--bind','mime_type:s:audio/wav','--bind','relative_path:s:Music/PlanejaTechQA/','--bind','is_pending:i:1');const uri=inserted.match(/content:\/\/media\/external\/audio\/media\/\d+/)?.[0];assert.ok(uri);
   execFileSync('adb',['shell','-T','content','write','--uri',uri],{input:waveform,timeout:30000});adb('shell','content','update','--uri',uri,'--bind','is_pending:i:0');
  }
  const indexed=await poll(()=>query().split('\n').find(row=>row.includes(name)&&/audio\/(?:x-)?wav|audio\/wave/.test(row)),30000);writeFileSync(join(out,'media-ec03-audio-index.txt'),indexed);
  await select('Autorização do áudio','authorized');await fill('Proveniência do áudio','Sinal próprio autorizado QA');
  await click('Importar WAV autorizado');await poll(async()=>classifyPickerWindow(await freshPickerDump(),pkg).kind==='documents',30000);capture('android-ec03-picker-cancel.png');
  let backs=0,returned=false;
  for(let i=0;i<=4;i++){
   let xml;for(let tries=1;tries<=3;tries++){try{xml=await freshPickerDump();break;}catch(e){if(tries===3)throw e;await sleep(1000*tries);}}
   writeFileSync(join(out,'media-ec03-picker-cancel-'+i+'.xml'),xml);const observedWindow=classifyPickerWindow(xml,pkg);
   if(observedWindow.kind==='app'){returned=true;break;}assert.equal(observedWindow.kind,'documents');assert.ok(i<4);adb('shell','input','keyevent','4');backs++;await sleep(600);
  }
  assert.ok(returned&&backs>0);await expect(panel().getByText(/Importação cancelada/)).toBeVisible();assert.deepEqual(await assets(),[]);
  await click('Importar WAV autorizado');const picker=await poll(async()=>{const x=await freshPickerDump();return classifyPickerWindow(x,pkg).kind==='documents'?x:false},30000);writeFileSync(join(out,'media-ec03-picker.xml'),picker);
  const escaped=name.slice(0,-4),match=new RegExp('<node[^>]*(?:text="'+escaped+'(?:\\.wav)?"|content-desc="'+escaped+'(?:\\.wav)?(?:, [^"]*)?")[^>]*>','i');
  // Actual B5 device evidence: Audio DocumentsUI groups this tag-free
  // calibration WAV under the "Unknown" artist (and possibly album), not
  // its underlying Music filesystem folder. Navigate only fresh, exclusively
  // DocumentsUI hierarchies and uniquely identified folder/file nodes.
  const tapObserved=(xml,selector)=>{
   assert.equal(classifyPickerWindow(xml,pkg).kind,'documents','Native tap requires current DocumentsUI hierarchy');
   const nodes=xml.match(/<node\b[^>]*>/g)??[],matches=nodes.filter(node=>selector.test(node));
   assert.equal(matches.length,1,'Native target must be unique: '+selector);
   const bounds=matches[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);assert.ok(bounds);assert.ok(+bounds[3]>+bounds[1]&&+bounds[4]>+bounds[2],'Native target must have visible bounds');
   adb('shell','input','tap',String((+bounds[1]+ +bounds[3])>>1),String((+bounds[2]+ +bounds[4])>>1));
  };
  // A changed raw XML dump may only reflect the drawer animation/focus.
  // Wait for semantic DocumentsUI state: drawer identity, exact selected
  // Audio root, and the precise breadcrumb transition after each known tap.
  // These resource IDs were observed in real failed and successful APK QA.
  const pickerState=xml=>{
   if(classifyPickerWindow(xml,pkg).kind!=='documents')return null;
   const nodes=(xml.match(/<node\b[^>]*>/g)??[]).map(tag=>Object.fromEntries([...tag.matchAll(/\s+([A-Za-z_][\w:.-]*)="([^"<]*)"/g)].map(([,key,value])=>[key,value])));
   const id=(node,name)=>new RegExp('^com\\.(?:google\\.)?android\\.documentsui:id/'+name+'$').test(node['resource-id']??'');
   const visible=node=>{const b=node.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);return !!b&&+b[3]>+b[1]&&+b[4]>+b[2];};
   const has=name=>nodes.some(n=>id(n,name)&&visible(n));
   const drawerRoots=has('drawer_roots'),rootsList=has('roots_list');
   const drawer=drawerRoots&&rootsList?'open':!drawerRoots&&!rootsList?'closed':'transition';
   const normalize=value=>({'Áudio':'Audio','Desconhecido':'Unknown','Música':'Music'}[value]??value);
   const breadcrumbs=nodes.filter(n=>id(n,'breadcrumb_text')&&visible(n)).map(n=>normalize(n.text));
   const headers=nodes.filter(n=>id(n,'header_title')&&visible(n)).map(n=>normalize(n.text));
   return {drawer,breadcrumbs,headers};
  };
  const audioPath=(xml,expected)=>{
   const state=pickerState(xml);
   return !!state&&state.drawer==='closed'&&state.headers.length===1&&state.headers[0]==='Audio'&&state.breadcrumbs.length===expected.length&&state.breadcrumbs.every((name,i)=>name===expected[i]);
  };
  const waitDocuments=predicate=>poll(async()=>{const x=await freshPickerDump();return predicate(x)?x:false},30000);
  const menu=/<node(?=[^>]*content-desc="(?:Show roots|Open navigation drawer|Mostrar raízes|Abrir menu de navegação)")(?=[^>]*enabled="true")[^>]*>/i;
  const rootAudio=/<node(?=[^>]*text="(?:Audio|Áudio)")(?=[^>]*resource-id="android:id\/title")(?=[^>]*enabled="true")[^>]*>/i;
  const folder=/<node(?=[^>]*text="(?:Unknown|Desconhecido|Music|Música|PlanejaTechQA)")(?=[^>]*resource-id="android:id\/title")(?=[^>]*enabled="true")[^>]*>/i;
  const normalizedFolder=value=>({'Desconhecido':'Unknown','Música':'Music'}[value]??value);
  let current=picker;
  // Only a closed picker can select a file; an open drawer can overlay it.
  if(pickerState(current)?.drawer!=='closed'||!match.test(current)){
   const expected=['Audio'];
   if(!audioPath(current,expected)){
    current=await waitDocuments(x=>{const state=pickerState(x);return state?.drawer==='open'||(state?.drawer==='closed'&&menu.test(x));});
    if(pickerState(current).drawer==='closed'){
     tapObserved(current,menu);
     current=await waitDocuments(x=>pickerState(x)?.drawer==='open'&&rootAudio.test(x));
    }else if(!rootAudio.test(current))current=await waitDocuments(x=>pickerState(x)?.drawer==='open'&&rootAudio.test(x));
    // A fully opened drawer must expose one stable root target. In the
    // failing real run it stayed open after the tap; do not mistake focus
    // changes for selection. A second tap is legal only after a fresh, stable
    // observation of that same drawer/Audio target and no root transition.
    const stableAudioDrawer=async()=>{
     let previousTarget=null;
     return waitDocuments(x=>{
      if(audioPath(x,expected))return true;
      if(pickerState(x)?.drawer!=='open'){previousTarget=null;return false;}
      const targets=(x.match(/<node\b[^>]*>/g)??[]).filter(tag=>rootAudio.test(tag));
      const bounds=targets.length===1?targets[0].match(/bounds="(\[\d+,\d+\]\[\d+,\d+\])"/)?.[1]:null;
      if(!bounds){previousTarget=null;return false;}
      const stable=previousTarget===bounds;previousTarget=bounds;return stable;
     });
    };
    current=await stableAudioDrawer();
    if(!audioPath(current,expected)){
     writeFileSync(join(out,'media-ec03-picker-roots.xml'),current);tapObserved(current,rootAudio);
     try{current=await poll(async()=>{const x=await freshPickerDump();return audioPath(x,expected)?x:false},12000);}
     catch(error){
      const fresh=await freshPickerDump();
      if(audioPath(fresh,expected))current=fresh;
      else if(pickerState(fresh)?.drawer==='open'&&rootAudio.test(fresh)){
       current=await stableAudioDrawer();
       if(!audioPath(current,expected)){
        writeFileSync(join(out,'media-ec03-picker-roots-retap.xml'),current);
        tapObserved(current,rootAudio);current=await waitDocuments(x=>audioPath(x,expected));
       }
      }else current=await waitDocuments(x=>audioPath(x,expected));
     }
    }
    writeFileSync(join(out,'media-ec03-picker-audio-root.xml'),current);
   }
   // No arbitrary first-item fallback. Only previously observed allowed
   // group/directory names and the exact indexed file are eligible. A folder
   // tap must advance the real breadcrumb path, not merely change raw XML.
   for(let depth=0;depth<4;depth++){
    if(!audioPath(current,expected)||(!match.test(current)&&!folder.test(current)))current=await waitDocuments(x=>audioPath(x,expected)&&(match.test(x)||folder.test(x)));
    if(match.test(current))break;
    const matches=(current.match(/<node\b[^>]*>/g)??[]).filter(tag=>folder.test(tag));
    assert.equal(matches.length,1,'Native folder target must be unique');
    const label=matches[0].match(/\btext="([^"]+)"/)?.[1];assert.ok(label);
    writeFileSync(join(out,'media-ec03-picker-folder-'+depth+'.xml'),current);
    tapObserved(current,folder);expected.push(normalizedFolder(label));
    current=await waitDocuments(x=>audioPath(x,expected));
   }
   if(!audioPath(current,expected)||!match.test(current))current=await waitDocuments(x=>audioPath(x,expected)&&match.test(x));
  }
  assert.equal(pickerState(current)?.drawer,'closed','Never tap a file under the open roots drawer');
  assert.ok(match.test(current),'Exact indexed WAV must be observed before selection');
  writeFileSync(join(out,'media-ec03-picker-file.xml'),current);capture('android-ec03-picker-selected.png');tapObserved(current,match);await text('Áudio pronto para revisão');
  const originalHash=createHash('sha256').update(waveform).digest('hex'),all=await assets(),original=all.find(x=>x.sha256===originalHash),derived=all.find(x=>x.originalAssetId===original?.id&&x.canonical);
  assert.ok(original&&derived);assert.notEqual(original.id,derived.id);assert.equal(original.bytes,waveform.length);const raw=await api('/api/studio2/assets',{action:'read',assetId:original.id,offset:0,length:waveform.length});assert.deepEqual(Buffer.from(raw.data,'base64'),waveform);
  const observe=async()=>{const a=panel().locator('audio');await expect(a).toBeVisible();await expect.poll(()=>a.evaluate(el=>el.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);return a.evaluate(async el=>{const b=await(await fetch(el.currentSrc||el.src)).arrayBuffer(),byteLength=b.byteLength;if(!byteLength)throw Error('Empty audio source');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join(''),ctx=new AudioContext();try{const pcm=await ctx.decodeAudioData(b),v=pcm.getChannelData(0);return {byteLength,hash,duration:pcm.duration,rms:Math.sqrt(v.reduce((n,s)=>n+s*s,0)/v.length),peak:v.reduce((n,s)=>Math.max(n,Math.abs(s)),0)}}finally{await ctx.close()}})};
  const preview=await observe();assert.equal(preview.byteLength,derived.bytes);assert.equal(preview.hash,derived.sha256);assert.ok(Math.abs(preview.duration-1)<.02&&preview.rms>.03);
  await click('Usar áudio');await fill('Volume da trilha 1','40');await fill('Entrada gradual da trilha 1 (ms)','100');await fill('Saída gradual da trilha 1 (ms)','100');await click('Ouvir mistura local');await expect(panel().getByText(/Mistura de prévia pronta para ouvir/)).toBeVisible();const mix=await observe();assert.ok(Math.abs(mix.duration-1)<.02&&mix.rms>.001&&mix.rms<preview.rms&&mix.peak<1);assert.notEqual(mix.hash,preview.hash);
  await click('Guardar rascunho');await text('Rascunho guardado.');const saved=await api('/api/studio2',{action:'get',projectId:project.id});assert.equal(saved.draft.tracks.length,1);assert.equal(saved.draft.tracks[0].assetId,derived.id);assert.equal(saved.draft.tracks[0].volume,40);capture('android-ec03-mix.png');
  await stop();await start();await nav('Estúdio Criativo');await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir Áudio EC03 Android QA');await click('Áudio');await expect(label('Volume da trilha 1')).toHaveValue('40');assert.deepEqual(await api('/api/studio2',{action:'get',projectId:project.id}),saved);
  const reread=await api('/api/studio2/assets',{action:'read',assetId:original.id,offset:0,length:waveform.length});assert.deepEqual(Buffer.from(reread.data,'base64'),waveform);capture('android-ec03-reopened.png');ec03AudioProof={projectId:project.id,originalId:original.id,originalHash,bytes:waveform.length,saved};writeFileSync(join(out,'media-ec03-android-audio.json'),JSON.stringify({projectId:project.id,original:{id:original.id,sha256:originalHash,bytes:waveform.length},derived:{id:derived.id,sha256:derived.sha256},preview,mix,reopened:true,cancelledNoAsset:true,microphone:microscope},null,2));
 });


 await scenario('EC04: composição Android real AVC/AAC, cancelar e retomar, cópia SAF e retomada',()=>nativeVideoScenario({title:'Vídeo EC04 Android QA',profile:'720p',width:1280,height:720,scenes:[2,2],seconds:4,key:'720p-short',allowCancel:true}));

 if(process.env.GITHUB_ACTIONS==='true'){
  // Three runs lost the host emulator during video playback after the long
  // native journey. Reopen the same device image at a planned persistence
  // checkpoint; do not retry failed product assertions or recreate fixtures.
  await scenario('reinício do emulador preserva material revisado antes do vídeo',async()=>{
   await stop();execFileSync('bash',['android/qa-media-checkpoint.sh'],{stdio:'inherit',timeout:480000});
   await start();await nav('Estúdio Criativo');await click('Minha biblioteca');await click('Abrir Animais da floresta Android QA');await expect(page.locator('.creative-print')).toContainText('História Android QA.');await expect(button('Imprimir / salvar PDF')).toBeEnabled();
  });
 }
 await scenario('ateliê: edição animada, revisão e exportação de vídeo local',async()=>{
  await click('Voltar ao Estúdio');await click('Vídeos animados');await click('Começar do zero');await fill('Título do filme','Filme Android QA');await fill('Texto da cena','Amizade QA');await select('Duração','1');await click('Adicionar cena');await fill('Texto da cena','Brincar juntos QA');await select('Duração','1');await click('Mover cena para cima');
  await click('Sugerir roteiro');await click('Pedir nova proposta');await expect(label('Texto da cena')).toHaveValue('Brincar juntos QA');await click('Recusar proposta');await click('Salvar projeto');await expect(page.locator('.film-export [role=status]')).toContainText('Projeto guardado');await label('Conferi o filme para uso pedagógico').check();await click('Confirmar revisão');await expect(button('Exportar vídeo')).toBeEnabled();
  const finishObservation=await observeLegacyVideo();let observedPass=false;try{await click('Exportar vídeo');const movie=page.locator('.film-export video');await expect(movie).toBeVisible({timeout:30000});await expect.poll(()=>movie.evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);assert.ok(await movie.evaluate(v=>v.videoWidth>0&&v.videoHeight>0));capture('android-filme.png');observedPass=true;}finally{await finishObservation(observedPass);}
  await click('Salvar arquivo de vídeo');await nativeClick(/<node[^>]*(?:text="(?:Save|Salvar)"|resource-id="[^"]*:id\/action_menu_save")[^>]*>/i);await expect(page.locator('.film-export [role=status]')).toContainText('Vídeo salvo',{timeout:30000});
  await stop();await start();await nav('Estúdio Criativo');await click('Vídeos animados');await click('Abrir Filme Android QA');await expect(label('Texto da cena')).toHaveValue('Brincar juntos QA');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 });
 await scenario('ateliê de ideias: criação e nova proposta independente',async()=>{await click('Voltar ao Estúdio');await click('Explorar ideias criativas');await page.getByRole('button',{name:/Teatro de personagens/}).click();await click('Começar do zero');await fill('Título da criação','Teatro Android QA');await fill('Conteúdo da criação','Roteiro fictício');await click('Receber proposta offline');await click('Pedir nova proposta');await expect(label('Conteúdo da criação')).toHaveValue('Roteiro fictício');await click('Recusar proposta');await click('Salvar rascunho');await text('Rascunho guardado na biblioteca.');capture('android-atelie-ideias.png');});
 await scenario('portfólio infantil e comunicado revisável',async()=>{
  await nav('Alunos');await select('Turma',key(classes.infantil));await click('Ver ficha de Estudante infantil QA 1');await click('Portfólio');
  await fill('Data da experiência','2027-03-05');await label('Tipo de registro').selectOption({label:'Produção e criação'});await fill('Descrição observada','Produção fictícia Android QA');await click('Guardar no portfólio');await text('Produção fictícia Android QA');
  await click('Preparar portfólio');await page.getByRole('button',{name:'Atualizar prévia',exact:true}).click();await expect(page.locator('.report-paper')).toContainText('Produção fictícia Android QA');await expect(page.locator('.report-paper')).not.toContainText('Estudante infantil QA 2');
  await label('Conferi o conteúdo do relatório').check();await click('Confirmar revisão');await expect(button('Baixar DOCX')).toBeEnabled();await click('Portfólio');await click('Preparar comunicado à família');await page.getByRole('button',{name:'Atualizar prévia',exact:true}).click();await expect(page.locator('.report-paper')).toContainText('Prezada família');capture('android-portfolio.png');
 });
 if(process.argv[4]){
  await scenario('atualização do APK QA preserva massa completa e preferências',async()=>{
   const version=()=>Number(adb('shell','dumpsys','package',pkg).match(/\bversionCode=(\d+)/)?.[1]);
   const before=version();await stop();assert.match(adb('install','-r',process.argv[4]),/Success/);assert.ok(version()>before);await start();
   await expect(page.getByTestId('app-version')).toHaveText('Versão '+releaseVersion(process.env.GITHUB_RUN_NUMBER).name);
   await nav('Meus planos');for(const title of ['Aula frações QA','Vivência de sons QA','Aula Física QA','Projeto Médio QA'])await text(title);
   await nav('Configurações');await expect(label('Reduzir animações')).toBeChecked();await expect(label('Componentes confortáveis')).toBeChecked();
   await nav('Alunos');await select('Turma',key(classes.fundamental));await text('Estudante QA 06');await click('Ver ficha de Estudante QA 01');await click('Avaliações');await text('0/10');
   await nav('Estúdio Criativo');await click('Vídeos animados');await click('Abrir Filme Android QA');await expect(label('Texto da cena')).toHaveValue('Brincar juntos QA');capture('android-upgrade-mass.png');
   results.massUpgrade={status:'passed',version:version(),previousVersion:before,plansPreserved:true,studentsPreserved:true,preferencesPreserved:true,creativePreserved:true};
   assert.ok(ec03AudioProof);const afterAudio=await api('/api/studio2',{action:'get',projectId:ec03AudioProof.projectId});assert.deepEqual(afterAudio,ec03AudioProof.saved);
   const afterOriginal=await api('/api/studio2/assets',{action:'read',assetId:ec03AudioProof.originalId,offset:0,length:ec03AudioProof.bytes});assert.equal(createHash('sha256').update(Buffer.from(afterOriginal.data,'base64')).digest('hex'),ec03AudioProof.originalHash);results.massUpgrade.ec03AudioPreserved=true;
  });
 }
 }
 results.status='passed';
}catch(e){results.status='failed';console.error(String(e));throw e}finally{writeFileSync(join(out,'result.json'),JSON.stringify(results,null,2));try{adb('shell','run-as',pkg,'ls','-l','no_backup/data')}catch{}try{await stop()}catch{}}
