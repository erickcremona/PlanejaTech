export const maxVideo=64*1024*1024;
const mime={
 'mp4-avc-aac':'video/mp4;codecs=avc1.42001f,mp4a.40.2',
 'webm-vp8-opus':'video/webm;codecs=vp8,opus'
};
const check=signal=>{if(signal?.aborted)throw Object.assign(Error('Composição cancelada.'),{name:'AbortError'});};
export function formatSupported(format){if(window.PlanejaAndroid)return format==='mp4-avc-aac'&&typeof window.PlanejaAndroid.startStudioVideo==='function';try{return !!(window.MediaRecorder&&window.AudioContext&&HTMLCanvasElement.prototype.captureStream&&MediaRecorder.isTypeSupported(mime[format]));}catch{return false;}}
export const mimeFor=format=>format==='mp4-avc-aac'?'video/mp4':'video/webm';
export async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');}
export function b64(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);}
export function unb64(data,length){if(typeof data!=='string'||data.length!==4*Math.ceil(length/3))throw Error('Bloco inválido.');const s=atob(data);if(s.length!==length||btoa(s)!==data)throw Error('Bloco inválido.');return Uint8Array.from(s,c=>c.charCodeAt(0));}
const segmentLevel=new Set([0x114d9b74,0x1549a966,0x1654ae6b,0x1f43b675,0x1c53bb6b,0x1941a469,0x1043a770,0x1254c367]);
const clusterChildren=new Set([0xe7,0x5854,0xa7,0xab,0xa3,0xa0,0xaf,0xec,0xbf]);
function vint(b,p,to,id=false){if(p>=to)throw Error('Contêiner truncado.');let n=1,mask=128;while(n<=8&&!(b[p]&mask)){n++;mask>>=1;}if(n>8||p+n>to||id&&n>4)throw Error('Contêiner truncado.');let x=BigInt(id?b[p]:b[p]&~mask);for(let i=1;i<n;i++)x=x*256n+BigInt(b[p+i]);const unknown=!id&&x===(1n<<BigInt(7*n))-1n;if(x>BigInt(Number.MAX_SAFE_INTEGER)&&!unknown)throw Error('Contêiner fora do limite.');return {n,x:Number(x),unknown};}
function numberBytes(n,size){const bytes=new Uint8Array(size);let x=BigInt(n);for(let i=size-1;i>=0;i--){bytes[i]=Number(x&255n);x>>=8n;}if(x)throw Error('Campo fora do limite.');return bytes;}
function sizeBytes(n,len){while(len<8&&BigInt(n)>=(1n<<BigInt(7*len))-1n)len++;if(BigInt(n)>=(1n<<BigInt(7*len))-1n)throw Error('Tamanho de contêiner fora do limite.');return numberBytes(BigInt(n)|(1n<<BigInt(7*len)),len);}
function concat(...pieces){const length=pieces.reduce((n,b)=>n+b.length,0);if(length>maxVideo)throw Error('Vídeo excede 64 MiB.');const result=new Uint8Array(length);let pos=0;for(const b of pieces){result.set(b,pos);pos+=b.length;}return result;}
// Chromium MediaRecorder emits one unknown-sized Cluster per timeslice.
// Resolve each Cluster by walking exact finite child boundaries; never search
// for byte patterns inside encoded packets. Keep all packet bytes unchanged.
export function finalizeWebm(bytes,expectedMs){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>maxVideo||!Number.isFinite(expectedMs)||expectedMs<=0||expectedMs>180000)throw Error('Contêiner inválido.');
 let count=0;
 function header(p,to){if(++count>100000)throw Error('Contêiner fora do limite.');const id=vint(bytes,p,to,true),size=vint(bytes,p+id.n,to),start=p+id.n+size.n,end=size.unknown?null:start+size.x;if(end!==null&&(end>to||end<start))throw Error('Contêiner inválido.');return {id:id.x,p,start,end,idn:id.n,sizen:size.n,unknown:size.unknown};}
 function clusterEnd(from,to){for(let p=from;p<to;){const h=header(p,to);if(segmentLevel.has(h.id))return p;if(!clusterChildren.has(h.id)||h.unknown)throw Error('Cluster WebM fora do perfil.');p=h.end;}return to;}
 function elements(from,to,level='child'){const list=[];for(let p=from;p<to;){const h=header(p,to);if(h.unknown){if(level==='root'&&h.id===0x18538067)h.end=to;else if(level==='segment'&&h.id===0x1f43b675)h.end=clusterEnd(h.start,to);else throw Error('Tamanho WebM desconhecido fora do perfil.');}if(h.end<=p)throw Error('Contêiner inválido.');list.push(h);p=h.end;}return list;}
 const one=(list,id,optional=false)=>{const found=list.filter(e=>e.id===id);if(found.length>1||!optional&&!found.length)throw Error('Estrutura WebM inválida.');return found[0];};
 const uint=e=>{if(!e||e.end-e.start<1||e.end-e.start>8)throw Error('Inteiro WebM inválido.');const result=bytes.subarray(e.start,e.end).reduce((n,b)=>n*256+b,0);if(!Number.isSafeInteger(result))throw Error('Inteiro WebM fora do limite.');return result;};
 const children=e=>elements(e.start,e.end);
 const top=elements(0,bytes.length,'root'),segment=one(top,0x18538067),items=elements(segment.start,segment.end,'segment'),info=one(items,0x1549a966),entries=children(info),duration=one(entries,0x4489,true),scale=one(entries,0x2ad7b1,true),ns=scale?uint(scale):1000000;
 if(ns<1||ns>1e9)throw Error('Escala de tempo inválida.');
 const trackEntries=children(one(items,0x1654ae6b)).filter(e=>e.id===0xae),tracks=new Map();
 for(const e of trackEntries){
  const detail=children(e),id=uint(one(detail,0xd7)),type=uint(one(detail,0x83)),codecEntry=one(detail,0x86);
  const codec=String.fromCharCode(...bytes.subarray(codecEntry.start,codecEntry.end));
  if(tracks.has(id)||[...tracks.values()].some(t=>t.type===type)||!(type===1&&codec==='V_VP8'||type===2&&codec==='A_OPUS'))throw Error('Codec WebM fora do perfil.');
  tracks.set(id,{type,first:null,last:null,end:0,count:0});
 }
 if(tracks.size!==2)throw Error('Faixas audiovisual ausentes.');
 const clusters=items.filter(e=>e.id===0x1f43b675);if(!clusters.length)throw Error('Vídeo sem clusters.');
 function block(b,t,packetDuration){
  const id=vint(bytes,b.start,b.end),track=tracks.get(id.x),p=b.start+id.n,payload=p+3;
  if(id.unknown||!track||payload>=b.end||bytes[p+2]&6)throw Error('Bloco WebM fora do perfil.');
  const stamp=(t+new DataView(bytes.buffer,bytes.byteOffset+p,2).getInt16(0,false))*ns/1000000;
  if(stamp< -100||track.last!==null&&stamp<track.last||track.count>=20000)throw Error('Tempos WebM inválidos.');
  if(track.type===1&&track.last!==null&&stamp-track.last>2*1000/24+Math.min(2,2*ns/1000000))throw Error('Intervalo entre quadros acima do limite de composição.');
  if(packetDuration===undefined){
   if(track.type===1)packetDuration=1000/24;
   else{const toc=bytes[payload],cfg=toc>>3,base=cfg<12?[10,20,40,60][cfg%4]:cfg<16?[10,20][cfg%2]:[2.5,5,10,20][cfg%4],code=toc&3,n=code===0?1:code===3?(payload+1<b.end?bytes[payload+1]&63:0):2;if(!n||base*n>120)throw Error('Pacote Opus inválido.');packetDuration=base*n;}
  }
  if(!Number.isFinite(packetDuration)||packetDuration<=0||packetDuration>150)throw Error('Duração de pacote inválida.');
  track.count++;track.first??=stamp;track.last=stamp;track.end=Math.max(track.end,stamp+packetDuration);
 }
 for(const c of clusters){const es=children(c),clock=uint(one(es,0xe7));for(const e of es){if(e.id===0xa3)block(e,clock);else if(e.id===0xa0){const group=children(e),d=one(group,0x9b,true);block(one(group,0xa1),clock,d?uint(d)*ns/1000000:undefined);}}}
 const video=[...tracks.values()].find(t=>t.type===1),audio=[...tracks.values()].find(t=>t.type===2);
 if([video,audio].some(t=>!t.count||Math.abs(t.first)>100)||Math.abs(video.count-expectedMs*24/1000)>1||Math.abs(video.end-video.first-expectedMs)>85||Math.abs(audio.end-audio.first-expectedMs)>90)throw Error('Duração real do vídeo ou áudio divergente.');
 const actualMs=Math.max(video.end,audio.end);
 if(!Number.isFinite(actualMs)||Math.abs(actualMs-expectedMs)>125)throw Error('Duração real do vídeo divergente.');
 // Only normalize streaming layout where shifting offsets is safe. A valid
 // finite cluster file with existing duration can pass through unchanged.
 if(duration&&clusters.every(c=>!c.unknown))return bytes;
 if(!segment.unknown||items.some(e=>[0x114d9b74,0x1c53bb6b,0xbf].includes(e.id))||entries.some(e=>e.id===0xbf))throw Error('WebM com índices fora do perfil de finalização.');
 const field=new Uint8Array(11);field.set([0x44,0x89,0x88]);new DataView(field.buffer).setFloat64(3,actualMs*1000000/ns,false);
 const pieces=[bytes.subarray(0,segment.start)];let cursor=segment.start;
 for(const e of items){
  if(e.p!==cursor)throw Error('Contêiner inválido.');cursor=e.end;
  if(e===info&&!duration)pieces.push(bytes.subarray(e.p,e.p+e.idn),sizeBytes(e.end-e.start+field.length,e.sizen),bytes.subarray(e.start,e.end),field);
  else if(e.id===0x1f43b675&&e.unknown)pieces.push(bytes.subarray(e.p,e.p+e.idn),sizeBytes(e.end-e.start,e.sizen),bytes.subarray(e.start,e.end));
  else pieces.push(bytes.subarray(e.p,e.end));
 }
 if(cursor!==segment.end)throw Error('Contêiner incompleto.');
 pieces.push(bytes.subarray(segment.end));return concat(...pieces);
}
// Avoid rendering React progress at frame cadence on the same event loop
// which must meet the observed capture deadlines. Keep the accepted media
// clock unchanged and always deliver the final encoding progress value.
export function reportBrowserProgress(next,frameCount,onProgress){
 if(next===frameCount||next%6===0)onProgress(next/frameCount*.85);
}
// Qualify only the capture path before recording: an actual presented frame,
// on the very same stream, not a MediaRecorder start notification or an ACK.
// The temporary muted consumer is detached before the single actual recorder.
async function qualifyCapture(videoStream,width,height,present,signal){
 const track=videoStream.getVideoTracks()[0],video=document.createElement('video');
 if(!track||track.readyState!=='live'||typeof video.requestVideoFrameCallback!=='function')throw Error('Captura de quadros indisponível.');
 video.muted=true;video.playsInline=true;
 try{
  await new Promise((resolve,reject)=>{
   let timer,callback,done=false;
   const clean=()=>{clearTimeout(timer);if(callback!==undefined)video.cancelVideoFrameCallback(callback);video.removeEventListener('error',bad);signal?.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',hidden);};
   const finish=e=>{if(done)return;done=true;clean();e?reject(e):resolve();};
   const bad=()=>finish(Error('Não foi possível preparar a captura de vídeo.'));
   const cancel=()=>finish(Object.assign(Error('Composição cancelada.'),{name:'AbortError'}));
   const hidden=()=>{if(document.hidden)bad();};
   video.addEventListener('error',bad,{once:true});signal?.addEventListener('abort',cancel,{once:true});document.addEventListener('visibilitychange',hidden);
   timer=setTimeout(bad,4000);
   try{
    check(signal);if(document.hidden)throw Error('Mantenha a tela aberta durante a composição.');
    callback=video.requestVideoFrameCallback((_,meta)=>{
     callback=undefined;
     if(video.readyState<2||video.videoWidth!==width||video.videoHeight!==height||!(meta.presentedFrames>0))bad();
     else finish();
    });
    video.srcObject=videoStream;void video.play().catch(bad);
    track.requestFrame();present();
   }catch(e){finish(e);}
  });
 }finally{video.pause();video.srcObject=null;video.removeAttribute('src');video.load();}
}

export async function encodeBrowserVideo({composition:c,format,context,signal,onProgress=()=>{}}){
 if(!formatSupported(format)||!context||context.state!=='running')throw Error('Codificador ou áudio indisponível neste navegador.');
 let destination,buffer,source,video,stream,recorder,capture;
 try{
  check(signal);destination=context.createMediaStreamDestination();buffer=context.createBuffer(c.channels,c.audioFrames,48000);
  for(let offset=0;offset<c.audioFrames;offset+=8192){check(signal);const result=c.audioBlock(offset,Math.min(8192,c.audioFrames-offset));for(let i=0;i<c.channels;i++)buffer.copyToChannel(result[i]??result[0],i,offset);if(offset%(8192*16)===0)await new Promise(r=>setTimeout(r,0));}
  source=context.createBufferSource();source.buffer=buffer;source.connect(destination);
  // Keep at most one additional capture surface. A prepared scene can be
  // drawn ahead on the original render surface without painting the track.
  const {width,height}=c.canvas;
  if(!((width===1280&&height===720)||(width===1920&&height===1080)))throw Error('Resolução de captura fora do perfil.');
  capture=document.createElement('canvas');capture.width=width;capture.height=height;
  const captureContext=capture.getContext('2d');if(!captureContext)throw Error('Captura de quadros indisponível.');
  captureContext.globalCompositeOperation='copy';
  const present=()=>captureContext.drawImage(c.canvas,0,0,width,height);
  await c.drawFrame(0);check(signal);present();
  video=capture.captureStream(0);const track=video.getVideoTracks()[0];
  if(!track||typeof track.requestFrame!=='function')throw Error('Captura de quadros indisponível.');
  stream=new MediaStream([...video.getVideoTracks(),...destination.stream.getAudioTracks()]);
  if(stream.getAudioTracks().length!==1||stream.getAudioTracks()[0].readyState!=='live')throw Error('Faixa de áudio indisponível.');
  await qualifyCapture(video,width,height,present,signal);check(signal);
  // The readiness frame was never recorded. Reset the original frame before
  // the recorder starts. No padding, discarded prefix or clock rewrite.
  await c.drawFrame(0);check(signal);present();
  if(document.hidden||context.state!=='running'||track.readyState!=='live')throw Error('Captura indisponível.');
  recorder=new MediaRecorder(stream,{mimeType:mime[format],videoBitsPerSecond:2200000,audioBitsPerSecond:128000});
  const blob=await new Promise((resolve,reject)=>{
   const frame=1/24,maxLate=frame/2,maxGap=2*frame+.002,minGap=frame/2;
   let timer,watchdog,done=false,total=0,end=false,started=false,begin,next=1,lastRequest,prepared=-1;const parts=[];
   const clear=()=>{clearTimeout(timer);clearTimeout(watchdog);signal?.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',hidden);recorder.onstart=null;recorder.ondataavailable=null;recorder.onstop=null;recorder.onerror=null;};
   const finish=e=>{if(done)return;done=true;clear();if(e){try{if(recorder.state!=='inactive')recorder.stop();}catch{}reject(e);}else resolve(new Blob(parts));};
   const cancel=()=>finish(Object.assign(Error('Composição cancelada.'),{name:'AbortError'}));
   const hidden=()=>{if(document.hidden)finish(Error('Mantenha a tela aberta durante a composição.'));};
   const elapsed=()=>context.currentTime-begin;
   const late=()=>Error('Composição interrompida por atraso de quadros.');
   const checkClock=()=>{check(signal);if(context.state!=='running'||document.hidden||track.readyState!=='live')throw Error('Captura interrompida.');};
   function schedule(){
    if(done)return;
    const target=next>=c.frameCount?c.durationMs/1000:next*frame;
    timer=setTimeout(tick,Math.max(1,Math.min(20,(target-elapsed())*1000)));
   }
   async function prepare(i){
    try{
     checkClock();await c.drawFrame(i);if(done)return;checkClock();prepared=i;
     // Never race a stale asynchronous scene into the capture surface.
     // A discarded late frame is a failed composition, not a catch-up burst.
     if(elapsed()-i*frame>maxLate)throw late();
     schedule();
    }catch(e){finish(e);}
   }
   function tick(){
    if(done)return;
    try{
     checkClock();const passed=elapsed(),target=next>=c.frameCount?c.durationMs/1000:next*frame;
     if(passed<target){schedule();return;}
     if(next>=c.frameCount){if(passed-target>maxGap)throw late();end=true;recorder.stop();return;}
     if(prepared!==next||passed-target>maxLate)throw late();
     // No await between exact prepared pixels and requestFrame. Guard both
     // sides of the paint/request, and bound wall-clock as well as audio time.
     const before=performance.now(),gap=(before-lastRequest)/1000;
     if(gap<minGap||gap>maxGap)throw late();
     present();checkClock();if(elapsed()-target>maxLate||(performance.now()-lastRequest)/1000>maxGap)throw late();
     track.requestFrame();lastRequest=performance.now();
     if(elapsed()-target>maxLate||(lastRequest-before)/1000>maxGap|| (lastRequest-before)/1000+gap>maxGap)throw late();
     next++;prepared=-1;reportBrowserProgress(next,c.frameCount,onProgress);
     if(next>=c.frameCount)schedule();else void prepare(next);
    }catch(e){finish(e);}
   }
   recorder.onstart=()=>{started=true;};
   recorder.onerror=()=>finish(Error('Codificação interrompida.'));
   recorder.ondataavailable=e=>{if(done||!e.data.size)return;total+=e.data.size;if(total>maxVideo){finish(Error('Vídeo excede 64 MiB.'));return;}parts.push(e.data);};
   recorder.onstop=()=>{if(!started||!end||!total)finish(Error('Vídeo incompleto.'));else finish();};
   signal?.addEventListener('abort',cancel,{once:true});document.addEventListener('visibilitychange',hidden);
   try{
    checkClock();recorder.start(250);begin=context.currentTime+.015;source.start(begin);
    // Repaint frame zero after actual start (the readiness consumer may
    // already have consumed the capture track's initial frame).
    present();track.requestFrame();lastRequest=performance.now();
    if(elapsed()>maxLate)throw late();
    // Start the same audio timeline once. Start-event is not an encoder ACK;
    // the single recording must independently pass the unchanged output guard.
    watchdog=setTimeout(()=>finish(Error('Tempo de composição excedido.')),c.durationMs+15000);
    if(next>=c.frameCount)schedule();else void prepare(next);
   }catch(e){finish(e);}
  });
  check(signal);const bytes=new Uint8Array(await blob.arrayBuffer());return format==='webm-vp8-opus'?finalizeWebm(bytes,c.durationMs):bytes;
 }finally{
  try{if(recorder&&recorder.state!=='inactive')recorder.stop();}catch{}
  try{source?.stop();}catch{}try{source?.disconnect();}catch{}try{destination?.disconnect();}catch{}
  for(const t of new Set([...(stream?.getTracks()??[]),...(video?.getTracks()??[]),...(destination?.stream.getTracks()??[])]))try{t.stop();}catch{}
  if(capture){capture.width=1;capture.height=1;}
 }
}
export async function verifyVideo(bytes,{format,width,height,durationMs,signal,hasAudio}){
 check(signal);if(!bytes.length||bytes.length>maxVideo)throw Error('Vídeo inválido.');
 const url=URL.createObjectURL(new Blob([bytes],{type:mimeFor(format)})),video=document.createElement('video');video.preload='auto';video.muted=true;
 const wait=(event,action)=>new Promise((resolve,reject)=>{
  let timer;const clean=()=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',bad);signal?.removeEventListener('abort',cancel);};
  const ok=()=>{clean();resolve();},bad=()=>{clean();reject(Error('Não foi possível decodificar o vídeo.'));},cancel=()=>{clean();reject(Object.assign(Error('Composição cancelada.'),{name:'AbortError'}));};
  video.addEventListener(event,ok,{once:true});video.addEventListener('error',bad,{once:true});signal?.addEventListener('abort',cancel,{once:true});timer=setTimeout(bad,8000);try{action();}catch{bad();}
 });
 try{
  await wait('loadeddata',()=>{video.src=url;video.load();});
  if(video.videoWidth!==width||video.videoHeight!==height||!Number.isFinite(video.duration)||Math.abs(video.duration-durationMs/1000)>.20)throw Error('Resolução ou duração decodificada divergente.');
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;const ctx=canvas.getContext('2d');
  ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);
  await wait('seeked',()=>video.currentTime=Math.max(0,video.duration-.08));ctx.drawImage(video,0,0,32,18);ctx.getImageData(0,0,32,18);
  check(signal);
  // Decode the actual multiplexed audio stream; never substitute the input PCM.
  const audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(bytes.slice().buffer);if(!audio.length||Math.abs(audio.duration-durationMs/1000)>.20||!Number.isFinite(audio.duration)||![1,2].includes(audio.numberOfChannels)||typeof hasAudio!=='boolean')throw Error('Áudio decodificado divergente.');
  // Presence and effective contribution are different. The caller derives
  // the expected energy from precisely the authorized immutable snapshot.
  let peak=0;
  for(let i=0;i<audio.numberOfChannels;i++)for(const sample of audio.getChannelData(i)){if(!Number.isFinite(sample))throw Error('Áudio decodificado inválido.');peak=Math.max(peak,Math.abs(sample));}
  if(hasAudio&&!(peak>.00001))throw Error('Faixa de áudio sem amostras audíveis.');
  if(!hasAudio&&!(peak<.001))throw Error('Faixa de áudio silenciosa contém som não previsto.');
  check(signal);return true;
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
}
