// EC04 oracle, contrato de bridge aprovado para congelamento.
// A fixture simula SOMENTE a recepção Android/ack; não simula vídeo válido.
// A prova nativa real continua obrigatória nos executores Android/Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {allowedDownload} from '../desktop/policy.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const width=1280,height=720,fps=24,frameBytes=width*height*4,maxChunk=256*1024;
const solid=Uint8Array.from({length:frameBytes},(_,i)=>i%4===3?255:28);
const samples=new Int16Array(48000);for(let i=0;i<samples.length;i++)samples[i]=i%48<24?4000:-4000;
// Proposed interface: one scoped job, exact snapshot, lazy frames and mono PCM.
// Fixture ack only, no native resource acquisition, save path or fake output.
function installBridge(t,{fault=null,controller=null}={}){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),window=new EventTarget(),calls=[],closed=[];
 const pending=new Map();let chunks=0;
 const send=detail=>queueMicrotask(()=>window.dispatchEvent(new CustomEvent('planeja-android-studio-video',{detail})));
 window.PlanejaAndroid={
  startStudioVideo(id,metadata){assert.equal(typeof metadata,'string');calls.push({type:'start',id,metadata:JSON.parse(metadata)});send({id,state:'ready'});},
  writeStudioVideoFrame(id,index,offset,data){const b=Buffer.from(data,'base64');assert.ok(b.length>0&&b.length<=maxChunk);assert.equal(b.toString('base64'),data);
   const f=pending.get(index)??{offset:0,hash:createHash('sha256')};assert.equal(offset,f.offset);f.hash.update(b);f.offset+=b.length;pending.set(index,f);
   calls.push({type:'frame',id,index,offset,size:b.length});chunks++;
   if(fault==='cancel'&&chunks===3){controller.abort();return;}
   if(fault==='wrong-ack'&&chunks===2)send({id,state:'frame-ack',index,offset:f.offset+1});
   else if(fault==='wrong-id'&&chunks===2){send({id:randomUUID(),state:'frame-ack',index,offset:f.offset});send({id,state:'failed'});}
   else send({id,state:'frame-ack',index,offset:f.offset});
  },
  writeStudioVideoAudio(id,offset,data){const b=Buffer.from(data,'base64');assert.ok(b.length>0&&b.length<=maxChunk&&b.length%2===0);assert.equal(b.toString('base64'),data);
   calls.push({type:'audio',id,offset,size:b.length,hash:sha(b)});send({id,state:'audio-ack',offset:offset+b.length});},
  finishStudioVideo(id){calls.push({type:'finish',id});if(fault==='malformed-encoded')send({id,state:'encoded',format:'mp4-avc-aac',bytes:0,sha256:'bad',width,height,frameCount:24,durationMs:1000});else if(fault==='wrong-output-ack')send({id,state:'encoded',format:'mp4-avc-aac',bytes:16,sha256:'1'.repeat(64),width,height,frameCount:24,durationMs:1000});else send({id,state:'failed',reason:'fixture_encoder_failure'});},
  readStudioVideo(id,offset,length){calls.push({type:'read',id,offset,length});send({id,state:'result-chunk',offset:offset+1,data:Buffer.alloc(length).toString('base64')});},
  closeStudioVideo(id){calls.push({type:'close',id});},
  cancelStudioVideo(id){closed.push(id);}
 };
 Object.defineProperty(globalThis,'window',{configurable:true,value:window});
 t.after(()=>previous?Object.defineProperty(globalThis,'window',previous):delete globalThis.window);
 return {calls,closed,pending};
}
const metadata=()=>({jobId:randomUUID(),attemptId:randomUUID(),snapshotHash:'1'.repeat(64),width,height,fps,frameCount:24,sampleRate:48000,channels:1,audioFrames:48000,format:'mp4-avc-aac'});
const getFrame=async i=>{const b=solid.slice();b[0]=i;return b;};
const getAudio=async(offset,count)=>new Uint8Array(samples.buffer,samples.byteOffset+offset*2,count*2);
async function run(opts){const {encodeNativeVideo}=await import('../frontend/src/studio2/video-native.mjs');return encodeNativeVideo(opts);}
test('transporte Android em 24 quadros reais RGBA e PCM bounded: ACK exato, falha do encoder nunca vira arquivo',async t=>{
 const bridge=installBridge(t),m=metadata();
 await assert.rejects(run({metadata:m,getFrame,getAudio}),/falh|codific|indispon/i);
 assert.equal(bridge.calls.filter(x=>x.type==='start').length,1);
 assert.equal(bridge.calls.filter(x=>x.type==='finish').length,1);
 assert.equal(bridge.pending.size,24);
 for(let i=0;i<24;i++){const q=bridge.pending.get(i);assert.equal(q.offset,frameBytes);assert.equal(q.hash.digest('hex'),sha(await getFrame(i)));}
 const audio=bridge.calls.filter(x=>x.type==='audio');assert.ok(audio.length>0);
 let offset=0;for(const q of audio){assert.equal(q.offset,offset);assert.equal(q.hash,sha(new Uint8Array(samples.buffer,offset,q.size)));offset+=q.size;}assert.equal(offset,samples.byteLength);
 assert.ok(bridge.calls.every(x=>x.id===m.attemptId));assert.deepEqual(bridge.closed,[m.attemptId]);
});
for(const fault of ['wrong-ack','wrong-id','cancel'])test('falha de transporte '+fault+' cancela uma única vez, não conclui nem continua enviando quadros',async t=>{
 const controller=new AbortController(),bridge=installBridge(t,{fault,controller}),m=metadata();
 await assert.rejects(run({metadata:m,getFrame,getAudio,signal:controller.signal}));
 assert.equal(bridge.calls.filter(x=>x.type==='finish').length,0);
 assert.ok(bridge.calls.filter(x=>x.type==='frame').length<=3);
 assert.deepEqual(bridge.closed,[m.attemptId]);
});
test('resolução, volume de quadros e duração inválidos rejeitados antes de adquirir handle',async t=>{
 const bridge=installBridge(t);
 for(const extra of [{width:8192},{height:719},{frameCount:4321},{audioFrames:8640001},{format:'video/mp4'},{path:'../out.mp4'}]){
  await assert.rejects(run({metadata:{...metadata(),...extra},getFrame,getAudio}));}
 assert.deepEqual(bridge.calls,[]);assert.deepEqual(bridge.closed,[]);
});
test('política desktop existente mantém blob local, MIME/extensão e nomes simples; formato novo não libera navegação/caminho',()=>{
 const o='http://127.0.0.1:44001',b='blob:'+o+'/test';
 assert.equal(allowedDownload(b,'calibracao.mp4',o,'video/mp4'),true);
 for(const [url,name,type] of [[b,'../x.mp4','video/mp4'],[b,'x.mp4','video/webm'],['blob:https://exemplo.invalid/x','x.mp4','video/mp4'],[b,'x.exe','video/mp4'],[b,'x.mp4','application/octet-stream']]){
  assert.equal(allowedDownload(url,name,o,type),false);}
});

// Historical finalization error boundary; synthetic events, not codec evidence.
const {exportAnimation}=await import('../frontend/src/animation-export.mjs');
const scene={text:'Amizade QA',background:'forest',character:'fox',motion:'walk',duration:1};
function mockHost({chunk='valid',decode='ok'}={}){
 const descriptor=new Map(['document','HTMLCanvasElement','MediaRecorder'].map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 const state={events:[],tracks:[],videos:[],canvas:null};
 const validHeader=new Uint8Array([0x1a,0x45,0xdf,0xa3,0x9f,0x42,0x82,0x84,0x77,0x65,0x62,0x6d,0,0,0,0]);
 const track={kind:'video',readyState:'live',stop(){state.events.push('track.stop');this.readyState='ended'}};
 state.tracks.push(track);
 const ctx=new Proxy({measureText(v){return {width:String(v).length*12}},createLinearGradient(){return {addColorStop(){}}}},{get(t,k){return k in t?t[k]:()=>{};}});
 class Canvas{
  constructor(){this.width=0;this.height=0;state.canvas=this}
  getContext(){return ctx}
  captureStream(){return {getTracks:()=>[track],getVideoTracks:()=>[track],getAudioTracks:()=>[]}}
 }
 class Recorder extends EventTarget{
  static isTypeSupported(m){return m==='video/webm;codecs=vp8'}
  constructor(){super();this.state='inactive';this.mimeType='video/webm;codecs=vp8'}
  start(){this.state='recording';state.events.push('recorder.start')}
  stop(){if(this.state==='inactive')throw Error('already stopped');this.state='inactive';state.events.push('recorder.stop');
   queueMicrotask(()=>{
    const bytes=chunk==='empty'?new Uint8Array():chunk==='invalid'?new Uint8Array(32):validHeader;
    const e=new Event('dataavailable');Object.defineProperty(e,'data',{value:new Blob([bytes],{type:this.mimeType})});state.events.push('dataavailable:'+bytes.length);this.dispatchEvent(e);
    state.events.push('stop.event');this.dispatchEvent(new Event('stop'));
   })
  }
 }
 class Video extends EventTarget{
  constructor(){super();this.videoWidth=640;this.videoHeight=360;this.duration=1;this.readyState=0;this.src='';state.videos.push(this)}
  pause(){state.events.push('video.pause')}
  removeAttribute(k){if(k==='src')this.src=''}
  load(){if(!this.src){state.events.push('video.clear');return}
   state.events.push('video.load');queueMicrotask(()=>{
    if(decode==='error'){state.events.push('video.error');this.dispatchEvent(new Event('error'));return}
    if(decode==='zero')this.duration=0;if(decode==='nan')this.duration=NaN;if(decode==='wrong-duration')this.duration=2.5;if(decode==='wrong-size')this.videoWidth=320;if(decode==='infinite')this.duration=Infinity;
    this.readyState=2;state.events.push('loadeddata');this.dispatchEvent(new Event('loadeddata'));
   })
  }
 }
 const doc=new EventTarget();Object.assign(doc,{hidden:false,createElement(tag){return tag==='canvas'?new Canvas():tag==='video'?new Video():(()=>{throw Error('unexpected element')})()}});
 for(const [key,value] of Object.entries({document:doc,HTMLCanvasElement:Canvas,MediaRecorder:Recorder}))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 return {state,restore(){for(const [key,d] of descriptor)if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key]}};
}
for(const x of [
 {label:'final valid chunk + loadeddata',decode:'ok',success:true},
 {label:'streaming duration Infinity with valid loadeddata',decode:'infinite',success:true},
 {label:'empty final chunk',chunk:'empty',error:/interrompida antes/i,video:false},
 {label:'invalid WebM signature',chunk:'invalid',error:/cabeçalho WebM/i,video:false},
 {label:'loadeddata reports zero duration',decode:'zero',error:/reproduzir/i,video:true},
 {label:'loadeddata reports NaN duration',decode:'nan',error:/reproduzir/i,video:true},
 {label:'loadeddata reports wrong duration',decode:'wrong-duration',error:/reproduzir/i,video:true},
 {label:'loadeddata reports wrong dimensions',decode:'wrong-size',error:/reproduzir/i,video:true},
 {label:'decoder error event',decode:'error',error:/reproduzir/i,video:true},
])test('legacy finalization simulated boundary: '+x.label,async()=>{
 const h=mockHost(x),progress=[];
 try{
  const done=exportAnimation([scene],{onProgress:p=>progress.push(p)});
  if(x.success){const b=await done;assert.equal(b.size,16);assert.equal(progress.at(-1),1);assert.equal(h.state.videos.length,1)}
  else{await assert.rejects(done,x.error);assert.equal(progress.at(-1),.98);assert.equal(progress.includes(1),false);assert.equal(h.state.videos.length,x.video?1:0)}
  assert.equal(h.state.tracks[0].readyState,'ended');assert.equal(h.state.canvas.width,1);assert.equal(h.state.canvas.height,1);
  assert.ok(h.state.events.indexOf('recorder.stop')<h.state.events.indexOf('stop.event'));
  assert.ok(h.state.events.some(e=>e.startsWith('dataavailable:')));
  if(h.state.videos.length){assert.ok(h.state.events.indexOf('track.stop')<h.state.events.indexOf('video.load'));assert.equal(h.state.videos[0].src,'')}
 }finally{h.restore()}
});

for(const fault of ['malformed-encoded','wrong-output-ack'])test('resultado nativo '+fault+' nunca entrega bytes ou sucesso forjado',async t=>{
 const bridge=installBridge(t,{fault}),m=metadata(),accepted=[],chunks=[];
 await assert.rejects(run({metadata:m,getFrame,getAudio,onEncoded:async meta=>accepted.push(meta),onChunk:async q=>chunks.push(q)}));
 assert.equal(chunks.length,0);assert.deepEqual(bridge.closed,[m.attemptId]);assert.equal(bridge.calls.filter(x=>x.type==='close').length,0);
 if(fault==='malformed-encoded')assert.equal(accepted.length,0);
 else{assert.equal(accepted.length,1);assert.equal(bridge.calls.filter(x=>x.type==='read').length,1);assert.ok(bridge.calls.find(x=>x.type==='read').length<=128*1024);}
});

// Regression from the real Android cancellation route: one activity request
// code per native operation. Source check is supplemental, not native proof.
test('picker request codes unique for clip import and every existing Android route',async()=>{
 const {readFile}=await import('node:fs/promises'),base=new URL('../android/app/src/main/java/br/com/planejatech/homologacao/',import.meta.url);
 const activity=await readFile(new URL('MainActivity.java',base),'utf8'),bridge=await readFile(new URL('StudioVideoBridge.java',base),'utf8');
 const names=['SAVE','IMPORT_ART','SAVE_VIDEO','IMPORT_STUDIO_PNG','IMPORT_STUDIO_WAV','STUDIO_MIC_PERMISSION','IMPORT_STUDIO_CLIP'];
 const values=names.map(name=>{const m=activity.match(new RegExp('\\b'+name+'=(\\d+)'));assert.ok(m,name);return Number(m[1]);});
 const media=bridge.match(/\bSAVE_REQUEST=(\d+)/);assert.ok(media);values.push(Number(media[1]));
 assert.equal(new Set(values).size,values.length,'native activity result routes must have distinct codes');
});

// Supplemental regression for the observed real AAC priming packet at -21333us.
// The native E2E fixture remains unmodified and observes actual decoding.
test('AAC priming is explicitly confined to MP4 source clip decoding, not export verification',async()=>{
 const {readFile}=await import('node:fs/promises'),base=new URL('../android/app/src/main/java/br/com/planejatech/homologacao/',import.meta.url);
 const composer=await readFile(new URL('StudioVideoComposer.java',base),'utf8');
 assert.match(composer,/decodeTrack\(f,at,false,w,h,ch,frames,cancel,"video\/mp4"\.equals\(mime\)\)/,'MP4 source audio must opt into bounded priming');
 assert.match(composer,/decodeTrack\(file,track,video,width,height,channels,wantedFrames,cancel,false\)/,'default export and WebM decoder stays strict');
 assert.match(composer,/StudioClipPriming\.allowLeading\(sourceAacPriming,lastInput,pts\)/);
 assert.match(composer,/StudioClipPriming\.follows\(primingInput,lastInput,pts\)/);
 assert.match(composer,/StudioClipPriming\.allowOutput\(sourceAacPriming,primingInput,primingOutput,lastDecoded,info\.presentationTimeUs\)/);
 assert.match(composer,/StudioClipPriming\.validSamples\(info\.size\/align\)/);
 assert.match(composer,/if\(!negativePriming\)\{r\.peak=/,'negative priming is validated but not counted as playable PCM');
 assert.match(composer,/if\(!negativePriming\)\{r\.frames\+=info\.size\/align/);
});

// Supplemental presentation fence regression: exact actual frame is required.
import {createPresentationFence} from '../frontend/src/studio2/clip-presentation-fence.mjs';
class ClipFenceVideo extends EventTarget{
 readyState=4;seeking=false;duration=2;time=0;next=0;callbacks=new Map();
 get currentTime(){return this.time}set currentTime(x){this.time=x;this.seeking=true}
 requestVideoFrameCallback(cb){this.callbacks.set(++this.next,cb);return this.next}
 cancelVideoFrameCallback(id){this.callbacks.delete(id)}
 frame(t){const q=[...this.callbacks];this.callbacks.clear();for(const [,cb] of q)cb(0,{mediaTime:t})}
 seeked(){this.seeking=false;this.dispatchEvent(new Event('seeked'))}
}
const clipFenceTick=()=>new Promise(r=>setTimeout(r,0));
test('actual stale callback and seeked cannot release exact boundary',async()=>{
 const v=new ClipFenceVideo(),f=createPresentationFence(v,{timeoutMs:100});let complete=false;const promise=f.seek(1).then(()=>complete=true);
 v.seeked();v.frame(23/24);await clipFenceTick();assert.equal(complete,false);
 v.frame(1);await promise;assert.equal(complete,true);assert.equal(v.callbacks.size,0);
});
test('correct callback before seeked waits for event; stale latest invalidates it',async()=>{
 const v=new ClipFenceVideo(),f=createPresentationFence(v,{timeoutMs:100});let complete=false;const p=f.seek(1).then(()=>complete=true);
 v.frame(1);await clipFenceTick();assert.equal(complete,false);
 v.frame(23/24);v.seeked();await clipFenceTick();assert.equal(complete,false);
 v.frame(1);await p;assert.ok(complete);
});
test('same frame reused only after genuine presentation; off-grid within CFR frame',async()=>{
 const v=new ClipFenceVideo(),f=createPresentationFence(v,{timeoutMs:100});const p=f.seek(1.010);v.seeked();v.frame(1);await p;
 await f.seek(1.020);assert.equal(v.currentTime,1.010);assert.equal(v.callbacks.size,0);
 const next=f.seek(25/24);v.seeked();v.frame(1);const observed=assert.rejects(next,/Quadro/);await observed;
});
test('abort and timeout unregister all observation',async()=>{
 const v=new ClipFenceVideo(),a=new AbortController(),f=createPresentationFence(v,{signal:a.signal,timeoutMs:50});const p=f.seek(1);a.abort();await assert.rejects(p,{name:'AbortError'});assert.equal(v.callbacks.size,0);
 const w=new ClipFenceVideo(),g=createPresentationFence(w,{timeoutMs:15});const q=g.seek(1);w.seeked();w.frame(23/24);await assert.rejects(q,/Quadro/);assert.equal(w.callbacks.size,0);
});
test('unavailable or off-grid/VFR frame fails closed',async()=>{
 const v=new ClipFenceVideo();v.requestVideoFrameCallback=undefined;assert.throws(()=>createPresentationFence(v),/apresentação/);
 const w=new ClipFenceVideo(),f=createPresentationFence(w,{timeoutMs:15});const p=f.seek(1);w.seeked();w.frame(.98);await assert.rejects(p,/Quadro/);
});
