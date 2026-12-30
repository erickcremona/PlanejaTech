import React,{useRef,useState} from 'react';
import {artSubjects,artStyles,artFormats,artPrompt,creativeAges} from '../../src/modules/criativo/catalog.mjs';
export function ArtPromptPanel({age,onClose}){
 const [spec,setSpec]=useState({age,subject:'floresta',style:'watercolor',format:'poster'}),[notice,setNotice]=useState('');
 const prompt=artPrompt(spec),area=useRef(null);
 const update=(k,v)=>{setSpec(old=>({...old,[k]:v}));setNotice('')};
 async function copy(){try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(prompt);setNotice('Instrução copiada. Nenhuma solicitação foi enviada.')}catch{area.current?.focus();area.current?.select();setNotice('Texto selecionado. Use a opção de copiar do seu dispositivo. Nenhuma solicitação foi enviada.')}}
 const field=(key,label,items)=><div className="field"><label htmlFor={'art-'+key}>{label}</label><select id={'art-'+key} value={spec[key]} onChange={e=>update(key,e.target.value)}>{items.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></div>;
 return <section className="creative-prompt panel no-print" aria-label="Preparar criação de arte">
 <div className="section-tools"><h2>Preparar criação de arte</h2><button className="secondary" type="button" onClick={onClose}>Fechar criação de arte</button></div>
 <p>Escolha o tema e o estilo para preparar uma instrução para uma IA de imagens. A instrução é montada neste dispositivo; não usa informações de alunos nem envia ou cobra nada. Você pode copiá-la para o serviço de imagens que escolher.</p>
 <div className="grid two">{field('age','Público da arte',Object.values(creativeAges).flat())}{field('subject','Tema da arte',artSubjects)}{field('style','Estilo da arte',artStyles)}{field('format','Formato da arte',artFormats)}</div>
 <div className="field"><label htmlFor="creative-art-prompt">Instrução para a IA de imagens</label><textarea id="creative-art-prompt" rows={6} ref={area} readOnly value={prompt}/></div>
 <button className="primary" type="button" onClick={copy}>Copiar instrução de arte</button>
 {notice&&<p role="status" className="info">{notice}</p>}
 <small>Gerar uma imagem no serviço escolhido depende da conta, dos limites e dos preços desse serviço. Confira a imagem antes de usar com a turma.</small>
 </section>
}

// Decode only a bounded user-selected raster; retain RGB values, not the
// untrusted original stream, metadata, filename, extension or file path.
const MAX_FILE=5*1024*1024,MAX_PIXELS=12_000_000,MAX_SIDE=320;
function dimensions(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(bytes.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)&&view.getUint32(8)===13&&view.getUint32(12)===0x49484452)return [view.getUint32(16),view.getUint32(20),'image/png'];
 if(bytes[0]!==255||bytes[1]!==216)throw Error();
 let offset=2;
 while(offset+4<=bytes.length){
  if(bytes[offset++]!==255)throw Error();
  while(bytes[offset]===255)offset++;
  const tag=bytes[offset++];if(tag===217||tag===218)break;
  const n=view.getUint16(offset);if(n<2||offset+n>bytes.length)throw Error();
  if([192,193,194].includes(tag)){if(n<8)throw Error();return [view.getUint16(offset+5),view.getUint16(offset+3),'image/jpeg']}
  offset+=n;
 }
 throw Error();
}
function validSize(w,h){return Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=8192&&h<=8192&&w*h<=MAX_PIXELS}
async function raster(file){
 if(!file||file.size<24||file.size>MAX_FILE||!['image/png','image/jpeg'].includes(file.type))throw Error();
 const bytes=new Uint8Array(await file.arrayBuffer()),[width,height,mime]=dimensions(bytes);
 if(mime!==file.type||!validSize(width,height))throw Error();
 const image=await createImageBitmap(file);
 try{
  if(!validSize(image.width,image.height))throw Error();
  const scale=Math.min(1,MAX_SIDE/Math.max(image.width,image.height));const w=Math.max(1,Math.round(image.width*scale)),h=Math.max(1,Math.round(image.height*scale));
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
  const rgba=ctx.getImageData(0,0,w,h).data,rgb=new Uint8Array(w*h*3);for(let i=0,j=0;i<rgba.length;i+=4,j+=3)rgb.set(rgba.subarray(i,i+3),j);
  let binary='';for(let i=0;i<rgb.length;i+=16384)binary+=String.fromCharCode(...rgb.subarray(i,i+16384));
  return {width:w,height:h,pixels:btoa(binary)};
 }finally{image.close()}
}
export function ArtworkImage({artwork}){
 const ref=useRef(null);
 React.useEffect(()=>{const canvas=ref.current;if(!canvas)return;
  const rgba=new Uint8ClampedArray(artwork.width*artwork.height*4),rgb=atob(artwork.pixels);
  for(let i=0,j=0;i<rgb.length;i+=3,j+=4){rgba[j]=rgb.charCodeAt(i);rgba[j+1]=rgb.charCodeAt(i+1);rgba[j+2]=rgb.charCodeAt(i+2);rgba[j+3]=255}
  canvas.getContext('2d').putImageData(new ImageData(rgba,artwork.width,artwork.height),0,0);
 },[artwork]);
 return <canvas ref={ref} className="creative-imported-art" width={artwork.width} height={artwork.height} role="img" aria-label="Ilustração importada pelo professor"/>;
}
export function ArtImport({artwork,blocked,onChange}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');const current=useRef(null),alive=useRef(true);
 React.useEffect(()=>{alive.current=true;const receive=e=>{if(e.detail?.id!==current.current)return;current.current=null;setBusy(false);if(e.detail.artwork){onChange(e.detail.artwork);setMessage('Ilustração preparada. Salve e revise o kit.')}else if(!e.detail.cancelled)setError('Escolha uma imagem PNG ou JPEG de até 5 MB, sem dados pessoais.');};window.addEventListener('planeja-android-art',receive);return()=>{alive.current=false;window.removeEventListener('planeja-android-art',receive)}},[onChange]);
 async function choose(event){const file=event.target.files?.[0];event.target.value='';if(!file)return;setBusy(true);setError('');setMessage('');try{const a=await raster(file);if(alive.current){onChange(a);setMessage('Ilustração preparada. Salve e revise o kit.')}}catch{if(alive.current)setError('Escolha uma imagem PNG ou JPEG de até 5 MB, sem dados pessoais.')}finally{if(alive.current)setBusy(false)}}
 function chooseNative(){setBusy(true);setError('');setMessage('');const id=crypto.randomUUID();current.current=id;try{window.PlanejaAndroid.importArt(id)}catch{current.current=null;setBusy(false);setError('Não foi possível abrir o seletor de imagem.')}}
 return <section className="creative-art-import no-print" aria-label="Ilustração própria">
  <h3>Ilustração própria</h3><p className="help">Adicione uma arte que você criou ou recebeu de uma IA. Apenas PNG/JPEG; não use fotos, nomes ou dados de crianças. A imagem será reduzida para uma ilustração pequena, sem metadados. Um material com arte importada por kit.</p>
  {blocked?<p className="info">Outro material deste kit já contém uma ilustração importada.</p>:window.PlanejaAndroid?<button className="secondary" type="button" disabled={busy} onClick={chooseNative}>Importar ilustração PNG ou JPEG</button>:<div className="field"><label htmlFor="art-import-file">Importar ilustração PNG ou JPEG</label><input id="art-import-file" type="file" accept="image/png,image/jpeg" disabled={busy} onChange={choose}/></div>}
  {artwork&&<button type="button" className="secondary" disabled={busy} onClick={()=>{onChange(undefined);setMessage('Ilustração removida. Salve e revise o kit.')}}>Remover ilustração importada</button>}
  {busy&&<p role="status">Preparando a imagem…</p>}{message&&<p role="status" className="info">{message}</p>}{error&&<p role="alert" className="error">{error}</p>}
 </section>
}
