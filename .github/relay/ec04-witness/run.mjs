import { observeDecodedTimeline } from './observe-decoded-timeline.mjs';
const button=document.querySelector('#start'), video=document.querySelector('#video'),status=document.querySelector('#status');
const controls=['complete','truncated'];
const results=[]; globalThis.witnessResults=results;
let blobs;
try {
 blobs=await Promise.all(controls.map(async k=>{const r=await fetch('/'+k+'.webm');if(!r.ok)throw Error('fixture fetch '+r.status);return r.blob()}));
 const rect=video.getBoundingClientRect();console.log('EC04_READY '+JSON.stringify({ua:navigator.userAgent,secure:isSecureContext,visible:!document.hidden,rect:{width:rect.width,height:rect.height},callbackSupported:typeof video.requestVideoFrameCallback==='function'}));
 button.disabled=false;button.textContent='Play complete control';
 button.addEventListener('click',async()=>{
   const i=results.length;if(i>=controls.length)return;
   button.disabled=true;button.textContent='Observing '+controls[i];
   let e;try{e=await observeDecodedTimeline(video,blobs[i],2)}catch(error){e={qualified:false,error:String(error)}}
   const record={control:controls[i],bytes:blobs[i].size,...e};results.push(record);
   console.log('EC04_RESULT '+JSON.stringify(record));status.textContent=JSON.stringify(record,null,2);
   button.textContent=i===0?'Play truncated control':'Both controls observed';button.disabled=i!==0;
 });
} catch(error){console.log('EC04_SETUP_ERROR '+String(error));status.textContent=String(error)}
