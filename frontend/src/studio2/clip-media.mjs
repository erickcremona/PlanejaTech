const clipQA=stage=>{if(window.__planejaClipQa===true)console.info('CLIP_QA '+stage)};
import {digest,b64,unb64} from './composer-export.mjs';
const endpoint='/api/studio2/assets',chunk=128*1024,max=50*1024*1024;
const abort=()=>Object.assign(Error('Clipe cancelado.'),{name:'AbortError'});
export function checkClipSignal(signal){if(signal?.aborted)throw abort();}
function waitVideo(video,event,action,signal){
 checkClipSignal(signal);
 return new Promise((resolve,reject)=>{
  let timer;const dispose=()=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',fail);signal?.removeEventListener('abort',cancel);};
  const ok=()=>{dispose();resolve();},fail=()=>{dispose();reject(Error('Decodificação do clipe indisponível.'));},cancel=()=>{dispose();reject(abort());};
  video.addEventListener(event,ok,{once:true});video.addEventListener('error',fail,{once:true});signal?.addEventListener('abort',cancel,{once:true});timer=setTimeout(fail,8000);try{action();}catch{fail();}
 });
}
export async function openClip(bytes,mime,signal){
 if(!['video/mp4','video/webm'].includes(mime)||!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>max)throw Error('Clipe fora do perfil.');
 checkClipSignal(signal);
 const url=URL.createObjectURL(new Blob([bytes],{type:mime})),video=document.createElement('video');
 video.muted=true;video.preload='auto';video.playsInline=true;
 function close(){video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
 async function seek(seconds){checkClipSignal(signal);if(!Number.isFinite(seconds)||seconds<0||seconds>=video.duration)throw Error('Trecho do clipe fora da duração.');if(video.readyState>=2&&Math.abs(video.currentTime-seconds)<.001)return;await waitVideo(video,'seeked',()=>video.currentTime=seconds,signal);if(video.readyState<2||Math.abs(video.currentTime-seconds)>.084)throw Error('Quadro do clipe indisponível no tempo solicitado.');}
 try{
  await waitVideo(video,'loadeddata',()=>{video.src=url;video.load();},signal);clipQA('loadeddata');
  if(!Number.isFinite(video.duration)||video.duration<.5||video.duration>180.25||video.videoWidth<320||video.videoHeight<180||video.videoWidth>1280||video.videoHeight>720||video.videoWidth*9!==video.videoHeight*16)throw Error('Clipe fora do perfil 16:9 até 720p.');
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;const ctx=canvas.getContext('2d');ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);
  await seek(Math.max(0,video.duration-.08));clipQA('last-seek');ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);await seek(0);clipQA('seek-zero');
  return {video,url,seek,close};
 }catch(e){close();throw e;}
}
export async function decodeClipAudio(bytes,signal){checkClipSignal(signal);const context=new OfflineAudioContext(1,1,48000),audio=await context.decodeAudioData(bytes.slice().buffer);checkClipSignal(signal);if(!audio.length||audio.sampleRate!==48000||audio.numberOfChannels<1||audio.numberOfChannels>2||audio.length>8640000+8192)throw Error('Áudio do clipe fora do perfil.');return Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));}
export async function readClip(post,asset,signal){
 if(asset?.status!=='ready'||asset.kind!=='clip'||!Number.isSafeInteger(asset.bytes)||asset.bytes<1||asset.bytes>max)throw Error('Clipe não validado.');
 const bytes=new Uint8Array(asset.bytes);
 for(let offset=0;offset<bytes.length;offset+=chunk){checkClipSignal(signal);const length=Math.min(chunk,bytes.length-offset),r=await post(endpoint,{action:'read',assetId:asset.id,offset,length});if(r.offset!==offset||r.sha256!==asset.sha256)throw Error('Clipe divergente.');bytes.set(unb64(r.data,length),offset);}
 if(await digest(bytes)!==asset.sha256)throw Error('Clipe divergente.');return bytes;
}
export async function uploadClip({file,projectId,authorization,provenance,post,operationId,signal}){
 if(!['own','original','authorized'].includes(authorization)||!provenance.trim()||!file||!['video/webm','video/mp4'].includes(file.type)||file.size<1||file.size>max)throw Error('Escolha clipe próprio/autorizado até 50 MiB e informe a origem.');
 const bytes=new Uint8Array(await file.arrayBuffer());checkClipSignal(signal);
 clipQA('source-preview-start');const opened=await openClip(bytes,file.type,signal);opened.close();clipQA('source-preview-ok');
 let audio=null;try{audio=await decodeClipAudio(bytes,signal);clipQA('decode-audio-ok');}catch(e){if(e.name==='AbortError')throw e;clipQA('decode-audio-failed-'+(['NotSupportedError','EncodingError'].includes(e.name)?e.name:'other'));}
 checkClipSignal(signal);const hash=await digest(bytes);let asset,finalizing=false;
 try{
  clipQA('upload-begin');asset=await post(endpoint,{action:'begin',operationId,projectId,kind:'clip',mime:file.type,bytes:bytes.length,sha256:hash,authorization,provenance});
  for(let offset=asset.received;offset<bytes.length;offset+=chunk){checkClipSignal(signal);const part=bytes.subarray(offset,offset+chunk);asset=await post(endpoint,{action:'append',assetId:asset.id,offset,data:b64(part)});if(asset.received!==offset+part.length)throw Error('Importação incompleta.');}
  checkClipSignal(signal);finalizing=true;asset=await post(endpoint,{action:'complete',assetId:asset.id});clipQA('upload-complete');if(asset.status!=='ready'||asset.sha256!==hash)throw Error('Clipe não validado.');
  if(asset.audioCodec&&!audio)throw Error('Original guardado; áudio original não decodificado neste navegador.');
  return {asset,bytes};
 }catch(e){if(!finalizing&&signal?.aborted&&asset?.status==='uploading')try{await post(endpoint,{action:'abort',assetId:asset.id});}catch{}throw e;}
}
