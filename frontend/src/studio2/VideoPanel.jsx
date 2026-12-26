import React,{useEffect,useRef,useState} from 'react';
import {newId,useRead} from '../acomp-common.jsx';
import {prepareComposition} from './composer-render.mjs';
import {encodeBrowserVideo,verifyVideo,digest,b64,unb64,formatSupported,mimeFor,maxVideo} from './composer-export.mjs';
import {encodeNativeVideo,saveNativeVideo} from './video-native.mjs';
const endpoint='/api/studio2',chunk=128*1024;
const names={'mp4-avc-aac':'MP4 · AVC/AAC','webm-vp8-opus':'WebM · VP8/Opus'};
const check=signal=>{if(signal?.aborted)throw Object.assign(Error('Composição cancelada.'),{name:'AbortError'});};
const sizes={'720p':[1280,720],'1080p':[1920,1080]};
export function VideoPanel({post,saved,dirty,busy,onBusy,headingRef}){
 const [resolution,setResolution]=useState('720p'),[format,setFormat]=useState(''),[phase,setPhase]=useState(''),[progress,setProgress]=useState(0),[notice,setNotice]=useState(''),[error,setError]=useState(''),[preview,setPreview]=useState(null);
 const operation=useRef(null),alive=useRef(true),url=useRef(''),player=useRef(null),jobRef=useRef(null),cancelButton=useRef(null),playAuthorized=useRef(false),projectIdentity=useRef(saved?.id);
 projectIdentity.current=saved?.id;
 const jobs=useRead(post,endpoint,saved?.id?{action:'jobs',projectId:saved.id}:null);
 const candidates=Array.isArray(jobs.data)?jobs.data:jobs.data?.jobs??[];
 const recover=candidates.find(j=>j.projectId===saved?.id&&['cancelled','interrupted','failed'].includes(j.status));
 const completed=candidates.find(j=>j.projectId===saved?.id&&j.status==='completed');
 const available=Object.keys(names).filter(formatSupported);
 const chosen=format;
 const disabled=busy||!!phase;
 const allowed=saved?.reviewed&&!dirty&&saved.draft.kind==='video'&&saved.draft.scenes.length>0;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.abort();player.current?.pause();if(url.current)URL.revokeObjectURL(url.current);};},[]);
 useEffect(()=>{const hidden=()=>{if(document.hidden&&operation.current?.kind==='compose')operation.current.abort();};document.addEventListener('visibilitychange',hidden);return()=>document.removeEventListener('visibilitychange',hidden);},[]);
 const clearPreview=()=>{playAuthorized.current=false;player.current?.pause();if(url.current)URL.revokeObjectURL(url.current);url.current='';setPreview(null);};
 // A historical result may be reopened after editing the same project, but it
 // must never survive a change of project identity.
 useEffect(()=>{operation.current?.abort();clearPreview();setNotice('');setError('');},[saved?.id]);
 function begin(kind){if(operation.current)return;const controller=new AbortController();controller.kind=kind;operation.current=controller;setPhase(kind);setProgress(0);setNotice('');setError('');onBusy?.(true);return controller;}
 function finish(c){
  if(operation.current!==c)return;
  const restoreFocus=cancelButton.current===document.activeElement;
  operation.current=null;jobRef.current=null;
  if(alive.current){setPhase('');onBusy?.(false);jobs.reload();
   if(restoreFocus)requestAnimationFrame(()=>{if(alive.current&&document.activeElement===document.body)headingRef?.current?.focus();});
  }
 }
 function show(job,bytes){if(!alive.current||job.projectId!==projectIdentity.current)return;clearPreview();url.current=URL.createObjectURL(new Blob([bytes],{type:mimeFor(job.format)}));setPreview({job,url:url.current});setNotice('Vídeo pronto para conferir');}
 async function readResult(job,signal){
  const result=job.result;if(!result||!Number.isInteger(result.bytes)||result.bytes<1||result.bytes>maxVideo)throw Error('Resultado inválido.');
  const bytes=new Uint8Array(result.bytes);
  for(let offset=0;offset<bytes.length;offset+=chunk){check(signal);const length=Math.min(chunk,bytes.length-offset),r=await post(endpoint,{action:'readOutput',jobId:job.id,attempt:job.attempt,offset,length});if(r.offset!==offset||r.length!==length||r.sha256!==result.sha256)throw Error('Resultado divergente.');bytes.set(unb64(r.data,length),offset);}
  if(await digest(bytes)!==result.sha256)throw Error('Resultado divergente.');return bytes;
 }
 async function compose(previous=null){
  if(disabled||(!previous&&!allowed))return;
  const selected=previous?.format??chosen,selectedRes=previous?.resolution??resolution;
  if(!available.includes(selected)||!sizes[selectedRes]){setError('Formato ou resolução indisponível neste dispositivo. Escolha outra opção; nenhuma substituição automática.');return;}
  const controller=begin('compose');if(!controller)return;clearPreview();
  // Start the audio context during the explicit human gesture, before any
  // network/asset await. No microphone, no remote generation.
  let context,composition,job,stagedBytes,reason='encoder_failed';
  try{
   if(!window.PlanejaAndroid){context=new AudioContext({sampleRate:48000});let timer;try{await Promise.race([context.resume(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Áudio indisponível.')),8000);})]);}finally{clearTimeout(timer);}}
   check(controller.signal);
   job=previous?await post(endpoint,{action:'resume',jobId:previous.id,operationId:newId()}):await post(endpoint,{action:'start',projectId:saved.id,expectedRevision:saved.revision,resolution:selectedRes,format:selected,operationId:newId()});
   jobRef.current=job;check(controller.signal);
   if(job.format!==selected||job.resolution!==selectedRes||!job.snapshot||job.projectId!==saved.id||!previous&&job.revision!==saved.revision||previous&&(job.id!==previous.id||job.revision!==previous.revision||job.snapshotHash!==previous.snapshotHash))throw Error('Revisão ou perfil divergente.');
   if(await digest(new TextEncoder().encode(JSON.stringify(job.snapshot)))!==job.snapshotHash)throw Error('Snapshot divergente.');
   const [width,height]=sizes[selectedRes],expected={format:selected,width,height,durationMs:job.snapshot.durationMs,signal:controller.signal};
   composition=await prepareComposition({snapshot:job.snapshot,post,width,height,signal:controller.signal});
   const beginOutput=(bytes,sha256)=>post(endpoint,{action:'beginOutput',jobId:job.id,attempt:job.attempt,operationId:newId(),bytes,sha256});
   const appendOutput=(offset,bytes)=>post(endpoint,{action:'appendOutput',jobId:job.id,attempt:job.attempt,offset,data:b64(bytes)});
   let bytes;
   if(window.PlanejaAndroid){
    let expectedHash;
    const metadata={jobId:job.id,attemptId:newId(),snapshotHash:job.snapshotHash,width,height,fps:24,frameCount:composition.frameCount,sampleRate:48000,channels:composition.channels,audioFrames:composition.audioFrames,format:selected};
    await encodeNativeVideo({metadata,getFrame:composition.getFrame,getAudio:composition.getAudio,signal:controller.signal,onProgress:value=>setProgress(old=>Math.max(old,value)),onEncoded:async result=>{expectedHash=result.sha256;stagedBytes=new Uint8Array(result.bytes);await beginOutput(result.bytes,result.sha256);},onChunk:async({offset,bytes})=>{check(controller.signal);stagedBytes.set(bytes,offset);await appendOutput(offset,bytes);}});
    bytes=stagedBytes;if(await digest(bytes)!==expectedHash)throw Error('Codificação nativa divergente.');
   }else{
    bytes=await encodeBrowserVideo({composition,format:selected,context,signal:controller.signal,onProgress:value=>setProgress(old=>Math.max(old,value))});
   }
   check(controller.signal);reason='decoder_failed';await verifyVideo(bytes,{...expected,hasAudio:composition.hasAudio});
   reason='storage_failed';
   if(!window.PlanejaAndroid){
    await beginOutput(bytes.length,await digest(bytes));
    for(let offset=0;offset<bytes.length;offset+=chunk){check(controller.signal);await appendOutput(offset,bytes.subarray(offset,offset+chunk));setProgress(.85+.14*(offset+Math.min(chunk,bytes.length-offset))/bytes.length);}
   }
   check(controller.signal);const final=await post(endpoint,{action:'completeOutput',jobId:job.id,attempt:job.attempt,operationId:newId()});
   if(final.status!=='completed'||final.result?.sha256!==await digest(bytes)||final.result?.bytes!==bytes.length)throw Error('Resultado não confirmado.');
   setProgress(1);show(final,bytes);
  }catch(e){
   const cancelled=controller.signal.aborted||e?.name==='AbortError';
   if(job)try{await post(endpoint,cancelled?{action:'cancel',jobId:job.id,operationId:newId()}:{action:'fail',jobId:job.id,attempt:job.attempt,operationId:newId(),reason});}catch{}
   if(alive.current){if(cancelled)setNotice('Composição cancelada. O projeto e a revisão foram preservados.');else if(/Quadro do clipe indisponível|Confirmação de apresentação|Mapa de quadros|Trecho fora da apresentação/.test(e?.message??''))setError('Não foi possível confirmar o quadro exato do clipe nesta composição. Revise o trecho ou a capacidade do dispositivo. Os originais foram preservados.');else setError('Não foi possível concluir e verificar o vídeo. Confira a capacidade do dispositivo e tente retomar a revisão; nenhum original foi alterado.');}
  }finally{composition?.clear();if(context&&context.state!=='closed')await context.close().catch(()=>{});finish(controller);}
 }
 async function freshReceipt(original,signal){
  check(signal);
  const job=await post(endpoint,{action:'status',jobId:original.id});check(signal);
  if(job.status!=='completed'||job.id!==original.id||job.attempt!==original.attempt||job.projectId!==original.projectId||job.projectId!==projectIdentity.current||job.snapshotHash!==original.snapshotHash||job.revision!==original.revision||job.format!==original.format||job.resolution!==original.resolution||!sizes[job.resolution]||!job.snapshot||job.result?.sha256!==original.result?.sha256||job.result?.bytes!==original.result?.bytes)throw Error('Resultado ou revisão divergente.');
  if(await digest(new TextEncoder().encode(JSON.stringify(job.snapshot)))!==job.snapshotHash)throw Error('Snapshot divergente.');
  // readOutput rechecks the stored snapshot and authorization at every chunk.
  // Only these newly retrieved and hashed bytes can leave the app.
  const bytes=await readResult(job,signal);
  check(signal);if(job.projectId!==projectIdentity.current)throw Error('Projeto divergente.');
  return {job,bytes};
 }
 async function reopen(original){
  if(disabled)return;const controller=begin('read');if(!controller)return;clearPreview();
  let composition;
  try{
   const {job,bytes}=await freshReceipt(original,controller.signal),[width,height]=sizes[job.resolution];
   // Revalidate the same reviewed sources and derive the audio expectation from
   // their effective PCM, not from the current draft or the encoded output.
   composition=await prepareComposition({snapshot:job.snapshot,post,width,height,signal:controller.signal});
   await verifyVideo(bytes,{format:job.format,width,height,durationMs:job.snapshot.durationMs,signal:controller.signal,hasAudio:composition.hasAudio});
   check(controller.signal);show(job,bytes);
  }
  catch{if(alive.current)setError('Não foi possível verificar a cópia guardada.');}finally{composition?.clear();finish(controller);}
 }
 async function playPreview(){
  if(disabled||!preview)return;
  const controller=begin('play');if(!controller)return;
  const selected=preview;let authorized=false;player.current?.pause();
  try{
   // The existing Blob URL was made from verified bytes; only resume it
   // after retrieving the exact same bytes under the current authorization.
   await freshReceipt(selected.job,controller.signal);authorized=true;
   const v=player.current;if(!v||url.current!==selected.url)throw Error('Prévia divergente.');
   if(v.ended)v.currentTime=0;playAuthorized.current=true;await v.play();
  }catch{playAuthorized.current=false;if(alive.current){if(!authorized)clearPreview();setError('Não foi possível verificar e reproduzir a prévia.');}}finally{playAuthorized.current=false;finish(controller);}
 }
 function handlePlay(event){
  if(playAuthorized.current){playAuthorized.current=false;return;}
  // Native controls are also subject to the same check. Pause immediately
  // before reading the authorized receipt, rather than permit cached playback.
  event.currentTarget.pause();void playPreview();
 }
 async function save(){
  if(disabled||!preview)return;
  const controller=begin('save');if(!controller)return;
  let authorized=false;
  try{
   const {job,bytes}=await freshReceipt(preview.job,controller.signal);authorized=true;
   if(window.PlanejaAndroid){const [width,height]=sizes[job.resolution];await saveNativeVideo({metadata:{jobId:job.id,format:job.format,bytes:bytes.length,sha256:job.result.sha256,width,height,frameCount:job.snapshot.durationMs*24/1000,durationMs:job.snapshot.durationMs},bytes,signal:controller.signal});setNotice('Cópia local salva.');}
   else{
    const downloadUrl=URL.createObjectURL(new Blob([bytes],{type:mimeFor(job.format)})),a=document.createElement('a');
    try{a.href=downloadUrl;a.download='planejatech-video-'+job.id.slice(0,8)+(job.format==='mp4-avc-aac'?'.mp4':'.webm');a.click();setNotice('Download solicitado. Confira na pasta Downloads.');}
    finally{setTimeout(()=>URL.revokeObjectURL(downloadUrl),60000);}
   }
  }catch(e){if(alive.current){if(!authorized){clearPreview();setError('Não foi possível confirmar a autorização e os dados da cópia guardada.');}
   else if(e?.code==='picker_cancelled')setNotice('Escolha cancelada.');
   else setError('A cópia não foi confirmada. Confira o destino; o resultado guardado permanece disponível.');
  }}finally{finish(controller);}
 }
 return <section className="studio2-video" role="region" aria-label="Vídeo do projeto">
  <h3 ref={headingRef} tabIndex={-1}>Vídeo do projeto</h3><p className="help">Componha a revisão aceita em 16:9, com áudio local e cenas. Mantenha a tela aberta até verificar a cópia.</p>
  {!allowed&&<p className="info">Guarde e confirme a revisão do projeto de vídeo antes de compor.</p>}
  {saved?.draft.kind==='video'&&!saved.draft.tracks.some(t=>!t.slideId)&&!saved.draft.scenes.some(s=>s.narrationAssetId||s.clipAssetId&&s.clipAudio==='mix')&&<p className="help">Sem trilhas neste projeto: a composição contém silêncio, sem narração criada automaticamente.</p>}
  <div className="studio2-form"><label className="field studio2-field"><span>Formato do vídeo</span><select aria-label="Formato do vídeo" value={chosen} disabled={disabled} onChange={e=>setFormat(e.target.value)}><option value="" disabled>{available.length?'Escolha o formato':'Nenhum formato disponível'}</option>{Object.entries(names).map(([key,label])=><option key={key} value={key} disabled={!available.includes(key)}>{label}{!available.includes(key)?' (indisponível)':''}</option>)}</select></label>
  <label className="field studio2-field"><span>Resolução do vídeo</span><select aria-label="Resolução do vídeo" value={resolution} disabled={disabled} onChange={e=>setResolution(e.target.value)}><option value="720p">720p · 1280 × 720</option><option value="1080p">1080p · 1920 × 1080 (sujeito à capacidade)</option></select></label></div>
  <div className="studio2-actions"><button type="button" className="primary" disabled={disabled||!allowed||!available.includes(chosen)} onClick={()=>compose()}>Compor vídeo</button>
  {recover&&<button type="button" className="secondary" disabled={disabled||!available.includes(recover.format)} onClick={()=>compose(recover)}>Retomar composição</button>}
  {completed&&!preview&&<button type="button" className="secondary" disabled={disabled} onClick={()=>reopen(completed)}>Conferir vídeo guardado</button>}</div>
  {recover&&!phase&&<p className="help">Há uma composição interrompida da revisão {recover.revision}. Retomar usa a mesma revisão, sem modificar o rascunho.</p>}
  {phase==='compose'&&<><p role="status">Compondo e verificando… {Math.floor(progress*100)}%</p><progress aria-label="Progresso da composição" max="1" value={progress}/><button type="button" className="secondary" ref={cancelButton} onClick={()=>operation.current?.abort()}>Cancelar composição</button></>}
  {['read','save','play'].includes(phase)&&<p role="status">Verificando o vídeo guardado…</p>}{notice&&!phase&&<p className="info" role="status">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
  {preview?.job.projectId===saved?.id&&preview&&<><video ref={player} src={preview.url} controls onPlay={handlePlay} preload="auto" aria-label="Prévia audiovisual local"/><div className="studio2-actions"><button type="button" className="secondary" disabled={disabled} onClick={()=>{void playPreview();}}>Reproduzir prévia</button><button type="button" className="primary" disabled={disabled} onClick={save}>Salvar cópia</button></div></>}
 </section>;
}
