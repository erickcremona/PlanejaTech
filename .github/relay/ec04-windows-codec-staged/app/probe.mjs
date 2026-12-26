import * as lib from './vendor/mediabunny.mjs';
import {muxFixture,LIMIT} from './mux-fixture.mjs';
const stage=s=>console.info('PT-STAGE:'+s);stage('renderer-module');
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const rawSha='424fba044f41a1439df7fd58e1cf8187e7892a79a3639e660b896f0cdf4423b0',metaSha='d7404345b30bd6881faa8ca86489a51b214218572396e3bd9252a065d5881262';
const b=document.querySelector('#mux'),r=document.querySelector('#mux-result'),a=document.querySelector('#webm');let url;
function bounded(p,ms){let t;return Promise.race([p,new Promise((_,reject)=>t=setTimeout(()=>reject(Error('deadline')),ms))]).finally(()=>clearTimeout(t))}
b.onclick=async()=>{
 b.disabled=true;
 try{
  if(!isSecureContext||document.hidden)throw Error('fixture unavailable');
  stage('mux-source-start');
  const response=await bounded(Promise.all([fetch('./input/raw-60.ivf'),fetch('./input/raw-60.json')]),10000);
  if(!response.every(x=>x.ok))throw Error('input response');
  const [raw,meta]=(await bounded(Promise.all(response.map(x=>x.arrayBuffer())),10000)).map(x=>new Uint8Array(x));
  if(raw.length!==6516391||meta.length!==138411||await hash(raw)!==rawSha||await hash(meta)!==metaSha)throw Error('exact input');
  stage('mux-source-verified');stage('mux-start');
  const out=await bounded(muxFixture(lib,raw,meta,rawSha,metaSha),35000);
  if(document.hidden||out.length===0||out.length>LIMIT)throw Error('mux bound');
  const sha=await hash(out);url=URL.createObjectURL(new Blob([out],{type:'video/webm'}));a.href=url;a.download='candidate-unpromoted.webm';a.hidden=false;
  r.textContent=JSON.stringify({classification:'standalone-mux-feasibility-unverified-output',bytes:out.length,sha256:sha,productE2E:'NOT_RUN'});stage('mux-ready');
 }catch{stage('renderer-failure');r.textContent='Mux failed';a.hidden=true;}
};
stage('renderer-ready');window.addEventListener('pagehide',()=>{if(url)URL.revokeObjectURL(url)});
