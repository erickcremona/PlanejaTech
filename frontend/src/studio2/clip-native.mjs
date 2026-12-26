import {unb64,digest} from './composer-export.mjs';
// Dedicated picker, only own/authorized selected video; never arbitrary paths.
export function pickNativeClip(signal){
 return new Promise((resolve,reject)=>{
  const native=window.PlanejaAndroid,id=crypto.randomUUID();let bytes,offset=0,mime,sha,settled=false,timer;
  const finish=(error,file)=>{if(settled)return;settled=true;clearTimeout(timer);window.removeEventListener('planeja-android-studio-clip',receive);signal?.removeEventListener('abort',cancel);try{native.closeStudioClip(id);}catch{}error?reject(error):resolve(file);};
  const cancel=()=>finish(Object.assign(Error('Seleção cancelada.'),{name:'AbortError'}));
  const ask=()=>{clearTimeout(timer);timer=setTimeout(()=>finish(Error('Seletor indisponível.')),30000);native.readStudioClip(id,offset);};
  const receive=async({detail:d})=>{if(!d||d.id!==id||settled)return;try{
   if(d.state==='cancelled'){cancel();return;}
   if(d.state==='ready'&&!bytes){if(!Number.isSafeInteger(d.bytes)||d.bytes<1||d.bytes>50*1024*1024||!['video/mp4','video/webm'].includes(d.mime)||!/^[a-f0-9]{64}$/.test(d.sha256))throw Error();bytes=new Uint8Array(d.bytes);mime=d.mime;sha=d.sha256;ask();return;}
   if(d.state==='chunk'&&bytes&&d.offset===offset){const size=Math.min(128*1024,bytes.length-offset),part=unb64(d.data,size);bytes.set(part,offset);offset+=part.length;if(offset===bytes.length){if(await digest(bytes)!==sha)throw Error();finish(null,new File([bytes],mime==='video/mp4'?'clipe.mp4':'clipe.webm',{type:mime}));}else ask();return;}throw Error();
  }catch{finish(Error('Clipe não pôde ser lido.'));}};
  if(signal?.aborted){reject(Object.assign(Error('Seleção cancelada.'),{name:'AbortError'}));return;}
  window.addEventListener('planeja-android-studio-clip',receive);signal?.addEventListener('abort',cancel,{once:true});timer=setTimeout(()=>finish(Error('Tempo de seleção excedido.')),180000);try{native.chooseStudioClip(id);}catch{finish(Error('Seletor indisponível.'));}
 });
}
