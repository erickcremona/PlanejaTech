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
