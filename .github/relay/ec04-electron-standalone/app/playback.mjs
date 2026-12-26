const v=document.querySelector('video'),ctx=document.querySelector('canvas').getContext('2d',{willReadFrequently:true}),out=document.querySelector('#result'),b=document.querySelector('#play');
b.onclick=async()=>{
 b.disabled=true;out.textContent='Running';let frames=0,first=null,last=-1,failed=null,handle=null;
 const sample=(_,m)=>{try{
  if(document.hidden)throw Error('hidden preview');
  const i=Math.round(m.mediaTime*24);
  if(i<last)throw Error('nonmonotonic preview');
  ctx.drawImage(v,0,0,640,360);
  for(let bit=0;bit<12;bit++){const data=ctx.getImageData(59+44*bit,225,1,1).data;const lum=(data[0]+data[1]+data[2])/3;if(((i>>bit)&1)?lum<180:lum>75)throw Error('preview marker mismatch')}
  first??=i;last=i;frames++;handle=v.requestVideoFrameCallback(sample);
 }catch(e){failed=e;v.pause();out.textContent=JSON.stringify({status:'failed',category:e.message})}};
 try{
  if(!window.isSecureContext||typeof v.requestVideoFrameCallback!=='function')throw Error('preview unsupported');
  await v.play();handle=v.requestVideoFrameCallback(sample);
  await new Promise((resolve,reject)=>{v.addEventListener('ended',resolve,{once:true});v.addEventListener('error',()=>reject(Error('media error')),{once:true});setTimeout(()=>reject(Error('playback deadline')),75000)});
  if(failed)throw failed;
  if(!v.ended||v.videoWidth!==640||v.videoHeight!==360||!Number.isFinite(v.duration)||frames<2||first>2||last<Math.round(v.duration*24)-3)throw Error('preview coverage incomplete');
  out.textContent=JSON.stringify({status:'visible-synthetic-preview-ended',first,last,observedFrames:frames,duration:v.duration,width:v.videoWidth,height:v.videoHeight,visible:!document.hidden});
 }catch(e){out.textContent=JSON.stringify({status:'failed',category:e.message})}
 finally{if(handle!==null)v.cancelVideoFrameCallback(handle);b.disabled=false}
};
