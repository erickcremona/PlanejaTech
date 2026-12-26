import {packIvf,stamp,WIDTH,HEIGHT,LIMIT} from './ivf-lab.mjs';
const stage=s=>console.info('PT-STAGE:'+s);stage('renderer-module');
const result=document.querySelector('#result'),save=document.querySelector('#save');let url=null,metaUrl=null;
function bounded(p,ms){let t;return Promise.race([p,new Promise((_,reject)=>t=setTimeout(()=>reject(Error('deadline')),ms))]).finally(()=>clearTimeout(t))}
function render(ctx,index){
 ctx.fillStyle='rgb('+((index*17)%220+20)+','+((index*7)%220+20)+','+((index*3)%220+20)+')';ctx.fillRect(0,0,WIDTH,HEIGHT);
 ctx.fillStyle='#fff';ctx.font='60px monospace';ctx.fillText(String(index).padStart(4,'0'),40,100);
 for(let b=0;b<12;b++){ctx.fillStyle=(index>>b)&1?'white':'black';ctx.fillRect(40+b*44,190,38,70)}
}
async function run(seconds,signal){
 if(![1,2,10,60].includes(seconds))throw Error('duration bound');
 if(!window.isSecureContext||typeof VideoEncoder!=='function'||typeof VideoFrame!=='function')throw Error('unsupported');
 const config={codec:'vp8',width:WIDTH,height:HEIGHT,framerate:24,bitrate:1_400_000,latencyMode:'quality',hardwareAcceleration:'prefer-software'};
 stage('capability-start');const support=await bounded(VideoEncoder.isConfigSupported(config),10000);
 if(!support.supported||support.config.codec!=='vp8')throw Error('unsupported exact codec');
 stage('capability-ok');const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});
 const count=seconds*24,chunks=[];let encodedBytes=0,failure=null,start=performance.now(),maxQueue=0;
 function check(){if(signal.aborted)throw Error('cancelled');if(document.hidden)throw Error('hidden');if(failure)throw failure;if(performance.now()-start>120000)throw Error('overall deadline')}
 const encoder=new VideoEncoder({output(chunk,meta){try{
  if(signal.aborted||failure)return;
  if(chunks.length>=count||chunk.timestamp!==stamp(chunks.length)||!['key','delta'].includes(chunk.type)||chunk.duration!==stamp(chunks.length+1)-stamp(chunks.length))throw Error('encoder output mismatch');
  if(meta?.decoderConfig?.description?.byteLength)throw Error('unapproved codec description');
  if(encodedBytes+chunk.byteLength>LIMIT)throw Error('byte bound');
  let data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);encodedBytes+=data.length;chunks.push({type:chunk.type,timestamp:chunk.timestamp,duration:chunk.duration,data});
 }catch(e){failure=e}},error(){failure=Error('codec failure')}});
 const onAbort=()=>{try{if(encoder.state==='configured')encoder.reset()}catch{}};
 signal.addEventListener('abort',onAbort,{once:true});
 try{
  check();encoder.configure(config);stage('encode-start');
  for(let i=0;i<count;i++){
   check();render(ctx,i);const f=new VideoFrame(canvas,{timestamp:stamp(i),duration:stamp(i+1)-stamp(i)});
   try{encoder.encode(f,{keyFrame:i%48===0});maxQueue=Math.max(maxQueue,encoder.encodeQueueSize)}finally{f.close()}
   if(i%8===7)await bounded(encoder.flush(),10000);
  }
  stage('flush-start');await bounded(encoder.flush(),10000);check();stage('flush-ok');
  const packed=packIvf(chunks,count),bytes=packed.bytes;check();const blob=new Blob([bytes],{type:'application/octet-stream'});

  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  check();if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);save.href=url;save.download='qa-interframe.ivf';save.hidden=false;
  if(metaUrl)URL.revokeObjectURL(metaUrl);const meta=new TextEncoder().encode(JSON.stringify({classification:'qa-original-packet-transfer',seconds,sha256:sha,rawBytes:bytes.length,packets:packed.manifest}));if(meta.length>LIMIT)throw Error('manifest bound');const metaSha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',meta)),x=>x.toString(16).padStart(2,'0')).join('');check();metaUrl=URL.createObjectURL(new Blob([meta],{type:'application/json'}));const metadata=document.querySelector('#metadata');metadata.href=metaUrl;metadata.download='qa-interframe.json';metadata.hidden=false;
  stage('raw-ready');result.textContent=JSON.stringify({status:'raw-packets-not-product-webm',codec:'vp8',width:WIDTH,height:HEIGHT,expectedFrames:count,observedChunks:chunks.length,maxQueue,bytes:bytes.length,sha256:sha,metaSha256:metaSha,elapsedMs:Math.round(performance.now()-start),audioTracks:0},null,2);
 }finally{signal.removeEventListener('abort',onAbort);if(encoder.state!=='closed')encoder.close()}
}
let controller;
document.querySelector('#run').onclick=async()=>{const b=document.querySelector('#run');b.disabled=true;save.hidden=true;document.querySelector('#metadata').hidden=true;if(metaUrl){URL.revokeObjectURL(metaUrl);metaUrl=null}if(url){URL.revokeObjectURL(url);url=null}result.textContent='Running';controller=new AbortController();stage('click-handler');try{await run(60,controller.signal)}catch(e){stage('renderer-failure');save.hidden=true;document.querySelector('#metadata').hidden=true;result.textContent=JSON.stringify({status:'failed',category:'renderer-failure'})}finally{b.disabled=false;controller=null}};
stage('renderer-ready');
window.addEventListener('pagehide',()=>{controller?.abort();if(url)URL.revokeObjectURL(url);if(metaUrl)URL.revokeObjectURL(metaUrl)});
