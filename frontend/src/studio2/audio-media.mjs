const endpoint='/api/studio2/assets',max=20*1024*1024,chunk=256*1024;
const abortError=()=>Object.assign(new Error('Importação cancelada.'),{name:'AbortError'});
function check(signal){if(signal?.aborted)throw abortError();}
function base64(bytes){let text='';for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(text);}
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
function fromBase64(value,maxBytes){
 if(typeof value!=='string'||value.length>4*Math.ceil(maxBytes/3))throw Error('Bloco inválido.');
 const text=atob(value);if(!text.length||text.length>maxBytes||btoa(text)!==value)throw Error('Bloco inválido.');
 return Uint8Array.from(text,c=>c.charCodeAt(0));
}
export async function uploadOriginalWav({file,projectId,authorization,provenance,post,operationId,signal,pendingAssetId,onPhase=()=>{}}){
 check(signal);
 if(!file||!Number.isSafeInteger(file.size)||file.size<44||file.size>max||!['own','original','authorized'].includes(authorization)||typeof provenance!=='string'||!provenance.trim())throw Error('Escolha WAV próprio ou autorizado de até 20 MiB e informe a origem.');
 const bytes=new Uint8Array(await file.arrayBuffer());check(signal);
 if(bytes.length!==file.size||String.fromCharCode(...bytes.subarray(0,4))!=='RIFF'||String.fromCharCode(...bytes.subarray(8,12))!=='WAVE')throw Error('O arquivo não é WAV.');
 const digest=await hash(bytes);check(signal);let asset,finalizing=false;
 try{
  if(pendingAssetId){asset=await post(endpoint,{action:'inspect',assetId:pendingAssetId});if(asset.projectId!==projectId||asset.kind!=='audio'||asset.mime!=='audio/wav'||asset.bytes!==bytes.length||asset.sha256!==digest||asset.authorization!==authorization||asset.provenance!==provenance||!['ready','uploading'].includes(asset.status))throw Error('Escolha o mesmo original autorizado.');}
  else asset=await post(endpoint,{action:'begin',operationId,projectId,kind:'audio',mime:'audio/wav',bytes:bytes.length,sha256:digest,authorization,provenance});
  check(signal);if(asset.status==='ready')return asset;
  let offset=asset.received;if(!Number.isInteger(offset)||offset<0||offset>bytes.length)throw Error('Posição inválida.');
  while(offset<bytes.length){check(signal);const length=Math.min(chunk,bytes.length-offset);asset=await post(endpoint,{action:'append',assetId:asset.id,offset,data:base64(bytes.subarray(offset,offset+length))});if(asset.received!==offset+length)throw Error('Importação incompleta.');offset=asset.received;}
  check(signal);finalizing=true;onPhase('finalizing');asset=await post(endpoint,{action:'complete',assetId:asset.id});if(asset.status!=='ready')throw Error('Áudio não validado.');return asset;
 }catch(e){if(!finalizing&&!pendingAssetId&&signal?.aborted&&asset?.status==='uploading')try{await post(endpoint,{action:'abort',assetId:asset.id});}catch{}throw e;}
}
export async function readCanonicalAudio(post,asset){
 if(asset?.status!=='ready'||asset.mime!=='audio/wav'||asset.canonical!==true||!Number.isSafeInteger(asset.bytes)||asset.bytes<44||asset.bytes>max)throw Error('Áudio não validado.');
 const bytes=new Uint8Array(asset.bytes);
 for(let offset=0;offset<bytes.length;offset+=chunk){const length=Math.min(chunk,bytes.length-offset),r=await post(endpoint,{action:'read',assetId:asset.id,offset,length});if(r.offset!==offset||r.sha256!==asset.sha256)throw Error('Áudio divergente.');const part=fromBase64(r.data,length);if(part.length!==length)throw Error('Áudio incompleto.');bytes.set(part,offset);}
 if(await hash(bytes)!==asset.sha256)throw Error('Áudio divergente.');
 return bytes;
}
export function pickNativeWav(signal){
 return new Promise((resolve,reject)=>{
  const native=window.PlanejaAndroid,id=crypto.randomUUID();let bytes,offset=0,settled=false;
  const finish=(error,file)=>{if(settled)return;settled=true;window.removeEventListener('planeja-android-studio-wav',receive);signal?.removeEventListener('abort',cancel);try{native.closeStudioWav(id);}catch{}error?reject(error):resolve(file);};
  const cancel=()=>finish(abortError());
  const receive=({detail:d})=>{if(!d||d.id!==id||settled)return;try{
   if(d.state==='cancelled'){finish(abortError());return;}
   if(d.state==='ready'&&!bytes){if(!Number.isSafeInteger(d.bytes)||d.bytes<44||d.bytes>max)throw Error();bytes=new Uint8Array(d.bytes);native.readStudioWav(id,0);return;}
   if(d.state==='chunk'&&bytes&&d.offset===offset){const part=fromBase64(d.data,Math.min(chunk,bytes.length-offset));bytes.set(part,offset);offset+=part.length;if(offset===bytes.length)finish(null,new File([bytes],'audio.wav',{type:'audio/wav'}));else native.readStudioWav(id,offset);return;}
   throw Error();
  }catch{finish(Error('Não foi possível ler o WAV selecionado.'));}};
  if(signal?.aborted){reject(abortError());return;}
  window.addEventListener('planeja-android-studio-wav',receive);signal?.addEventListener('abort',cancel,{once:true});
  try{native.chooseStudioWav(id);}catch{finish(Error('Seletor WAV indisponível.'));}
 });
}
