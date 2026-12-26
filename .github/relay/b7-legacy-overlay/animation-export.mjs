import {b7Diag} from './b7-legacy-diagnostic.mjs';
// Video capture is intentionally local and silent. A MIME candidate is only a
// hint; encoded bytes and actual browser decoding must succeed before offering
// a copy. Encoder resources stay bounded and are released on every exit.
import {ANIMATION_WIDTH,ANIMATION_HEIGHT,drawScene,sceneFrameAt} from './animation-render.mjs';
const MAX_BYTES=16*1024*1024, MAX_DURATION=60, FPS=24, BITRATE=1_200_000;
const MIME_TYPES=['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm','video/mp4;codecs=avc1.42001E','video/mp4'];
const BACKGROUNDS=new Set(['forest','sky','classroom','garden','sea']),CHARACTERS=new Set(['fox','owl','turtle','bird','butterfly','none']),MOTIONS=new Set(['still','float','walk','pop']);
const abortError=()=>new DOMException('Exportação cancelada.','AbortError');
const checkAbort=signal=>{if(signal?.aborted)throw abortError()};
function mimeBase(type){return typeof type==='string'?type.toLowerCase().split(';')[0].trim():''}
function videoFormat(type){const value=mimeBase(type);if(value!=='video/webm'&&value!=='video/mp4')throw Error('Formato de vídeo não suportado.');return value}
export function checkAnimationScenes(scenes){
 if(!Array.isArray(scenes)||scenes.length<1||scenes.length>12)throw Error('Use de 1 a 12 cenas.');
 let total=0;
 for(const scene of scenes){
  if(!scene||typeof scene.text!=='string'||[...scene.text].length>220||!BACKGROUNDS.has(scene.background)||!CHARACTERS.has(scene.character)||!MOTIONS.has(scene.motion)||!Number.isInteger(scene.duration)||scene.duration<1||scene.duration>15)throw Error('Uma cena contém valores inválidos.');
  total+=scene.duration;
 }
 if(total>MAX_DURATION)throw Error('O filme pode ter até 60 segundos.');
 return total;
}
export function supportedAnimationMime(){
 if(typeof document==='undefined'||typeof globalThis.MediaRecorder!=='function'||typeof globalThis.MediaRecorder.isTypeSupported!=='function'||typeof globalThis.HTMLCanvasElement?.prototype?.captureStream!=='function')return null;
 return MIME_TYPES.find(type=>{try{return globalThis.MediaRecorder.isTypeSupported(type)}catch{return false}})??null;
}
export async function validateVideoBlob(blob){
 if(!(blob instanceof Blob)||blob.size<16||blob.size>MAX_BYTES)throw Error('O vídeo não contém dados válidos ou excede 16 MB.');
 const type=videoFormat(blob.type),head=new Uint8Array(await blob.slice(0,4096).arrayBuffer());
 // EBML magic + actual container declaration in initial header. This is a
 // signature check, not a demuxer; decoding is checked independently below.
 if(type==='video/webm'&&(![0x1a,0x45,0xdf,0xa3].every((byte,i)=>head[i]===byte)||!Array.from(head).some((_,i)=>head[i]===0x77&&head[i+1]===0x65&&head[i+2]===0x62&&head[i+3]===0x6d)))throw Error('O vídeo não tem um cabeçalho WebM válido.');
 if(type==='video/mp4'){const boxSize=new DataView(head.buffer,head.byteOffset,head.byteLength).getUint32(0);if(String.fromCharCode(...head.slice(4,8))!=='ftyp'||boxSize<16||boxSize>blob.size)throw Error('O vídeo não tem um cabeçalho MP4 válido.');}
 return type;
}
export function animationFileName(name,type){
 const format=videoFormat(type),suffix=format==='video/webm'?'.webm':'.mp4';
 let base=String(name??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/\.(webm|mp4)$/i,'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100).replace(/-+$/g,'')||'Animacao';
 if(/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base))base='Animacao-'+base;
 return base+suffix;
}

// Verify the produced container can actually be opened and decoded. Some
// MediaRecorder WebM streams do not advertise a finite duration in metadata;
// the video still has decodable frames. If finite, duration must match capture.
// Never claim a saved file or create a fake video on an unsupported device.
async function verifyDecode(blob,expectedDuration,signal){
 checkAbort(signal);
 b7Diag('decode-begin',{bytes:blob.size,mime:blob.type,duration:expectedDuration});const url=URL.createObjectURL(blob),video=document.createElement('video');
 video.preload='auto';video.muted=true;video.playsInline=true;
 try{
  await new Promise((resolve,reject)=>{
   let timeout,done=false;
   const finish=error=>{
    if(done)return;done=true;clearTimeout(timeout);video.removeEventListener('loadeddata',loaded);video.removeEventListener('error',mediaError);signal?.removeEventListener('abort',abort);
    error?reject(error):resolve();
   };
   const failed=()=>finish(Error('O dispositivo não conseguiu reproduzir o vídeo gerado.'));const media=()=>({ready:video.readyState,network:video.networkState,errorCode:video.error?.code,width:video.videoWidth,height:video.videoHeight,duration:video.duration});const mediaError=()=>{b7Diag('decode-error',media());failed()};
   const abort=()=>finish(abortError());
   const loaded=()=>{b7Diag('decode-loaded',media());if(video.videoWidth!==ANIMATION_WIDTH||video.videoHeight!==ANIMATION_HEIGHT||(video.duration===0||Number.isNaN(video.duration))||(Number.isFinite(video.duration)&&Math.abs(video.duration-expectedDuration)>1.0)){b7Diag('decode-invalid',media());failed();return}finish()};
   video.addEventListener('loadeddata',loaded);video.addEventListener('error',mediaError);signal?.addEventListener('abort',abort,{once:true});
   timeout=setTimeout(()=>{b7Diag('decode-timeout',media());failed()},10_000);video.src=url;b7Diag('decode-load',media());video.load();if(signal?.aborted)abort();else if(video.readyState>=2)loaded();
  });
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
export async function exportAnimation(scenes,{signal,onProgress=()=>{}}={}){
 b7Diag('export-enter',{hidden:globalThis.document?.hidden,aborted:!!signal?.aborted});checkAbort(signal);const duration=checkAnimationScenes(scenes),mime=supportedAnimationMime();
 if(!mime)throw Error('A gravação de vídeo está indisponível neste dispositivo. Você ainda pode salvar e reproduzir o projeto.');
 // Capture a stable snapshot. An editor may remain open while media is
 // recording; modifications are deliberately not reflected in this copy.
 const snapshot=scenes.map(({text,background,character,motion,duration})=>({text,background,character,motion,duration}));
 const canvas=document.createElement('canvas');canvas.width=ANIMATION_WIDTH;canvas.height=ANIMATION_HEIGHT;
 drawScene(canvas,snapshot[0],0);
 let stream,recorder;
 try{
  b7Diag('capture-begin',{width:canvas.width,height:canvas.height});stream=canvas.captureStream(FPS);b7Diag('capture-success',{videoTracks:stream.getVideoTracks().length,audioTracks:stream.getAudioTracks().length});
  if(stream.getVideoTracks().length!==1||stream.getAudioTracks().length!==0)throw Error('Não foi possível obter uma faixa de vídeo silenciosa.');
  b7Diag('recorder-construct-begin',{mime});recorder=new globalThis.MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:BITRATE});b7Diag('recorder-construct-success',{mime:recorder.mimeType,state:recorder.state});
  const blob=await new Promise((resolve,reject)=>{
   let done=false,timer,watchdog,start=0,last=0,size=0;
   const chunks=[];
   const clear=()=>{clearTimeout(timer);clearTimeout(watchdog);signal?.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',visibility);recorder.removeEventListener('dataavailable',data);recorder.removeEventListener('error',failed);recorder.removeEventListener('stop',stopped)};
   const finish=error=>{
    if(done)return;if(error)b7Diag('recorder-failure',{error,state:recorder.state,hidden:document.hidden,elapsed:last,duration,bytes:size});done=true;clear();if(error){try{if(recorder.state!=='inactive')recorder.stop()}catch{}chunks.length=0;reject(error);return}
    try{resolve(new Blob(chunks,{type:recorder.mimeType||mime}));chunks.length=0}catch(e){reject(e)}
   };
   const cancel=()=>finish(abortError());
   const visibility=()=>{b7Diag('visibility-change',{hidden:document.hidden});if(document.hidden)finish(Error('Mantenha o aplicativo aberto durante a exportação.'))};
   const failed=e=>{b7Diag('recorder-error-event',{error:e?.error,state:recorder.state});finish(Error('Não foi possível codificar o filme neste dispositivo.'))};
   const data=e=>{
    if(done||!e.data?.size)return;
    size+=e.data.size;b7Diag('recorder-data',{bytes:e.data.size,mime:e.data.type,state:recorder.state});
    if(size>MAX_BYTES){finish(Error('O vídeo excedeu 16 MB. Reduza a duração e tente novamente.'));return}
    chunks.push(e.data);
   };
   const stopped=()=>{b7Diag('recorder-stop-event',{elapsed:last,duration,bytes:size,state:recorder.state});if(last<duration||size<16)finish(Error('A gravação foi interrompida antes de concluir.'));else finish()};
   const tick=()=>{
    if(done)return;
    try{
     const now=performance.now(),elapsed=Math.min((now-start)/1000,duration);
     // A stalled tab cannot silently create a substantially shorter or frozen
     // movie. Fail instead of skipping large parts of the requested timeline.
     if(elapsed-last>1.0){b7Diag('tick-gap',{gap:elapsed-last,elapsed,duration,hidden:document.hidden});throw Error('A gravação foi interrompida. Mantenha o aplicativo aberto e tente novamente.');}
     last=elapsed;const frame=sceneFrameAt(snapshot,elapsed);drawScene(canvas,frame.scene,frame.elapsedSeconds);
     onProgress(Math.min(.98,elapsed/duration*.98));
     if(elapsed>=duration){b7Diag('recorder-stop-call',{elapsed,duration,state:recorder.state});recorder.stop();return}
     timer=setTimeout(tick,Math.max(0,1000/FPS-(performance.now()-now)));
    }catch(error){finish(error)}
   };
   recorder.addEventListener('dataavailable',data);recorder.addEventListener('error',failed);recorder.addEventListener('stop',stopped);
   signal?.addEventListener('abort',cancel,{once:true});document.addEventListener('visibilitychange',visibility);
   try{
    checkAbort(signal);if(document.hidden)throw Error('Mantenha o aplicativo aberto durante a exportação.');
    b7Diag('recorder-start-call',{mime,state:recorder.state});recorder.start(250);start=performance.now();b7Diag('recorder-start-return',{mime,state:recorder.state});watchdog=setTimeout(()=>finish(Error('Tempo limite da gravação atingido.')),duration*1000+5000);onProgress(0);tick();
   }catch(error){finish(error)}
  });
  checkAbort(signal);b7Diag('blob-validation-begin',{bytes:blob.size,mime:blob.type});await validateVideoBlob(blob);b7Diag('blob-validation-success',{bytes:blob.size,mime:blob.type});
  // Release encoder resources before the independent decode verification.
  stream.getTracks().forEach(track=>track.stop());stream=null;
  await verifyDecode(blob,duration,signal);b7Diag('decode-success',{duration});
  checkAbort(signal);onProgress(1);return blob;
 }catch(error){
  b7Diag('export-catch',{error,aborted:!!signal?.aborted,hidden:document.hidden});if(signal?.aborted)throw abortError();
  if(error instanceof Error&&error.message)return Promise.reject(error);
  throw Error('Não foi possível gerar o vídeo.');
 }finally{
  try{if(recorder&&recorder.state!=='inactive')recorder.stop()}catch{}
  stream?.getTracks().forEach(track=>track.stop());
  canvas.width=1;canvas.height=1;b7Diag('export-end',{aborted:!!signal?.aborted});
 }
}

function dataBase64(bytes){
 let raw='';for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(raw);
}
async function androidSave(blob,fileName,type,bridge){
 if(typeof bridge.saveVideo!=='function')throw Error('A gravação de arquivos de vídeo requer uma versão atualizada do aplicativo.');
 const id=crypto.randomUUID(),bytes=new Uint8Array(await blob.arrayBuffer());let encoded;
 try{encoded=dataBase64(bytes)}finally{bytes.fill(0)}
 return new Promise((resolve,reject)=>{
  let done=false;
  const finish=(error,detail)=>{
   if(done)return;done=true;window.removeEventListener('planeja-android-video',receive);encoded='';
   if(error)reject(error);else resolve({saved:detail.saved===true,requested:true,fileName});
  };
  const receive=e=>{if(e.detail?.id===id){if(e.detail.failed===true)finish(Error('Não foi possível salvar o vídeo no dispositivo.'));else finish(null,e.detail)}};
  // Do not time out while a system picker can still commit the file.
  // A result or cancellation is authoritative; process destruction clears staging.
  window.addEventListener('planeja-android-video',receive);
  try{bridge.saveVideo(id,fileName,type,encoded);encoded=''}catch(error){finish(error)}
 });
}
export async function saveAnimation(blob,name){
 const type=await validateVideoBlob(blob),fileName=animationFileName(name,type);
 if(typeof window==='undefined'||typeof document==='undefined')throw Error('O seletor de destino está indisponível.');
 // Normalize the Blob MIME without altering bytes; Electron checks matching
 // MIME and file extension before showing its native Save As dialog.
 const normalized=blob.type===type?blob:new Blob([blob],{type});
 if(window.PlanejaAndroid)return androidSave(normalized,fileName,type,window.PlanejaAndroid);
 const url=URL.createObjectURL(normalized),anchor=document.createElement('a');
 try{anchor.href=url;anchor.download=fileName;document.body.appendChild(anchor);anchor.click()}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
 return {saved:false,requested:true,fileName};
}
