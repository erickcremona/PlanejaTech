import React,{useEffect,useRef,useState} from 'react';
import {newId,useRead} from '../acomp-common.jsx';
import {pickNativeWav,readCanonicalAudio,uploadOriginalWav} from './audio-media.mjs';
import {decodeCanonicalWav,mixBlock,pcmWav,planHeadroom} from './audio-mix.mjs';
const endpoint='/api/studio2/assets';
const trackKinds={narration:'Narração',music:'Trilha de fundo',effect:'Efeito sonoro'};
const approved=['own','original','authorized'];
function Field({label,children}){return <label className="field studio2-field"><span>{label}</span>{React.cloneElement(children,{'aria-label':label})}</label>}
function seconds(ms){return Math.floor(ms/60000).toString().padStart(2,'0')+':'+Math.floor(ms/1000%60).toString().padStart(2,'0')}
function releaseRecording(r){
 if(!r)return;clearInterval(r.timer);
 if(r.recorder){
  r.recorder.ondataavailable=null;r.recorder.onstop=null;r.recorder.onerror=null;
  if(r.recorder.state!=='inactive')try{r.recorder.stop();}catch{}
 }
 r.stream?.getTracks().forEach(t=>t.stop());
}
export function AudioPanel({post,projectId,busy,onBusy,tracks,onTracks,headingRef}){
 const [authorization,setAuthorization]=useState(''),[provenance,setProvenance]=useState(''),[kind,setKind]=useState('narration'),[notice,setNotice]=useState(''),[error,setError]=useState(''),[phase,setPhase]=useState(''),[elapsed,setElapsed]=useState(0),[preview,setPreview]=useState(null),[resume,setResume]=useState(null),[consent,setConsent]=useState(false);
 const alive=useRef(true),operation=useRef(null),recording=useRef(null),url=useRef(''),dialog=useRef(null),recordButton=useRef(null),previewAudio=useRef(null),fileInput=useRef(null);
 const assetList=useRead(post,endpoint,projectId?{action:'list',projectId}:null);
 const all=(assetList.data??[]).filter(a=>a.projectId===projectId&&a.kind==='audio'&&a.mime==='audio/wav');
 const disabled=busy||!!phase;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.abort();releaseRecording(recording.current);recording.current=null;if(url.current)URL.revokeObjectURL(url.current);};},[]);
 useEffect(()=>{
  const suspend=()=>{if(document.visibilityState==='hidden'){previewAudio.current?.pause();if(recording.current)cancelRecording();}};
  document.addEventListener('visibilitychange',suspend);return()=>document.removeEventListener('visibilitychange',suspend);
 },[]);
 useEffect(()=>{if(consent){dialog.current?.showModal();dialog.current?.querySelector('button')?.focus();}},[consent]);
 function closeConsent(){dialog.current?.close();setConsent(false);requestAnimationFrame(()=>recordButton.current?.focus());}
 function resetPreview(){previewAudio.current?.pause();if(url.current)URL.revokeObjectURL(url.current);url.current='';setPreview(null);}
 function showPreview(asset,bytes){if(!alive.current)return;resetPreview();url.current=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));setPreview({asset,url:url.current});}
 function begin(name){if(operation.current)return null;const controller=new AbortController();operation.current=controller;setPhase(name);onBusy?.(true);setError('');setNotice('');resetPreview();return controller;}
 function finish(controller){if(operation.current!==controller)return;operation.current=null;if(alive.current){setPhase('');onBusy?.(false);assetList.reload();}}
 async function deriveAndPreview(asset,controller){
  // Imports stay byte-identical; normalize only into an independent asset.
  // Original WAV metadata is never decoded or handed to the browser player.
  let derived=asset;
  if(!asset.canonical||!asset.originalAssetId){
   // Inspect WAV headers only through validated asset bytes to preserve stereo
   // when the original has two channels if the backend reports channel count.
   const stereo=asset.channels===2;
   derived=await post(endpoint,{action:'deriveAudio',originalAssetId:asset.id,profile:stereo?'stereo-24k':'speech-mono-48k',operationId:newId()});
  }
  if(controller.signal.aborted||!alive.current)return;
  const bytes=await readCanonicalAudio(post,derived);if(controller.signal.aborted||!alive.current)return;
  showPreview(derived,bytes);setNotice('Áudio pronto para revisão');
 }
 async function importWav(fileOrPicker,fromRecording=null,controller=null){
  if(!projectId||!fromRecording&&(!approved.includes(authorization)||!provenance.trim())){setError('Confirme a autorização e informe a proveniência antes de importar.');return;}
  const ownController=controller??begin('import');if(!ownController)return;
  let preserved=false;
  try{
   const file=typeof fileOrPicker==='function'?await fileOrPicker(ownController.signal):fileOrPicker;
   if(!file||ownController.signal.aborted)return;
   const asset=await uploadOriginalWav({file,projectId,authorization:fromRecording?'own':authorization,provenance:fromRecording?'Gravação própria autorizada neste dispositivo':provenance,post,operationId:newId(),pendingAssetId:fromRecording?undefined:resume?.id,signal:ownController.signal,onPhase:()=>{if(alive.current)setPhase('finalizing');}});
   preserved=true;if(!alive.current||ownController.signal.aborted)return;
   setResume(null);setPhase('preview');await deriveAndPreview(asset,ownController);
  }catch(e){if(alive.current){if(e?.name==='AbortError')setNotice('Importação cancelada. Confira as pendências guardadas.');else setError(preserved?'Original guardado. Não foi possível preparar a prévia; tente novamente no acervo.':'Não foi possível validar o áudio. Confira o formato WAV, os limites e as pendências.');}}
  finally{finish(ownController);}
 }
 async function chooseReady(asset){
  if(disabled)return;const controller=begin('preview');if(!controller)return;
  try{await deriveAndPreview(asset,controller);}catch{if(alive.current)setError('Não foi possível ouvir o áudio. O original permanece guardado.');}finally{finish(controller);}
 }
 function useAudio(){
  const asset=preview?.asset;if(disabled||!asset||tracks.length>=32)return;
  onTracks([...tracks,{id:newId(),assetId:asset.id,kind,startMs:0,durationMs:asset.durationMs,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false}]);setNotice('Trilha adicionada ao rascunho. Guarde e revise o projeto.');
 }
 async function discardPending(a){
  if(disabled||!window.confirm('Descartar somente a importação parcial deste áudio?'))return;
  const controller=begin('discard');if(!controller)return;
  try{const current=await post(endpoint,{action:'inspect',assetId:a.id});if(current.projectId!==projectId||current.status!=='uploading'||current.kind!=='audio')throw Error();await post(endpoint,{action:'abort',assetId:a.id});if(alive.current){if(resume?.id===a.id){setResume(null);setAuthorization('');setProvenance('');}setNotice('Importação pendente descartada.');}}
  catch{if(alive.current)setError('Não foi possível descartar a cópia parcial. Nenhum original pronto foi removido.');}finally{finish(controller);}
 }
 function changeTrack(index,key,value){onTracks(tracks.map((t,i)=>i===index?{...t,[key]:value}:t));}
 async function mix(){
  if(disabled||!tracks.length)return;const controller=begin('mix');if(!controller)return;
  try{
   const unique=[...new Set(tracks.map(t=>t.assetId))],items=await Promise.all(unique.map(assetId=>post(endpoint,{action:'inspect',assetId})));
   if(items.some((a,i)=>a.id!==unique[i])||items.reduce((n,a)=>n+a.bytes,0)>32*1024*1024)throw Error('Limite da prévia.');
   if(tracks.some(t=>!Number.isInteger(t.durationMs)||!Number.isInteger(t.startMs)||t.startMs<0||t.startMs+t.durationMs>180000||t.durationMs<1||!Number.isInteger(t.volume)||t.volume<0||t.volume>100||!Number.isInteger(t.fadeInMs)||!Number.isInteger(t.fadeOutMs)||t.fadeInMs<0||t.fadeOutMs<0||t.fadeInMs+t.fadeOutMs>t.durationMs))throw Error('Intervalo de trilha inválido.');
   const sampleRate=24000,sourceBlocks=new Map();
   let samples=0;
   for(const a of items){if(controller.signal.aborted)return;const channels=decodeCanonicalWav(await readCanonicalAudio(post,a),{sampleRate});samples+=channels.reduce((n,c)=>n+c.length,0);if(samples>16*1024*1024)throw Error('Limite da prévia.');sourceBlocks.set(a.id,[{startFrame:0,channels}]);}
   const frameCount=Math.round(Math.max(...tracks.map(t=>t.startMs+t.durationMs))*sampleRate/1000);
   const headroom=planHeadroom({timeline:tracks}),count=[...sourceBlocks.values()].some(blocks=>blocks[0].channels.length===2)?2:1,channels=Array.from({length:count},()=>new Float32Array(frameCount));
   for(let offset=0;offset<frameCount;offset+=8192){
    if(controller.signal.aborted||!alive.current)return;
    const mixed=mixBlock({timeline:tracks,positionFrames:offset,frameCount:Math.min(8192,frameCount-offset),sourceBlocks,sampleRate,headroom}).channels;
    mixed.forEach((c,i)=>channels[i].set(c,offset));
    if(offset%(8192*8)===0)await new Promise(r=>setTimeout(r,0));
   }
   if(controller.signal.aborted||!alive.current)return;showPreview(null,pcmWav(channels,sampleRate));setNotice('Mistura de prévia pronta para ouvir; nenhum original foi alterado.');
  }catch{if(alive.current)setError('Não foi possível preparar a mistura. Confira duração, volumes e limite de memória da prévia.');}finally{finish(controller);}
 }
 function cancelRecording(){const r=recording.current;if(!r)return;recording.current=null;r.controller.abort();releaseRecording(r);setElapsed(0);setNotice('Gravação cancelada. Nenhum áudio foi guardado.');finish(r.controller);}
 async function stopRecording(){
  const r=recording.current;if(!r||!r.recorder)return;recording.current=null;clearInterval(r.timer);
  setPhase('finishing-recording');
  try{
   // Wait for the native recorder's final dataavailable followed by stop,
   // not a guessed elapsed time, and release the mic on every path.
   await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Finalização de voz expirou.')),8000);
    const settle=fn=>value=>{clearTimeout(timeout);fn(value);};
    r.recorder.onstop=settle(resolve);r.recorder.onerror=()=>settle(reject)(Error('Falha na gravação.'));
    try{if(r.recorder.state!=='recording')throw Error('Gravação interrompida.');r.recorder.stop();}catch(e){settle(reject)(e);}
    finally{r.stream.getTracks().forEach(t=>t.stop());}
   });
   if(!r.byteCount||r.byteCount>20*1024*1024)throw Error('Gravação vazia ou acima do limite.');
   const blob=new Blob(r.parts,{type:r.recorder.mimeType});r.parts=[];
   if(r.controller.signal.aborted||!alive.current)return;
   // The browser's decoder receives only bytes obtained from this explicitly
   // authorized microphone capture. Offline context has no output device and
   // no autoplay/resume dependence; the new archive original is canonical PCM.
   const decoder=new OfflineAudioContext(1,1,48000),decoded=await decoder.decodeAudioData(await blob.arrayBuffer());
   if(decoded.sampleRate!==48000||!decoded.length||decoded.length>48000*180||decoded.numberOfChannels<1||decoded.numberOfChannels>2)throw Error('Gravação fora do limite PCM.');
   const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
   const pcm=Float32Array.from({length:decoded.length},(_,i)=>Math.max(-1,Math.min(1,channels.reduce((n,c)=>n+c[i],0)/channels.length)));
   if(r.controller.signal.aborted||!alive.current)return;
   setKind('narration');setPhase('import');await importWav(new File([pcmWav([pcm],48000)],'gravacao.wav',{type:'audio/wav'}),true,r.controller);
  }catch{if(alive.current&&!r.controller.signal.aborted)setError('Não foi possível obter uma gravação PCM válida. Nenhum projeto foi alterado.');}
  finally{releaseRecording(r);finish(r.controller);}
 }
 async function startRecording(){
  closeConsent();const controller=begin('request');if(!controller)return;
  const r={controller,parts:[],byteCount:0};recording.current=r;
  function fail(message){
   if(recording.current!==r)return;
   recording.current=null;releaseRecording(r);
   if(alive.current&&!controller.signal.aborted)setError(message);
   finish(controller);
  }
  let stage='capabilities';
  try{
   if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder||!window.OfflineAudioContext)throw Error();
   stage='permission';
   const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
   r.stream=stream;if(controller.signal.aborted||!alive.current){releaseRecording(r);return;}
   stage='stream';
   if(stream.getAudioTracks().length!==1||stream.getVideoTracks().length)throw Error();
   stage='codec';
   const supported=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(mime=>MediaRecorder.isTypeSupported(mime));
   if(!supported)throw Error();
   stage='recorder';
   const recorder=new MediaRecorder(stream,{mimeType:supported,audioBitsPerSecond:128000});r.recorder=recorder;
   recorder.ondataavailable=e=>{
    if(controller.signal.aborted||!alive.current)return;
    r.byteCount+=e.data.size;if(r.byteCount>20*1024*1024){fail('Gravação acima do limite. Nenhum áudio foi guardado.');return;}
    if(e.data.size)r.parts.push(e.data);
   };
   recorder.onerror=()=>fail('Microfone interrompido ou indisponível. Nenhum áudio foi guardado.');
   recorder.onstop=()=>fail('Microfone interrompido. Nenhum áudio foi guardado.');
   for(const t of stream.getAudioTracks())t.addEventListener('ended',()=>fail('Microfone interrompido. Nenhum áudio foi guardado.'));
   // MediaRecorder captures the authorized audio track directly. It does not
   // depend on a running playback AudioContext, matching the native input
   // sample rate, or routing microphone samples to an audio output device.
   recorder.start(250);if(recorder.state!=='recording')throw Error('Captura não iniciada.');
   r.started=performance.now();setElapsed(0);setPhase('recording');
   r.timer=setInterval(()=>{
    if(recording.current!==r)return;
    const ms=Math.floor(performance.now()-r.started);
    setElapsed(Math.min(ms,180000));if(ms>=180000)void stopRecording();
   },100);
  }catch(e){
   // Do not expose host/device names or arbitrary native exception text.
   // Distinguish observable causes so a teacher knows what can be changed.
   let reason;
   if(stage==='capabilities')reason='Microfone indisponível: o navegador não oferece captura e conversão local nesta sessão.';
   else if(stage==='permission'){
    if(e?.name==='NotAllowedError'||e?.name==='SecurityError')reason='Microfone negado: confira se o aplicativo tem permissão para captar sua voz.';
    else if(e?.name==='NotFoundError')reason='Microfone indisponível: nenhum dispositivo de áudio foi encontrado.';
    else if(e?.name==='NotReadableError'||e?.name==='AbortError')reason='Microfone indisponível: o dispositivo não pôde ser aberto. Confira a conexão e se outro aplicativo o está usando.';
    else if(e?.name==='OverconstrainedError')reason='Microfone indisponível: o dispositivo não oferece o formato de captura solicitado.';
    else reason='Microfone indisponível: não foi possível abrir a captura de voz.';
   }else if(stage==='stream')reason='Microfone indisponível: a captura não forneceu uma única faixa de voz.';
   else if(stage==='codec')reason='Microfone indisponível: este navegador não oferece um formato de gravação de voz compatível.';
   else reason='Microfone indisponível: a gravação local não pôde ser iniciada.';
   fail(reason+' Você pode importar um WAV autorizado.');
  }
 }
 return <section className="studio2-audio" role="region" aria-label="Áudio do projeto">
 <h3 ref={headingRef} tabIndex={-1}>Áudio do projeto</h3>
 <p className="help">Grave sua própria voz ou importe WAV próprio ou autorizado (até 3 minutos, 20 MiB). Os arquivos ficam neste dispositivo e a trilha só entra no projeto se você escolher usar e guardar.</p>
 {!projectId&&<p className="info">Guarde o projeto antes de importar ou gravar.</p>}
 <button ref={recordButton} type="button" className="secondary" disabled={disabled||!projectId} onClick={()=>setConsent(true)}>Gravar minha voz</button>
 {consent&&<dialog ref={dialog} aria-label="Permitir gravação de voz" className="studio2-audio-consent" onCancel={e=>{e.preventDefault();closeConsent();}} onKeyDown={e=>{if(e.key==='Tab'){const buttons=[...dialog.current.querySelectorAll('button')];const edge=e.shiftKey?buttons[0]:buttons.at(-1);if(document.activeElement===edge){e.preventDefault();(e.shiftKey?buttons.at(-1):buttons[0]).focus();}}}}>
 <h3>Permitir gravação de voz</h3><p>Grave somente sua voz adulta autorizada. O microfone só será solicitado após sua confirmação; você pode cancelar sem guardar.</p><div className="studio2-actions"><button type="button" className="secondary" onClick={closeConsent}>Cancelar</button><button type="button" className="primary" onClick={startRecording}>Autorizar e iniciar</button></div>
 </dialog>}
 {phase==='request'&&<p role="status">Aguardando autorização do microfone…</p>}
 {phase==='recording'&&<p role="status">Gravando · {seconds(elapsed)} de 03:00</p>}
 {['request','recording'].includes(phase)&&<div className="studio2-actions">{phase==='recording'&&<button type="button" className="primary" onClick={stopRecording}>Parar gravação</button>}<button type="button" className="secondary" onClick={cancelRecording}>Cancelar gravação</button></div>}
 <p className="help">Narração local indisponível</p><p className="help">A leitura automática ainda não gera arquivo de voz verificável neste estúdio. Use a gravação ou importe uma narração autorizada.</p>
 <Field label="Autorização do áudio"><select disabled={disabled||!!resume} value={authorization} onChange={e=>setAuthorization(e.target.value)}><option value="">Confirme a origem</option><option value="own">Minha criação</option><option value="original">Original próprio</option><option value="authorized">Tenho autorização</option></select></Field>
 <Field label="Proveniência do áudio"><input value={provenance} maxLength={500} disabled={disabled||!!resume} onChange={e=>setProvenance(e.target.value)}/></Field>
 {window.PlanejaAndroid?<button ref={fileInput} type="button" className="secondary" disabled={disabled||!projectId||typeof window.PlanejaAndroid.chooseStudioWav!=='function'} onClick={()=>importWav(pickNativeWav)}>Importar WAV autorizado</button>:<label className="field studio2-field"><span>Importar WAV autorizado</span><span className="studio2-file"><span aria-hidden="true">Escolher arquivo WAV</span><input ref={fileInput} type="file" accept="audio/wav,.wav" aria-label="Importar WAV autorizado" disabled={disabled||!projectId} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importWav(f);}}/></span></label>}
 {phase==='import'&&<button type="button" className="secondary" onClick={()=>operation.current?.abort()}>Cancelar importação</button>}
 {phase==='finishing-recording'&&<p role="status">Finalizando a gravação de voz local…</p>}
 {phase==='finalizing'&&<p role="status">Finalizando o original, sem alterar o projeto…</p>}
 {['preview','mix'].includes(phase)&&<p role="status">Preparando áudio local para revisão…</p>}{phase==='mix'&&<button type="button" className="secondary" onClick={()=>operation.current?.abort()}>Cancelar prévia</button>}
 {resume&&<p className="info">Retomando {resume.provenance}. Selecione o mesmo arquivo original. <button type="button" className="secondary" disabled={disabled} onClick={()=>{setResume(null);setAuthorization('');setProvenance('');}}>Sair da retomada</button></p>}
 {all.some(a=>a.status==='uploading')&&<details><summary>Áudios pendentes</summary>{all.filter(a=>a.status==='uploading').map(a=><div className="studio2-card" key={a.id}><p>{a.provenance} · {a.received} de {a.bytes} bytes</p><button type="button" className="secondary" disabled={disabled} onClick={()=>{setResume(a);setAuthorization(a.authorization);setProvenance(a.provenance);setTimeout(()=>fileInput.current?.focus(),0);}}>Retomar áudio pendente</button> <button type="button" className="secondary" disabled={disabled} onClick={()=>discardPending(a)}>Descartar áudio pendente</button></div>)}</details>}
 {assetList.error&&<p role="alert" className="error">{assetList.error}</p>}
 {all.some(a=>a.status==='ready')&&<details><summary>Áudios guardados</summary>{all.filter(a=>a.status==='ready').map(a=><div className="studio2-card" key={a.id}><p>{a.provenance} · {seconds(a.durationMs)} · {a.originalAssetId?'Derivado para uso':'Original guardado'}</p><button type="button" className="secondary" disabled={disabled} onClick={()=>chooseReady(a)}>Conferir áudio guardado</button></div>)}</details>}
 {preview&&<div className="studio2-card"><audio ref={previewAudio} controls preload="auto" aria-label="Prévia local de áudio" src={preview.url}/>{preview.asset&&<><Field label="Tipo de trilha"><select value={kind} disabled={disabled} onChange={e=>setKind(e.target.value)}>{Object.entries(trackKinds).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field><button type="button" className="primary" disabled={disabled||tracks.length>=32} onClick={useAudio}>Usar áudio</button></>}</div>}
 {notice&&<p role="status" className="info">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
 <h4>Trilhas do projeto</h4>{!tracks.length&&<p className="help">Nenhuma trilha aplicada.</p>}
 {tracks.map((t,i)=><div className="studio2-card" key={t.id}><strong>Trilha {i+1} · {trackKinds[t.kind]}</strong><p className="help">{seconds(t.durationMs)} · {(all.find(a=>a.id===t.assetId)?.provenance??'Áudio guardado')}</p><div className="studio2-form">
 {[[ 'Volume','volume',100],[ 'Início (ms)','startMs',180000-t.durationMs],[ 'Duração (ms)','durationMs',Math.min(180000-t.startMs,all.find(a=>a.id===t.assetId)?.durationMs??t.durationMs)]].map(([label,key,max])=><Field key={key} label={label==='Volume'?'Volume da trilha '+(i+1):label.replace(' (ms)','')+' da trilha '+(i+1)+' (ms)'}><input type="number" min={key==='durationMs'?1:0} max={max} value={t[key]} disabled={disabled} onChange={e=>changeTrack(i,key,Number(e.target.value))}/></Field>)}
 <Field label={'Entrada gradual da trilha '+(i+1)+' (ms)'}><input type="number" min="0" max={t.durationMs-t.fadeOutMs} value={t.fadeInMs} disabled={disabled} onChange={e=>changeTrack(i,'fadeInMs',Number(e.target.value))}/></Field>
 <Field label={'Saída gradual da trilha '+(i+1)+' (ms)'}><input type="number" min="0" max={t.durationMs-t.fadeInMs} value={t.fadeOutMs} disabled={disabled} onChange={e=>changeTrack(i,'fadeOutMs',Number(e.target.value))}/></Field></div>
 {t.kind==='music'&&<label className="check-row"><input type="checkbox" checked={t.ducking} disabled={disabled} onChange={e=>changeTrack(i,'ducking',e.target.checked)}/> Diminuir trilha enquanto houver narração</label>}
 <button type="button" className="secondary" disabled={disabled} onClick={()=>onTracks(tracks.filter(x=>x.id!==t.id))}>Retirar trilha {i+1} (preservar original)</button></div>)}
 <button type="button" className="secondary" disabled={disabled||!tracks.length} onClick={mix}>Ouvir mistura local</button>
 </section>;
}
