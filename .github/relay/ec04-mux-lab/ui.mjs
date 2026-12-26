import * as lib from './vendor/mediabunny.mjs';
import {muxFixture,LIMIT} from './fixture.mjs';
const b=document.querySelector('#mux'),r=document.querySelector('#result'),a=document.querySelector('#download');let url;
b.onclick=async()=>{
 b.disabled=true;a.hidden=true;r.textContent='Running';if(url)URL.revokeObjectURL(url);
 try{
  const x=document.querySelector('#ivf').files[0],y=document.querySelector('#meta').files[0];
  if(!isSecureContext||!x||!y||x.size!==6636489||y.size!==138410)throw Error('exact local fixture required');
  const out=await muxFixture(lib,new Uint8Array(await x.arrayBuffer()),new Uint8Array(await y.arrayBuffer()));
  if(out.length>LIMIT)throw Error('output cap');
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',out)),v=>v.toString(16).padStart(2,'0')).join('');
  url=URL.createObjectURL(new Blob([out],{type:'video/webm'}));a.href=url;a.download='candidate-unpromoted.webm';a.hidden=false;
  r.textContent=JSON.stringify({classification:'standalone-mux-feasibility-unverified-output',bytes:out.length,sha256:sha,productE2E:'NOT_RUN'});
 }catch(e){r.textContent=JSON.stringify({status:'failed',category:String(e.message).slice(0,100)})}finally{b.disabled=false}
};
window.addEventListener('pagehide',()=>{if(url)URL.revokeObjectURL(url)});
