import React,{useEffect,useRef,useState} from 'react';
import {makeCharacterProposal} from '../../../src/modules/estudio2/proposals.mjs';
import {newId,useRead} from '../acomp-common.jsx';
import {uploadOriginalPng,readOriginalPreview,pickNativePng} from './media.mjs';
const styles=['Aquarela infantil','Ilustração de papel','Desenho simples','Outro estilo'];
const initial=()=>({name:'',description:'',style:styles[0]});
export function CharacterPanel({post,projectId,busy,onBusy,characters,onUse,characterLabel,headingRef}){
 const [fields,setFields]=useState(initial),[proposal,setProposal]=useState(null),[variant,setVariant]=useState(0),[baseVersion,setBaseVersion]=useState(null);
 const [authorization,setAuthorization]=useState(''),[provenance,setProvenance]=useState(''),[asset,setAsset]=useState(null),[preview,setPreview]=useState(''),[uploading,setUploading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 // Every preview belongs to one explicit intent in this mounted project.
 const controller=useRef(null),proposalButton=useRef(null),fileInput=useRef(null),recoveryHeading=useRef(null),selection=useRef(0),alive=useRef(true),phaseRef=useRef(''),mutation=useRef(null);
 const [phase,setPhase]=useState(''),[resume,setResume]=useState(null),[reference,setReference]=useState('none');
 const assetList=useRead(post,'/api/studio2/assets',projectId?{action:'list',projectId}:null);
 const pending=(assetList.data??[]).filter(a=>a.status==='uploading'&&a.projectId===projectId&&a.kind==='image'&&a.mime==='image/png'),readyAssets=(assetList.data??[]).filter(a=>a.projectId===projectId&&a.status==='ready'&&a.kind==='image'&&a.mime==='image/png');
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;selection.current++;controller.current?.abort();};},[]);
 useEffect(()=>{if(resume&&!uploading)fileInput.current?.focus();},[resume]);
 const disabled=busy||uploading;
 const current=request=>alive.current&&request===selection.current;
 function resetReference(state='none'){const request=++selection.current;setAsset(null);setPreview('');setReference(state);setError('');setNotice('');return request;}
 function changeField(key,value){if(disabled||mutation.current!==null)return;setFields(f=>({...f,[key]:value}));setProposal(null);setError('');}
 function propose(){if(disabled||mutation.current!==null)return;try{setProposal(makeCharacterProposal({...fields,variant}));setVariant(v=>v+1);setError('');}catch{setError('Confira nome, descrição e estilo do personagem.');}}
 function reject(){if(disabled||mutation.current!==null)return;setProposal(null);proposalButton.current?.focus();}
 const referenceConfirmed=reference==='none'||reference==='ready'&&!!asset&&!!preview;
 function use(){try{if(disabled||mutation.current!==null||!proposal||!referenceConfirmed||characters.length>=24)return;makeCharacterProposal({...proposal,variant:0});onUse({id:newId(),revision:baseVersion?baseVersion.revision+1:1,...proposal,approvedAssetId:reference==='ready'?asset.id:null});setProposal(null);setBaseVersion(null);resetReference();setResume(null);setAuthorization('');setProvenance('');setNotice('Personagem aplicado. Guarde o rascunho para preservar esta versão.');proposalButton.current?.focus();}catch{setError('Confira os dados do personagem.');}}
 function beginMutation(request,p){mutation.current=request;setUploading(true);phaseRef.current=p;setPhase(p);onBusy?.(true);}
 function finishMutation(request,reload){if(mutation.current!==request)return;mutation.current=null;controller.current=null;phaseRef.current='';if(alive.current){setUploading(false);setPhase('');onBusy?.(false);if(reload)assetList.reload();}}
 function confirmReference(request,entry,image){if(current(request)){setAsset(entry);setPreview(image);setReference('ready');setNotice('Imagem pronta para revisão');}}
 function failure(request,message){if(current(request)){setReference('failed');setError(message);}}
 async function select(fileOrPicker){
  if(!projectId||!authorization||!provenance.trim()||disabled||mutation.current!==null)return;
  const hadReference=reference!=='none'||!!baseVersion?.approvedAssetId;const request=resetReference('pending'),abort=new AbortController(),recovery=resume;controller.current=abort;beginMutation(request,'transfer');
  let committed=false;
  try{
   const file=typeof fileOrPicker==='function'?await fileOrPicker(abort.signal):fileOrPicker;
   if(!file){if(current(request))setReference(recovery?'pending':hadReference?'failed':'none');return;}
   const ready=await uploadOriginalPng({file,projectId,authorization:recovery?.authorization??authorization,provenance:recovery?.provenance??provenance,post,operationId:newId(),pendingAssetId:recovery?.id,signal:abort.signal,onPhase:p=>{if(current(request)){phaseRef.current=p;setPhase(p);}}});
   committed=true;if(!current(request))return;setPhase('preview');setReference('loading');setResume(null);
   const image=await readOriginalPreview(post,ready);confirmReference(request,ready,image);
  }catch(e){if(!current(request))return;
   if(e?.name==='AbortError'){setReference(recovery?'pending':hadReference?'failed':'none');setNotice(recovery?'Retomada cancelada. A importação pendente permanece guardada.':'Importação cancelada.');}
   else if(e?.code==='resume_mismatch'){setReference('pending');setError('Escolha o mesmo PNG original autorizado para retomar esta importação.');}
   else if(e?.code==='native_png_timeout'||e?.code==='native_png_busy')failure(request,'O seletor de arquivos não respondeu. Seu projeto foi preservado. Aguarde ou feche e reabra o aplicativo antes de tentar outra importação.');
   else if(committed)failure(request,'Original guardado, mas a prévia não foi carregada. Escolha-o em Originais guardados para tentar novamente.');
   else failure(request,'Não foi possível validar a imagem. Confira as importações pendentes antes de tentar novamente.');
  }finally{finishMutation(request,true);}
 }
 function resumeAsset(entry){if(disabled||mutation.current!==null||entry.projectId!==projectId||entry.status!=='uploading'||entry.kind!=='image'||entry.mime!=='image/png')return;resetReference('pending');setResume(entry);setAuthorization(entry.authorization);setProvenance(entry.provenance);setNotice('Selecione o mesmo PNG original para retomar a transferência.');}
 function clearReference(){if(disabled||mutation.current!==null)return;resetReference();setResume(null);setAuthorization('');setProvenance('');setNotice('A nova versão ficará sem imagem. Nenhum original guardado foi removido.');}
 function exitResume(){if(disabled||mutation.current!==null)return;resetReference('failed');setResume(null);setAuthorization('');setProvenance('');setNotice('Importação pendente preservada. Escolha uma imagem ou continue sem imagem.');}
 async function discard(entry){
  if(disabled||mutation.current!==null||entry.projectId!==projectId||entry.status!=='uploading'||!window.confirm('Descartar somente esta importação pendente? A cópia parcial será removida.'))return;
  // Discard is not a selection: don't replace an already verified image.
  // Invalidate only an outstanding, unconfirmed read before mutation.
  const request=reference==='loading'?resetReference('failed'):++selection.current;
  beginMutation(request,'discard');setError('');setNotice('');
  try{const item=await post('/api/studio2/assets',{action:'inspect',assetId:entry.id});if(item.projectId!==projectId||item.status!=='uploading')throw Error();
   await post('/api/studio2/assets',{action:'abort',assetId:entry.id});if(current(request)){if(resume?.id===entry.id){setResume(null);setReference('failed');setAuthorization('');setProvenance('');}setNotice('Importação pendente descartada.');}
  }catch{if(current(request))setError('Não foi possível descartar a pendência. O original guardado não foi removido.');}finally{finishMutation(request,true);if(current(request))recoveryHeading.current?.focus();}
 }
 async function chooseReady(entry){
  if(disabled||mutation.current!==null||entry.projectId!==projectId)return;
  const request=resetReference('loading');setResume(null);setAuthorization('');setProvenance('');beginMutation(request,'preview');
  try{const item=await post('/api/studio2/assets',{action:'inspect',assetId:entry.id});if(item.id!==entry.id||item.projectId!==projectId)throw Error();const image=await readOriginalPreview(post,item);confirmReference(request,item,image);}
  catch{failure(request,'Não foi possível carregar a prévia. O original permanece guardado.');}finally{finishMutation(request,false);}
 }
 function editVersion(id){if(disabled||mutation.current!==null)return;const c=characters.find(x=>x.id===id),request=resetReference(c?.approvedAssetId?'loading':'none');setResume(null);setAuthorization('');setProvenance('');setBaseVersion(c??null);setFields(c?{name:c.name,description:c.description,style:c.style}:initial());setProposal(null);if(c?.approvedAssetId)post('/api/studio2/assets',{action:'inspect',assetId:c.approvedAssetId}).then(async a=>{if(!current(request))return;if(a.id!==c.approvedAssetId)throw Error();const image=await readOriginalPreview(post,a);confirmReference(request,a,image);}).catch(()=>failure(request,'Não foi possível recuperar a imagem original. A referência anterior permanece guardada.'));}
 return <section aria-label="Seu personagem">
 <h2 tabIndex={-1} ref={headingRef}>Seu personagem <small className="studio-badge">IA opcional</small></h2><p className="help">Descreva livremente. A proposta local é texto, nunca uma imagem gerada.</p>
 {characters.length>0&&<label className="field studio2-field"><span>Editar uma versão guardada</span><select value={baseVersion?.id??''} onChange={e=>editVersion(e.target.value)} disabled={disabled}><option value="">Nova versão</option>{characters.map(c=><option key={c.id} value={c.id}>{characterLabel(c)}</option>)}</select></label>}
 <label className="field studio2-field"><span>Nome do personagem</span><input disabled={disabled} maxLength={80} value={fields.name} onChange={e=>changeField('name',e.target.value)}/></label>
 <label className="field studio2-field"><span>Como você imagina o personagem?</span><textarea rows={4} disabled={disabled} maxLength={600} value={fields.description} onChange={e=>changeField('description',e.target.value)}/></label>
 <label className="field studio2-field"><span>Estilo visual</span><select aria-label="Estilo visual" disabled={disabled} value={fields.style} onChange={e=>changeField('style',e.target.value)}>{[...new Set([...styles,fields.style])].map(s=><option key={s}>{s}</option>)}</select></label>
 <button ref={proposalButton} className="primary" disabled={disabled} onClick={propose}>Criar proposta de personagem</button>
 <h3 tabIndex={-1} ref={recoveryHeading}>Desenho de referência</h3><p className="help">Guarde apenas um desenho próprio ou autorizado. O PNG original fica neste dispositivo; aceitar a imagem não aprova o personagem nem o projeto.</p>
 {!projectId&&<p className="info">Guarde o projeto antes de importar a imagem original.</p>}
 <label className="field studio2-field"><span>Autorização da imagem</span><select aria-label="Autorização da imagem" value={authorization} disabled={disabled||!!resume} onChange={e=>setAuthorization(e.target.value)}><option value="">Confirme a origem</option><option value="own">Minha criação</option><option value="original">Original próprio</option><option value="authorized">Tenho autorização</option></select></label>
 <label className="field studio2-field"><span>Proveniência da imagem</span><small>Origem do desenho: explique onde e por quem foi criado ou como obteve autorização.</small><input aria-label="Proveniência da imagem" maxLength={500} disabled={disabled||!!resume} value={provenance} onChange={e=>setProvenance(e.target.value)}/></label>
 {window.PlanejaAndroid?<button ref={fileInput} type="button" className="secondary" disabled={disabled||!projectId||!authorization||!provenance.trim()||typeof window.PlanejaAndroid.chooseStudioPng!=='function'} onClick={()=>select(pickNativePng)}>Importar desenho de referência</button>:<label className="field studio2-field"><span>Importar desenho de referência</span><span className="studio2-file"><span aria-hidden="true">Escolher arquivo PNG</span><input ref={fileInput} aria-label="Importar desenho de referência" type="file" accept="image/png" disabled={disabled||!projectId||!authorization||!provenance.trim()} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)select(f);}}/></span></label>}
 {resume&&<p className="info">Retomando {resume.provenance}. Origem e autorização preservadas. Selecione o mesmo PNG. <button className="secondary" disabled={disabled} onClick={exitResume}>Sair da retomada</button></p>}
 {reference!=='none'&&<button className="secondary" disabled={disabled} onClick={clearReference}>Continuar sem imagem</button>}
 {reference==='loading'&&!uploading&&<p role="status">Carregando referência guardada. Confira a imagem antes de usar o personagem.</p>}
 {reference==='failed'&&<p className="help">Escolha outra referência ou confirme que deseja continuar sem imagem.</p>}
 {uploading&&phase==='transfer'&&<p role="status">Lendo e guardando o PNG original neste dispositivo…</p>}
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
 {proposal&&<section role="region" aria-label="Prévia para aprovação" className="studio2-proposal"><h3>Prévia para aprovação</h3><label className="field studio2-field"><span>Nome na proposta</span><input aria-label="Nome na proposta" disabled={disabled} value={proposal.name} maxLength={80} onChange={e=>setProposal(p=>({...p,name:e.target.value}))}/></label><label className="field studio2-field"><span>Descrição na proposta</span><textarea aria-label="Descrição na proposta" disabled={disabled} rows={4} maxLength={600} value={proposal.description} onChange={e=>setProposal(p=>({...p,description:e.target.value}))}/></label><p>{proposal.description}</p><p className="help">Manter aparência nas cenas: use a versão aprovada, sem recriar a imagem.</p><div className="studio2-actions"><button className="secondary" disabled={disabled} onClick={propose}>Outra proposta</button><button className="secondary" disabled={disabled} onClick={reject}>Recusar proposta</button><button className="primary" disabled={disabled||characters.length>=24||!referenceConfirmed} onClick={use}>Usar personagem</button></div></section>}
 </section>;
}
