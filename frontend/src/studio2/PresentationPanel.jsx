import React,{useEffect,useRef,useState} from 'react';
import {newId,useRead} from '../acomp-common.jsx';
import {presentationBlob,presentationAssetBlob,saveNativePresentation} from './presentation-media.mjs';
const endpoint='/api/studio2',assetsEndpoint=endpoint+'/assets',mime='application/vnd.openxmlformats-officedocument.presentationml.presentation';
function Media({post,project,id,kind,label,paused,muted,onError}){
 const [src,setSrc]=useState(''),ref=useRef(null),url=useRef('');
 useEffect(()=>{const c=new AbortController();let active=true;setSrc('');presentationAssetBlob(post,id,project,kind,c.signal).then(b=>{if(active){url.current=URL.createObjectURL(b);setSrc(url.current);}}).catch(()=>{if(active)onError('Não foi possível abrir a mídia local.');});return()=>{active=false;c.abort();const el=ref.current;el?.pause?.();if(el?.removeAttribute){el.removeAttribute('src');el.load?.();}if(url.current){URL.revokeObjectURL(url.current);url.current='';}};},[id,project,kind,post]);
 useEffect(()=>{if(kind==='image'||!ref.current||!src)return;const el=ref.current;if(paused)el.pause();else el.play().catch(()=>onError('Não foi possível reproduzir. Pause e tente retomar.'));return()=>{el.pause();};},[paused,src,kind]);
 if(!src)return <span role="status">Abrindo mídia local…</span>;
 if(kind==='image')return <img src={src} alt={label}/>;
 return kind==='audio'?<audio ref={ref} src={src} aria-label={label} muted={muted} preload="auto"/>:<video ref={ref} src={src} aria-label={label} muted={muted} playsInline preload="auto"/>;
}
export function PresentationPanel({post,saved,draft,dirty,busy,onBusy,onDraft,headingRef}){
 const [index,setIndex]=useState(-1),[paused,setPaused]=useState(false),[muted,setMuted]=useState(false),[full,setFull]=useState(false),[audioMode,setAudioMode]=useState(null),[modal,setModal]=useState(null),[message,setMessage]=useState(''),[error,setError]=useState(''),[print,setPrint]=useState(null),[elapsed,setElapsed]=useState(0);
 const enter=useRef(null),classRoom=useRef(null),operation=useRef(null),dialog=useRef(null),printUrls=useRef([]),printRef=useRef(null);
 const rows=useRead(post,assetsEndpoint,saved?.id?{action:'list',projectId:saved.id}:null);
 const all=Array.isArray(rows.data)?rows.data.filter(x=>x.status==='ready'):[];
 const mixed=Boolean(draft.tracks.length&&draft.slides.some(s=>s.audioAssetId));
 const mode=mixed?null:audioMode??(draft.tracks.length?'global':'perSlide');
 const approved=Boolean(saved?.reviewed&&!dirty&&saved.draft.kind==='slides'&&saved.draft.slides.length),validMode=!mixed&&draft.tracks.length<=1,allow=approved&&validMode&&!busy;
 const playing=index>=0&&approved&&validMode,slide=playing?saved.draft.slides[index]:null,character=slide&&saved.draft.characters.find(c=>c.id===slide.characterVersionId);
 const global=playing?saved.draft.tracks[0]?.assetId:null;
 function end(){if(document.fullscreenElement===classRoom.current)document.exitFullscreen()?.catch(()=>{});setIndex(-1);setPaused(false);requestAnimationFrame(()=>enter.current?.focus());}
 useEffect(()=>{const change=()=>setFull(document.fullscreenElement===classRoom.current);document.addEventListener('fullscreenchange',change);return()=>{document.removeEventListener('fullscreenchange',change);operation.current?.abort();for(const u of printUrls.current)URL.revokeObjectURL(u);if(document.fullscreenElement===classRoom.current)document.exitFullscreen()?.catch(()=>{});};},[]);
 useEffect(()=>{if(index>=0&&(!approved||!validMode))end();},[approved,validMode,index]);
 useEffect(()=>{setElapsed(0);},[index]);
 useEffect(()=>{if(!playing||paused)return;const t=setInterval(()=>setElapsed(e=>Math.min(slide.duration,e+1)),1000);return()=>clearInterval(t);},[playing,paused,index]);
 useEffect(()=>{if(modal)dialog.current?.showModal();else dialog.current?.close();},[modal]);
 function select(modeNext){if(modeNext===mode)return;setModal({kind:'audio',mode:modeNext});}
 function confirmMode(){const m=modal.mode;setAudioMode(m);onDraft(d=>({...d,tracks:m==='perSlide'?[]:d.tracks,slides:m==='global'?d.slides.map(s=>({...s,audioAssetId:null})):d.slides}));setModal(null);}
 function change(i,key,v){onDraft(d=>({...d,slides:d.slides.map((s,j)=>j===i?{...s,[key]:v||null}:s)}));}
 async function exportPptx(omit=false){if(!allow||operation.current)return;const c=new AbortController();operation.current=c;onBusy(true);setError('');setMessage('');setModal(null);
 try{const x=await post(endpoint,{action:'preparePresentation',operationId:newId(),projectId:saved.id,expectedRevision:saved.revision,format:'pptx',...(omit?{videoOmission:true}:{})});const manifest={id:x.id,format:'pptx',bytes:x.bytes,sha256:x.sha256,mime,fileName:'PlanejaTech-slides.pptx'},readPart=(offset,length)=>post(endpoint,{action:'readPresentation',exportId:x.id,offset,length});
 if(window.PlanejaAndroid){await saveNativePresentation({manifest,readPart,signal:c.signal});setMessage('Arquivo salvo no local escolhido.');}
 else{const b=await presentationBlob({manifest,readPart,signal:c.signal}),url=URL.createObjectURL(b),a=document.createElement('a');a.href=url;a.download=manifest.fileName;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Cópia PPTX preparada para download.');}
 }catch{setError('Não foi possível exportar ou salvar. Confira o formato e tente novamente.');}finally{if(operation.current===c){operation.current=null;onBusy(false);}}}
 function requestPptx(){if(draft.slides.some(s=>s.videoAssetId))setModal({kind:'video'});else void exportPptx();}
 async function pdf(){if(!allow||operation.current)return;const c=new AbortController();operation.current=c;onBusy(true);setError('');for(const u of printUrls.current)URL.revokeObjectURL(u);printUrls.current=[];setPrint(null);
 // Diagnostic-only stage marker, no asset IDs, text, URLs or exception messages.
 let stage='collect-reviewed',images=[];
 try{const data=[];for(const s of saved.draft.slides){stage='resolve-image-reference';const char=saved.draft.characters.find(x=>x.id===s.characterVersionId),id=s.imageAssetId??char?.approvedAssetId;stage='load-image';const blob=id?await presentationAssetBlob(post,id,saved,'image',c.signal):null;stage='create-object-url';const url=blob?URL.createObjectURL(blob):null;if(url)printUrls.current.push(url);data.push({...s,url,alt:char?.name??'Imagem autorizada'});}stage='before-commit-abort';c.signal.throwIfAborted();stage='schedule-print-view';setPrint(data);
 stage='await-animation-frames';await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));stage='query-committed-view';images=[...printRef.current.querySelectorAll('img')];stage='decode-images';await Promise.all(images.map(img=>img.decode()));stage='after-decode-abort';c.signal.throwIfAborted();
 stage=window.PlanejaAndroid?'native-print':'browser-print';if(window.PlanejaAndroid)window.PlanejaAndroid.print();else window.print();
 }catch(error){const name=['AbortError','EncodingError','TypeError','InvalidStateError','NotSupportedError','Error','SecurityError'].includes(error?.name)?error.name:'Other';console.warn('EC05_PRINT_STAGE '+JSON.stringify({stage,name,aborted:c.signal.aborted,viewCommitted:Boolean(printRef.current),images:images.map(img=>({complete:img.complete,decoded:img.naturalWidth>0}))}));setError('Não foi possível preparar a impressão estática.');setPrint(null);}finally{if(operation.current===c){operation.current=null;onBusy(false);}}}
 function fullscreen(){if(!document.fullscreenEnabled)return;if(full)void document.exitFullscreen();else void classRoom.current.requestFullscreen().catch(()=>setError('Tela cheia indisponível.'));}
 const selectAsset=(label,s,i,key,kind)=><label key={key}>{label}<select disabled={busy} aria-label={label} value={s[key]??''} onChange={e=>change(i,key,e.target.value)}><option value="">Nenhum</option>{all.filter(a=>a.kind===kind).map(a=><option key={a.id} value={a.id}>{a.provenance||a.id}</option>)}</select></label>;
 return <section className="studio2-presentation" role="region" aria-label="Apresentação de slides"><h3 ref={headingRef} tabIndex={-1}>Apresentação de slides</h3>
 <p>Apresente offline e exporte uma cópia local. A reprodução de áudio no PPTX depende do leitor compatível; PDF é estático.</p>
 <fieldset aria-label="Modo de áudio da apresentação" role="radiogroup"><legend>Modo de áudio da apresentação</legend><label><input name="slide-audio" type="radio" checked={mode==='global'} onChange={()=>select('global')}/>Áudio global</label><label><input name="slide-audio" type="radio" checked={mode==='perSlide'} onChange={()=>select('perSlide')}/>Áudio por slide</label></fieldset>
 {draft.slides.map((s,i)=><div className="studio2-card" key={s.id}>{mode==='perSlide'&&selectAsset('Áudio do slide '+(i+1),s,i,'audioAssetId','audio')}{selectAsset('Imagem do slide '+(i+1),s,i,'imageAssetId','image')}{selectAsset('Vídeo do slide '+(i+1),s,i,'videoAssetId','clip')}</div>)}
 {!validMode&&<p role="alert">Escolha um modo de áudio para evitar sobreposição.</p>}
 <div className="studio2-actions"><button ref={enter} disabled={!allow||playing} onClick={()=>{setError('');setPrint(null);for(const u of printUrls.current)URL.revokeObjectURL(u);printUrls.current=[];setIndex(0);setPaused(false);setMuted(false);}}>Iniciar apresentação</button><button disabled={!allow||playing} onClick={requestPptx}>Exportar PPTX editável</button><button disabled={!allow||playing} onClick={pdf}>Exportar PDF estático</button></div>
 {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
 {playing&&slide&&<section ref={classRoom} className="studio2-classroom" role="region" aria-label="Modo aula"><h3>{slide.title}</h3><p>Slide {index+1} de {saved.draft.slides.length} · {elapsed} / {slide.duration} s</p><p>{slide.text}</p>{slide.question&&<p>{slide.question}</p>}
 {(slide.imageAssetId||character?.approvedAssetId)&&<Media key={'image-'+(slide.imageAssetId??character.approvedAssetId)} post={post} project={saved} id={slide.imageAssetId??character.approvedAssetId} kind="image" label={character?.name??'Imagem do slide'} onError={setError}/>}
 {slide.videoAssetId&&<Media key={'video-'+slide.id} post={post} project={saved} id={slide.videoAssetId} kind="clip" label="Vídeo deste slide" muted={muted} paused={paused} onError={setError}/>}
 {global&&<Media key={'global-'+global} post={post} project={saved} id={global} kind="audio" label="Trilha global" muted={muted||Boolean(slide.videoAssetId)} paused={paused} onError={setError}/>}
 {!global&&slide.audioAssetId&&!slide.videoAssetId&&<Media key={'local-'+slide.id} post={post} project={saved} id={slide.audioAssetId} kind="audio" label="Áudio deste slide" muted={muted} paused={paused} onError={setError}/>}
 <div className="studio2-actions"><button disabled={index<=0} onClick={()=>setIndex(i=>i-1)}>Slide anterior</button><button disabled={index>=saved.draft.slides.length-1} onClick={()=>setIndex(i=>i+1)}>Próximo slide</button><button onClick={()=>setPaused(x=>!x)}>{paused?'Retomar apresentação':'Pausar apresentação'}</button><button onClick={()=>setMuted(x=>!x)}>{muted?'Ativar som':'Silenciar'}</button><button disabled={!document.fullscreenEnabled} onClick={fullscreen}>{full?'Sair da tela cheia':'Tela cheia'}</button><button onClick={end}>Encerrar apresentação</button></div>{!document.fullscreenEnabled&&<p>Tela cheia indisponível neste ambiente.</p>}</section>}
 {print&&<section ref={printRef} className="studio2-slide-print" aria-label="Slides para impressão"><p>PDF estático, sem áudio ou animações</p>{print.map(s=><article key={s.id}><h2>{s.title}</h2><p>{s.text}</p><p>{s.question}</p>{s.url&&<img src={s.url} alt={s.alt}/>}</article>)}</section>}
 <dialog ref={dialog} onCancel={e=>{e.preventDefault();setModal(null);}} aria-label={modal?.kind==='audio'?'Confirmar mudança de áudio':'Compatibilidade do leitor'}>{modal?.kind==='audio'?<><h3>{mixed?'Escolher áudio '+(modal.mode==='global'?'global':'por slide'):'Mudar áudio '+(mode==='global'?'global':'por slide')}</h3><p>Os arquivos originais continuam no acervo. A mudança exige nova revisão.</p><button onClick={confirmMode}>Confirmar alteração</button></>:<><h3>Compatibilidade de vídeo no leitor</h3><p>O leitor de PPTX pode não reproduzir vídeo. Exporte uma cópia sem vídeo ou cancele. O projeto original mantém a mídia.</p><button onClick={()=>void exportPptx(true)}>Exportar sem vídeo</button></>}<button onClick={()=>setModal(null)}>Cancelar</button></dialog>
 </section>;
}
