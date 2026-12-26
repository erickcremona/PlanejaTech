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
export async function encodeBrowserVideo({composition:c,format,context,signal,onProgress=()=>{}}){
 if(!formatSupported(format)||!context||context.state!=='running')throw Error('Codificador ou áudio indisponível neste navegador.');
 check(signal);const destination=context.createMediaStreamDestination(),buffer=context.createBuffer(c.channels,c.audioFrames,48000);
 for(let offset=0;offset<c.audioFrames;offset+=8192){check(signal);const result=c.audioBlock(offset,Math.min(8192,c.audioFrames-offset));for(let i=0;i<c.channels;i++)buffer.copyToChannel(result[i]??result[0],i,offset);if(offset%(8192*16)===0)await new Promise(r=>setTimeout(r,0));}
 const source=context.createBufferSource();source.buffer=buffer;source.connect(destination);
 let stream,recorder;
 try{
  await c.drawFrame(0);const video=c.canvas.captureStream(0),track=video.getVideoTracks()[0];if(!track||typeof track.requestFrame!=='function')throw Error('Captura de quadros indisponível.');
  stream=new MediaStream([...video.getVideoTracks(),...destination.stream.getAudioTracks()]);if(stream.getAudioTracks().length!==1)throw Error('Faixa de áudio indisponível.');
  recorder=new MediaRecorder(stream,{mimeType:mime[format],videoBitsPerSecond:2200000,audioBitsPerSecond:128000});
  const blob=await new Promise((resolve,reject)=>{
   let timer,watchdog,done=false,total=0,end=false;const parts=[];
   const clear=()=>{clearTimeout(timer);clearTimeout(watchdog);signal?.removeEventListener('abort',cancel);document.removeEventListener('visibilitychange',hidden);recorder.ondataavailable=null;recorder.onstop=null;recorder.onerror=null;};
   const finish=(e)=>{if(done)return;done=true;clear();if(e){try{if(recorder.state!=='inactive')recorder.stop();}catch{}reject(e);}else resolve(new Blob(parts));};
   const cancel=()=>finish(Object.assign(Error('Composição cancelada.'),{name:'AbortError'}));
   const hidden=()=>{if(document.hidden)finish(Error('Mantenha a tela aberta durante a composição.'));};
   recorder.onerror=()=>finish(Error('Codificação interrompida.'));
   recorder.ondataavailable=e=>{if(done||!e.data.size)return;total+=e.data.size;if(total>maxVideo){finish(Error('Vídeo excede 64 MiB.'));return;}parts.push(e.data);};
   recorder.onstop=()=>{if(!end||!total)finish(Error('Vídeo incompleto.'));else finish();};
   signal?.addEventListener('abort',cancel,{once:true});document.addEventListener('visibilitychange',hidden);
   try{
    recorder.start(250);const begin=context.currentTime+.015;source.start(begin);track.requestFrame();
    let next=1;
    let previousRequest=context.currentTime,lastWall=performance.now(),maxGap=0,maxDraw=0,maxDelay=0,maxProgress=0,slow=0;
    const tick=async()=>{if(done)return;try{
     check(signal);const elapsed=context.currentTime-begin;
     if(next>=c.frameCount){if(elapsed>=c.durationMs/1000){console.info('EC04_CADENCE '+JSON.stringify({stage:'complete',frames:next,maxGap,maxDraw,maxDelay,maxProgress,slow}));end=true;recorder.stop();return;}}
     else if(elapsed>=next/24){
      if(elapsed-next/24>.10)throw Error('Composição interrompida por atraso de quadros.');
      const wallBefore=performance.now(),drawBefore=context.currentTime;
      await c.drawFrame(next);if(done)return;check(signal);
      const requestTime=context.currentTime,requestWall=performance.now(),gap=(requestTime-previousRequest)*1000,wallGap=requestWall-lastWall,draw=requestWall-wallBefore,delay=(requestTime-begin-next/24)*1000;
      track.requestFrame();next++;const pb=performance.now();onProgress(next/c.frameCount*.85);const progressTime=performance.now()-pb;
      maxGap=Math.max(maxGap,gap,wallGap);maxDraw=Math.max(maxDraw,draw);maxDelay=Math.max(maxDelay,delay);maxProgress=Math.max(maxProgress,progressTime);
      if((gap>65||wallGap>65||draw>30||delay>45)&&slow<100){slow++;console.info('EC04_CADENCE '+JSON.stringify({stage:'slow',index:next-1,audioTime:requestTime-begin,gap,wallGap,draw,delay,progressTime,before:(drawBefore-begin)*1000}));}
      if(next%360===0)console.info('EC04_CADENCE '+JSON.stringify({stage:'checkpoint',frames:next,maxGap,maxDraw,maxDelay,maxProgress,slow}));
      previousRequest=requestTime;lastWall=requestWall;
     }
     const target=next>=c.frameCount?c.durationMs/1000:next/24;
     timer=setTimeout(tick,Math.max(1,Math.min(20,(target-(context.currentTime-begin))*1000)));
    }catch(e){finish(e);}};
    timer=setTimeout(tick,10);watchdog=setTimeout(()=>finish(Error('Tempo de composição excedido.')),c.durationMs+15000);
   }catch(e){finish(e);}
  });
  check(signal);const bytes=new Uint8Array(await blob.arrayBuffer());return format==='webm-vp8-opus'?finalizeWebm(bytes,c.durationMs):bytes;
 }finally{try{source.stop();}catch{}source.disconnect();destination.disconnect();for(const t of stream?.getTracks()??destination.stream.getTracks())t.stop();if(recorder?.state==='recording')recorder.stop();}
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
  const audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(bytes.slice().buffer);if(!audio.length||Math.abs(audio.duration-durationMs/1000)>.20)throw Error('Áudio decodificado divergente.');
  if(hasAudio){const channel=audio.getChannelData(0);if(!channel.some(v=>Math.abs(v)>.00001))throw Error('Faixa de áudio sem amostras audíveis.');}
  check(signal);return true;
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
}
