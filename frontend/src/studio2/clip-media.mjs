import {digest,b64,unb64} from './composer-export.mjs';
import {createMappedPresentationFence} from './clip-pts-fence.mjs';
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
export async function readClipFrameMap(post,asset,signal,{snapshot=false}={}){
 checkClipSignal(signal);
 const q=await post(endpoint,{action:'clipFrameMap',assetId:asset.id});checkClipSignal(signal);
 const pts=q?.framePtsUs,endUs=q?.endUs;
 if(q?.assetId!==asset.id||q.sha256!==asset.sha256||!Array.isArray(pts)||pts.length<1||pts.length>4320||pts.length!==asset.frameCount||!Number.isSafeInteger(endUs)||endUs<=0||endUs>180085000||pts.some((p,i)=>!Number.isSafeInteger(p)||p<0||p>=endUs||i>0&&p<=pts[i-1])||!/^[a-f0-9]{64}$/.test(q.frameMapSha256??''))throw Error('Mapa de quadros do clipe inválido.');
 if(snapshot&&(!asset.frameMapSha256||asset.firstPtsUs!==pts[0]||asset.endUs!==endUs)||asset.frameMapSha256&&asset.frameMapSha256!==q.frameMapSha256)throw Error('Mapa de quadros não corresponde à revisão aprovada.');
 if(await digest(new TextEncoder().encode(JSON.stringify({framePtsUs:pts,endUs})))!==q.frameMapSha256)throw Error('Mapa de quadros divergente.');
 return Object.freeze({framePtsUs:Object.freeze([...pts]),endUs,frameMapSha256:q.frameMapSha256});
}
export async function openClip(bytes,mime,signal,map=null){
 if(!['video/mp4','video/webm'].includes(mime)||!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>max)throw Error('Clipe fora do perfil.');
 checkClipSignal(signal);
 const url=URL.createObjectURL(new Blob([bytes],{type:mime})),video=document.createElement('video');
 video.muted=true;video.preload='auto';video.playsInline=true;
 let fence;
 function close(){fence?.close();video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
 async function seek(seconds){if(!fence)throw Error('Mapa exato de quadros obrigatório para composição.');return fence.seek(seconds);}

 try{
  if(map)fence=createMappedPresentationFence(video,{signal,map});
  await waitVideo(video,'loadeddata',()=>{video.src=url;video.load();},signal);
  if(!Number.isFinite(video.duration)||video.duration<.5||video.duration>180.25||video.videoWidth<320||video.videoHeight<180||video.videoWidth>1280||video.videoHeight>720||video.videoWidth*9!==video.videoHeight*16)throw Error('Clipe fora do perfil 16:9 até 720p.');
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;const ctx=canvas.getContext('2d');ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);
  if(map){
   const pts=map.framePtsUs;await seek(pts.at(-1)/1e6);ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);await seek(pts[0]/1e6);
  }else{
   // Before structural authorization only decoder availability is checked,
   // never an exact composition frame or a persistable timestamp claim.
   await waitVideo(video,'seeked',()=>video.currentTime=Math.max(0,video.duration-.08),signal);ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);
  }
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
 const opened=await openClip(bytes,file.type,signal);opened.close();
 let audio=null;try{audio=await decodeClipAudio(bytes,signal);}catch(e){if(e.name==='AbortError')throw e;}
 checkClipSignal(signal);const hash=await digest(bytes);let asset,finalizing=false;
 try{
  asset=await post(endpoint,{action:'begin',operationId,projectId,kind:'clip',mime:file.type,bytes:bytes.length,sha256:hash,authorization,provenance});
  for(let offset=asset.received;offset<bytes.length;offset+=chunk){checkClipSignal(signal);const part=bytes.subarray(offset,offset+chunk);asset=await post(endpoint,{action:'append',assetId:asset.id,offset,data:b64(part)});if(asset.received!==offset+part.length)throw Error('Importação incompleta.');}
  checkClipSignal(signal);finalizing=true;asset=await post(endpoint,{action:'complete',assetId:asset.id});if(asset.status!=='ready'||asset.sha256!==hash)throw Error('Clipe não validado.');
  if(asset.audioCodec&&!audio)throw Error('Original guardado; áudio original não decodificado neste navegador.');
  return {asset,bytes};
 }catch(e){if(!finalizing&&signal?.aborted&&asset?.status==='uploading')try{await post(endpoint,{action:'abort',assetId:asset.id});}catch{}throw e;}
}
