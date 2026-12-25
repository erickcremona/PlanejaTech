// Deterministic, conservative headroom for the entire timeline. Sources are
// planar blocks at sampleRate, indexed by asset id; output is independent of
// the chunk boundaries used by the caller.
export function planHeadroom({timeline}){
 const events=[];for(const t of timeline){const gain=t.volume/100;events.push([t.startMs,gain],[t.startMs+t.durationMs,-gain]);}
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);let sum=0,peak=0;
 for(const [,gain] of events){sum+=gain;peak=Math.max(peak,sum);}
 return 1/Math.max(1,peak);
}
export function mixBlock({timeline,positionFrames,frameCount,sourceBlocks,sampleRate,headroom=planHeadroom({timeline})}){
 if(!Number.isSafeInteger(frameCount)||frameCount<0||frameCount>sampleRate*180||!Number.isSafeInteger(positionFrames)||positionFrames<0||!Number.isFinite(sampleRate)||sampleRate<=0||!Number.isFinite(headroom)||headroom<0||headroom>1)throw Error('Intervalo de áudio inválido.');
 const channelCount=[...sourceBlocks.values()].some(parts=>parts.some(p=>p.channels.length===2))?2:1;
 const channels=Array.from({length:channelCount},()=>new Float32Array(frameCount));
 const frame=ms=>Math.round(ms*sampleRate/1000);
 const narration=timeline.filter(t=>t.kind==='narration'&&t.volume>0).map(t=>[frame(t.startMs),frame(t.startMs+t.durationMs)]);
 for(const t of timeline){
  const start=frame(t.startMs),end=frame(t.startMs+t.durationMs),fadeIn=frame(t.fadeInMs||0),fadeOut=frame(t.fadeOutMs||0),gain=t.volume/100*headroom;
  for(const block of sourceBlocks.get(t.assetId)??[]){
   const first=Math.max(start+block.startFrame,start,positionFrames),last=Math.min(start+block.startFrame+block.channels[0].length,end,positionFrames+frameCount);
   for(let k=first;k<last;k++){
    const source=k-start-block.startFrame,output=k-positionFrames;
    let g=gain;if(fadeIn)g*=Math.min(1,(k-start)/fadeIn);if(fadeOut)g*=Math.min(1,(end-k-1)/fadeOut);
    if(t.kind==='music'&&t.ducking&&narration.some(([a,b])=>k>=a&&k<b))g*=.3;
    for(let c=0;c<channelCount;c++){const value=(block.channels[c]??block.channels[0])[source];if(!Number.isFinite(value)||Math.abs(value)>1)throw Error('PCM inválido.');channels[c][output]+=value*g;}
   }
  }
 }
 return {channels};
}
export function pcmWav(channels,sampleRate){
 const frames=channels[0]?.length??0,count=channels.length,bytes=frames*count*2;
 if(![1,2].includes(count)||!frames||frames>sampleRate*180||bytes+44>20*1024*1024||channels.some(c=>c.length!==frames))throw Error('Duração ou tamanho de áudio excedido.');
 const out=new ArrayBuffer(44+bytes),v=new DataView(out),tag=(i,s)=>[...s].forEach((c,j)=>v.setUint8(i+j,c.charCodeAt(0)));
 tag(0,'RIFF');v.setUint32(4,bytes+36,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,count,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*count*2,true);v.setUint16(32,count*2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,bytes,true);
 for(let i=0;i<frames;i++)for(let c=0;c<count;c++){const value=channels[c][i];if(!Number.isFinite(value)||Math.abs(value)>1)throw Error('Áudio fora do intervalo PCM.');v.setInt16(44+(i*count+c)*2,Math.round(value<0?value*32768:value*32767),true);}
 return out;
}
// Decode only structurally canonical PCM WAV (no auxiliary chunks) and
// resample by bounded linear interpolation. No browser decode of original.
export function decodeCanonicalWav(bytes,{sampleRate=48000}={}){
 const a=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),v=new DataView(a.buffer,a.byteOffset,a.byteLength),tag=(i,n)=>String.fromCharCode(...a.subarray(i,i+n));
 if(a.length<44||tag(0,4)!=='RIFF'||tag(8,8)!=='WAVEfmt '||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||tag(36,4)!=='data'||v.getUint32(4,true)!==a.length-8||v.getUint32(40,true)!==a.length-44)throw Error('Áudio não canônico.');
 const count=v.getUint16(22,true),rate=v.getUint32(24,true),bits=v.getUint16(34,true),width=bits/8,align=count*width,n=(a.length-44)/align;
 if(![1,2].includes(count)||![8,16,24].includes(bits)||!rate||!Number.isInteger(n)||!n||n>rate*180||v.getUint16(32,true)!==align||v.getUint32(28,true)!==rate*align)throw Error('PCM inválido.');
 const read=(i,c)=>{const p=44+i*align+c*width;return bits===8?(v.getUint8(p)-128)/128:bits===16?v.getInt16(p,true)/32768:((a[p]|a[p+1]<<8|a[p+2]<<16)<<8>>8)/8388608;};
 const frames=Math.round(n*sampleRate/rate);
 return Array.from({length:count},(_,c)=>Float32Array.from({length:frames},(_,i)=>{const pos=i*rate/sampleRate,j=Math.min(n-1,Math.floor(pos)),f=pos-j;return read(j,c)*(1-f)+read(Math.min(n-1,j+1),c)*f;}));
}
