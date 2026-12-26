// Only the locally validated 24fps source profile is supported. A browser's
// seeked/currentTime does not attest that a decoded frame is on the surface.
const fps=24, tolerance=.002; // at most two 1ms container quantization ticks
const abort=()=>Object.assign(Error('Clipe cancelado.'),{name:'AbortError'});
export function createPresentationFence(video,{signal,timeoutMs=8000}={}){
 if(typeof video.requestVideoFrameCallback!=='function'||typeof video.cancelVideoFrameCallback!=='function')throw Error('Confirmação de apresentação de quadros indisponível neste dispositivo.');
 let verified=null,active=null;
 const ensure=()=>{if(signal?.aborted)throw abort()};
 async function seek(seconds){
  ensure();if(!Number.isFinite(seconds)||seconds<0||seconds>=video.duration)throw Error('Trecho do clipe fora da duração.');
  if(active)throw Error('Busca de quadro já em andamento.');
  // Choose only the CFR frame covering the authored time. Tiny floating-point
  // roundoff at an exact integer frame cannot select its predecessor.
  const index=Math.floor(seconds*fps+1e-8),expected=index/fps;
  const matches=t=>Number.isFinite(t)&&Math.abs(t-expected)<=tolerance;
  if(verified&&verified.index===index&&matches(verified.mediaTime)&&!video.seeking&&video.readyState>=2&&Math.abs(video.currentTime-verified.seekTime)<=.001)return;
  verified=null;
  return new Promise((resolve,reject)=>{
   let callback=null,timer,done=false,seeked=false,observed=null;
   const dispose=()=>{if(callback!==null)video.cancelVideoFrameCallback(callback);clearTimeout(timer);video.removeEventListener('seeked',onSeeked);video.removeEventListener('error',onError);signal?.removeEventListener('abort',onAbort);active=null;};
   const finish=(error)=>{if(done)return;done=true;dispose();if(error)reject(error);else{verified={index,mediaTime:observed,seekTime:video.currentTime};resolve();}};
   const onAbort=()=>finish(abort()),onError=()=>finish(Error('Quadro do clipe indisponível no tempo solicitado.'));
   const ready=()=>seeked&&matches(observed)&&video.readyState>=2&&!video.seeking&&Math.abs(video.currentTime-seconds)<=.001;
   function onSeeked(){seeked=true;if(ready())finish();}
   function onPresented(_now,metadata){callback=null;if(done)return;observed=metadata?.mediaTime;if(ready()){finish();return;}callback=video.requestVideoFrameCallback(onPresented);}
   active=onAbort;
   video.addEventListener('seeked',onSeeked);video.addEventListener('error',onError);signal?.addEventListener('abort',onAbort,{once:true});
   timer=setTimeout(onError,timeoutMs);
   try{ensure();callback=video.requestVideoFrameCallback(onPresented);video.currentTime=seconds;}catch(e){finish(e);}
  });
 }
 function close(){active?.();verified=null;}
 return {seek,close};
}
