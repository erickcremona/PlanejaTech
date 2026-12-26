import * as M from './vendor/mediabunny.mjs';
const LIMIT=64*1024*1024, FPS=24, RATE=48000;
const sizes=Object.freeze({'720p':[1280,720],'1080p':[1920,1080]});
const stamp=i=>Math.round(i*1e6/FPS);
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const need=(ok,why)=>{if(!ok)throw Error(why)};
async function bounded(p,ms,stage){let timer;try{return await Promise.race([p,new Promise((_,r)=>timer=setTimeout(()=>r(Error(stage+': deadline')),ms))])}finally{clearTimeout(timer)}}
function render(ctx,i,width,height){ctx.fillStyle='#365273';ctx.fillRect(0,0,width,height);ctx.fillStyle='white';ctx.font='60px monospace';ctx.fillText(String(i),40,110);for(let bit=0;bit<13;bit++){ctx.fillStyle=(i>>bit)&1?'white':'black';ctx.fillRect(40+bit*40,190,40,70)}ctx.fillStyle='#90ba58';ctx.fillRect((i*13)%1000,380,180,140);}
function marker(i,seconds){const t=i/RATE, first=t>=1&&t<1.25, last=t>=seconds-1&&t<seconds-.75;return first||last?((i%48)<24?.35:-.35):0;}
function sink(){const out=new Uint8Array(LIMIT),ranges=[];let end=0,closed=false,aborted=false;const writable=new WritableStream({write(c){need(!closed&&c.type==='write'&&c.data instanceof Uint8Array&&Number.isSafeInteger(c.position)&&c.position>=0&&c.position<=LIMIT-c.data.length,'mux write range');const stop=c.position+c.data.length;out.set(c.data,c.position);end=Math.max(end,stop);ranges.push([c.position,stop]);need(ranges.length<=250000,'mux write count')},close(){closed=true},abort(){closed=true;aborted=true}});return {writable,finish(){need(closed&&!aborted&&end>0,'mux incomplete');let covered=0;for(const [start,stop] of ranges.sort((a,b)=>a[0]-b[0])){need(start<=covered,'mux unwritten gap');covered=Math.max(covered,stop)}need(covered===end,'mux incomplete range');return out.slice(0,end)}}}
function codecConfig(format,width,height){const video={codec:format==='webm'?'vp8':'avc1.420028',width,height,framerate:FPS,bitrate:1500000,hardwareAcceleration:'prefer-software',latencyMode:'realtime'};if(format==='mp4')video.avc={format:'avc'};const audio={codec:format==='webm'?'opus':'mp4a.40.2',sampleRate:RATE,numberOfChannels:1,bitrate:64000};return {video,audio}}
async function encode(format,seconds,resolution,signal,progress){
 need(Object.hasOwn(sizes,resolution)&&!(resolution==='1080p'&&seconds!==4),'unapproved resolution/duration');
 const [width,height]=sizes[resolution];
 need(['webm','mp4'].includes(format)&&[4,180].includes(seconds),'fixture selection');
 need(isSecureContext&&typeof VideoEncoder==='function'&&typeof AudioEncoder==='function'&&typeof VideoFrame==='function'&&typeof AudioData==='function','WebCodecs unavailable');
 const configs=codecConfig(format,width,height),vs=await bounded(VideoEncoder.isConfigSupported(configs.video),10000,'video capability'),as=await bounded(AudioEncoder.isConfigSupported(configs.audio),10000,'audio capability');
 need(vs.supported&&vs.config.codec===configs.video.codec,'video codec unsupported');need(as.supported&&as.config.codec===configs.audio.codec,'audio codec unsupported');
 const frames=seconds*FPS,samples=seconds*RATE,video=[],audio=[],started=performance.now();let used=0,failure=null,maxVideoQueue=0,maxAudioQueue=0;
 function check(){need(!signal.aborted,'cancelled');need(!document.hidden,'hidden');if(failure)throw failure;need(performance.now()-started<480000,'overall deadline')}
 function collect(target,chunk,meta){try{check();need(Number.isSafeInteger(chunk.timestamp)&&Number.isSafeInteger(chunk.duration)&&chunk.duration>0&&chunk.byteLength>0,'encoder packet timing/bytes');need(used+chunk.byteLength<=LIMIT,'encoded bytes cap');const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);used+=data.length;const p={timestamp:chunk.timestamp,duration:chunk.duration,type:chunk.type,data,meta:meta?structuredClone(meta):undefined};if(target===video){const i=target.length;need(i<frames&&p.timestamp===stamp(i)&&p.duration===stamp(i+1)-stamp(i)&&(i%48!==0||p.type==='key'),'video encoder changed declared time/order/key');}else{need(target.length<samples/480+8,'audio packet count');if(target.length){const prior=target.at(-1);need(p.timestamp===prior.timestamp+prior.duration||Math.abs(p.timestamp-(prior.timestamp+prior.duration))<=1,'audio packet PTS discontinuity');}}target.push(p)}catch(e){failure=e}}
 const ve=new VideoEncoder({output:(c,m)=>collect(video,c,m),error:e=>failure=e}),ae=new AudioEncoder({output:(c,m)=>collect(audio,c,m),error:e=>failure=e});
 const canvas=document.querySelector('#frame');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{alpha:false});let output;
 const cancel=()=>{for(const e of [ve,ae])try{if(e.state==='configured')e.reset()}catch{}};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  ve.configure(configs.video);ae.configure(configs.audio);let sampleOffset=0;
  for(let index=0;index<frames;index++){
   check();render(ctx,index,width,height);const frame=new VideoFrame(canvas,{timestamp:stamp(index),duration:stamp(index+1)-stamp(index)});try{ve.encode(frame,{keyFrame:index%48===0});maxVideoQueue=Math.max(maxVideoQueue,ve.encodeQueueSize)}finally{frame.close()}
   while(sampleOffset<Math.round((index+1)*RATE/FPS)&&sampleOffset<samples){const n=Math.min(960,samples-sampleOffset),data=Float32Array.from({length:n},(_,i)=>marker(sampleOffset+i,seconds));const block=new AudioData({format:'f32-planar',sampleRate:RATE,numberOfFrames:n,numberOfChannels:1,timestamp:Math.round(sampleOffset*1e6/RATE),data});try{ae.encode(block);maxAudioQueue=Math.max(maxAudioQueue,ae.encodeQueueSize)}finally{block.close()}sampleOffset+=n}
   // Bound pending encoder work without requesting a per-block flush (flush
   // could reset GOP/audio packetization). Stall fails, never invents samples.
   let wait=performance.now();while(ve.encodeQueueSize>8||ae.encodeQueueSize>16){check();need(performance.now()-wait<10000,'encoder backpressure timeout');await new Promise(r=>setTimeout(r,2))}
   if(index%48===0){progress('encoding '+index+'/'+frames);await new Promise(r=>setTimeout(r,0))}
  }
  await bounded(Promise.all([ve.flush(),ae.flush()]),20000,'encoder flush');check();need(video.length===frames&&audio.length>0,'missing encoded output');need(sampleOffset===samples,'missing input PCM');
  need(video[0].meta?.decoderConfig&&audio[0].meta?.decoderConfig,'decoder config absent');
  const writer=sink(),target=new M.StreamTarget(writer.writable,{chunked:false});
  output=new M.Output({format:format==='webm'?new M.WebMOutputFormat({appendOnly:false,minimumClusterDuration:1}):new M.Mp4OutputFormat({fastStart:false}),target});
  const vsrc=new M.EncodedVideoPacketSource(format==='webm'?'vp8':'avc'),asrc=new M.EncodedAudioPacketSource(format==='webm'?'opus':'aac');
  // Do not supply frameRate metadata: preserve original explicit timestamps,
  // not a muxer's frame-grid snap. Independent probe allows only representable
  // container tick quantization and reports it separately from encoder PTS.
  output.addVideoTrack(vsrc,{maximumPacketCount:frames});output.addAudioTrack(asrc,{maximumPacketCount:audio.length});output.setMetadataTags({creationTime:null});
  await bounded(output.start(),10000,'mux start');let vi=0,ai=0;
  while(vi<video.length||ai<audio.length){
   check();const isVideo=ai===audio.length||vi<video.length&&video[vi].timestamp<=audio[ai].timestamp;
   const index=isVideo?vi++:ai++,p=(isVideo?video:audio)[index],source=isVideo?vsrc:asrc;
   const packet=new M.EncodedPacket(p.data,p.type,p.timestamp/1e6,p.duration/1e6,index);need(packet.microsecondTimestamp===p.timestamp&&packet.microsecondDuration===p.duration,'mux input changed original encoder timing');
   await bounded(source.add(packet,p.meta),20000,'mux packet');
  }
  await bounded(output.finalize(),30000,'mux finalize');check();
  const bytes=writer.finish(),packetMeta=async list=>Promise.all(list.map(async p=>({timestampUs:p.timestamp,durationUs:p.duration,type:p.type,bytes:p.data.length,sha256:await sha(p.data)})));
  return {bytes,manifest:{classification:'browser-WebCodecs-candidate-unverified',format,seconds,resolution,frames,samples,width,height,fps:FPS,sampleRate:RATE,configs,observed:{video:await packetMeta(video),audio:await packetMeta(audio)},maxVideoQueue,maxAudioQueue,bytes:bytes.length,sha256:await sha(bytes),elapsedMs:Math.round(performance.now()-started),userAgent:navigator.userAgent,productE2E:'NOT_RUN'}};
 }catch(e){if(output)try{await output.cancel()}catch{};throw e}finally{for(const e of [ve,ae])if(e.state!=='closed')e.close();signal.removeEventListener('abort',cancel)}
}
const status=document.querySelector('#status'),run=document.querySelector('#run'),download=document.querySelector('#download'),manifest=document.querySelector('#manifest'),preview=document.querySelector('#preview');let controller,urls=[];
function clear(){preview.pause();preview.removeAttribute('src');preview.hidden=true;for(const url of urls)URL.revokeObjectURL(url);urls=[];download.hidden=manifest.hidden=true}
run.onclick=async()=>{clear();run.disabled=true;controller=new AbortController();status.textContent='Running';try{const r=await encode(document.querySelector('#format').value,Number(document.querySelector('#seconds').value),document.querySelector('#resolution').value,controller.signal,s=>status.textContent=s);const url=URL.createObjectURL(new Blob([r.bytes],{type:'video/'+r.manifest.format})),m=URL.createObjectURL(new Blob([JSON.stringify(r.manifest)],{type:'application/json'}));urls=[url,m];download.href=url;download.download='candidate.'+r.manifest.format;manifest.href=m;manifest.download='manifest.json';download.hidden=manifest.hidden=false;preview.src=url;preview.hidden=false;status.textContent=JSON.stringify({status:'ENCODED_NOT_INDEPENDENTLY_VERIFIED',sha256:r.manifest.sha256,bytes:r.bytes.length,elapsedMs:r.manifest.elapsedMs})}catch(e){clear();status.textContent=JSON.stringify({status:'FAILED',firstFailure:String(e?.message??e).slice(0,240)})}finally{run.disabled=false;controller=null}};
document.querySelector('#cancel').onclick=()=>controller?.abort();window.addEventListener('pagehide',()=>{controller?.abort();clear()});
