import React,{useEffect,useRef,useState} from 'react';
import {makeCharacterProposal} from '../../../src/modules/estudio2/proposals.mjs';
import {newId} from '../acomp-common.jsx';
import {uploadOriginalPng,readOriginalPreview,pickNativePng} from './media.mjs';
const styles=['Aquarela infantil','Ilustração de papel','Desenho simples','Outro estilo'];
const initial=()=>({name:'',description:'',style:styles[0]});
export function CharacterPanel({post,projectId,busy,onBusy,characters,onUse}){
 const [fields,setFields]=useState(initial),[proposal,setProposal]=useState(null),[variant,setVariant]=useState(0),[baseVersion,setBaseVersion]=useState(null);
 const [authorization,setAuthorization]=useState(''),[provenance,setProvenance]=useState(''),[asset,setAsset]=useState(null),[preview,setPreview]=useState(''),[uploading,setUploading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const controller=useRef(null),proposalButton=useRef(null),versionRequest=useRef(0);
 useEffect(()=>()=>controller.current?.abort(),[]);
 function propose(){if(disabled)return;try{setProposal(makeCharacterProposal({...fields,variant}));setVariant(v=>v+1);setError('');}catch{setError('Confira nome, descrição e estilo do personagem.');}}
 function reject(){if(disabled)return;setProposal(null);proposalButton.current?.focus();}
 function use(){try{if(disabled||!proposal)return;makeCharacterProposal({...proposal,variant:0});onUse({id:newId(),revision:baseVersion?baseVersion.revision+1:1,...proposal,approvedAssetId:asset?.id??baseVersion?.approvedAssetId??null});setProposal(null);setBaseVersion(null);setNotice('Personagem aplicado. Guarde o rascunho para preservar esta versão.');proposalButton.current?.focus();}catch{setError('Confira os dados do personagem.');}}
 async function select(fileOrPicker){
  if(!projectId||!authorization||!provenance.trim()||disabled)return;
  versionRequest.current++;const abort=new AbortController();controller.current=abort;setUploading(true);onBusy?.(true);setError('');setNotice('');
  try{
   const file=typeof fileOrPicker==='function'?await fileOrPicker(abort.signal):fileOrPicker;
   if(!file)return;
   const ready=await uploadOriginalPng({file,projectId,authorization,provenance,post,operationId:newId(),signal:abort.signal});
   const image=await readOriginalPreview(post,ready);setAsset(ready);setPreview(image);setNotice('Imagem pronta para revisão');
  }catch(e){if(e?.name==='AbortError')setNotice('Importação cancelada.');else if(e?.code==='native_png_timeout'||e?.code==='native_png_busy')setError('O seletor de arquivos não respondeu. Seu projeto foi preservado. Aguarde ou feche e reabra o aplicativo antes de tentar outra importação.');else setError('Não foi possível validar a imagem. Escolha um PNG estático próprio ou autorizado de até 8 MiB.');}
  finally{controller.current=null;setUploading(false);onBusy?.(false);}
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
 <label className="field studio2-field"><span>Autorização da imagem</span><select aria-label="Autorização da imagem" value={authorization} disabled={disabled} onChange={e=>setAuthorization(e.target.value)}><option value="">Confirme a origem</option><option value="own">Minha criação</option><option value="original">Original próprio</option><option value="authorized">Tenho autorização</option></select></label>
 <label className="field studio2-field"><span>Proveniência da imagem</span><input maxLength={500} disabled={disabled} value={provenance} onChange={e=>setProvenance(e.target.value)}/></label>
 {window.PlanejaAndroid?<button type="button" className="secondary" disabled={disabled||!projectId||!authorization||!provenance.trim()||typeof window.PlanejaAndroid.chooseStudioPng!=='function'} onClick={()=>select(pickNativePng)}>Importar desenho de referência</button>:<label className="field studio2-field"><span>Importar desenho de referência</span><input type="file" accept="image/png" disabled={disabled||!projectId||!authorization||!provenance.trim()} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)select(f);}}/></label>}
 {uploading&&<button className="secondary" onClick={()=>controller.current?.abort()}>Cancelar importação</button>}
 {preview&&<img className="studio2-preview" src={preview} alt="Desenho original autorizado para revisão"/>}
 {asset&&<p className="help">PNG original · {asset.bytes} bytes · guardado no acervo.</p>}
 {notice&&<p className="info" role="status">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
 {proposal&&<section role="region" aria-label="Prévia para aprovação" className="studio2-proposal"><h3>Prévia para aprovação</h3><label className="field studio2-field"><span>Nome na proposta</span><input aria-label="Nome na proposta" disabled={disabled} value={proposal.name} maxLength={80} onChange={e=>setProposal(p=>({...p,name:e.target.value}))}/></label><label className="field studio2-field"><span>Descrição na proposta</span><textarea aria-label="Descrição na proposta" disabled={disabled} rows={4} maxLength={600} value={proposal.description} onChange={e=>setProposal(p=>({...p,description:e.target.value}))}/></label><p>{proposal.description}</p><p className="help">Manter aparência nas cenas: use a versão aprovada, sem recriar a imagem.</p><div className="studio2-actions"><button className="secondary" disabled={disabled} onClick={propose}>Outra proposta</button><button className="secondary" disabled={disabled} onClick={reject}>Recusar proposta</button><button className="primary" disabled={disabled||characters.length>=24} onClick={use}>Usar personagem</button></div></section>}
 </section>;
}
