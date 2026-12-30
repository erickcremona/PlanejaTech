import React,{useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AudioPresentationEvaluationLab} from './AudioPresentationEvaluationLab.jsx';
import {newId,useRead} from '../acomp-common.jsx';
import {presentationBlob,presentationAssetBlob,presentationImageSource,saveNativePresentation} from './presentation-media.mjs';
import {openChoice,choiceAvailability} from './ec05-export-choice.mjs';
import {bindC01TransportLab} from './c01-transport-lab.mjs';
import {createDurablePreparationController} from './ec05-prepare-controller.mjs';
const endpoint='/api/studio2',assetsEndpoint=endpoint+'/assets';
// Isolated durable-intent renderer lab, no native or external-reader claim.
// Advisory bit only: no IDs/content/authority; backend status/CAS is always
// required. It only makes an empty status more conservative on same-origin reload.
const uncertainKey='planejatech.studio.c01.uncertain.v1';
const preparation=createDurablePreparationController({nextId:newId,advisory:{read:()=>sessionStorage.getItem(uncertainKey)==='1',mark:()=>sessionStorage.setItem(uncertainKey,'1'),clear:()=>sessionStorage.removeItem(uncertainKey)}});
function Media({post,project,id,kind,label,paused,muted,onError}){
 const [src,setSrc]=useState(''),ref=useRef(null),url=useRef('');
 useEffect(()=>{const c=new AbortController();let active=true;setSrc('');presentationAssetBlob(post,id,project,kind,c.signal).then(async b=>{if(kind==='image'){const source=await presentationImageSource(b,c.signal);if(active)setSrc(source);}else if(active){url.current=URL.createObjectURL(b);setSrc(url.current);}}).catch(()=>{if(active)onError('Não foi possível abrir a mídia local.');});return()=>{active=false;c.abort();const el=ref.current;el?.pause?.();if(el?.removeAttribute){el.removeAttribute('src');el.load?.();}if(url.current){URL.revokeObjectURL(url.current);url.current='';}};},[id,project,kind,post]);
 useEffect(()=>{if(kind==='image'||!ref.current||!src)return;const el=ref.current;if(paused)el.pause();else el.play().catch(()=>onError('Não foi possível reproduzir. Pause e tente retomar.'));return()=>{el.pause();};},[paused,src,kind]);
 if(!src)return <span role="status">Abrindo mídia local…</span>;
 if(kind==='image')return <img src={src} alt={label}/>;
 return kind==='audio'?<audio ref={ref} src={src} aria-label={label} muted={muted} preload="auto"/>:<video ref={ref} src={src} aria-label={label} muted={muted} playsInline preload="auto"/>;
}
export function PresentationPanel({post,saved,draft,dirty,busy,onBusy,onDraft,headingRef}){
 const [index,setIndex]=useState(-1),[paused,setPaused]=useState(false),[muted,setMuted]=useState(false),[full,setFull]=useState(false),[audioMode,setAudioMode]=useState(null),[modal,setModal]=useState(null),[message,setMessage]=useState(''),[error,setError]=useState(''),[print,setPrint]=useState(null),[elapsed,setElapsed]=useState(0);
 const enter=useRef(null),classRoom=useRef(null),operation=useRef(null),dialog=useRef(null),printRef=useRef(null),exportButton=useRef(null),exportToken=useRef(null),mounted=useRef(true);
 const [exportChoice,setExportChoice]=useState(null),[,refreshPreparation]=useState(0),[evaluationActive,setEvaluationActive]=useState(false);
 const updatePreparation=()=>refreshPreparation(x=>x+1);
 const rows=useRead(post,assetsEndpoint,saved?.id?{action:'list',projectId:saved.id}:null);
 const all=Array.isArray(rows.data)?rows.data.filter(x=>x.status==='ready'):[];
 const mixed=Boolean(draft.tracks.length&&draft.slides.some(s=>s.audioAssetId));
 const mode=mixed?null:audioMode??(draft.tracks.length?'global':'perSlide');
 const approved=Boolean(saved?.reviewed&&!dirty&&saved.draft.kind==='slides'&&saved.draft.slides.length),validMode=!mixed&&draft.tracks.length<=1,allow=approved&&validMode&&!busy;
 const playing=index>=0&&approved&&validMode,slide=playing?saved.draft.slides[index]:null,character=slide&&saved.draft.characters.find(c=>c.id===slide.characterVersionId);
 const global=playing?saved.draft.tracks[0]?.assetId:null;
 const current={saved,draft,dirty,busy,playing},view=useSyncExternalStore(preparation.subscribe,preparation.snapshot),phase=view.phase;
 const audioOwnsSlot=evaluationActive&&!['reserved','prepared'].includes(phase);
 const prepared=preparation.preparedFor(current),ownerPrepared=preparation.owns(current),canContinue=preparation.canContinue(current);
 const postRef=useRef(post);postRef.current=post;
 const lifecycle=useRef(0),contextRef=useRef(current);contextRef.current=current;
 function captureSender(){const binding=postRef.current.captureSession?.(),lease=lifecycle.current,initial=contextRef.current;const valid=()=>mounted.current&&lifecycle.current===lease&&binding?.valid()===true&&contextRef.current.saved===initial.saved&&contextRef.current.draft===initial.draft&&contextRef.current.dirty===initial.dirty&&contextRef.current.playing===initial.playing;return {valid,send:payload=>{if(!valid())throw Error('context revoked');return binding.send(endpoint,payload);},post:(path,payload)=>{if(!valid())throw Error('context revoked');return binding.send(path,payload);}};}
 // Layout cleanup revokes an explicit sender before a new editor context may
 // consume a response. Busy-only rerenders do not revoke the same action.
 useLayoutEffect(()=>()=>{++lifecycle.current;operation.current?.abort();preparation.revoke();},[saved?.id,saved?.revision,saved?.reviewed,dirty,playing]);
 useEffect(()=>{const sender=captureSender();void preparation.refresh(sender.send);},[saved?.id,saved?.revision,saved?.reviewed,dirty,playing]);
 function end(){if(document.fullscreenElement===classRoom.current)document.exitFullscreen()?.catch(()=>{});setIndex(-1);setPaused(false);requestAnimationFrame(()=>enter.current?.focus());}
 useEffect(()=>{mounted.current=true;const change=()=>setFull(document.fullscreenElement===classRoom.current);document.addEventListener('fullscreenchange',change);return()=>{mounted.current=false;document.removeEventListener('fullscreenchange',change);operation.current?.abort();if(exportToken.current)preparation.cancel(exportToken.current);exportToken.current=null;if(document.fullscreenElement===classRoom.current)document.exitFullscreen()?.catch(()=>{});};},[]);
 useEffect(()=>{if(index>=0&&(!approved||!validMode))end();},[approved,validMode,index]);
 useEffect(()=>{setElapsed(0);},[index]);
 useEffect(()=>{if(!playing||paused)return;const t=setInterval(()=>setElapsed(e=>Math.min(slide.duration,e+1)),1000);return()=>clearInterval(t);},[playing,paused,index]);
 useEffect(()=>{if(modal){if(!dialog.current?.open)dialog.current?.showModal();}else if(dialog.current?.open)dialog.current.close();},[modal]);
 useEffect(()=>{if(modal?.kind==='export'&&(!allow||playing))closeExportChoice();},[allow,playing,modal]);
 function select(modeNext){if(modeNext===mode)return;setModal({kind:'audio',mode:modeNext});}
 function confirmMode(){const m=modal.mode;setAudioMode(m);onDraft(d=>({...d,tracks:m==='perSlide'?[]:d.tracks,slides:m==='global'?d.slides.map(s=>({...s,audioAssetId:null})):d.slides}));setModal(null);}
 function change(i,key,v){onDraft(d=>({...d,slides:d.slides.map((s,j)=>j===i?{...s,[key]:v||null}:s)}));}
 function closeExportChoice(){const token=exportToken.current;if(token)preparation.cancel(token);exportToken.current=null;setExportChoice(null);setModal(null);updatePreparation();requestAnimationFrame(()=>exportButton.current?.focus());}
 function cancelModal(){if(modal?.kind==='export')closeExportChoice();else setModal(null);}
 function requestPptx(){if(audioOwnsSlot)return;
  if(!allow||playing||operation.current)return;
  const token=preparation.open(current),state=openChoice(current);if(!token||!state){setError('Esta revisão não está disponível para uma nova preparação.');return;}
  exportToken.current=token;setExportChoice(state);setModal({kind:'export'});setError('');setMessage('');updatePreparation();
 }
 function chooseExport(value){const next=preparation.choose(exportToken.current,value);if(next)setExportChoice(next);}
 function consentExport(key,value){const next=preparation.consent(exportToken.current,key,value);if(next)setExportChoice(next);}
 async function savePreparedCopy(bound,c,sender){
  const x=bound.manifest,transport=await bindC01TransportLab(sender.post,bound.transportIntent,{fileName:'PlanejaTech-slides.pptx'}),{manifest,readPart}=transport;
  c.signal.throwIfAborted();if(!sender.valid()||manifest.id!==x.id||manifest.format!==x.format||manifest.bytes!==x.bytes||manifest.sha256!==x.sha256)throw Error('context revoked or copy changed');
  if(window.PlanejaAndroid){const result=await saveNativePresentation({manifest,readPart,signal:c.signal});if(!result?.saved)throw Error('Destino não confirmado.');if(mounted.current)setMessage('Arquivo salvo no local escolhido.');}
  else{const b=await presentationBlob({manifest,readPart,signal:c.signal});c.signal.throwIfAborted();if(!sender.valid())throw Error('context revoked');const url=URL.createObjectURL(b),a=document.createElement('a');a.href=url;a.download=manifest.fileName;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);if(mounted.current)setMessage('Cópia PPTX preparada para download.');}
 }
 async function confirmExport(){
  const token=exportToken.current;if(!token||operation.current||!preparation.canConfirm(token,current))return;
  const sender=captureSender(),promise=preparation.confirm(token,current,sender.send,sender.valid),c=new AbortController();operation.current=c;onBusy(true);setError('');setMessage('');exportToken.current=null;setExportChoice(null);setModal(null);
  try{const result=await promise;if(!mounted.current||c.signal.aborted)return;if(result.status==='prepared')setMessage('Cópia preparada. Salve no destino quando desejar.');else if(result.status==='uncertain')setError('Não foi possível confirmar a preparação. Verifique o estado antes de continuar.');else setError('A revisão mudou. Confirme novamente a sua escolha.');}
  finally{if(operation.current===c){operation.current=null;onBusy(false);}}
 }
 async function continuePrepared(){if(operation.current||!canContinue)return;const c=new AbortController();operation.current=c;onBusy(true);setError('');setMessage('');try{const sender=captureSender();await preparation.continue(current,sender.send,sender.valid);}finally{if(operation.current===c){operation.current=null;onBusy(false);}}}
 async function checkPreparation(){if(!busy&&!operation.current){setError('');const sender=captureSender();await preparation.refresh(sender.send);}}
 async function fencePreparation(){if(!busy&&!operation.current){setError('');const sender=captureSender();await preparation.fence(sender.send,sender.valid);}}
 async function retryPrepared(){
  const x=preparation.preparedFor(current);if(!x||operation.current||busy)return;
  const c=new AbortController();operation.current=c;onBusy(true);setError('');setMessage('');
  try{const sender=captureSender();await savePreparedCopy(x,c,sender);}catch{if(mounted.current)setError('Não foi possível confirmar a cópia no destino. Nenhuma nova preparação foi solicitada.');}
  finally{if(operation.current===c){operation.current=null;onBusy(false);if(mounted.current)updatePreparation();}}
 }
 async function dismissPrepared(){if(!busy&&!operation.current&&ownerPrepared){setError('');const sender=captureSender(),r=await preparation.close(current,sender.send,sender.valid);if(r.status==='empty'){setMessage('Preparação encerrada. Seu projeto e o arquivo já salvo, se houver, continuam intactos.');requestAnimationFrame(()=>exportButton.current?.focus());}}}
 async function pdf(){if(!allow||operation.current)return;const c=new AbortController();operation.current=c;onBusy(true);setError('');setPrint(null);
 try{const data=[],sources=new Map();for(const s of saved.draft.slides){const char=saved.draft.characters.find(x=>x.id===s.characterVersionId),id=s.imageAssetId??char?.approvedAssetId;if(id&&!sources.has(id))sources.set(id,await presentationImageSource(await presentationAssetBlob(post,id,saved,'image',c.signal),c.signal));const url=id?sources.get(id):null;data.push({...s,url,alt:char?.name??'Imagem autorizada'});}c.signal.throwIfAborted();setPrint(data);
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await Promise.all([...printRef.current.querySelectorAll('img')].map(img=>img.decode()));c.signal.throwIfAborted();
 if(window.PlanejaAndroid)window.PlanejaAndroid.print();else window.print();
 }catch{setError('Não foi possível preparar a impressão estática.');setPrint(null);}finally{if(operation.current===c){operation.current=null;onBusy(false);}}}
 function fullscreen(){if(!document.fullscreenEnabled)return;if(full)void document.exitFullscreen();else void classRoom.current.requestFullscreen().catch(()=>setError('Tela cheia indisponível.'));}
 const selectAsset=(label,s,i,key,kind)=><label key={key}>{label}<select disabled={busy} aria-label={label} value={s[key]??''} onChange={e=>change(i,key,e.target.value)}><option value="">Nenhum</option>{all.filter(a=>a.kind===kind).map(a=><option key={a.id} value={a.id}>{a.provenance||a.id}</option>)}</select></label>;
 return <section className="studio2-presentation" role="region" aria-label="Apresentação de slides"><h3 ref={headingRef} tabIndex={-1}>Apresentação de slides</h3>
 <p>Apresente offline com suas mídias. Nesta versão de avaliação, a cópia PPTX não inclui áudio ou vídeo; o modo aula preserva suas mídias. O PDF é estático.</p>
 <fieldset aria-label="Modo de áudio da apresentação" role="radiogroup"><legend>Modo de áudio da apresentação</legend><label><input name="slide-audio" type="radio" checked={mode==='global'} onChange={()=>select('global')}/>Áudio global</label><label><input name="slide-audio" type="radio" checked={mode==='perSlide'} onChange={()=>select('perSlide')}/>Áudio por slide</label></fieldset>
 {draft.slides.map((s,i)=><div className="studio2-card" key={s.id}>{mode==='perSlide'&&selectAsset('Áudio do slide '+(i+1),s,i,'audioAssetId','audio')}{selectAsset('Imagem do slide '+(i+1),s,i,'imageAssetId','image')}{selectAsset('Vídeo do slide '+(i+1),s,i,'videoAssetId','clip')}</div>)}
 {!validMode&&<p role="alert">Escolha um modo de áudio para evitar sobreposição.</p>}
 <div className="studio2-actions"><button ref={enter} disabled={!allow||playing} onClick={()=>{setError('');setPrint(null);setIndex(0);setPaused(false);setMuted(false);}}>Iniciar apresentação</button><button ref={exportButton} disabled={!allow||playing||phase!=='idle'||audioOwnsSlot} onClick={requestPptx}>Exportar PPTX editável</button><button disabled={!allow||playing} onClick={pdf}>Exportar PDF estático</button></div>
 {phase==='loading'&&<p role="status">Verificando a preparação anterior…</p>}
 {phase==='preparing'&&<p role="status">Aguarde, preparando a cópia. Não repita a solicitação.</p>}
 {!audioOwnsSlot&&['uncertain','status-blocked'].includes(phase)&&<div className="studio2-card"><p role="alert">A preparação anterior não foi confirmada. Não repita a solicitação.</p><button disabled={busy} onClick={checkPreparation}>Verificar preparação</button></div>}
 {!audioOwnsSlot&&phase==='fence-needed'&&<div className="studio2-card"><p role="alert">Nenhuma preparação foi confirmada. Confirme o encerramento da solicitação anterior antes de começar outra.</p><button disabled={busy} onClick={fencePreparation}>Confirmar encerramento da solicitação anterior</button></div>}
 {!audioOwnsSlot&&['reserved','prepared'].includes(phase)&&<div className="studio2-card"><p>{ownerPrepared?(phase==='reserved'?'Existe uma preparação pendente. Continue somente se desejar.':'Uma cópia foi preparada. A gravação no destino é uma etapa separada.'):'Há uma preparação em outro projeto.'}</p>{canContinue&&<button disabled={busy} onClick={continuePrepared}>Continuar preparação</button>}{prepared&&<button disabled={busy} onClick={retryPrepared}>Salvar esta mesma cópia</button>}{ownerPrepared?<button disabled={busy} onClick={dismissPrepared}>Encerrar preparação</button>:<p>Volte ao projeto da preparação para encerrá-la.</p>}</div>}
 <AudioPresentationEvaluationLab captureSender={captureSender} saved={saved} draft={draft} dirty={dirty} busy={busy} playing={playing} onBusy={onBusy} silentPhase={phase} onEvaluationState={setEvaluationActive} onSharedMutation={()=>{const sender=captureSender();void preparation.refresh(sender.send);}}/>
 {audioOwnsSlot&&<p>Há uma preparação de avaliação com áudio. Encerre-a para preparar uma cópia silenciosa.</p>}
 {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
 {playing&&slide&&<section ref={classRoom} className="studio2-classroom" role="region" aria-label="Modo aula"><h3>{slide.title}</h3><p>Slide {index+1} de {saved.draft.slides.length} · {elapsed} / {slide.duration} s</p><p>{slide.text}</p>{slide.question&&<p>{slide.question}</p>}
 {(slide.imageAssetId||character?.approvedAssetId)&&<Media key={'image-'+(slide.imageAssetId??character.approvedAssetId)} post={post} project={saved} id={slide.imageAssetId??character.approvedAssetId} kind="image" label={character?.name??'Imagem do slide'} onError={setError}/>}
 {slide.videoAssetId&&<Media key={'video-'+slide.id} post={post} project={saved} id={slide.videoAssetId} kind="clip" label="Vídeo deste slide" muted={muted} paused={paused} onError={setError}/>}
 {global&&<Media key={'global-'+global} post={post} project={saved} id={global} kind="audio" label="Trilha global" muted={muted||Boolean(slide.videoAssetId)} paused={paused} onError={setError}/>}
 {!global&&slide.audioAssetId&&!slide.videoAssetId&&<Media key={'local-'+slide.id} post={post} project={saved} id={slide.audioAssetId} kind="audio" label="Áudio deste slide" muted={muted} paused={paused} onError={setError}/>}
 <div className="studio2-actions"><button disabled={index<=0} onClick={()=>setIndex(i=>i-1)}>Slide anterior</button><button disabled={index>=saved.draft.slides.length-1} onClick={()=>setIndex(i=>i+1)}>Próximo slide</button><button onClick={()=>setPaused(x=>!x)}>{paused?'Retomar apresentação':'Pausar apresentação'}</button><button onClick={()=>setMuted(x=>!x)}>{muted?'Ativar som':'Silenciar'}</button><button disabled={!document.fullscreenEnabled} onClick={fullscreen}>{full?'Sair da tela cheia':'Tela cheia'}</button><button onClick={end}>Encerrar apresentação</button></div>{!document.fullscreenEnabled&&<p>Tela cheia indisponível neste ambiente.</p>}</section>}
 {print&&<section ref={printRef} className="studio2-slide-print" aria-label="Slides para impressão"><p>PDF estático, sem áudio ou animações</p>{print.map(s=><article key={s.id}><h2>{s.title}</h2><p>{s.text}</p><p>{s.question}</p>{s.url&&<img src={s.url} alt={s.alt}/>}</article>)}</section>}
 <dialog ref={dialog} className={modal?.kind==='export'?'studio2-export-choice':undefined} onCancel={e=>{e.preventDefault();cancelModal();}} aria-label={modal?.kind==='audio'?'Confirmar mudança de áudio':'Exportar PPTX editável'}>{modal?.kind==='audio'?<><h3>{mixed?'Escolher áudio '+(modal.mode==='global'?'global':'por slide'):'Mudar áudio '+(mode==='global'?'global':'por slide')}</h3><p>Os arquivos originais continuam no acervo. A mudança exige nova revisão.</p><button onClick={confirmMode}>Confirmar alteração</button><button onClick={cancelModal}>Cancelar</button></>:modal?.kind==='export'&&exportChoice?<><h3>Exportar PPTX editável</h3><p>Escolha como deseja salvar a apresentação.</p>
 <fieldset className="studio2-export-options"><legend>Perfil de exportação</legend>
 <label className="studio2-export-card"><input type="radio" name="pptx-profile" aria-label="Modo de avaliação para LibreOffice" checked={exportChoice.profile==='libreoffice-compatible'} disabled={!choiceAvailability(exportChoice).compatible} onChange={()=>chooseExport('libreoffice-compatible')}/><span><strong>Modo de avaliação para LibreOffice</strong><small>Em avaliação. Corte entre slides na cópia editável. A reprodução de áudio não foi qualificada.</small></span></label>
 <label className="studio2-export-card"><input type="radio" name="pptx-profile" aria-label="Com transições" checked={false} disabled readOnly/><span><strong>Com transições</strong><small>Indisponível até validação do leitor. Seu projeto fica intacto.</small></span></label>
 </fieldset>
 <div className="studio2-export-note"><strong>Seu projeto fica intacto.</strong><p>As animações e mídias do modo aula continuam no seu projeto.</p>{exportChoice.snapshot.global&&<p role="status">A faixa geral ainda não foi qualificada neste leitor. Volte ao Estúdio para apresentar com som.</p>}{exportChoice.snapshot.video&&<p>Esta apresentação contém vídeo.</p>}{exportChoice.snapshot.individual&&<p>Esta apresentação contém áudio por slide.</p>}{(exportChoice.snapshot.individual||exportChoice.snapshot.video)&&<p>A cópia PPTX de avaliação será sem áudio e sem vídeo. Você precisa confirmar cada omissão aplicável; as mídias permanecem no modo aula.</p>}</div>
 {exportChoice.profile==='libreoffice-compatible'&&exportChoice.snapshot.individual&&<label className="studio2-export-card"><input type="checkbox" checked={exportChoice.audio} onChange={e=>consentExport('audio',e.target.checked)}/>Aceito gerar cópia sem áudio individual</label>}
 {exportChoice.profile==='libreoffice-compatible'&&exportChoice.snapshot.video&&<label className="studio2-export-card"><input type="checkbox" checked={exportChoice.video} onChange={e=>consentExport('video',e.target.checked)}/>Aceito gerar cópia sem vídeo</label>}
 <div className="studio2-export-buttons"><button disabled={!preparation.canConfirm(exportToken.current,current)} onClick={()=>void confirmExport()}>Exportar arquivo</button><button onClick={cancelModal}>Cancelar</button></div></>:null}</dialog>
 </section>;
}
