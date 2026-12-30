import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {makeStudioProposal,makeCharacterProposal} from '../../../src/modules/estudio2/proposals.mjs';
import {useAction,useRead,FieldError,newId} from '../acomp-common.jsx';
import {CharacterPanel} from './CharacterPanel.jsx';
import {AudioPanel} from './AudioPanel.jsx';
import {VideoPanel} from './VideoPanel.jsx';
import {PresentationPanel} from './PresentationPanel.jsx';
import {ClipPanel} from './ClipPanel.jsx';
import {CreativeAssistantPanel} from './CreativeAssistantPanel.jsx';
import './studio.css';
const endpoint='/api/studio2';
const blank=()=>({title:'',age:'infantil-3',kind:'kit',theme:'',objectives:'',notes:'',materials:[],scenes:[],slides:[],tracks:[],characters:[]});
const ages=[['infantil-1','Bebês'],['infantil-2','Crianças bem pequenas'],['infantil-3','4 a 5 anos']];
const typeNames={kit:'Kit pedagógico',video:'Vídeo',slides:'Slides'};
const gallery=[
 ['Kit pedagógico','kit',null,'Reúna histórias, artes e atividades em um projeto.'],
 ['Histórias','kit','story','Escreva uma história para imaginar com a turma.'],
 ['Artes','kit','art','Crie uma proposta de arte para experimentar.'],
 ['Jogos','kit','game','Prepare uma brincadeira ou um jogo.'],
 ['Personagem','kit','character','Descreva e revise um personagem próprio.'],
 ['Vídeo','video',null,'Planeje as cenas; composição e exportação virão depois.'],
 ['Slides','slides',null,'Crie slides editáveis e apresente offline.']
];
// Description is the first distinction a teacher can recognize. If two
// versions also share the short description, the same stable local card
// reference appears everywhere. UUID remains solely the option value.
function versionLabel(c,characters){
 const base=c.name+' · versão '+c.revision,peers=characters.filter(other=>other.name===c.name&&other.revision===c.revision);
 if(peers.length<=1)return base;
 const brief=value=>{const points=[...value.trim().replace(/\s+/g,' ')];return points.length>44?points.slice(0,44).join('')+'…':points.join('');};
 const desc=brief(c.description),similar=peers.filter(other=>brief(other.description)===desc);
 if(similar.length===1)return base+' · '+desc;
 const style=brief(c.style||''),same=similar.filter(other=>brief(other.style||'')===style);
 const detail=base+' · '+desc+(style?' · '+style:'');
 if(same.length===1)return detail;
 // Fixed leading/trailing characters make the short card marker stable
 // across reordering and additional versions. Extend only upon collision.
 const code=other=>other.id.replace(/-/g,'').toUpperCase();
 let size=8;while(size<32&&same.some(other=>other.id!==c.id&&code(other).slice(0,size)===code(c).slice(0,size)))size+=4;
 return detail+' · ficha '+code(c).slice(0,size);
}
function useEditorChrome(pageRef,statusRef,view){
 useLayoutEffect(()=>{
  const page=pageRef.current,status=statusRef.current;if(!page||!status||view!=='editor')return;
  const header=document.querySelector('.studio-sidebar'),viewport=window.visualViewport;
  const update=()=>{
   const mobile=window.matchMedia('(max-width:780px)').matches;
   // Header's measured height already includes safe-area padding and wraps.
   const head=mobile&&header?Math.ceil(header.getBoundingClientRect().height):0;
   const bar=Math.ceil(status.getBoundingClientRect().height),height=Math.min(window.innerHeight,viewport?.height??window.innerHeight);
   const compact=window.matchMedia('(max-width:850px)').matches;
   // In an exceptionally short/zoomed viewport, allow the status to scroll
   // normally instead of trapping the focused editor behind stacked bars.
   const sticky=compact&&height-head-bar>=112;
   page.style.setProperty('--studio2-header-height',head+'px');
   page.style.setProperty('--studio2-sticky-height',sticky?bar+'px':'0px');
   page.dataset.stickyStatus=sticky?'on':'off';
  };
  update();
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(update):null;
  if(header)observer?.observe(header);observer?.observe(status);
  window.addEventListener('resize',update);viewport?.addEventListener('resize',update);
  return()=>{observer?.disconnect();window.removeEventListener('resize',update);viewport?.removeEventListener('resize',update);page.style.removeProperty('--studio2-header-height');page.style.removeProperty('--studio2-sticky-height');delete page.dataset.stickyStatus;};
 },[view,pageRef,statusRef]);
}
function revealEditorFocus(target,status){
 if(!window.matchMedia('(max-width:850px)').matches)return;
 requestAnimationFrame(()=>{
  if(document.activeElement!==target||!target.isConnected)return;
  const header=document.querySelector('.studio-sidebar'),headerRect=header?.getBoundingClientRect();
  const head=window.matchMedia('(max-width:780px)').matches?Math.max(0,headerRect?.bottom??0):0;
  const rect=status?.getBoundingClientRect();
  const pinned=status&&rect&&getComputedStyle(status).position==='sticky'&&rect.top<=head+2;
  const top=Math.max(head,pinned&&!status.contains(target)?rect.bottom:0)+8;
  const bottom=Math.min(window.innerHeight,window.visualViewport?.height??window.innerHeight)-8;
  const focus=target.getBoundingClientRect();
  if(focus.top<top)window.scrollBy({top:focus.top-top,behavior:'instant'});
  else if(focus.bottom>bottom&&focus.height<=bottom-top)window.scrollBy({top:focus.bottom-bottom,behavior:'instant'});
 });
}
const contextFields=new Set(['kind','age','theme','objectives']);
function Field({label,children}){return <label className="field studio2-field"><span>{label}</span>{React.cloneElement(children,{'aria-label':label})}</label>;}
export function StudioPage({post,heading,onBusy,onDirty,dirty,onBack}){
 const [view,setView]=useState('overview'),[draft,setDraft]=useState(blank),[saved,setSaved]=useState(null),[proposal,setProposal]=useState(null),[variant,setVariant]=useState(0),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false),[before,setBefore]=useState(null),[source,setSource]=useState(null);
 const projectId=useRef(newId()),proposalButton=useRef(null),descriptionHeading=useRef(null),materialsHeading=useRef(null),characterHeading=useRef(null),scenesHeading=useRef(null),audioHeading=useRef(null),videoHeading=useRef(null),presentationHeading=useRef(null),reviewHeading=useRef(null),entryFocus=useRef(null),pageRef=useRef(null),statusRef=useRef(null);
 useEditorChrome(pageRef,statusRef,view);
 const act=useAction(post,onBusy),listing=useRead(post,endpoint,view==='library'||view==='editor'?{action:'list',limit:50,...(before?{before}:{})}:null);
 const [selectedSource,setSelectedSource]=useState(''),[mediaBusy,setMediaBusy]=useState(false);
 const locked=act.busy||mediaBusy;const mediaLock=value=>{setMediaBusy(value);onBusy?.(value)};
 const setField=(key,val)=>{if(locked)return;setDraft(d=>({...d,[key]:val}));if(contextFields.has(key)){setProposal(null);setError('');}setConfirmed(false);onDirty(true);};
 const patch=(fn)=>{if(locked)return;setDraft(fn);setConfirmed(false);onDirty(true);};
 function clear(){setProposal(null);setError('');act.setError('');act.setNotice('');setConfirmed(false);setSource(null);setSelectedSource('');}
 function navigate(next){if(locked)return;if(dirty&&!window.confirm('Sair sem guardar as alterações deste projeto?'))return;clear();onDirty(false);setView(next);setBefore(null);}
 function create(kind='kit',starter=null){if(locked||dirty&&!window.confirm('Sair sem guardar as alterações deste projeto?'))return;clear();projectId.current=newId();const next={...blank(),kind};if(starter&&starter!=='character'){next.materials=[{id:newId(),kind:starter,title:{story:'Nova história',art:'Nova arte',game:'Novo jogo'}[starter],text:''}];}entryFocus.current=starter==='character'?characterHeading:starter?materialsHeading:descriptionHeading;setDraft(next);setSaved(null);setVariant(0);setView('editor');onDirty(!!starter&&starter!=='character');}
 function open(project){clear();projectId.current=project.id;setDraft({...project.draft,materials:project.draft.materials??[],notes:project.draft.notes??''});setSaved(project);setConfirmed(project.reviewed);onDirty(false);setView('editor');}
 async function persist(){if(locked)return;return act.execute(endpoint,{action:'save',projectId:projectId.current,expectedRevision:saved?.revision??0,draft},{after:value=>{setSaved(value);setDraft({...value.draft,materials:value.draft.materials??[],notes:value.draft.notes??''});setConfirmed(false);onDirty(false);listing.reload();},success:'Rascunho guardado.'});}
 async function approval(){if(locked||!saved||dirty||!confirmed)return;await act.execute(endpoint,{action:'approve',projectId:saved.id,expectedRevision:saved.revision},{after:open,success:'Revisão confirmada.'});}
 function propose(){if(locked)return;try{setProposal(makeStudioProposal({kind:draft.kind,age:draft.age,theme:draft.theme,objectives:draft.objectives,variant}));setVariant(v=>v+1);setError('');}catch{setError('Confira o tema, a faixa etária e os objetivos antes de pedir a proposta.');}}
 function applyProposal(replace=false){
  if(locked||!proposal)return;
  if(replace&&!window.confirm('Substituir somente as notas e materiais deste rascunho pela proposta? Os textos manuais serão retirados desta edição.'))return;
  const notes=replace?proposal.notes:[draft.notes,proposal.notes].filter(Boolean).join('\n\n');
  const materials=[...(replace?[]:draft.materials),...proposal.materials.map(x=>({...x,id:newId()}))];
  const next={...draft,title:draft.title||proposal.title,notes,materials};
  if(!next.title.trim()||[...next.title].length>120||[...notes].length>5000||materials.length>24||materials.some(m=>!m.title.trim()||[...m.title].length>160||[...m.text].length>2200)||new TextEncoder().encode(JSON.stringify(next)).length>192*1024){setError('A proposta não cabe no projeto sem retirar conteúdo ou ultrapassar os limites. Edite a proposta ou escolha a substituição de forma consciente. Nada foi alterado.');return;}
  patch(()=>next);setProposal(null);setError('');proposalButton.current?.focus();
 }
 function updateProposalMaterial(i,key,value){setProposal(p=>({...p,materials:p.materials.map((m,j)=>i===j?{...m,[key]:value}:m)}));setError('');}
 function jump(ref){ref.current?.focus();}

 const addCharacter=c=>{if(locked||draft.characters.length>=24||draft.characters.some(x=>x.id===c.id))return;patch(d=>({...d,characters:[...d.characters,c]}));};
 function addScene(){if(draft.scenes.length>=24)return;patch(d=>({...d,scenes:[...d.scenes,{id:newId(),text:'',duration:3,background:'forest',characterVersionId:null,imageAssetId:null,motion:'still'}]}));}
 function addSlide(){if(draft.slides.length>=40)return;patch(d=>({...d,slides:[...d.slides,{id:newId(),title:'Novo slide',text:'',imageAssetId:null,videoAssetId:null,characterVersionId:null,transition:'none',duration:6,audioAssetId:null,question:''}]}));}
 function changeEntry(key,i,field,value){patch(d=>({...d,[key]:d[key].map((item,j)=>j===i?{...item,[field]:value}:item)}));}
 async function loadSource(value){if(locked)return;setSelectedSource(value);setSource(null);if(value)await act.execute(endpoint,{action:'get',projectId:value},{mutating:false,after:setSource});}
 useEffect(()=>{heading.current?.focus();},[view,heading]);
 useEffect(()=>{if(view==='editor'&&entryFocus.current){entryFocus.current.current?.focus();entryFocus.current=null;}},[view,projectId.current]);
 const saveDisabled=locked||!draft.title.trim()||!draft.theme.trim();
 return <section ref={pageRef} className="studio2-page" onFocusCapture={event=>revealEditorFocus(event.target,statusRef.current)}>
 <div className="studio2-head"><div><small>Estúdio Criativo › 2.2</small><h1 tabIndex={-1} ref={heading}>{view==='library'?'Biblioteca de projetos':view==='editor'?'Seu projeto':'Estúdio Criativo 2.2'}</h1><p>Crie, revise e reaproveite seus materiais. IA é opcional; propostas locais não enviam dados.</p></div><button type="button" className="secondary" disabled={locked} onClick={onBack}>Voltar ao Estúdio</button></div>
 <nav aria-label="Seções do Estúdio 2.2" className="studio2-tabs"><button type="button" className="secondary" aria-pressed={view==='overview'} disabled={locked} onClick={()=>navigate('overview')}>Visão geral</button><button type="button" className="secondary" aria-pressed={view==='editor'} disabled={locked} onClick={()=>create()}>Criação rápida</button><button type="button" className="secondary" aria-pressed={view==='library'} disabled={locked} onClick={()=>navigate('library')}>Biblioteca de projetos</button></nav>
 <FieldError error={act.error||error||listing.error}/>{act.notice&&<p role="status" className="info">{act.notice}</p>}
 {view==='overview'&&<div className="studio2-hero panel"><span className="studio-badge">Offline disponível</span><h2>O que vamos criar hoje?</h2><p>Um kit, história, arte, jogo, personagem ou rascunho de vídeo e slides. Comece do zero ou use uma proposta de texto local.</p><button className="primary" disabled={locked} onClick={()=>create()}>Começar do zero</button><section className="studio2-gallery" aria-label="Criações disponíveis">{gallery.map(([name,kind,starter,help])=><div className="studio2-card" key={name}><button className="secondary" disabled={locked} onClick={()=>create(kind,starter)}>{name}</button><p>{help}</p></div>)}</section><p className="help">Neste momento, edição audiovisual avançada, geração por IA e exportação serão entregues em etapas posteriores. Seus vídeos e materiais antigos continuam disponíveis no Estúdio.</p></div>}
 {view==='library'&&<section className="panel"><h2>Meus projetos</h2>{listing.loading?<p role="status">Consultando biblioteca…</p>:listing.data?.length?<ul className="option-list">{listing.data.map(p=><li key={p.id}><div><strong>{p.title}</strong><small>{typeNames[p.kind]} · {p.reviewed?'Revisado':'Rascunho'}</small></div><div className="option-actions"><button className="primary" aria-label={'Abrir '+p.title} disabled={locked} onClick={()=>act.execute(endpoint,{action:'get',projectId:p.id},{mutating:false,after:open})}>Abrir</button><button className="secondary" aria-label={'Duplicar '+p.title} disabled={locked} onClick={()=>act.execute(endpoint,{action:'duplicate',sourceId:p.id,sourceRevision:p.revision,projectId:newId()},{after:open})}>Duplicar</button></div></li>)}</ul>:<p>Nenhum projeto neste recorte.</p>}{listing.data?.length===50&&<button className="secondary" disabled={locked} onClick={()=>setBefore(listing.data.at(-1).cursor)}>Mais projetos</button>}{before&&<button className="secondary" disabled={locked} onClick={()=>setBefore(null)}>Primeira página</button>}</section>}
 {view==='editor'&&<><div ref={statusRef} className="studio2-status"><span className="studio-badge" role="status">{act.busy?'Guardando ou conferindo…':mediaBusy?'Original em processamento…':saved?.reviewed&&!dirty?'Revisado':dirty?'Alterações não salvas · revisar antes de usar':'Rascunho · revisar antes de usar'}</span><button className="primary" disabled={saveDisabled} onClick={persist}>Guardar rascunho</button></div>
 <nav aria-label="Seções do projeto" className="studio2-jump">
 {[[descriptionHeading,'Descrição'],[materialsHeading,'Materiais'],[characterHeading,'Personagens'],[scenesHeading,'Cenas e slides'],[audioHeading,'Áudio'],[videoHeading,'Vídeo'],...(draft.kind==='slides'?[[presentationHeading,'Apresentação']]:[]),[reviewHeading,'Revisão']].map(([ref,name])=><button key={name} className="secondary" type="button" onClick={()=>jump(ref)}>{name}</button>)}
 </nav><div className="studio2-grid">
 <section className="panel studio2-editor" aria-label="Projeto pedagógico">
 <h2 ref={descriptionHeading} tabIndex={-1}>Personalizar projeto</h2><div className="studio2-form">
 <Field label="Título do projeto"><input maxLength={120} value={draft.title} disabled={locked} onChange={e=>setField('title',e.target.value)}/></Field>
 <Field label="Tema"><input maxLength={400} value={draft.theme} disabled={locked} onChange={e=>setField('theme',e.target.value)}/></Field>
 <Field label="Faixa etária"><select value={draft.age} disabled={locked} onChange={e=>setField('age',e.target.value)}>{ages.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field>
 <Field label="Tipo de projeto"><select value={draft.kind} disabled={locked} onChange={e=>setField('kind',e.target.value)}>{Object.entries(typeNames).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field>
 </div><Field label="Objetivos pedagógicos"><textarea rows={3} maxLength={1500} value={draft.objectives} disabled={locked} onChange={e=>setField('objectives',e.target.value)}/></Field>
 <button ref={proposalButton} className="secondary" disabled={locked} onClick={propose}>Criar proposta offline</button>
 {proposal&&<section role="region" aria-label="Proposta offline" className="studio2-proposal"><h3>Proposta offline</h3><p>{proposal.title}</p><p>{proposal.notes}</p>{proposal.materials.map((m,i)=><div className="studio2-card" key={i}><strong>{m.title}</strong><p>{m.text}</p></div>)}<p className="help">Texto sugerido, ainda não aplicado ao projeto. Usar proposta acrescenta as notas e materiais sem retirar o que escreveu.</p>
 <details><summary>Editar texto da proposta</summary><Field label="Título na proposta do projeto"><input disabled={locked} value={proposal.title} maxLength={120} onChange={e=>setProposal(p=>({...p,title:e.target.value}))}/></Field><Field label="Notas na proposta"><textarea disabled={locked} value={proposal.notes} maxLength={5000} onChange={e=>setProposal(p=>({...p,notes:e.target.value}))}/></Field>{proposal.materials.map((m,i)=><div key={i}><Field label={'Título da sugestão '+(i+1)}><input disabled={locked} maxLength={160} value={m.title} onChange={e=>updateProposalMaterial(i,'title',e.target.value)}/></Field><Field label={'Texto da sugestão '+(i+1)}><textarea disabled={locked} maxLength={2200} value={m.text} onChange={e=>updateProposalMaterial(i,'text',e.target.value)}/></Field></div>)}</details><div className="studio2-actions"><button className="secondary" disabled={locked} onClick={propose}>Outra proposta</button><button className="secondary" disabled={locked} onClick={()=>{if(!locked){setProposal(null);proposalButton.current?.focus();}}}>Recusar proposta</button><button className="primary" disabled={locked} onClick={()=>applyProposal()}>Usar proposta</button>{(draft.notes||draft.materials.length>0)&&<button className="secondary" disabled={locked} onClick={()=>applyProposal(true)}>Substituir notas e materiais</button>}</div></section>}
 <Field label="Notas do projeto"><textarea rows={4} maxLength={5000} value={draft.notes} disabled={locked} onChange={e=>setField('notes',e.target.value)}/></Field>
 <h3 ref={materialsHeading} tabIndex={-1}>Materiais editáveis</h3>{draft.materials.map((m,i)=><div className="studio2-card" key={m.id}><Field label={'Título do material '+(i+1)}><input disabled={locked} value={m.title} maxLength={160} onChange={e=>changeEntry('materials',i,'title',e.target.value)}/></Field><Field label={'Texto do material '+(i+1)}><textarea rows={3} disabled={locked} value={m.text} maxLength={2200} onChange={e=>changeEntry('materials',i,'text',e.target.value)}/></Field></div>)}
 <div className="studio2-actions"><button className="secondary" disabled={locked||draft.materials.length>=24} onClick={()=>patch(d=>({...d,materials:[...d.materials,{id:newId(),kind:'story',title:'Novo material',text:''}]}))}>Adicionar material</button></div>
 <CreativeAssistantPanel key={'ai-'+projectId.current} post={post} saved={saved} dirty={dirty} busy={locked} onBusy={mediaLock} onAccepted={value=>{open(value);listing.reload();}} characterLabel={versionLabel}/>
<h3 ref={scenesHeading} tabIndex={-1}>Rascunho de cenas e slides</h3><p className="help">Selecione a versão aceita do personagem. Ajuste o áudio local na seção Áudio. Confira a composição na seção Vídeo.</p>
 {draft.scenes.map((s,i)=><div className="studio2-card" key={s.id}><h4>Cena {i+1}</h4><Field label={'Texto da cena '+(i+1)}><textarea disabled={locked} value={s.text} maxLength={600} onChange={e=>changeEntry('scenes',i,'text',e.target.value)}/></Field><Field label={'Personagem da cena '+(i+1)}><select disabled={locked} value={s.characterVersionId??''} onChange={e=>changeEntry('scenes',i,'characterVersionId',e.target.value||null)}><option value="">Sem personagem</option>{draft.characters.map(c=><option key={c.id} value={c.id}>{versionLabel(c,draft.characters)}</option>)}</select></Field><div className="studio2-form"><Field label={'Duração da cena '+(i+1)+' (s)'}><input type="number" min="1" max="30" disabled={locked} value={s.duration} onChange={e=>changeEntry('scenes',i,'duration',Number(e.target.value))}/></Field><Field label={'Cenário da cena '+(i+1)}><select disabled={locked} value={s.background} onChange={e=>changeEntry('scenes',i,'background',e.target.value)}>{Object.entries({forest:'Floresta',sea:'Mar',garden:'Jardim',sky:'Céu',classroom:'Sala',plain:'Simples'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field><Field label={'Movimento da cena '+(i+1)}><select disabled={locked} value={s.motion} onChange={e=>changeEntry('scenes',i,'motion',e.target.value)}>{Object.entries({still:'Parado',float:'Flutuar',walk:'Caminhar',pop:'Surgir',fade:'Suave'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field><Field label={'Transição da cena '+(i+1)}><select disabled={locked} value={s.transition??'none'} onChange={e=>changeEntry('scenes',i,'transition',e.target.value)}>{Object.entries({none:'Sem transição',fade:'Dissolver',slide:'Deslizar',pop:'Surgir'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></Field></div><ClipPanel key={'clip-'+projectId.current+'-'+s.id} post={post} projectId={saved?.id} scene={s} index={i} busy={locked} onBusy={mediaLock} onPatch={value=>patch(d=>({...d,scenes:d.scenes.map((x,j)=>j===i?{...x,...value}:x)}))}/><button type="button" className="secondary" disabled={locked} onClick={()=>patch(d=>({...d,scenes:d.scenes.filter(x=>x.id!==s.id)}))}>Retirar cena {i+1}</button></div>)}
 <button className="secondary" disabled={locked||draft.scenes.length>=24} onClick={addScene}>Adicionar cena</button>
 {draft.slides.map((s,i)=><div className="studio2-card" key={s.id}><h4>Slide {i+1}</h4><Field label={'Título do slide '+(i+1)}><input disabled={locked} value={s.title} maxLength={100} onChange={e=>changeEntry('slides',i,'title',e.target.value)}/></Field><Field label={'Personagem do slide '+(i+1)}><select disabled={locked} value={s.characterVersionId??''} onChange={e=>changeEntry('slides',i,'characterVersionId',e.target.value||null)}><option value="">Sem personagem</option>{draft.characters.map(c=><option key={c.id} value={c.id}>{versionLabel(c,draft.characters)}</option>)}</select></Field></div>)}
 <button className="secondary" disabled={locked||draft.slides.length>=40} onClick={addSlide}>Adicionar slide</button>
 <AudioPanel key={'audio-'+projectId.current} post={post} projectId={saved?.id} busy={locked} onBusy={mediaLock} tracks={draft.tracks} onTracks={tracks=>setField('tracks',tracks)} headingRef={audioHeading}/>
 <VideoPanel key={'video-'+projectId.current} post={post} saved={saved} dirty={dirty} busy={locked} onBusy={mediaLock} headingRef={videoHeading}/>
 {draft.kind==='slides'&&<PresentationPanel key={'presentation-'+projectId.current} post={post} saved={saved} draft={draft} dirty={dirty} busy={locked} onBusy={mediaLock} onDraft={patch} headingRef={presentationHeading}/>}
 <div className="studio2-review"><h3 ref={reviewHeading} tabIndex={-1}>Revisão</h3><label className="check-row"><input type="checkbox" disabled={!saved||dirty||locked} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Conferi o projeto para uso pedagógico</label><button className="secondary" disabled={!confirmed||!saved||dirty||locked} onClick={approval}>Confirmar revisão</button></div>
 </section>
 <aside className="panel studio2-characters"><CharacterPanel key={'character-'+projectId.current} headingRef={characterHeading} characterLabel={c=>versionLabel(c,draft.characters)} post={post} projectId={saved?.id} busy={locked} onBusy={mediaLock} characters={draft.characters} onUse={addCharacter}/>
 <h3>Versões guardadas</h3>{draft.characters.map(c=><div key={c.id} className="studio2-card"><strong>{versionLabel(c,draft.characters)}</strong><p>{c.description}</p><small>{c.approvedAssetId?'Imagem autorizada':'Sem imagem associada'}</small></div>)}
 <Field label="Reaproveitar personagem de projeto salvo"><select value={selectedSource} disabled={locked} onChange={e=>loadSource(e.target.value)}><option value="">Escolha um projeto</option>{listing.data?.filter(x=>x.id!==saved?.id).map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></Field>
 {listing.data?.length===50&&<button className="secondary" disabled={locked} onClick={()=>{setBefore(listing.data.at(-1).cursor);setSelectedSource('');setSource(null);}}>Mais projetos para reaproveitar</button>}{before&&<button className="secondary" disabled={locked} onClick={()=>{setBefore(null);setSelectedSource('');setSource(null);}}>Primeira página de projetos</button>}
 {source?.draft.characters.map(c=><div key={c.id} className="studio2-card"><strong>{versionLabel(c,source.draft.characters)}</strong><p>{c.description}</p><small>{c.approvedAssetId?'Imagem original autorizada':'Sem imagem associada'}</small><button className="secondary" disabled={locked||draft.characters.some(x=>x.id===c.id)||draft.characters.length>=24} onClick={()=>addCharacter(c)}>Usar {versionLabel(c,source.draft.characters)}</button></div>)}
 </aside></div></>}
 </section>;
}
