import {drawScene,sceneFrameAt,wrapCaption} from '../animation-render.mjs';
import {readOriginalPreview} from './media.mjs';
import {readCanonicalAudio} from './audio-media.mjs';
import {readClip,openClip,decodeClipAudio,readClipFrameMap} from './clip-media.mjs';
import {clipTrimFits} from './clip-pts-fence.mjs';
import {decodeCanonicalWav,mixBlock,planHeadroom} from './audio-mix.mjs';
export const fps=24,sampleRate=48000;
const check=signal=>{if(signal?.aborted)throw Object.assign(Error('Composição cancelada.'),{name:'AbortError'});};
function loadImage(source){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Imagem autorizada não pôde ser decodificada.'));image.src=source;});}
export async function prepareComposition({snapshot,post,signal,width,height}){
 const {draft,assets,durationMs}=snapshot,scenes=draft.scenes;
 if(!scenes.length||scenes.length>24||durationMs!==scenes.reduce((n,s)=>n+s.duration*1000,0)||durationMs>180000)throw Error('Duração inválida.');
 const map=new Map(assets.map(a=>[a.id,a])),images=new Map(),sources=new Map(),clips=new Map();
 try{
 const asset=id=>{const a=map.get(id);if(!a||a.status!=='ready'||!['own','original','authorized'].includes(a.authorization))throw Error('Ativo não validado ou autorizado.');return a;};
 const character=id=>draft.characters.find(c=>c.id===id);
 const tracks=draft.tracks.filter(t=>!t.slideId).map(t=>({...t}));
 let startMs=0,clipBytes=0,clipSamples=0;
 for(const s of scenes){
  if(s.clipAssetId){
   const a=asset(s.clipAssetId),start=s.clipStartMs,end=start+s.duration*1000;
   if(a.kind!=='clip'||!Number.isInteger(start)||start<0||end>a.durationMs||!['mix','silent'].includes(s.clipAudio))throw Error('Trecho do clipe inválido.');
   if(!clips.has(a.id)){
    clipBytes+=a.bytes;if(clipBytes>64*1024*1024)throw Error('Clipes excedem o limite de memória da composição.');
    const bytes=await readClip(post,a,signal),frameMap=await readClipFrameMap(post,a,signal,{snapshot:true}),opened=await openClip(bytes,a.mime,signal,frameMap);clips.set(a.id,{...opened,bytes,audio:null,frameMap});
   }
   const {frameMap}=clips.get(a.id);if(!clipTrimFits(frameMap,start,s.duration*1000,a.durationMs))throw Error('Trecho fora da apresentação real do clipe.');
   if(s.clipAudio==='mix'){
    if(!a.audioCodec)throw Error('Clipe não contém áudio.');
    const c=clips.get(a.id);if(!c.audio){c.audio=await decodeClipAudio(c.bytes,signal);clipSamples+=c.audio.reduce((n,x)=>n+x.length,0);if(clipSamples>24*1024*1024)throw Error('Áudio de clipes excede memória.');}
    const first=start*48,count=s.duration*48000;if(c.audio.some(x=>x.length<first+count))throw Error('Áudio decodificado não cobre o trecho escolhido.');
    const id='clip-'+s.id;sources.set(id,[{startFrame:0,channels:c.audio.map(x=>x.subarray(first,first+count))}]);tracks.push({assetId:id,kind:'effect',startMs,durationMs:s.duration*1000,volume:100,fadeInMs:0,fadeOutMs:0,ducking:false});
   }
  }
  if(s.narrationAssetId){
   const a=asset(s.narrationAssetId),implicit={assetId:a.id,kind:'narration',startMs,durationMs:Math.min(a.durationMs,s.duration*1000),volume:100,fadeInMs:0,fadeOutMs:0,ducking:false};
   // Only identical effective tracks are aliases. Authored trims, gains and
   // fades are independent contributions, even when their source/start agree.
   if(!tracks.some(t=>Object.entries(implicit).every(([key,value])=>t[key]===value)))tracks.push(implicit);
  }
  startMs+=s.duration*1000;
 }
 let imageBytes=0,audioSamples=clipSamples;
 for(const s of scenes)for(const id of [s.imageAssetId,character(s.characterVersionId)?.approvedAssetId])if(id&&!images.has(id)){
  check(signal);const a=asset(id);imageBytes+=a.bytes;if(imageBytes>32*1024*1024)throw Error('Imagens excedem o limite de memória.');
  images.set(id,await loadImage(await readOriginalPreview(post,a)));
 }
 for(const t of tracks)if(!sources.has(t.assetId)){
  check(signal);const a=asset(t.assetId);
  const expectedFrames=Math.round(a.durationMs*sampleRate/1000)*(a.channels??1);if(audioSamples+expectedFrames>24*1024*1024)throw Error('Áudio excede o limite de memória.');
  const channels=decodeCanonicalWav(await readCanonicalAudio(post,a),{sampleRate});audioSamples+=channels.reduce((n,c)=>n+c.length,0);if(audioSamples>24*1024*1024)throw Error('Áudio excede o limite de memória.');sources.set(a.id,[{startFrame:0,channels}]);
 }
 const channels=[...sources.values()].some(p=>p[0].channels.length===2)?2:1,headroom=planHeadroom({timeline:tracks});
 // Compute expected audible contribution from the same effective mix and
 // quantization used to encode the output. Structural audio is always emitted;
 // the absence of audible samples is an expectation, not a reason to omit it.
 function audioBlock(offset,count){return mixBlock({timeline:tracks,positionFrames:offset,frameCount:count,sourceBlocks:sources,sampleRate,headroom}).channels;}
 let hasAudio=false;
 if(tracks.some(t=>t.volume>0)){
  for(let offset=0;offset<durationMs*48&&!hasAudio;offset+=sampleRate){
   check(signal);
   const mixed=audioBlock(offset,Math.min(sampleRate,durationMs*48-offset));
   hasAudio=mixed.some(channel=>channel.some(x=>Math.round(Math.max(-1,Math.min(1,x))*(x<0?32768:32767))!==0));
   // Long all-silent mixes must still respond to a user cancellation.
   if(!hasAudio&&offset+sampleRate<durationMs*48)await new Promise(resolve=>setTimeout(resolve,0));
  }
 }
 check(signal);
 const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
 const scratch=document.createElement('canvas');scratch.width=width;scratch.height=height;
 const prior=document.createElement('canvas');prior.width=width;prior.height=height;
 function drawStatic(target,s,t){
  const c=character(s.characterVersionId);
  if(s.clipAssetId){const video=clips.get(s.clipAssetId).video,ctx=target.getContext('2d');ctx.drawImage(video,0,0,width,height);if(s.text){ctx.save();ctx.font='bold '+Math.round(width*.032)+'px sans-serif';ctx.textAlign='center';const lines=wrapCaption(ctx,s.text,width*.86),lineHeight=width*.038;if(lines.length*lineHeight>height*.45)throw Error('Legenda excede a área de leitura.');const top=height-lines.length*lineHeight-height*.045;ctx.fillStyle='#301047';ctx.fillRect(width*.04,top-height*.025,width*.92,lines.length*lineHeight+height*.04);ctx.fillStyle='#fff9ef';lines.forEach((line,i)=>ctx.fillText(line,width/2,top+(i+.8)*lineHeight));ctx.restore();}}
  else drawScene(target,{...s,character:'none'},t);
  const ctx=target.getContext('2d'),image=images.get(s.imageAssetId),person=images.get(c?.approvedAssetId);
  if(image){const scale=Math.min(width*.56/image.width,height*.55/image.height),w=image.width*scale,h=image.height*scale;ctx.drawImage(image,(width-w)/2,(height*.65-h)/2,w,h);}
  if(person){const scale=Math.min(width*.38/person.width,height*.52/person.height),w=person.width*scale,h=person.height*scale;const shift=s.motion==='walk'?Math.sin(t*2)*width*.08:0,lift=s.motion==='float'?Math.sin(t*3)*height*.025:0;ctx.drawImage(person,(width-w)/2+shift,height*.68-h+lift,w,h);}
  else if(c){ctx.save();ctx.fillStyle='#fff8ed';ctx.strokeStyle='#5b4675';ctx.lineWidth=4;ctx.beginPath();ctx.ellipse(width*.5,height*.42,width*.17,height*.18,0,0,2*Math.PI);ctx.fill();ctx.stroke();ctx.fillStyle='#301047';ctx.font='bold '+Math.round(width*.025)+'px sans-serif';ctx.textAlign='center';ctx.fillText(c.name,width*.5,height*.42,width*.3);ctx.restore();}
 }
 async function drawFrame(i){
  check(signal);const {scene,index,elapsedSeconds}=sceneFrameAt(scenes,i/fps);
  const transition=scene.transition??'none',progress=Math.min(1,elapsedSeconds/.35),previous=scenes[index-1];
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,width,height);
  if(index>0&&transition!=='none'&&progress<1&&previous.clipAssetId){
   const c=clips.get(previous.clipAssetId);await c.seek(previous.clipStartMs/1000+Math.max(0,previous.duration-1/fps));drawStatic(prior,previous,previous.duration);
  }else if(index>0&&transition!=='none'&&progress<1)drawStatic(prior,previous,previous.duration);
  if(scene.clipAssetId)await clips.get(scene.clipAssetId).seek(scene.clipStartMs/1000+elapsedSeconds);
  check(signal);drawStatic(scratch,scene,elapsedSeconds);
  if(index>0&&transition!=='none'&&progress<1){ctx.drawImage(prior,0,0);ctx.save();if(transition==='fade')ctx.globalAlpha=progress;if(transition==='slide')ctx.translate(width*(1-progress),0);if(transition==='pop'){ctx.translate(width/2,height/2);ctx.scale(.8+.2*progress,.8+.2*progress);ctx.translate(-width/2,-height/2);ctx.globalAlpha=progress;}ctx.drawImage(scratch,0,0);ctx.restore();}
  else ctx.drawImage(scratch,0,0);
 }
 function getAudio(offset,count){const result=audioBlock(offset,count),bytes=new Uint8Array(count*channels*2),v=new DataView(bytes.buffer);for(let i=0;i<count;i++)for(let c=0;c<channels;c++){const x=Math.max(-1,Math.min(1,result[c]?.[i]??result[0][i]));v.setInt16((i*channels+c)*2,Math.round(x<0?x*32768:x*32767),true);}return bytes;}
 const clear=()=>{for(const c of [canvas,scratch,prior]){c.width=1;c.height=1;}images.clear();sources.clear();for(const clip of clips.values())clip.close();clips.clear();};
 return {canvas,drawFrame,async getFrame(i){await drawFrame(i);return canvas.getContext('2d').getImageData(0,0,width,height).data;},getAudio,audioBlock,channels,audioFrames:durationMs*48,frameCount:durationMs*24/1000,durationMs,hasAudio,clear};
 }catch(e){for(const clip of clips.values())clip.close();throw e;}
}
