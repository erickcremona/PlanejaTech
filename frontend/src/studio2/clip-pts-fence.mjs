// Exact authenticated source presentation timeline. No nominal frame guess.
const toleranceUs=1000; // maximum 1ms native timecode representation difference
export function coveringFrame(map,seconds){
 if(!map||!Array.isArray(map.framePtsUs)||!Number.isFinite(seconds))throw Error('Mapa de quadros do clipe indisponível.');
 const targetUs=Math.round(seconds*1e6),pts=map.framePtsUs;
 if(targetUs<pts[0]||targetUs>=map.endUs)throw Error('O trecho começa antes do primeiro quadro ou termina fora do clipe.');
 let lo=0,hi=pts.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(pts[mid]<=targetUs)lo=mid;else hi=mid-1;}
 return {index:lo,expectedUs:pts[lo],targetUs};
}
// UI duration is integer milliseconds, matching stored backend semantics;
// a sampled frame must still reside inside the exact unrounded PTS map.
export function clipTrimFits(map,startMs,durationMs,storedDurationMs){
 return !!map&&Array.isArray(map.framePtsUs)&&map.framePtsUs.length>0&&Number.isSafeInteger(startMs)&&Number.isSafeInteger(durationMs)&&Number.isSafeInteger(storedDurationMs)&&durationMs>0&&startMs*1000>=map.framePtsUs[0]&&startMs+durationMs<=Math.min(storedDurationMs,Math.round(map.endUs/1000));
}
const abort=()=>Object.assign(Error('Clipe cancelado.'),{name:'AbortError'});
export function createMappedPresentationFence(video,{signal,timeoutMs=8000,map}={}){
 if(typeof video.requestVideoFrameCallback!=='function'||typeof video.cancelVideoFrameCallback!=='function')throw Error('Confirmação de apresentação de quadros indisponível neste dispositivo.');
 let verified=null,active=null;
 const ensure=()=>{if(signal?.aborted)throw abort()};
 async function seek(seconds){
  ensure();if(!Number.isFinite(seconds)||seconds<0||seconds>=video.duration)throw Error('Trecho do clipe fora da duração.');
  if(active)throw Error('Busca de quadro já em andamento.');
  const {index,expectedUs}=coveringFrame(map,seconds);
  // Native paused seeks round exact frame boundaries down by a microsecond
  // (observed Electron/Android predecessor frame). Use the middle of the
  // SAME authenticated presentation interval only for decoder positioning.
  // The authored output timestamp / selected source frame never changes.
  const nextUs=map.framePtsUs[index+1]??map.endUs,seekUs=expectedUs+Math.floor((nextUs-expectedUs)/2),seekSeconds=seekUs/1e6;
  if(!Number.isSafeInteger(seekUs)||seekUs<=expectedUs||seekUs>=nextUs||seekSeconds>=video.duration)throw Error('Quadro do clipe indisponível no tempo solicitado.');
  const matches=t=>Number.isFinite(t)&&Math.abs(Math.round(t*1e6)-expectedUs)<=toleranceUs;
  if(verified&&verified.index===index&&matches(verified.mediaTime)&&!video.seeking&&video.readyState>=2&&Math.abs(video.currentTime-verified.seekTime)<=.001)return;
  verified=null;
  return new Promise((resolve,reject)=>{
   let callback=null,timer,done=false,seeked=false,observed=null;
   const dispose=()=>{if(callback!==null)video.cancelVideoFrameCallback(callback);clearTimeout(timer);video.removeEventListener('seeked',onSeeked);video.removeEventListener('error',onError);signal?.removeEventListener('abort',onAbort);active=null;};
   const finish=(error)=>{if(done)return;done=true;dispose();if(error)reject(error);else{verified={index,mediaTime:observed,seekTime:video.currentTime};resolve();}};
   const onAbort=()=>finish(abort()),onError=()=>finish(Error('Quadro do clipe indisponível no tempo solicitado.'));
   const ready=()=>seeked&&matches(observed)&&video.readyState>=2&&!video.seeking&&Math.abs(video.currentTime-seekSeconds)<=.001;
   function onSeeked(){seeked=true;if(ready())finish();}
   function onPresented(_now,metadata){callback=null;if(done)return;observed=metadata?.mediaTime;if(ready()){finish();return;}callback=video.requestVideoFrameCallback(onPresented);}
   active=onAbort;
   video.addEventListener('seeked',onSeeked);video.addEventListener('error',onError);signal?.addEventListener('abort',onAbort,{once:true});
   timer=setTimeout(onError,timeoutMs);
   try{ensure();callback=video.requestVideoFrameCallback(onPresented);video.currentTime=seekSeconds;}catch(e){finish(e);}
  });
 }
 function close(){active?.();verified=null;}
 return {seek,close};
}
