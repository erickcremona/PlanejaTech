import React,{useEffect,useRef,useState} from 'react';
import {makeCharacterProposal} from '../../../src/modules/estudio2/proposals.mjs';
import {newId,useRead} from '../acomp-common.jsx';
import {uploadOriginalPng,readOriginalPreview,pickNativePng} from './media.mjs';
const styles=['Aquarela infantil','Ilustração de papel','Desenho simples','Outro estilo'];
const initial=()=>({name:'',description:'',style:styles[0]});
export function CharacterPanel({post,projectId,busy,onBusy,characters,onUse}){
 const [fields,setFields]=useState(initial),[proposal,setProposal]=useState(null),[variant,setVariant]=useState(0),[baseVersion,setBaseVersion]=useState(null);
 const [authorization,setAuthorization]=useState(''),[provenance,setProvenance]=useState(''),[asset,setAsset]=useState(null),[preview,setPreview]=useState(''),[uploading,setUploading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const controller=useRef(null),proposalButton=useRef(null),versionRequest=useRef(0),alive=useRef(true),phaseRef=useRef('');
 const [phase,setPhase]=useState(''),[resume,setResume]=useState(null);
 const assetList=useRead(post,'/api/studio2/assets',projectId?{action:'list',projectId}:null);
 const pending=(assetList.data??[]).filter(a=>a.status==='uploading'&&a.projectId===projectId),readyAssets=(assetList.data??[]).filter(a=>a.status==='ready'&&a.kind==='image'&&a.mime==='image/png');
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();};},[]);
 useEffect(()=>{setResume(null);setAsset(null);setPreview('');setNotice('');setError('');},[projectId]);
 function propose(){if(disabled)return;try{setProposal(makeCharacterProposal({...fields,variant}));setVariant(v=>v+1);setError('');}catch{setError('Confira nome, descrição e estilo do personagem.');}}
 function reject(){if(disabled)return;setProposal(null);proposalButton.current?.focus();}
 function use(){try{if(disabled||!proposal)return;makeCharacterProposal({...proposal,variant:0});onUse({id:newId(),revision:baseVersion?baseVersion.revision+1:1,...proposal,approvedAssetId:asset?.id??baseVersion?.approvedAssetId??null});setProposal(null);setBaseVersion(null);setNotice('Personagem aplicado. Guarde o rascunho para preservar esta versão.');proposalButton.current?.focus();}catch{setError('Confira os dados do personagem.');}}
 async function select(fileOrPicker){
  if(!projectId||!authorization||!provenance.trim()||disabled)return;
  versionRequest.current++;const abort=new AbortController(),recovery=resume;controller.current=abort;setUploading(true);phaseRef.current='transfer';setPhase('transfer');onBusy?.(true);setError('');setNotice('');
  let committed=false;
  try{
   const file=typeof fileOrPicker==='function'?await fileOrPicker(abort.signal):fileOrPicker;
   if(!file)return;
   const ready=await uploadOriginalPng({file,projectId,authorization:recovery?.authorization??authorization,provenance:recovery?.provenance??provenance,post,operationId:newId(),pendingAssetId:recovery?.id,signal:abort.signal,onPhase:p=>{phaseRef.current=p;if(alive.current)setPhase(p);}});
   committed=true;if(!alive.current)return;setPhase('preview');setAsset(ready);setResume(null);setPreview('');
   const image=await readOriginalPreview(post,ready);if(alive.current){setPreview(image);setNotice('Imagem pronta para revisão');}
  }catch(e){if(!alive.current)return;
   if(e?.name==='AbortError')setNotice(recovery?'Retomada cancelada. A importação pendente permanece guardada.':'Importação cancelada.');
   else if(e?.code==='resume_mismatch')setError('Escolha o mesmo PNG original autorizado para retomar esta importação.');
   else if(e?.code==='native_png_timeout'||e?.code==='native_png_busy')setError('O seletor de arquivos não respondeu. Seu projeto foi preservado. Aguarde ou feche e reabra o aplicativo antes de tentar outra importação.');
   else if(committed)setError('Original guardado, mas a prévia não foi carregada. Escolha-o em Originais guardados para tentar novamente.');
   else setError('Não foi possível validar a imagem. Confira as importações pendentes antes de tentar novamente.');
  }finally{controller.current=null;phaseRef.current='';if(alive.current){setUploading(false);setPhase('');onBusy?.(false);assetList.reload();}}
 }
 function resumeAsset(entry){if(disabled||entry.status!=='uploading'||entry.kind!=='image'||entry.mime!=='image/png')return;setResume(entry);setAuthorization(entry.authorization);setProvenance(entry.provenance);setError('');setNotice('Selecione o mesmo PNG original para retomar a transferência.');}
 async function discard(entry){
  if(disabled||entry.status!=='uploading'||!window.confirm('Descartar somente esta importação pendente? A cópia parcial será removida.'))return;
  setUploading(true);setPhase('discard');onBusy?.(true);setError('');setNotice('');
  try{const current=await post('/api/studio2/assets',{action:'inspect',assetId:entry.id});if(current.projectId!==projectId||current.status!=='uploading')throw Error();
   await post('/api/studio2/assets',{action:'abort',assetId:entry.id});if(resume?.id===entry.id)setResume(null);setNotice('Importação pendente descartada.');
  }catch{setError('Não foi possível descartar a pendência. O original guardado não foi removido.');}finally{setUploading(false);setPhase('');onBusy?.(false);assetList.reload();}
 }
 async function chooseReady(entry){
  if(disabled)return;setUploading(true);setPhase('preview');onBusy?.(true);setError('');setNotice('');setResume(null);
  try{const current=await post('/api/studio2/assets',{action:'inspect',assetId:entry.id});const image=await readOriginalPreview(post,current);if(alive.current){setAsset(current);setPreview(image);setNotice('Imagem pronta para revisão');}}
  catch{setError('Não foi possível carregar a prévia. O original permanece guardado.');}finally{setUploading(false);setPhase('');onBusy?.(false);}
 }
 const disabled=busy||uploading;
 function editVersion(id){if(disabled)return;const request=++versionRequest.current,c=characters.find(x=>x.id===id);setBaseVersion(c??null);setFields(c?{name:c.name,description:c.description,style:c.style}:initial());setProposal(null);setAsset(null);setPreview('');if(c?.approvedAssetId)post('/api/studio2/assets',{action:'inspect',assetId:c.approvedAssetId}).then(async a=>{const p=await readOriginalPreview(post,a);if(request===versionRequest.current){setAsset(a);setPreview(p);}}).catch(()=>{if(request===versionRequest.current)setError('Não foi possível recuperar a imagem original. A referência anterior permanece guardada.');});}
 return <section aria-label="Seu personagem">
 <h2>Seu personagem <small className="studio-badge">IA opcional</small></h2><p className="help">Descreva livremente. A proposta local é texto, nunca uma imagem gerada.</p>
 {characters.length>0&&<label className="field studio2-field"><span>Editar uma versão guardada</span><select value={baseVersion?.id??''} onChange={e=>editVersion(e.target.value)} disabled={disabled}><option value="">Nova versão</option>{characters.map(c=><option key={c.id} value={c.id}>{c.name} · {c.revision}</option>)}</select></label>}
 <label className="field studio2-field"><span>Nome do personagem</span><input disabled={disabled} maxLength={80} value={fields.name} onChange={e=>setFields(f=>({...f,name:e.target.value}))}/></label>
 <label className="field studio2-field"><span>Como você imagina o personagem?</span><textarea rows={4} disabled={disabled} maxLength={600} value={fields.description} onChange={e=>setFields(f=>({...f,description:e.target.value}))}/></label>
 <label className="field studio2-field"><span>Estilo visual</span><select aria-label="Estilo visual" disabled={disabled} value={fields.style} onChange={e=>setFields(f=>({...f,style:e.target.value}))}>{[...new Set([...styles,fields.style])].map(s=><option key={s}>{s}</option>)}</select></label>
 <button ref={proposalButton} className="primary" disabled={disabled} onClick={propose}>Criar proposta de personagem</button>
 <h3>Desenho de referência</h3><p className="help">Guarde apenas um desenho próprio ou autorizado. O PNG original fica neste dispositivo; aceitar a imagem não aprova o personagem nem o projeto.</p>
 {!projectId&&<p className="info">Guarde o projeto antes de importar a imagem original.</p>}
 <label className="field studio2-field"><span>Autorização da imagem</span><select aria-label="Autorização da imagem" value={authorization} disabled={disabled||!!resume} onChange={e=>setAuthorization(e.target.value)}><option value="">Confirme a origem</option><option value="own">Minha criação</option><option value="original">Original próprio</option><option value="authorized">Tenho autorização</option></select></label>
 <label className="field studio2-field"><span>Proveniência da imagem</span><input maxLength={500} disabled={disabled||!!resume} value={provenance} onChange={e=>setProvenance(e.target.value)}/></label>
 {window.PlanejaAndroid?<button type="button" className="secondary" disabled={disabled||!projectId||!authorization||!provenance.trim()||typeof window.PlanejaAndroid.chooseStudioPng!=='function'} onClick={()=>select(pickNativePng)}>Importar desenho de referência</button>:<label className="field studio2-field"><span>Importar desenho de referência</span><input type="file" accept="image/png" disabled={disabled||!projectId||!authorization||!provenance.trim()} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)select(f);}}/></label>}
 {resume&&<p className="info">Retomando {resume.provenance}. Origem e autorização preservadas. Selecione o mesmo PNG. <button className="secondary" disabled={disabled} onClick={()=>{setResume(null);setAuthorization('');setProvenance('');}}>Sair da retomada</button></p>}
 {uploading&&phase==='transfer'&&<button className="secondary" onClick={()=>{if(phaseRef.current==='transfer')controller.current?.abort();}}>Cancelar importação</button>}
 {phase==='finalizing'&&<p role="status" className="info">Finalizando e guardando o original. Ele não será removido.</p>}
 {phase==='preview'&&<p role="status" className="info">Original guardado. Preparando a prévia para revisão.</p>}
 {phase==='discard'&&<p role="status">Descartando somente a importação pendente…</p>}
 {assetList.loading&&<p role="status">Conferindo originais locais…</p>}{assetList.error&&<><p role="alert">{assetList.error}</p><button className="secondary" disabled={disabled} onClick={()=>assetList.reload()}>Atualizar acervo</button></>}
 {pending.length>0&&<section role="region" aria-label="Importações pendentes"><h3>Importações pendentes</h3><p className="help">Retome com os mesmos bytes e autorização ou descarte explicitamente a cópia parcial.</p>{pending.map(p=><div className="studio2-card" key={p.id} role="group" aria-label={'Importação pendente '+p.provenance}><strong>{p.provenance}</strong><p>{p.received} de {p.bytes} bytes · {p.mime}</p><small>Autorização: {p.authorization==='authorized'?'Autorizado':p.authorization==='own'?'Minha criação':'Original próprio'}</small><details><summary>Identificação SHA-256</summary><small>{p.sha256}</small></details><div className="studio2-actions">{p.kind==='image'&&p.mime==='image/png'?<button className="secondary" disabled={disabled} onClick={()=>resumeAsset(p)}>Retomar importação</button>:<small>A retomada deste formato ainda não está disponível nesta etapa.</small>}<button className="secondary" disabled={disabled} onClick={()=>discard(p)}>Descartar importação</button></div></div>)}</section>}
 {readyAssets.length>0&&<details><summary>Originais guardados ({readyAssets.length})</summary>{readyAssets.map(a=><div className="studio2-card" key={a.id} role="group" aria-label={'Original guardado '+a.provenance}><strong>{a.provenance}</strong><p>{a.bytes} bytes · PNG validado</p><button className="secondary" disabled={disabled} onClick={()=>chooseReady(a)}>Usar original guardado</button></div>)}</details>}
 {preview&&<img className="studio2-preview" src={preview} alt="Desenho original autorizado para revisão"/>}
 {asset&&<p className="help">PNG original · {asset.bytes} bytes · guardado no acervo.</p>}
 {notice&&<p className="info" role="status">{notice}</p>}{notice==='Importação cancelada.'&&<p className="help">Se restou uma transferência parcial, ela aparece em Importações pendentes. Nenhum original pronto foi removido.</p>}{error&&<p role="alert" className="error">{error}</p>}
 {proposal&&<section role="region" aria-label="Prévia para aprovação" className="studio2-proposal"><h3>Prévia para aprovação</h3><label className="field studio2-field"><span>Nome na proposta</span><input aria-label="Nome na proposta" disabled={disabled} value={proposal.name} maxLength={80} onChange={e=>setProposal(p=>({...p,name:e.target.value}))}/></label><label className="field studio2-field"><span>Descrição na proposta</span><textarea aria-label="Descrição na proposta" disabled={disabled} rows={4} maxLength={600} value={proposal.description} onChange={e=>setProposal(p=>({...p,description:e.target.value}))}/></label><p>{proposal.description}</p><p className="help">Manter aparência nas cenas: use a versão aprovada, sem recriar a imagem.</p><div className="studio2-actions"><button className="secondary" disabled={disabled} onClick={propose}>Outra proposta</button><button className="secondary" disabled={disabled} onClick={reject}>Recusar proposta</button><button className="primary" disabled={disabled||characters.length>=24} onClick={use}>Usar personagem</button></div></section>}
 </section>;
}
