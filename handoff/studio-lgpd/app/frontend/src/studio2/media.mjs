const endpoint='/api/studio2/assets',max=8*1024*1024,chunk=256*1024;
const abortError=()=>Object.assign(new Error('Importação cancelada.'),{name:'AbortError'});
function check(signal){if(signal?.aborted)throw abortError();}
function base64(bytes){let text='';for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(text);}
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
export async function uploadOriginalPng({file,projectId,authorization,provenance,post,operationId,signal,pendingAssetId,onPhase=()=>{}}){
 check(signal);
 if(!file||file.type!=='image/png'||!Number.isSafeInteger(file.size)||file.size<33||file.size>max||!['own','original','authorized'].includes(authorization)||typeof provenance!=='string'||!provenance.trim())throw Error('Escolha PNG próprio ou autorizado de até 8 MiB e informe a origem.');
 const bytes=new Uint8Array(await file.arrayBuffer());check(signal);
 if(bytes.length!==file.size||![137,80,78,71,13,10,26,10].every((v,i)=>v===bytes[i]))throw Error('O arquivo não é PNG.');
 const digest=await hash(bytes);check(signal);
 let asset,finalizing=false;
 try{
  if(pendingAssetId){
   const existing=await post(endpoint,{action:'inspect',assetId:pendingAssetId});check(signal);
   // A resumed transfer is tied to the exact authorized original, not just
   // the selected name. No new begin receipt or reservation is necessary.
   if(existing.projectId!==projectId||existing.kind!=='image'||existing.mime!=='image/png'||existing.bytes!==bytes.length||existing.sha256!==digest||existing.authorization!==authorization||existing.provenance!==provenance||!['uploading','ready'].includes(existing.status))throw Object.assign(Error('Escolha o mesmo PNG original autorizado para retomar esta importação.'),{code:'resume_mismatch'});
   asset=existing;
  }else asset=await post(endpoint,{action:'begin',operationId,projectId,kind:'image',mime:'image/png',bytes:bytes.length,sha256:digest,authorization,provenance});
  check(signal);
  if(asset.status==='ready'){onPhase('finalizing');return asset;}
  let offset=asset.received;
  while(offset<bytes.length){check(signal);const length=Math.min(chunk,bytes.length-offset);
   asset=await post(endpoint,{action:'append',assetId:asset.id,offset,data:base64(bytes.subarray(offset,offset+length))});
   if(asset.received!==offset+length)throw Error('Importação incompleta.');offset=asset.received;
  }
  check(signal);finalizing=true;onPhase('finalizing');
  // Once complete is sent, the original may be durable even if the response
  // is lost. Never try to remove it or pretend cancellation can undo it.
  asset=await post(endpoint,{action:'complete',assetId:asset.id});if(asset.status!=='ready')throw Error('Imagem não validada.');
  return asset;
 }catch(e){
  // A fresh transfer explicitly cancelled by its author can release its
  // uploading reservation. A resumed or uncertain transfer is preserved for
  // explicit recovery; complete/ready data are never automatically deleted.
  if(!finalizing&&!pendingAssetId&&signal?.aborted&&asset?.status==='uploading')try{await post(endpoint,{action:'abort',assetId:asset.id});}catch{}
  throw e;
 }
}
export async function readOriginalPreview(post,asset){
 if(asset?.status!=='ready'||asset.mime!=='image/png'||asset.bytes>max)throw Error('Imagem não validada.');
 const bytes=new Uint8Array(asset.bytes);let offset=0;
 while(offset<asset.bytes){const length=Math.min(chunk,asset.bytes-offset),r=await post(endpoint,{action:'read',assetId:asset.id,offset,length});const text=atob(r.data);if(text.length!==length||r.offset!==offset||r.sha256!==asset.sha256)throw Error('Imagem incompleta.');for(let i=0;i<text.length;i++)bytes[offset+i]=text.charCodeAt(i);offset+=length;}
 if(await hash(bytes)!==asset.sha256)throw Error('Imagem divergente.');
 // CSP already allows validated data images; no new origin or file access.
 return 'data:image/png;base64,'+base64(bytes);
}
// Dedicated bridge transfers the user's selected original in requested chunks,
// not the legacy RGB thumbnail path. No URI/path enters the renderer.
export function pickNativePng(signal){
 return new Promise((resolve,reject)=>{
  const native=window.PlanejaAndroid,id=crypto.randomUUID();let bytes,offset=0,settled=false;
  const finish=(error,file)=>{if(settled)return;settled=true;window.removeEventListener('planeja-android-studio-png',receive);signal?.removeEventListener('abort',cancel);try{native.closeStudioPng(id);}catch{}error?reject(error):resolve(file);};
  const cancel=()=>finish(abortError());
  const receive=({detail:d})=>{
   if(!d||d.id!==id||settled)return;
   try{
    if(d.state==='cancelled'){finish(abortError());return;}
    if(d.state==='timeout'||d.state==='busy'){finish(Object.assign(new Error('Leitura nativa indisponível.'),{code:d.state==='timeout'?'native_png_timeout':'native_png_busy'}));return;}
    if(d.state==='ready'){if(!Number.isSafeInteger(d.bytes)||d.bytes<33||d.bytes>max)throw Error();bytes=new Uint8Array(d.bytes);native.readStudioPng(id,0);return;}
    if(d.state==='chunk'&&bytes&&d.offset===offset&&typeof d.data==='string'&&d.data.length<=4*Math.ceil(chunk/3)){
     const part=atob(d.data);if(!part.length||part.length>chunk||offset+part.length>bytes.length)throw Error();
     for(let i=0;i<part.length;i++)bytes[offset+i]=part.charCodeAt(i);offset+=part.length;
     if(offset===bytes.length)finish(null,new File([bytes],'referencia.png',{type:'image/png'}));else native.readStudioPng(id,offset);return;
    }
    throw Error();
   }catch{finish(Error('Não foi possível ler o PNG selecionado.'));}
  };
  if(signal?.aborted){reject(abortError());return;}
  window.addEventListener('planeja-android-studio-png',receive);signal?.addEventListener('abort',cancel,{once:true});
  try{native.chooseStudioPng(id);}catch{finish(Error('Seletor PNG indisponível.'));}
 });
}
