// Diagnostic-only qualification. Do not integrate without actual positive/negative controls.
export function assessTimeline(e,expected){
 const t=e.mediaTimes;if(!e.ended||!e.callbackSupported||e.error||e.width!==640||e.height!==360||!Number.isFinite(e.duration)||!Number.isFinite(e.endTime)||!Array.isArray(t)||t.length<2||!t.every(Number.isFinite)||!t.every((v,i)=>i===0||v>t[i-1]))return {qualified:false,reason:'missing-or-ambiguous-witness'};
 const span=t.at(-1)-t[0]+t.at(-1)-t.at(-2),maxGap=Math.max(...t.slice(1).map((v,i)=>v-t[i]));
 const presented=e.presentedFrames;const qualified=Math.abs(e.duration-expected)<=.25&&Math.abs(e.endTime-expected)<=.25&&Math.abs(span-expected)<=.25&&maxGap<=.5&&t.length>=Math.ceil(expected*12)&&Number.isInteger(presented)&&presented>=t.length;
 return {qualified,reason:qualified?'observed-playback-witness':'incomplete-or-discontinuous',span,maxGap,callbackCount:t.length,presentedFrames:presented};
}
// Caller supplies actual synthetic Blob and controlled attached video. Never records/copies/saves.
export async function observeDecodedTimeline(video,blob,expected,{signal,deadlineMs=(expected+15)*1000}={}){
 const e={ended:false,callbackSupported:typeof video.requestVideoFrameCallback==='function',error:null,width:null,height:null,duration:null,endTime:null,mediaTimes:[],presentedFrames:null};
 const url=URL.createObjectURL(blob);let handle=null,timeout,settled=false;
 try{
  await new Promise(resolve=>{
   const finalize=reason=>{if(settled)return;settled=true;clearTimeout(timeout);video.removeEventListener('ended',ended);video.removeEventListener('error',error);signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',hidden);if(handle!==null&&e.callbackSupported)video.cancelVideoFrameCallback(handle);e.width=video.videoWidth;e.height=video.videoHeight;e.duration=Number.isFinite(video.duration)?video.duration:null;e.endTime=video.currentTime;e.ended=reason===null&&video.ended;e.error=reason;resolve()};
   const ended=()=>finalize(null),error=()=>finalize('decode-error'),abort=()=>finalize('cancelled'),hidden=()=>{if(document.hidden)finalize('hidden')};
   const frame=(_now,m)=>{if(settled)return;if(e.mediaTimes.length>=Math.ceil(expected*60)+120){finalize('frame-evidence-limit');return}e.mediaTimes.push(m.mediaTime);e.presentedFrames=m.presentedFrames;handle=video.requestVideoFrameCallback(frame)};
   video.addEventListener('ended',ended);video.addEventListener('error',error);signal?.addEventListener('abort',abort,{once:true});document.addEventListener('visibilitychange',hidden);timeout=setTimeout(()=>finalize('timeout'),deadlineMs);
   if(signal?.aborted){abort();return}if(document.hidden){hidden();return}if(!e.callbackSupported){finalize('frame-callback-unavailable');return}
   video.muted=true;video.playsInline=true;video.preload='auto';video.src=url;handle=video.requestVideoFrameCallback(frame);video.play().catch(()=>finalize('playback-unavailable'));
  });
  return {...e,...assessTimeline(e,expected)};
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
