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
function vint(b,p,id=false){let n=1,mask=128;while(n<=8&&!(b[p]&mask)){n++;mask>>=1;}if(n>8||p+n>b.length)throw Error('Contêiner truncado.');let x=BigInt(id?b[p]:b[p]&~mask);for(let i=1;i<n;i++)x=x*256n+BigInt(b[p+i]);const unknown=!id&&x===(1n<<BigInt(7*n))-1n;if(x>BigInt(Number.MAX_SAFE_INTEGER)&&!unknown)throw Error('Contêiner fora do limite.');return {n,x:Number(x),unknown};}
function elements(b,from,to){const out=[];for(let p=from;p<to;){const id=vint(b,p,true),size=vint(b,p+id.n),start=p+id.n+size.n,end=size.unknown?to:start+size.x;if(end>to||end<start||end<=p)throw Error('Contêiner inválido.');out.push({id:id.x,p,start,end,idn:id.n,sizen:size.n,unknown:size.unknown});p=end;}return out;}
function numberBytes(n,size){const bytes=new Uint8Array(size);let x=BigInt(n);for(let i=size-1;i>=0;i--){bytes[i]=Number(x&255n);x>>=8n;}if(x)throw Error('Campo fora do limite.');return bytes;}
function sizeBytes(n,len){if(BigInt(n)>=(1n<<BigInt(7*len))-1n)throw Error('Tamanho de contêiner fora do limite.');return numberBytes(BigInt(n)|(1n<<BigInt(7*len)),len);}
function concat(...pieces){const length=pieces.reduce((n,b)=>n+b.length,0);if(length>maxVideo)throw Error('Vídeo excede 64 MiB.');const result=new Uint8Array(length);let pos=0;for(const b of pieces){result.set(b,pos);pos+=b.length;}return result;}
// MediaRecorder commonly emits a streaming WebM without finite Duration.
// Inspect actual cluster timecodes and final block timestamp, then add Info
// Duration only for simple streaming layout (no seek indexes to invalidate).
function finalizeWebm(bytes,expectedMs){
 const top=elements(bytes,0,bytes.length),segment=top.find(e=>e.id===0x18538067);if(!segment)throw Error('WebM inválido.');
 const children=elements(bytes,segment.start,segment.end),info=children.find(e=>e.id===0x1549a966);if(!info)throw Error('WebM sem informações.');
 const entries=elements(bytes,info.start,info.end),duration=entries.find(e=>e.id===0x4489);
 if(duration)return bytes;
 if(!segment.unknown||children.some(e=>[0x114d9b74,0x1c53bb6b].includes(e.id)))throw Error('WebM sem duração verificável neste perfil.');
 const scale=entries.find(e=>e.id===0x2ad7b1),ns=scale?bytes.subarray(scale.start,scale.end).reduce((n,b)=>n*256+b,0):1000000;
 let last=-1;
 for(const c of children.filter(e=>e.id===0x1f43b675)){
  const es=elements(bytes,c.start,c.end),clock=es.find(e=>e.id===0xe7);if(!clock)throw Error('Cluster sem tempo.');
  const base=bytes.subarray(clock.start,clock.end).reduce((n,b)=>n*256+b,0);
  for(const block of es.filter(e=>e.id===0xa3)){
   const t=vint(bytes,block.start),p=block.start+t.n;if(p+2>block.end)throw Error('Bloco inválido.');
   const relative=new DataView(bytes.buffer,bytes.byteOffset+p,2).getInt16(0,false);last=Math.max(last,base+relative);
  }
 }
 const actualMs=last*ns/1000000+1000/24;
 if(last<0||Math.abs(actualMs-expectedMs)>125)throw Error('Duração real do vídeo divergente.');
 const field=new Uint8Array(11);field.set([0x44,0x89,0x88]);new DataView(field.buffer).setFloat64(3,actualMs*1000000/ns,false);
 return concat(bytes.subarray(0,info.p+info.idn),sizeBytes(info.end-info.start+field.length,info.sizen),bytes.subarray(info.start,info.end),field,bytes.subarray(info.end));
}
export async function encodeBrowserVideo({composition:c,format,context,signal,onProgress=()=>{}}){
 if(!formatSupported(format)||!context||context.state!=='running')throw Error('Codificador ou áudio indisponível neste navegador.');
 check(signal);const destination=context.createMediaStreamDestination(),buffer=context.createBuffer(c.channels,c.audioFrames,48000);
 for(let offset=0;offset<c.audioFrames;offset+=8192){check(signal);const result=c.audioBlock(offset,Math.min(8192,c.audioFrames-offset));for(let i=0;i<c.channels;i++)buffer.copyToChannel(result[i]??result[0],i,offset);if(offset%(8192*16)===0)await new Promise(r=>setTimeout(r,0));}
 const source=context.createBufferSource();source.buffer=buffer;source.connect(destination);
 let stream,recorder;
 try{
  c.drawFrame(0);const video=c.canvas.captureStream(0),track=video.getVideoTracks()[0];if(!track||typeof track.requestFrame!=='function')throw Error('Captura de quadros indisponível.');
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
    const tick=()=>{if(done)return;try{
     check(signal);const elapsed=context.currentTime-begin;
     if(next>=c.frameCount){if(elapsed>=c.durationMs/1000){end=true;recorder.stop();return;}}
     else if(elapsed>=next/24){if(elapsed-next/24>.10)throw Error('Composição interrompida por atraso de quadros.');c.drawFrame(next);track.requestFrame();next++;onProgress(next/c.frameCount*.85);}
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
