import React,{useEffect,useRef,useState} from 'react';
import {newId,useRead} from '../acomp-common.jsx';
import {uploadClip,readClip,openClip,readClipFrameMap} from './clip-media.mjs';
import {pickNativeClip} from './clip-native.mjs';
import {clipTrimFits} from './clip-pts-fence.mjs';
export function ClipPanel({post,projectId,scene,index,busy,onBusy,onPatch}){
 const [expanded,setExpanded]=useState(index===0),[auth,setAuth]=useState(''),[source,setSource]=useState(''),[preview,setPreview]=useState(null),[choice,setChoice]=useState(''),[start,setStart]=useState('0'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false);
 const active=useRef(null),alive=useRef(true),object=useRef(null),number=index+1;
 const assets=useRead(post,'/api/studio2/assets',projectId&&expanded?{action:'list',projectId}:null);
 const ready=(assets.data??[]).filter(a=>a.status==='ready'&&a.kind==='clip'&&a.projectId===projectId);
 const voices=(assets.data??[]).filter(a=>a.status==='ready'&&a.kind==='audio'&&a.canonical);
 const disabled=busy||loading;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();object.current?.close();};},[]);
 async function select(fileOrPicker,asset=null){
  if(disabled||!projectId||active.current)return;
  const controller=new AbortController();active.current=controller;setLoading(true);onBusy(true);setError('');setNotice('');
  object.current?.close();object.current=null;setPreview(null);setChoice('');setStart('0');
  try{
   let item,bytes;
   if(asset){item=asset;bytes=await readClip(post,asset,controller.signal);}
   else{const file=typeof fileOrPicker==='function'?await fileOrPicker(controller.signal):fileOrPicker;const result=await uploadClip({file,projectId,authorization:auth,provenance:source,post,operationId:newId(),signal:controller.signal});item=result.asset;bytes=result.bytes;}
   const frameMap=await readClipFrameMap(post,item,controller.signal),opened=await openClip(bytes,item.mime,controller.signal,frameMap);if(!alive.current||controller.signal.aborted){opened.close();return;}
   object.current=opened;setPreview({asset:item,url:opened.url,frameMap});setStart(String(Math.ceil(frameMap.framePtsUs[0]/1000)));setNotice('Clipe pronto para revisão');
  }catch(e){if(alive.current){if(e.name==='AbortError')setNotice('Importação de clipe cancelada.');else if(/Quadro do clipe indisponível|Confirmação de apresentação|Mapa de quadros|Trecho do clipe/.test(e?.message??''))setError('Não foi possível confirmar o quadro exato do clipe neste dispositivo. O original guardado foi preservado.');else setError('Não foi possível validar ou decodificar o clipe. Confira o formato e os limites; nenhum original guardado foi removido.');}}
  finally{if(active.current===controller){active.current=null;if(alive.current){setLoading(false);onBusy(false);assets.reload();}}}
 }
 function use(){const a=preview?.asset,n=Number(start);if(disabled||!a||!['mix','silent'].includes(choice)||choice==='mix'&&!a.audioCodec||!clipTrimFits(preview.frameMap,n,scene.duration*1000,a.durationMs)){setError('Confira o início, a duração e a escolha explícita de áudio.');return;}onPatch({clipAssetId:a.id,clipStartMs:n,clipAudio:choice});setNotice('Clipe aplicado ao rascunho. Guarde e revise o projeto.');setError('');}
 return <details className="studio2-clip" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}><summary>Clipe e narração da cena {number}</summary>
 <p className="help">Clipe próprio/autorizado, MP4 ou WebM de até 50 MiB, 16:9 até 720p. Confira o trecho e decida se deseja usar o áudio original.</p>
 {!projectId&&<p className="help">Guarde o projeto antes de importar.</p>}
 <label className="field studio2-field"><span>Autorização do clipe</span><select aria-label="Autorização do clipe" value={auth} disabled={disabled} onChange={e=>setAuth(e.target.value)}><option value="">Confirme a origem</option><option value="own">Minha criação</option><option value="original">Original próprio</option><option value="authorized">Tenho autorização</option></select></label>
 <label className="field studio2-field"><span>Proveniência do clipe</span><input aria-label="Proveniência do clipe" value={source} maxLength={500} disabled={disabled} onChange={e=>setSource(e.target.value)}/></label>
 {window.PlanejaAndroid?<button type="button" className="secondary" disabled={disabled||!projectId||!auth||!source.trim()||typeof window.PlanejaAndroid.chooseStudioClip!=='function'} onClick={()=>select(pickNativeClip)}>Importar clipe da cena {number}</button>:<label className="field studio2-field"><span>Importar clipe da cena {number}</span><span className="studio2-file"><span aria-hidden="true">Escolher MP4 ou WebM</span><input type="file" accept="video/mp4,video/webm" aria-label={'Importar clipe da cena '+number} disabled={disabled||!projectId||!auth||!source.trim()} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)select(f);}}/></span></label>}
 {ready.length>0&&<label className="field studio2-field"><span>Conferir clipe guardado da cena {number}</span><select value="" disabled={disabled} onChange={e=>{const a=ready.find(x=>x.id===e.target.value);if(a)select(null,a);}}><option value="">Escolher original guardado</option>{ready.map(a=><option key={a.id} value={a.id}>{a.provenance} · {a.durationMs} ms</option>)}</select></label>}
 {loading&&<><p role="status">Validando clipe local…</p><button type="button" className="secondary" onClick={()=>active.current?.abort()}>Cancelar importação de clipe</button></>}
 {preview&&<><video controls preload="metadata" aria-label={'Prévia do clipe da cena '+number} src={preview.url}/><p className="help">Duração original: {preview.asset.durationMs} ms; o original fica guardado.</p><label className="field studio2-field"><span>Início do clipe da cena {number} (ms)</span><input aria-label={'Início do clipe da cena '+number+' (ms)'} type="number" min={Math.ceil(preview.frameMap.framePtsUs[0]/1000)} max={Math.max(0,Math.min(preview.asset.durationMs,Math.round(preview.frameMap.endUs/1000))-scene.duration*1000)} value={start} disabled={disabled} onChange={e=>setStart(e.target.value)}/></label><label className="field studio2-field"><span>Áudio original do clipe da cena {number}</span><select aria-label={'Áudio original do clipe da cena '+number} disabled={disabled} value={choice} onChange={e=>setChoice(e.target.value)}><option value="">Escolha explicitamente</option><option value="mix" disabled={!preview.asset.audioCodec}>Misturar áudio original</option><option value="silent">Usar imagem do clipe sem áudio original</option></select></label><button type="button" className="primary" disabled={disabled||!choice} onClick={use}>Usar clipe nesta cena {number}</button></>}
 {scene.clipAssetId&&<><p className="help">Clipe aplicado · início {scene.clipStartMs} ms · áudio {scene.clipAudio==='mix'?'misturado':'silenciado por escolha'}</p><button type="button" className="secondary" disabled={disabled} onClick={()=>onPatch({clipAssetId:null,clipStartMs:undefined,clipAudio:undefined})}>Retirar clipe da cena {number}</button></>}
 <label className="field studio2-field"><span>Narração da cena {number}</span><select aria-label={'Narração da cena '+number} value={scene.narrationAssetId??''} disabled={disabled} onChange={e=>onPatch({narrationAssetId:e.target.value||null})}><option value="">Sem narração específica</option>{voices.map(a=><option key={a.id} value={a.id}>{a.provenance}</option>)}</select></label>
 {notice&&<p role="status" className="info">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
 </details>;
}
