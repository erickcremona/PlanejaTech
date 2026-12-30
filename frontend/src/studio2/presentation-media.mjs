const chunk=256*1024,limit=64*1024*1024,mime='application/vnd.openxmlformats-officedocument.presentationml.presentation';
function valid(m){return m?.format==='pptx'&&m.mime===mime&&Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes<=limit&&/^[a-f0-9]{64}$/.test(m.sha256)&&/^[\p{L}\p{N}][\p{L}\p{N} _.-]*\.pptx$/iu.test(m.fileName)&&!m.fileName.includes('..');}
function decode(r,m,offset,length){if(r?.offset!==offset||r.sha256!==m.sha256||typeof r.data!=='string'||r.data.length!==4*Math.ceil(length/3))throw Error('Bloco inválido.');const s=atob(r.data);if(s.length!==length||btoa(s)!==r.data)throw Error('Bloco inválido.');return Uint8Array.from(s,c=>c.charCodeAt(0));}
export async function presentationBlob({manifest:m,readPart,signal}){
 if(!valid(m))throw Error('Exportação inválida.');const bytes=new Uint8Array(m.bytes);
 for(let off=0;off<m.bytes;off+=chunk){signal?.throwIfAborted();const n=Math.min(chunk,m.bytes-off);bytes.set(decode(await readPart(off,n),m,off,n),off);}
 const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');if(h!==m.sha256)throw Error('Exportação inválida.');return new Blob([bytes],{type:mime});
}
export async function saveNativePresentation({manifest:m,readPart,signal}){
 if(!valid(m))throw Error('Exportação inválida.');
 const n=window.PlanejaAndroid,id=crypto.randomUUID(),event='planeja-android-studio-presentation';let pending=null;
 const receive=({detail:d})=>{if(d?.id!==id||!pending)return;const p=pending;if(['cancelled','failed','busy','timeout'].includes(d.state))return p.done(Error('Exportação cancelada ou não foi possível salvar.'));try{if(!p.match(d))throw Error('Resposta nativa inválida.');p.done(null,d);}catch(e){p.done(e);}};
 window.addEventListener(event,receive);
 const wait=(send,match,ms=30000)=>new Promise((resolve,reject)=>{if(signal?.aborted){reject(Error('Exportação cancelada.'));return;}const abort=()=>done(Error('Exportação cancelada.')),timer=setTimeout(()=>done(Error('Tempo de resposta nativa excedido.')),ms);const done=(err,d)=>{if(pending?.done!==done)return;pending=null;clearTimeout(timer);signal?.removeEventListener('abort',abort);err?reject(err):resolve(d);};pending={done,match};signal?.addEventListener('abort',abort,{once:true});try{send();}catch(e){done(e);}});
 try{
  await wait(()=>typeof n.beginStudioPresentationJson==='function'?n.beginStudioPresentationJson(id,JSON.stringify(m)):n.beginStudioPresentation(id,m),d=>d.state==='ready');
  for(let off=0;off<m.bytes;off+=chunk){const length=Math.min(chunk,m.bytes-off),r=await readPart(off,length);decode(r,m,off,length);await wait(()=>n.appendStudioPresentation(id,off,r.data),d=>d.state==='ack'&&d.offset===off+length);}
  await wait(()=>n.finishStudioPresentation(id),d=>d.state==='saved'&&d.bytes===m.bytes&&d.sha256===m.sha256,90000);return {saved:true};
 }finally{pending?.done(Error('Exportação encerrada.'));window.removeEventListener(event,receive);try{n.closeStudioPresentation(id);}catch{}}
}


// Exact reviewed effective media only. The library intentionally shares
// immutable assets with copied projects; a foreign owner is accepted only
// when the existing project-scoped listing confirms that exact reference.
export async function presentationAssetBlob(post,id,project,kind,signal){
 const d=project?.draft,allowed=new Map(),add=(k,v)=>{if(k){if(allowed.has(k)&&allowed.get(k)!==v)throw Error('Mídia inválida.');allowed.set(k,v);}};
 if(!project?.reviewed||d?.kind!=='slides'||!Array.isArray(d.slides)||!Array.isArray(d.characters)||!Array.isArray(d.tracks))throw Error('Mídia indisponível.');
 for(const s of d.slides){add(s.imageAssetId??d.characters.find(c=>c.id===s.characterVersionId)?.approvedAssetId,'image');add(s.videoAssetId,'clip');add(s.audioAssetId,'audio');}
 add(d.tracks[0]?.assetId,'audio');
 if(allowed.get(id)!==kind)throw Error('Mídia indisponível.');
 signal?.throwIfAborted();const endpoint='/api/studio2/assets',a=await post(endpoint,{action:'inspect',assetId:id}),cap={image:8,audio:20,clip:50}[kind]*1024*1024;
 if(a.id!==id||a.kind!==kind||a.status!=='ready'||!Number.isSafeInteger(a.bytes)||a.bytes<=0||a.bytes>cap||!['own','original','authorized'].includes(a.authorization))throw Error('Mídia indisponível.');
 if(a.projectId!==project.id){
  const rows=await post(endpoint,{action:'list',projectId:project.id});const row=Array.isArray(rows)&&rows.find(x=>x.id===id);
  if(!row||row.projectId!==a.projectId||row.kind!==kind||row.status!=='ready'||row.sha256!==a.sha256||row.bytes!==a.bytes||row.authorization!==a.authorization)throw Error('Mídia indisponível.');
 }
 const bytes=new Uint8Array(a.bytes);
 for(let offset=0;offset<a.bytes;offset+=chunk){signal?.throwIfAborted();const length=Math.min(chunk,a.bytes-offset),r=await post(endpoint,{action:'read',assetId:id,offset,length});bytes.set(decode(r,a,offset,length),offset);}
 const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');signal?.throwIfAborted();if(h!==a.sha256)throw Error('Mídia inválida.');return new Blob([bytes],{type:a.mime});
}

// The existing document CSP permits image data URLs, not blob URLs.
// Only previously verified raster PNG bytes are allowed. Never relax CSP
// or accept SVG/HTML/remote URLs. Bounds match the media library image cap.
export async function presentationImageSource(blob,signal){
 signal?.throwIfAborted();
 if(!(blob instanceof Blob)||blob.type!=='image/png'||blob.size<33||blob.size>8*1024*1024)throw Error('Imagem inválida.');
 const bytes=new Uint8Array(await blob.arrayBuffer());signal?.throwIfAborted();
 const signature=[137,80,78,71,13,10,26,10];if(!signature.every((x,i)=>bytes[i]===x))throw Error('Imagem inválida.');
 const parts=[];for(let off=0;off<bytes.length;off+=16384){signal?.throwIfAborted();parts.push(String.fromCharCode(...bytes.subarray(off,off+16384)));}
 return 'data:image/png;base64,'+btoa(parts.join(''));
}
