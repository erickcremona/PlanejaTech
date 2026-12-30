import React,{useContext,useId,useLayoutEffect,useRef,useState} from 'react';
import {creativeAges} from '../../src/modules/criativo/catalog.mjs';
import {ideaCategories,ideaDraft,ideaProposal} from '../../src/modules/criativo/ideas.mjs';
import {AiContext,AiHelp} from './ai-contextual.jsx';
import {FieldError,useAction,newId} from './acomp-common.jsx';
import './creative-ideas.css';

// Suggestions are separate from creations: asking for another never modifies
// the editable project or a previously saved kit.
export function CreativeIdeas({post,onBusy,onDirty,onBack,onOpenLibrary,onUse,heading,initialCategory='story',initialAge='infantil-3'}){
 const prefix=useId(),titleRef=useRef(null),kitId=useRef(null),focusTitle=useRef(false);
 const [category,setCategory]=useState(ideaCategories.some(x=>x.id===initialCategory)?initialCategory:'story');
 const [age,setAge]=useState(creativeAges.infantil.some(([x])=>x===initialAge)?initialAge:'infantil-3');
 const [theme,setTheme]=useState('Natureza e amizade'),[variant,setVariant]=useState(0);
 const [proposal,setProposal]=useState(null),[draft,setDraft]=useState(null),[saved,setSaved]=useState(null);
 const [draftDirty,setDraftDirty]=useState(false),[confirmed,setConfirmed]=useState(false),[error,setError]=useState('');
 const act=useAction(post,onBusy),ai=useContext(AiContext),locked=act.busy||ai.busy;
 // Focus in the commit that opens the editor, before a teacher can start typing.
 // A deferred animation frame could steal focus from the content field.
 useLayoutEffect(()=>{if(focusTitle.current&&titleRef.current){focusTitle.current=false;titleRef.current.focus()}},[draft]);
 const topicFor=category=>({story:'literacy',theater:'arts',game:'math',art:'arts',emotion:'general',play:'movement'}[category]||'general');
 const fieldId=x=>prefix+'-'+x;
 function markDirty(value){setDraftDirty(value);onDirty?.(value)}
 function revise(field,value){setDraft(d=>({...d,[field]:value}));setConfirmed(false);markDirty(true);setError('');act.setNotice('')}
 function choose(value){setCategory(value);setVariant(0)}
 function nextProposal(){try{const next=ideaProposal({category,age,theme,variant});setProposal(next);setVariant(v=>v+1);setError('')}catch{setError('Informe um tema válido antes de pedir a proposta.')}}
 function begin(next){
  if(draftDirty&&!window.confirm('Começar uma nova criação? As alterações não guardadas da criação atual serão descartadas.'))return;
  const newProject={...next};focusTitle.current=true;kitId.current=null;setSaved(null);setDraft(newProject);setProposal(null);setConfirmed(false);markDirty(true);setError('');act.setNotice('');
 }
 function blank(){
  try{const seed=ideaProposal({category,age,theme,variant:0});begin({...seed,title:'',text:''})}
  catch{setError('Informe um tema válido antes de começar.')}
 }
 function accept(){if(!proposal)return;try{ideaDraft(proposal);begin(proposal)}catch{setError('Revise o título e o conteúdo da proposta antes de usar.')}}
 async function persist(review=false){
  if(!draft||review&&!confirmed||!post||locked)return;
  let content;try{content=ideaDraft(draft)}catch{setError('Confira o título e o conteúdo da criação antes de salvar.');return}
  if(kitId.current===null)kitId.current=newId();
  setError('');
  await act.execute('/api/creative',{action:'save',kitId:kitId.current,expectedRevision:saved?.revision??0,scope:null,draft:content,confirmed:review},{after:r=>{
   setSaved(r);setDraft(d=>({...d,title:r.draft.items[0].title,text:r.draft.items[0].text}));setConfirmed(r.reviewed);markDirty(false);
  },success:review?'Material revisado e guardado na biblioteca.':'Rascunho guardado na biblioteca.'});
 }
 function appendSuggestion(text){
  if(!proposal)return false;
  const combined=[proposal.text,text].filter(Boolean).join('\n\n');
  if([...combined].length>2200)return false;
  setProposal(p=>({...p,text:combined}));return true;
 }
 function appendDraftSuggestion(text){
  if(!draft)return false;
  const combined=[draft.text,text].filter(Boolean).join('\n\n');
  if([...combined].length>2200)return false;
  revise('text',combined);return true;
 }
 function reuse(){
  if(!draft||!onUse)return;
  try{const {items:[item]}=ideaDraft(draft);onUse(item)}
  catch{setError('Revise o título e o conteúdo antes de reaproveitar.')}
 }
 const editPanel=(value,update,name,ref)=> <div className="idea-editor-fields">
  <div className="field"><label htmlFor={fieldId(name+'-title')}>Título {name==='proposal'?'da proposta':'da criação'}</label><input ref={ref} id={fieldId(name+'-title')} value={value.title} maxLength={220} disabled={locked} onChange={e=>update('title',e.target.value)}/></div>
  <div className="field"><label htmlFor={fieldId(name+'-body')}>Conteúdo {name==='proposal'?'da proposta':'da criação'}</label><textarea id={fieldId(name+'-body')} value={value.text} maxLength={2200} rows={8} disabled={locked} onChange={e=>update('text',e.target.value)}/></div>
 </div>;
 return <section className="creative-ideas" aria-label="Ateliê de criação pedagógica">
  <div className="creative-heading"><div><h1 ref={heading} tabIndex={-1}>Ateliê de ideias</h1><p>Crie experiências que convidem a brincar, imaginar e participar.</p></div>{onBack&&<button type="button" className="secondary" disabled={locked} onClick={onBack}>Voltar ao ateliê</button>}</div>
  <div className="panel idea-intro">
   <span className="studio-badge">Educação Infantil</span>
   <h2>O que vamos criar hoje?</h2>
   <p>Escolha uma categoria ou comece do zero. São apoios à interação e à brincadeira, não avaliações automáticas. O professor adapta e acompanha a vivência.</p>
   <div className="idea-choice-grid" role="group" aria-label="Categorias de criação">{ideaCategories.map(c=><button key={c.id} className="idea-choice" type="button" aria-pressed={c.id===category} disabled={locked} onClick={()=>choose(c.id)}><span aria-hidden="true" className="idea-icon">{c.icon}</span><span><strong>{c.label}</strong><small>{c.description}</small></span></button>)}</div>
   <div className="idea-editor-fields idea-config">
    <div className="field"><label htmlFor={fieldId('age')}>Faixa etária</label><select id={fieldId('age')} value={age} onChange={e=>{setAge(e.target.value);setVariant(0)}} disabled={locked}>{creativeAges.infantil.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div>
    <div className="field"><label htmlFor={fieldId('theme')}>Tema da criação</label><input id={fieldId('theme')} value={theme} maxLength={160} disabled={locked} onChange={e=>{setTheme(e.target.value);setVariant(0)}}/></div>
   </div>
   <div className="idea-actions"><button type="button" className="primary" onClick={nextProposal} disabled={locked||!theme.trim()}>{proposal?'Pedir nova proposta':'Receber proposta offline'}</button><button type="button" className="secondary" disabled={locked||!theme.trim()} onClick={blank}>Começar do zero</button></div>
   <p className="help">Modelos escritos localmente. Nenhuma consulta externa automática.</p>
  </div>
  {proposal&&<article className="panel idea-proposal" aria-label="Proposta para criação">
   <div className="idea-section-heading"><div><span className="studio-badge">Sugestão para adaptar</span><h2>Uma ideia para você</h2></div><AiHelp key={proposal.category+':'+proposal.age+':'+proposal.theme+':'+variant} label="esta proposta criativa" kind="materials" segmentOverride="infantil" defaultTopic={topicFor(proposal.category)} alternativeTopic="nature" disabled={act.busy} onApply={appendSuggestion}/></div>
   <p className="help">{ideaCategories.find(c=>c.id===proposal.category)?.label} · {proposal.theme} · {creativeAges.infantil.find(([k])=>k===proposal.age)?.[1]}</p>
   <p>Revise e edite a proposta como preferir. Pedir outra ideia não alterará sua criação atual.</p>
   {editPanel(proposal,(key,value)=>setProposal(p=>({...p,[key]:value})),'proposal')}
   <div className="idea-actions"><button type="button" className="primary" disabled={locked||!proposal.title.trim()||!proposal.text.trim()} onClick={accept}>Usar proposta revisada</button><button type="button" className="secondary" disabled={locked} onClick={()=>setProposal(null)}>Recusar proposta</button></div>
  </article>}
  {draft&&<article className="panel idea-project" aria-label="Minha criação pedagógica">
   <div className="idea-section-heading"><div><span className="studio-badge">{saved?.reviewed&&!draftDirty?'Revisado':'Rascunho'}</span><h2>Minha criação</h2></div><AiHelp key={draft.category+':'+draft.age+':'+draft.theme} label="minha criação pedagógica" kind="materials" segmentOverride="infantil" defaultTopic={topicFor(draft.category)} alternativeTopic="nature" disabled={act.busy} onApply={appendDraftSuggestion}/></div>
   <p className="help">{ideaCategories.find(c=>c.id===draft.category)?.label} · {draft.theme} · {creativeAges.infantil.find(([k])=>k===draft.age)?.[1]}</p>
   {editPanel(draft,revise,'project',titleRef)}
   <label className="check-row idea-review"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={locked}/> Conferi e adaptei este material para uso pedagógico.</label>
   <div className="idea-actions">
    {post&&<><button className="secondary" type="button" disabled={locked||!draft.title.trim()||!draft.text.trim()} onClick={()=>persist()}>Salvar rascunho</button><button type="button" className="primary" disabled={locked||!confirmed||!draft.title.trim()||!draft.text.trim()} onClick={()=>persist(true)}>Confirmar revisão e salvar</button></>}
    {onUse&&<button className="secondary" type="button" disabled={locked||!confirmed||!draft.title.trim()||!draft.text.trim()} onClick={reuse}>Reaproveitar esta criação</button>}
    {onOpenLibrary&&saved&&<button className="secondary" type="button" disabled={locked} onClick={onOpenLibrary}>Abrir minha biblioteca</button>}
   </div>
  </article>}
  <FieldError error={error||act.error}/>{act.notice&&<p className="info" role="status">{act.notice}</p>}
 </section>
}
