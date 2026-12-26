// End-to-end on the actual Android Debug APK via Android WebView DevTools.
// Only the dedicated .qa package (never a user's app or data) may be reset.
import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {mkdirSync,writeFileSync,readFileSync,existsSync,renameSync} from 'node:fs';import {join,resolve} from 'node:path';import {randomUUID,createHash} from 'node:crypto';import {expect} from '../frontend/node_modules/@playwright/test/index.mjs';import {_android} from '../frontend/node_modules/playwright/index.mjs';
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

// BEGIN EC04 DOWNLOADS ROOT QA HELPER
// DocumentsUI RootsFragment dispatches a ListView item click, even though
// the accessibility dump marks its enabled LinearLayout row and labels
// clickable=false. Resolve the direct ListView row, not the TextView label.
function downloadsRootRow(xml){
 if(typeof xml!=='string')return null;
 const h=/^<hierarchy(?:\s+[A-Za-z_][\w.-]*="[^"<]*")*\s*>([\s\S]*)<\/hierarchy>$/.exec(xml.trim().replace(/^<\?xml[^?]*\?>\s*/,''));if(!h)return null;
 const body=h[1],stack=[],all=[];let cursor=0,roots=0,pkg=null;
 for(const m of body.matchAll(/<node\b(?:\s+[A-Za-z_][\w:.-]*="[^"<]*")+\s*\/?>|<\/node>/g)){
  if(body.slice(cursor,m.index).trim())return null;const tag=m[0];cursor=m.index+tag.length;
  if(tag==='</node>'){if(!stack.length)return null;stack.pop();continue;}
  if(!stack.length&&++roots!==1)return null;
  const attrs=Object.create(null);for(const [,key,value] of tag.matchAll(/\s+([A-Za-z_][\w:.-]*)="([^"<]*)"/g)){if(Object.hasOwn(attrs,key))return null;attrs[key]=value;}
  if(!['com.android.documentsui','com.google.android.documentsui'].includes(attrs.package)||pkg&&pkg!==attrs.package)return null;pkg=attrs.package;
  const node={attrs,parent:stack.at(-1)??null};all.push(node);if(!tag.endsWith('/>'))stack.push(node);
 }
 if(stack.length||roots!==1||body.slice(cursor).trim())return null;
 const bounds=n=>{const m=n?.attrs.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);if(!m)return null;const b=m.slice(1).map(Number);return b[2]>b[0]&&b[3]>b[1]?b:null;};
 const usable=n=>n?.attrs.enabled==='true'&&!!bounds(n);
 const enclosed=(inner,outer)=>{const i=bounds(inner),o=bounds(outer);return !!i&&!!o&&i[0]>=o[0]&&i[1]>=o[1]&&i[2]<=o[2]&&i[3]<=o[3];};
 const id=(n,name)=>n?.attrs['resource-id']===pkg+':id/'+name;
 const inside=(n,ancestor)=>{for(let p=n?.parent;p;p=p.parent)if(p===ancestor)return true;return false;};
 const drawers=all.filter(n=>id(n,'drawer_roots')&&usable(n));if(drawers.length!==1)return null;const drawer=drawers[0];
 const lists=all.filter(n=>id(n,'roots_list')&&usable(n)&&inside(n,drawer)&&enclosed(n,drawer)&&n.attrs.class==='android.widget.ListView');if(lists.length!==1)return null;const list=lists[0];
 if(list.attrs.focusable!=='true'&&list.attrs.clickable!=='true')return null;
 const titles=all.filter(n=>n.attrs['resource-id']==='android:id/title'&&['Downloads','Transferências','Files in Downloads','Arquivos em Transferências'].includes(n.attrs.text)&&usable(n)&&inside(n,list));if(titles.length!==1)return null;
 const title=titles[0];let row=title;while(row.parent&&row.parent!==list)row=row.parent;
 if(row.parent!==list||!usable(row)||!enclosed(row,list)||!enclosed(title,row)||row.attrs.class!=='android.widget.LinearLayout')return null;
 const rowTitles=all.filter(n=>n.attrs['resource-id']==='android:id/title'&&inside(n,row)&&usable(n));if(rowTitles.length!==1||rowTitles[0]!==title)return null;
 const headers=all.filter(n=>id(n,'header_title')&&usable(n)).map(n=>n.attrs.text);if(headers.length!==1)return null;
 const b=bounds(row),center=[(b[0]+b[2])>>1,(b[1]+b[3])>>1];
 return {key:JSON.stringify([pkg,title.attrs.text,b,bounds(list),bounds(drawer),headers[0]]),bounds:b,center};
}
// END EC04 DOWNLOADS ROOT QA HELPER

async function nativeClick(match){let xml=await poll(async()=>{let x=await uiDump();return x.match(match)},25000);let b=xml[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);assert.ok(b,'native bounds');adb('shell','input','tap',String((+b[1]+ +b[3])>>1),String((+b[2]+ +b[4])>>1));}
// BEGIN EC04 COMPLETED COPY RECOVERY
// Only a failed transport read AFTER the app confirmation can enter here.
// No save, render, project mutation or semantic assertion is repeated.
async function recoverCompletedCopy({expected,bytes,hash,io}){
 assert.equal(io.state(),'offline','only an observed offline transport permits recovery');
 assert.match(expected.serial,/^emulator-\d+$/);assert.match(expected.boot,/^[a-f0-9-]{36}$/);assert.match(expected.pid,/^\d+$/);
 io.record('offline before read-only reconnect');
 io.reconnect();await io.waitOnline();
 const same=()=>{const current=io.witness();assert.equal(current.serial,expected.serial);assert.equal(current.boot,expected.boot);assert.equal(current.pid,expected.pid);};
 same();io.record('same emulator, boot and app process');
 assert.equal(io.length(),bytes);assert.equal(io.digest(),hash);io.record('native destination unchanged before read');
 const copied=io.read();assert.equal(copied.length,bytes);assert.equal(createHash('sha256').update(copied).digest('hex'),hash);
 same();assert.equal(io.length(),bytes);assert.equal(io.digest(),hash);io.record('read-only recovery verified exact native bytes');
 return copied;
}
// END EC04 COMPLETED COPY RECOVERY
// BEGIN EC04 QUALIFIED SAVE GATE (QA-only)
function qualifySaveFocus(before,narrow,after,xml,appPackage,expectedFile=null){
 const allowed=new Set([appPackage,'com.android.documentsui','com.google.android.documentsui']);
 function focus(raw){const lines=[...raw.matchAll(/^\s*mCurrentFocus=(.*)$/gm)];if(!lines.length)return {status:'absent'};if(lines.length!==1)return {status:'ambiguous'};const m=/^Window\{([0-9a-fA-F]+) u(\d+) ([\w.]+)\/([\w.$]+)\}$/.exec(lines[0][1].trim());return m&&allowed.has(m[3])?{status:'observed',identity:m.slice(1).join('|'),pkg:m[3]}:{status:'invalid'};}
 const b=focus(before),a=focus(after),n=focus(narrow),ui=classifyPickerWindow(xml,appPackage),anr=/resource-id="android:id\/(?:aerr_close|aerr_wait)"/.test(xml);
 const same=b.status==='observed'&&a.status==='observed'&&b.identity===a.identity;
 const consistent=/^WINDOW MANAGER WINDOWS \(dumpsys window windows\)\s*$/m.test(narrow)&&(n.status==='absent'||n.status==='observed'&&n.identity===b.identity);
 const match=ui.packages.length===1&&ui.packages[0]===b.pkg;
 const qualified=same&&consistent&&match&&!anr;
 const nodes=xml.match(/<node\b[^>]*>/g)??[];
 const saves=nodes.filter(x=>/(?=[^>]*class="android.widget.Button")(?=[^>]*text="(?:Save|SAVE|Salvar|SALVAR)")(?=[^>]*resource-id="(?:android:id\/button1|[^\"]*:id\/action_menu_save)")/.test(x)&&/enabled="true"/.test(x)&&/clickable="true"/.test(x));
 const bound=saves.length===1?saves[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/):null;
 const exactName=expectedFile===null||nodes.some(x=>x.includes('text="'+expectedFile+'"')||x.includes('text="'+expectedFile.replace(/\.[^.]+$/,'')+'"'));
 const center=bound&&+bound[3]>+bound[1]&&+bound[4]>+bound[2]?[String((+bound[1]+ +bound[3])>>1),String((+bound[2]+ +bound[4])>>1)]:null;
 return {qualified,anr,foreground:qualified?b.pkg:null,ui:ui.kind,exactName,saveControls:saves.length,center:qualified&&ui.kind==='documents'&&exactName?center:null};
}
async function qualifiedWindow(expectedFile=null){const before=adb('shell','dumpsys','window'),narrow=adb('shell','dumpsys','window','windows'),xml=await freshPickerDump(),after=adb('shell','dumpsys','window');return {xml,...qualifySaveFocus(before,narrow,after,xml,pkg,expectedFile)};}
async function guardedSave({buttonName,expectedFile,key}){
 const pre=await qualifiedWindow();assert.equal(pre.foreground,pkg,'qualified app focus required before Save request');
 await click(buttonName);let observed=null;const journal=[];
 for(let i=0;i<5;i++){const w=await qualifiedWindow(expectedFile);const {xml,...proof}=w;journal.push(proof);writeFileSync(join(out,'media-ec04-save-focus-'+key+'.json'),JSON.stringify(journal,null,2));assert.equal(w.anr,false,'ANR blocks Save');if(w.center){observed=w;break;}await sleep(1000);}
 assert.ok(observed,'qualified exact native Save control required');writeFileSync(join(out,'media-ec04-save-focus-'+key+'.xml'),observed.xml);capture('android-ec04-save-focus-'+key+'.png');const final=await qualifiedWindow(expectedFile);assert.deepEqual(final.center,observed.center,'same qualified Save target immediately before tap');assert.ok(final.center);adb('shell','input','tap',...final.center);return final.xml;
}
function matchingNativePaths(expectedFile){const paths=[],dirs=new Set(adb('shell','ls','-1','/sdcard/').split('\n'));for(const dir of ['/sdcard/Download','/sdcard/Documents','/sdcard/Music','/sdcard/Movies']){if(!dirs.has(dir.slice('/sdcard/'.length)))continue;const x=adb('shell','find',dir,'-maxdepth','3','-type','f','-name',expectedFile);paths.push(...x.split('\n').filter(p=>p.startsWith(dir+'/')&&p.endsWith('/'+expectedFile)));}return paths;}
// END EC04 QUALIFIED SAVE GATE

function copyWitness(){return {serial:adb('get-serialno'),boot:adb('shell','cat','/proc/sys/kernel/random/boot_id'),pid:adb('shell','pidof',pkg)};}
function exactOffline(serial){const rows=adb('devices','-l').split('\n').filter(x=>/^emulator-\d+\s/.test(x));return rows.length===1&&rows[0].split(/\s+/)[0]===serial?rows[0].split(/\s+/)[1]:'unknown';}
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
  await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:seconds>4?2400000:240000});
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
   const witness=copyWitness();
   const expectedFile='PlanejaTech-video-'+completed.id+'.mp4';assert.deepEqual(matchingNativePaths(expectedFile),[],'fresh unique native filename');
   const picker=await guardedSave({buttonName:'Salvar cópia',expectedFile,key});
   assert.ok(picker.includes(expectedFile)||picker.includes(expectedFile.slice(0,-4)),'Exact native copy filename');writeFileSync(join(out,'media-ec04-android-'+key+'-picker.xml'),picker);
   await expect(panel().getByText('Cópia local salva.',{exact:true})).toBeVisible({timeout:30000});
   const found=await poll(()=>{const paths=[];for(const dir of ['/sdcard/Download','/sdcard/Documents','/sdcard/Music','/sdcard/Movies'])try{const matches=adb('shell','find',dir,'-maxdepth','3','-type','f','-name',expectedFile).split('\n').filter(p=>p.startsWith(dir+'/')&&p.endsWith('/'+expectedFile));paths.push(...matches);}catch{}if(paths.length!==1)return false;return paths[0];},120000);
   await expect(panel().getByRole('button',{name:'Salvar cópia',exact:true})).toBeEnabled({timeout:30000});
   const target=join(out,artifact),recoveryLog=join(out,'media-ec04-android-'+key+'-transport.json');
   const records=[];const record=message=>{records.push({message,at:new Date().toISOString()});writeFileSync(recoveryLog,JSON.stringify({witness,jobId:completed.id,snapshotHash:completed.snapshotHash,bytes:native.bytes,sha256:native.sha256,records},null,2));};
   record('application confirmed save; unique native path found');
   try{adb('pull',found,join(out,artifact));}catch(error){
    record('initial adb pull failed: '+String(error.status??'unknown'));
    // Preserve even a partial local read, never resave or overwrite the native destination.
    if(existsSync(target))renameSync(target,target+'.partial');
    const recovered=await recoverCompletedCopy({expected:witness,bytes:native.bytes,hash:native.sha256,io:{
     state:()=>exactOffline(witness.serial),reconnect:()=>adb('reconnect','offline'),
     waitOnline:()=>poll(()=>exactOffline(witness.serial)==='device',30000),
     witness:copyWitness,length:()=>Number(adb('shell','stat','-c','%s',found)),
     digest:()=>adb('shell','sha256sum',found).split(/\s+/)[0],
     read:()=>execFileSync('adb',['-s',witness.serial,'exec-out','cat',found],{timeout:60000,maxBuffer:native.bytes+1}),
     record
    }});
    writeFileSync(target,recovered);
   }
   const copied=readFileSync(target);assert.equal(copied.length,native.bytes);assert.equal(createHash('sha256').update(copied).digest('hex'),native.sha256);
   record('independent native bytes match original receipt');capture('android-ec04-'+key+'-copied.png');
  }
  await stop();await start();await nav('Estúdio Criativo');await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);await click('Vídeo');await panel().getByRole('button',{name:'Conferir vídeo guardado',exact:true}).click();await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:120000});assert.deepEqual(await api(endpoint,{action:'get',projectId:project.id}),accepted);
  const restored=await api(endpoint,{action:'status',jobId:completed.id});assert.equal(restored.result.sha256,native.sha256);
  async function originalHash(q){const hash=createHash('sha256');for(let offset=0;offset<q.bytes;offset+=128*1024){const length=Math.min(128*1024,q.bytes-offset),v=await api(assetPath,{action:'read',assetId:q.id,offset,length});assert.equal(v.offset,offset);const bytes=Buffer.from(v.data,'base64');assert.equal(bytes.length,length);hash.update(bytes);}return hash.digest('hex');}
  assert.equal(await originalHash(original),createHash('sha256').update(wave).digest('hex'));assert.equal(await originalHash(photo),createHash('sha256').update(imageBytes).digest('hex'));
  capture('android-ec04-'+key+'-reopened.png');writeFileSync(join(out,'media-ec04-android-'+key+'.json'),JSON.stringify({format:'mp4-avc-aac',artifact:save?artifact:null,jobId:completed.id,snapshotHash:completed.snapshotHash,revision:accepted.revision,native,preview,bytes:native.bytes,sha256:native.sha256,reopened:true,originalsPreserved:true},null,2));
 }


// Real own technical AVC/AAC fixture, no protected music or personal data.
async function nativeClipScenario(){
 const ep='/api/studio2',ap=ep+'/assets',id=()=>randomUUID(),title='Clipe próprio Android QA',fixture=Buffer.from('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um0+Z4fo/tHXKOi9U/MbT5nZJqQkvfPqHmHWcHm3IOxx0LxfW7HncdcJ+A8X39Joj3nrbqo+btmHUaamHP1JWAK89I6T/Mwmeph5vvjWkj8ef4fNuTPdPZciEeU3ni8EEQ5gsi5Lh2XJPVenkwA3l4pPDS4o0z/Tex8jZcjDgAAAAnEGBf//bdxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0wIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDE6MHgxMTEgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTAgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz02IGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTI0IHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAy2WIhAzxGKAAJPccAARN44AAntScnJycnJycnJycnJycnJycnJyddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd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','base64'),hash=createHash('sha256').update(fixture).digest('hex');
 const base=await api(ep,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title,age:'infantil-3',kind:'video',theme:'Cores',objectives:'Observar',scenes:[{id:id(),text:'Cores de papel',duration:2,background:'plain',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]}});
 await nav('Início');await nav('Estúdio Criativo');await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);
 const assets=()=>api(ap,{action:'list',projectId:base.id}),name='qa-clip-'+id()+'.mp4',localPath=join(out,name),sdPath='/sdcard/Download/'+name;
 writeFileSync(localPath,fixture);adb('shell','mkdir','-p','/sdcard/Download');adb('push',localPath,sdPath);adb('shell','am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+sdPath);
 const indexed=await poll(()=>adb('shell','content','query','--uri','content://media/external/video/media','--projection','_id:_display_name:mime_type').split('\n').find(x=>x.includes(name)&&x.includes('video/mp4')),30000);writeFileSync(join(out,'media-ec04-clip-index.txt'),indexed);
 await select('Autorização do clipe','own');await fill('Proveniência do clipe','Calibração fictícia própria não musical');
 const selectButton='Importar clipe da cena 1';
 await click(selectButton);await poll(async()=>classifyPickerWindow(await freshPickerDump(),pkg).kind==='documents',30000);
 let returned=false,backs=0;for(let i=0;i<=4;i++){const x=await freshPickerDump(),state=classifyPickerWindow(x,pkg);if(state.kind==='app'){returned=true;break;}assert.equal(state.kind,'documents');assert.ok(i<4);adb('shell','input','keyevent','4');backs++;await sleep(600);}
 assert.ok(returned&&backs>0);await text('Importação de clipe cancelada.');assert.deepEqual(await assets(),[]);
 await click(selectButton);
 const waitDocuments=predicate=>poll(async()=>{const x=await freshPickerDump();return classifyPickerWindow(x,pkg).kind==='documents'&&predicate(x)?x:false},30000);
 const nodes=x=>x.match(/<node\b[^>]*>/g)??[],active=node=>/enabled="true"/.test(node)&&(()=>{const b=node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);return b&&+b[3]>+b[1]&&+b[4]>+b[2]})();
 const tap=(x,predicate)=>{assert.equal(classifyPickerWindow(x,pkg).kind,'documents');const hits=nodes(x).filter(n=>predicate(n)&&active(n));assert.equal(hits.length,1);const b=hits[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);adb('shell','input','tap',String((+b[1]+ +b[3])>>1),String((+b[2]+ +b[4])>>1));};
 const drawer=x=>nodes(x).some(n=>/:id\/drawer_roots"/.test(n)&&active(n))&&nodes(x).some(n=>/:id\/roots_list"/.test(n)&&active(n));
 const file=n=>n.includes('text="'+name+'"')||n.includes('text="'+name.slice(0,-4)+'"')||n.includes('content-desc="'+name+',');
 const closedDrawer=x=>!nodes(x).some(n=>/:id\/(?:drawer_roots|roots_list)"/.test(n)&&active(n));
 const destination=x=>closedDrawer(x)&&nodes(x).some(n=>/:id\/header_title"/.test(n)&&/(?:text="Downloads"|text="Transferências"|text="Files in Downloads"|text="Arquivos em Transferências")/.test(n)&&active(n))&&nodes(x).filter(n=>file(n)&&active(n)).length===1;
 let picker=await waitDocuments(x=>destination(x)||drawer(x)||nodes(x).some(n=>/content-desc="(?:Show roots|Open navigation drawer|Mostrar raízes|Abrir menu de navegação)"/.test(n)&&active(n)));
 if(!destination(picker)){
  if(!drawer(picker)){tap(picker,n=>/content-desc="(?:Show roots|Open navigation drawer|Mostrar raízes|Abrir menu de navegação)"/.test(n));picker=await waitDocuments(drawer);}
  // Require two fresh stable root observations. A drawer animation/focus
  // change is not a successful root selection. One bounded root-only retap
  // is allowed if the exact same drawer/header/row is still observed.
  const stableDownloads=async(expected=null)=>{let previous=null;return waitDocuments(x=>{
   if(destination(x))return true;
   const row=drawer(x)?downloadsRootRow(x):null;if(!row||expected&&row.key!==expected){previous=null;return false;}
   const stable=previous===row.key;previous=row.key;return stable;
  });};
  const tapDownloadRow=x=>{assert.equal(classifyPickerWindow(x,pkg).kind,'documents');assert.ok(drawer(x));const row=downloadsRootRow(x);assert.ok(row,'Unique actual Downloads ListView row required');adb('shell','input','tap',...row.center.map(String));return row.key;};
  picker=await stableDownloads();
  if(!destination(picker)){
   writeFileSync(join(out,'media-ec04-clip-downloads-root.xml'),picker);const before=tapDownloadRow(picker);
   try{picker=await poll(async()=>{const x=await freshPickerDump();return classifyPickerWindow(x,pkg).kind==='documents'&&destination(x)?x:false},12000);}
   catch(error){
    const fresh=await freshPickerDump();
    if(classifyPickerWindow(fresh,pkg).kind==='documents'&&destination(fresh))picker=fresh;
    else if(classifyPickerWindow(fresh,pkg).kind==='documents'&&drawer(fresh)&&downloadsRootRow(fresh)?.key===before){
     picker=await stableDownloads(before);
     if(!destination(picker)){writeFileSync(join(out,'media-ec04-clip-downloads-root-retap.xml'),picker);assert.equal(downloadsRootRow(picker)?.key,before);tapDownloadRow(picker);picker=await waitDocuments(destination);}
    }else picker=await waitDocuments(destination);
   }
  }
 }
 writeFileSync(join(out,'media-ec04-clip-picker.xml'),picker);capture('android-ec04-clip-picker.png');tap(picker,file);
 await expect(page.getByText('Clipe pronto para revisão',{exact:true})).toBeVisible({timeout:180000});
 const raw=(await assets()).find(x=>x.kind==='clip'&&x.sha256===hash);assert.ok(raw);assert.equal(raw.bytes,fixture.length);
 const rawRead=await api(ap,{action:'read',assetId:raw.id,offset:0,length:fixture.length});assert.deepEqual(Buffer.from(rawRead.data,'base64'),fixture);
 await select('Áudio original do clipe da cena 1','mix');await fill('Início do clipe da cena 1 (ms)','0');await click('Usar clipe nesta cena 1');await click('Guardar rascunho');await text('Rascunho guardado.');
 await label('Conferi o projeto para uso pedagógico').check();await click('Confirmar revisão');await click('Vídeo');
 const panel=()=>page.getByRole('region',{name:'Vídeo do projeto',exact:true});
 const compose=async(seconds,mode)=>{
  const accepted=await api(ep,{action:'get',projectId:base.id});assert.equal(accepted.draft.scenes[0].clipAssetId,raw.id);assert.equal(accepted.draft.scenes[0].clipAudio,mode);assert.equal(accepted.reviewed,true);
  await panel().getByLabel('Resolução do vídeo',{exact:true}).selectOption('720p');await panel().getByLabel('Formato do vídeo',{exact:true}).selectOption('mp4-avc-aac');
  await page.evaluate(()=>{window.qaClipReceipt=null;const listener=({detail:d})=>{if(d?.state!=='encoded')return;window.qaClipReceipt=d;window.removeEventListener('planeja-android-studio-video',listener);};window.addEventListener('planeja-android-studio-video',listener);});
  await click('Compor vídeo');await expect(panel().getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:240000});
  const receipt=await page.evaluate(()=>window.qaClipReceipt);assert.ok(receipt);assert.equal(receipt.videoDecodedFrames,seconds*24);assert.ok(mode==='mix'?receipt.audioRms>.01:receipt.audioPeak<.001);
  const v=panel().locator('video');await expect.poll(()=>v.evaluate(x=>x.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);
  await v.evaluate(el=>{const c=document.createElement('canvas');c.width=8;c.height=8;const ctx=c.getContext('2d',{willReadFrequently:true}),q=[],timer=setInterval(()=>{if(el.paused||el.ended)return;ctx.drawImage(el,0,0,8,8);const b=ctx.getImageData(0,0,8,8).data;const mean=k=>Array.from(b).filter((_,i)=>i%4===k).reduce((a,v)=>a+v,0)/64;q.push({t:el.currentTime,red:mean(0),blue:mean(2)})},25);window.qaClipPixels={q,stop:()=>clearInterval(timer)}});
  await click('Reproduzir prévia');await expect.poll(()=>v.evaluate(x=>x.ended),{timeout:15000}).toBe(true);
  const pixels=await page.evaluate(()=>{const {q,stop}=window.qaClipPixels;stop();delete window.qaClipPixels;return q});assert.ok(pixels.length>3);if(mode==='mix')assert.ok(pixels.some(x=>x.t>.2&&x.t<.8&&x.red-x.blue>80)&&pixels.some(x=>x.t>1.2&&x.t<1.8&&x.blue-x.red>80));else assert.ok(pixels.filter(x=>x.t>.2&&x.t<.8).some(x=>x.blue-x.red>80));
  const jobs=await api(ep,{action:'jobs',projectId:base.id,limit:10}),job=jobs.find(x=>x.status==='completed'&&x.result.sha256===receipt.sha256);assert.ok(job);
  // Exact fixture, reviewed revision and completed backend snapshot travel with this native copy receipt.
  assert.equal(job.projectId,base.id);assert.equal(job.revision,accepted.revision);assert.match(job.snapshotHash,/^[a-f0-9]{64}$/);
  const linkedJob=await api(ep,{action:'status',jobId:job.id});assert.equal(linkedJob.status,'completed');assert.equal(linkedJob.snapshotHash,job.snapshotHash);assert.equal(linkedJob.revision,accepted.revision);assert.deepEqual(linkedJob.result,job.result);
  assert.deepEqual(linkedJob.snapshot.draft,accepted.draft);assert.equal(linkedJob.snapshot.durationMs,seconds*1000);assert.equal(createHash('sha256').update(JSON.stringify(linkedJob.snapshot)).digest('hex'),job.snapshotHash);
  const linkedOriginal=linkedJob.snapshot.assets.find(x=>x.id===raw.id&&x.kind==='clip');assert.ok(linkedOriginal);assert.equal(linkedOriginal.sha256,hash);assert.equal(linkedOriginal.bytes,fixture.length);
  assert.equal(job.result.sha256,receipt.sha256);assert.equal(job.result.bytes,receipt.bytes);assert.equal(job.result.frameCount,receipt.videoDecodedFrames);
  // Actual destination-provider copy: unique filename and exact original result bytes.
  await click('Salvar cópia');const savePicker=await waitDocuments(x=>true);
  const expectedFile='PlanejaTech-video-'+job.id+'.mp4';assert.ok(savePicker.includes(expectedFile)||savePicker.includes(expectedFile.slice(0,-4)));
  capture('android-ec04-clip-'+mode+'-save-picker.png');
  tap(savePicker,n=>/(?=[^>]*class="android.widget.Button")(?=[^>]*text="(?:Save|SAVE|Salvar|SALVAR)")(?=[^>]*resource-id="(?:android:id\/button1|[^"]*:id\/action_menu_save)")/.test(n));
  await expect(panel().getByText('Cópia local salva.',{exact:true})).toBeVisible({timeout:30000});
  const found=await poll(()=>{const paths=[];for(const dir of ['/sdcard/Download','/sdcard/Documents','/sdcard/Music','/sdcard/Movies'])try{paths.push(...adb('shell','find',dir,'-maxdepth','3','-type','f','-name',expectedFile).split('\n').filter(path=>path.startsWith(dir+'/')&&path.endsWith('/'+expectedFile)));}catch{}return paths.length===1?paths[0]:false;},120000);
  const copyPath=join(out,'media-ec04-clip-'+mode+'.mp4');adb('pull',found,copyPath);const copied=readFileSync(copyPath);assert.equal(copied.length,receipt.bytes);assert.equal(createHash('sha256').update(copied).digest('hex'),receipt.sha256);
  capture('android-ec04-clip-'+mode+'-preview.png');writeFileSync(join(out,'media-ec04-clip-'+mode+'.json'),JSON.stringify({hash:receipt.sha256,frames:receipt.videoDecodedFrames,rms:receipt.audioRms,peak:receipt.audioPeak,pixels,original:hash,jobId:job.id,snapshotHash:job.snapshotHash,revision:accepted.revision,originalBytes:linkedOriginal.bytes,outputBytes:copied.length,format:job.result.format,artifact:'media-ec04-clip-'+mode+'.mp4'},null,2));
  return accepted;
 };
 const accepted=await compose(2,'mix');
 // Reopen the same original via library and intentionally mute a distinct revision.
 await stop();await start();await nav('Estúdio Criativo');await click('Estúdio Criativo 2.2');await click('Biblioteca de projetos');await click('Abrir '+title);
 const after=await api(ep,{action:'get',projectId:base.id});assert.deepEqual(after,accepted);
 await page.getByRole('combobox',{name:'Conferir clipe guardado da cena 1',exact:true}).selectOption(raw.id);await text('Clipe pronto para revisão');await select('Áudio original do clipe da cena 1','silent');await fill('Início do clipe da cena 1 (ms)','1000');await fill('Duração da cena 1 (s)','1');await click('Usar clipe nesta cena 1');
 await click('Guardar rascunho');await text('Rascunho guardado.');await label('Conferi o projeto para uso pedagógico').check();await click('Confirmar revisão');await click('Vídeo');await compose(1,'silent');
 const reread=await api(ap,{action:'read',assetId:raw.id,offset:0,length:fixture.length});assert.deepEqual(Buffer.from(reread.data,'base64'),fixture);
}

try{
 adb('install','-r',apk);adb('shell','pm','clear',pkg);adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');await start();
 if(process.env.PLANEJA_EC04_LEGACY_ONLY==='1'){
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(adb('shell','getprop','ro.kernel.qemu'),'1');
  const proof=JSON.parse(adb('shell','run-as',pkg,'cat','no_backup/qa-proof.json'));assert.equal(proof.runtime,'v24.24.0');assert.equal(proof.platform,'android');assert.equal(proof.live,false);assert.equal(proof.vaultVerified,true);
  results.mode='ec04-legacy-only';results.product_e2e='NOT_RUN';results.formal_gate='NOT_RUN';results.release=false;
  await scenario('perfil fictício da execução legacy independente',async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await fill('Nome completo para os documentos','Professora QA Fictícia');await fill('Como prefere ser chamado(a)','Professora QA');await click('Salvar perfil');await expect(button('Começar planejamento')).toBeEnabled();});
 await scenario('ateliê: edição animada, revisão e exportação de vídeo local',async()=>{
  await nav('Estúdio Criativo');await click('Vídeos animados');await click('Começar do zero');await fill('Título do filme','Filme Android QA');await fill('Texto da cena','Amizade QA');await select('Duração','1');await click('Adicionar cena');await fill('Texto da cena','Brincar juntos QA');await select('Duração','1');await click('Mover cena para cima');
  await click('Sugerir roteiro');await click('Pedir nova proposta');await expect(label('Texto da cena')).toHaveValue('Brincar juntos QA');await click('Recusar proposta');await click('Salvar projeto');await expect(page.locator('.film-export [role=status]')).toContainText('Projeto guardado');await label('Conferi o filme para uso pedagógico').check();await click('Confirmar revisão');await expect(button('Exportar vídeo')).toBeEnabled();
  await click('Exportar vídeo');const movie=page.locator('.film-export video');await expect(movie).toBeVisible({timeout:30000});await expect.poll(()=>movie.evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);assert.ok(await movie.evaluate(v=>v.videoWidth===640&&v.videoHeight===360));capture('android-filme.png');
  const legacyBytes=await page.locator('.film-export video').evaluate(async v=>{const r=await fetch(v.currentSrc||v.src),b=await r.blob();return {bytes:b.size,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''),mime:b.type};});
  assert.ok(legacyBytes.bytes>0&&/^video\/(?:webm|mp4)(?:;|$)/.test(legacyBytes.mime));const legacyFile='Filme-Android-QA.'+(legacyBytes.mime.startsWith('video/webm')?'webm':'mp4');assert.deepEqual(matchingNativePaths(legacyFile),[]);
  await guardedSave({buttonName:'Salvar arquivo de vídeo',expectedFile:legacyFile,key:'legacy'});await expect(page.locator('.film-export [role=status]')).toContainText('Vídeo salvo',{timeout:30000});
  const legacyPath=await poll(()=>{const paths=matchingNativePaths(legacyFile);assert.ok(paths.length<=1);return paths[0]||false},120000);const legacyTarget=join(out,'media-ec04-legacy-'+legacyFile);adb('pull',legacyPath,legacyTarget);const copiedLegacy=readFileSync(legacyTarget);assert.equal(copiedLegacy.length,legacyBytes.bytes);assert.equal(createHash('sha256').update(copiedLegacy).digest('hex'),legacyBytes.sha256);
  writeFileSync(join(out,'media-ec04-legacy-proof.json'),JSON.stringify({...legacyBytes,artifact:'media-ec04-legacy-'+legacyFile,saved:true,reopened:false},null,2));
  await stop();await start();await nav('Estúdio Criativo');await click('Vídeos animados');await click('Abrir Filme Android QA');await expect(label('Texto da cena')).toHaveValue('Brincar juntos QA');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.equal(adb('shell','sha256sum',legacyPath).split(/\s+/)[0],legacyBytes.sha256);writeFileSync(join(out,'media-ec04-legacy-proof.json'),JSON.stringify({...legacyBytes,artifact:'media-ec04-legacy-'+legacyFile,saved:true,reopened:true,reopenScope:"legacy-project-and-native-file-hash"},null,2));
 });
  results.longNative={status:'not_run',reason:'Legacy-only diagnostic'};
 }else if(process.env.PLANEJA_EC04_CLIP_ONLY==='1'){
  results.mode='ec04-native-clip-only';
  await scenario('perfil fictício da execução de clipes independente',async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await fill('Nome completo para os documentos','Professora QA Fictícia');await fill('Como prefere ser chamado(a)','Professora QA');await click('Salvar perfil');await expect(button('Começar planejamento')).toBeEnabled();});
  await scenario('EC04: clipe próprio, seletor nativo, mix, trim silencioso e original preservado',nativeClipScenario);
  results.longNative={status:'not_run',reason:'Diagnóstico isolado de clipe; não substitui suíte instalada'};
 }else if(process.env.PLANEJA_EC04_NATIVE_LONG_ONLY==='1'){
  results.mode='ec04-native-long-only';
  await scenario('perfil fictício da execução longa independente',async()=>{await expect(page.getByRole('heading',{name:'Cadastre seu perfil'})).toBeVisible();await fill('Nome completo para os documentos','Professora QA Fictícia');await fill('Como prefere ser chamado(a)','Professora QA');await click('Salvar perfil');await expect(button('Começar planejamento')).toBeEnabled();});
  const shard=process.env.PLANEJA_EC04_NATIVE_LONG_SHARD??'all';assert.ok(['all','1080p-short','720p-180s'].includes(shard));
  if(shard!=='720p-180s')await scenario('EC04: resolução Android 1080p curta comprovada',()=>nativeVideoScenario({title:'Vídeo EC04 Android 1080p QA',profile:'1080p',width:1920,height:1080,scenes:[2,2],seconds:4,key:'1080p-short'}));
  if(shard!=='1080p-short')await scenario('EC04: Android 720p real 24 cenas / 180s',()=>nativeVideoScenario({title:'Vídeo EC04 Android 180s QA',profile:'720p',width:1280,height:720,scenes:Array.from({length:24},(_,i)=>i%2?8:7),seconds:180,key:'720p-180s'}));
  results.longNative=shard==='1080p-short'?{status:'not_run',reason:'180s proof requires its own actual shard',short1080p:'passed',independentDecode:'pending'}:{status:'passed',profile:'720p',scenes:24,seconds:180,short1080p:shard==='all'?'passed':'not_run',independentDecode:'pending'};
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
  const legacyBytes=await page.locator('.film-export video').evaluate(async v=>{const r=await fetch(v.currentSrc||v.src),b=await r.blob();return {bytes:b.size,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''),mime:b.type};});
  assert.ok(legacyBytes.bytes>0&&/^video\/(?:webm|mp4)(?:;|$)/.test(legacyBytes.mime));const legacyFile='Filme-Android-QA.'+(legacyBytes.mime.startsWith('video/webm')?'webm':'mp4');assert.deepEqual(matchingNativePaths(legacyFile),[]);
  await guardedSave({buttonName:'Salvar arquivo de vídeo',expectedFile:legacyFile,key:'legacy'});await expect(page.locator('.film-export [role=status]')).toContainText('Vídeo salvo',{timeout:30000});
  const legacyPath=await poll(()=>{const paths=matchingNativePaths(legacyFile);assert.ok(paths.length<=1);return paths[0]||false},120000);const legacyTarget=join(out,'media-ec04-legacy-'+legacyFile);adb('pull',legacyPath,legacyTarget);const copiedLegacy=readFileSync(legacyTarget);assert.equal(copiedLegacy.length,legacyBytes.bytes);assert.equal(createHash('sha256').update(copiedLegacy).digest('hex'),legacyBytes.sha256);
  writeFileSync(join(out,'media-ec04-legacy-proof.json'),JSON.stringify({...legacyBytes,artifact:'media-ec04-legacy-'+legacyFile,saved:true,reopened:false},null,2));
  await stop();await start();await nav('Estúdio Criativo');await click('Vídeos animados');await click('Abrir Filme Android QA');await expect(label('Texto da cena')).toHaveValue('Brincar juntos QA');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.equal(adb('shell','sha256sum',legacyPath).split(/\s+/)[0],legacyBytes.sha256);writeFileSync(join(out,'media-ec04-legacy-proof.json'),JSON.stringify({...legacyBytes,artifact:'media-ec04-legacy-'+legacyFile,saved:true,reopened:true},null,2));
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
