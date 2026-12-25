import React,{useEffect,useRef,useState} from 'react';
import {creativeAges,creativeDurations,allowedKinds,creativeKinds,derivedAge,labelForKind,routineDefaults} from '../../src/modules/criativo/catalog.mjs';
import {segments} from '../../src/modules/curriculo/segmentos.mjs';
import {AiHelp} from './ai-contextual.jsx';
import {AnimationPage} from './animation.jsx';
import {CreativeIdeas} from './creative-ideas.jsx';
import {StudioPage} from './studio2/StudioPage.jsx';
import {ArtPromptPanel,ArtImport,ArtworkImage} from './creative-art.jsx';
import {FieldError,scopeItems,scopeKey,scopeLabel,useRead,useAction,newId} from './acomp-common.jsx';
import {Icon} from './estudio.jsx';
import atlas from './assets/creative-categories.png';
import hero from './assets/creative-hero.png';
import animals from './assets/creative-animals.png';
import routines from './assets/creative-routines.png';
import './creative.css';
const endpoint='/api/creative';
const initial=()=>({segment:'infantil',age:'infantil-3',theme:'Animais da floresta',duration:'week',kinds:['story','art','cards','routine','play','poster']});
const animalNames=['Raposa','Coruja','Tucano','Capivara','Sapo','Borboleta'];
const animalTheme=theme=>/animal|animais|floresta|bicho|natureza/i.test(theme);
const artIndex=k=>Math.max(0,creativeKinds.findIndex(([v])=>v===k))%6;
const Art=({index=0,animal=false})=><span className={'creative-art creative-art-'+index} aria-hidden="true"><img src={animal?animals:atlas} alt=""/></span>;
function Heading({heading,title,description,action}){return <div className="creative-heading no-print"><div><h1 ref={heading} tabIndex={-1}>{title}</h1><p>{description}</p></div>{action}</div>}
function RoutineEditor({items,onChange}){
 const defaults=routineDefaults(),rows=items??defaults;
 function edit(i,patch){onChange(rows.map((x,j)=>j===i?{...x,...patch}:x))}
 function shift(i,step){const next=[...rows];[next[i],next[i+step]]=[next[i+step],next[i]];onChange(next)}
 return <div className="creative-routine-editor no-print"><h3>Organizar rotina visual</h3><p className="help">Personalize os cartões e a ordem do dia. A rotina é flexível.</p>
 <ol>{rows.map((r,i)=><li key={i}><span className={'creative-art creative-routine-art creative-routine-'+r.icon} aria-hidden="true"><img alt="" src={routines}/></span><label className="sr-only" htmlFor={'routine-name-'+i}>Nome do cartão {i+1}</label><input id={'routine-name-'+i} maxLength={60} value={r.label} onChange={e=>edit(i,{label:e.target.value})}/><label className="sr-only" htmlFor={'routine-icon-'+i}>Figura do cartão {i+1}</label><select id={'routine-icon-'+i} value={r.icon} onChange={e=>edit(i,{icon:Number(e.target.value)})}>{defaults.map(d=><option key={d.icon} value={d.icon}>{d.label}</option>)}</select><div className="option-actions"><button type="button" className="secondary" aria-label={'Mover cartão '+(i+1)+' para cima'} disabled={i===0} onClick={()=>shift(i,-1)}>↑</button><button type="button" className="secondary" aria-label={'Mover cartão '+(i+1)+' para baixo'} disabled={i===rows.length-1} onClick={()=>shift(i,1)}>↓</button><button type="button" className="secondary" aria-label={'Remover cartão '+(i+1)} disabled={rows.length===1} onClick={()=>onChange(rows.filter((_,j)=>i!==j))}>Remover</button></div></li>)}</ol>
 <button type="button" className="secondary" disabled={rows.length>=16} onClick={()=>onChange([...rows,{label:'Nova vivência',icon:5}])}>+ Adicionar cartão</button></div>
}
function MaterialPreview({item,theme,age,index,economic,preview=false}){
 const useAnimal=animalTheme(theme);
 const isBaby=age==='infantil-1'||age==='infantil-2';
 const art=item.kind==='story';const illustration=item.illustration??index%6;
 return <article className={'creative-sheet '+(economic?'ink-saving':'')} aria-label={item.title}>
  <span className="creative-paper-kicker">PlanejaTech · Material pedagógico</span>
  <h2>{item.title}</h2>
  {item.artwork?<ArtworkImage artwork={item.artwork}/>:item.kind==='cards'&&useAnimal?<><p className="creative-meta">Cartões ilustrados — {isBaby?'exiba os cartões grandes, com mediação do adulto':'recorte pelo adulto, embaralhe e encontre os pares'}.</p><div className={'creative-memory '+(isBaby?'large-cards':'')}>{(isBaby?animalNames:[...animalNames,...animalNames]).map((name,i)=><div className="creative-memory-card" key={i}><Art animal index={i%6}/><strong>{name}</strong></div>)}</div></>:art?<div className="creative-story-art"><Art animal={useAnimal} index={illustration}/><Art animal={useAnimal} index={(illustration+1)%6}/></div>:['art','poster','routine'].includes(item.kind)?<div className="creative-feature-art"><Art index={artIndex(item.kind)}/></div>:null}
  <p className="creative-paper-text">{item.text}</p>
  {item.kind==='routine'&&<div className="creative-routine-cards">{(item.routineItems??routineDefaults()).map((row,i)=><div key={i}><span className={'creative-art creative-routine-art creative-routine-'+row.icon} aria-hidden="true"><img alt="" src={routines}/></span><strong>{row.label}</strong></div>)}</div>}
  {item.kind==='poster'&&<div className="creative-poster-space" aria-label="Espaço para produções da turma">Espaço para as produções da turma</div>}
  <small>Modelo de apoio personalizável. Adeque às crianças, à turma e à proposta da escola.</small>
 </article>
}
export function CreativePage({records,post,heading,onBusy,onDirty,dirty}){
 const [view,setView]=useState('catalog'),[config,setConfig]=useState(initial),[scope,setScope]=useState(''),[search,setSearch]=useState(''),[draft,setDraft]=useState(null),[saved,setSaved]=useState(null),[selected,setSelected]=useState(0),[editing,setEditing]=useState(false),[choosingArt,setChoosingArt]=useState(false),[confirmed,setConfirmed]=useState(false),[economic,setEconomic]=useState(false),[artPromptOpen,setArtPromptOpen]=useState(false);
 const kitId=useRef(null),scopeChoices=scopeItems(records),listing=useRead(post,endpoint,view==='library'?{action:'list'}:null),act=useAction(post,onBusy);
 const current=draft?.items[selected],linked=scopeChoices.find(r=>scopeKey(r)===scope),allowed=allowedKinds(config.segment);
 const canPrint=!!saved?.reviewed&&!dirty&&!!draft&&confirmed;
 const clearStatus=()=>{act.setError('');act.setNotice('')};
 function reset(){setArtPromptOpen(false);setDraft(null);setSaved(null);setSelected(0);setEditing(false);setChoosingArt(false);setConfirmed(false);kitId.current=null;onDirty(false);clearStatus()}
 function go(next){if(dirty&&!window.confirm('Sair sem salvar as alterações deste kit?'))return;reset();setView(next)}
 function newKit(k=null){reset();setConfig(c=>({...c,kinds:k?[k]:allowedKinds(c.segment).map(([id])=>id).slice(0,6)}));setScope('');setView('configure')}
 function updateSegment(segment){setScope('');setConfig(c=>({...c,segment,age:creativeAges[segment].at(-1)[0],kinds:allowedKinds(segment).map(([id])=>id).slice(0,6)}))}
 function chooseScope(value){const r=scopeChoices.find(x=>scopeKey(x)===value);setScope(value);if(r){setConfig(c=>({...c,segment:r.segment,age:derivedAge(r),kinds:allowedKinds(r.segment).map(([id])=>id).slice(0,6)}))}}
 function editItem(key,value){setDraft(d=>({...d,items:d.items.map((r,i)=>i===selected?{...r,[key]:value}:r)}));setConfirmed(false);onDirty(true)}
 function open(row){clearStatus();kitId.current=row.id;setScope(row.scope?row.scope.classId+'|'+row.scope.subjectId:'');setConfig({...row.draft,kinds:row.draft.items.map(x=>x.kind)});setSaved(row);setDraft(row.draft);setSelected(0);setEditing(false);setChoosingArt(false);setConfirmed(row.reviewed);onDirty(false);setView('editor')}
 async function compose(e){e.preventDefault();if(!config.kinds.length)return;await act.execute(endpoint,{action:'compose',segment:config.segment,age:config.age,theme:config.theme,duration:config.duration,kinds:config.kinds},{mutating:false,after:d=>{kitId.current=newId();setDraft(d);setSaved(null);setConfirmed(false);setSelected(0);setView('editor');onDirty(true)}})}
 async function persist(review=false){if(!draft||review&&!confirmed)return;await act.execute(endpoint,{action:'save',kitId:kitId.current,expectedRevision:saved?.revision??0,scope:linked?{classId:linked.classId,subjectId:linked.subjectId}:null,draft,confirmed:review},{after:r=>{setSaved(r);setDraft(r.draft);setConfirmed(r.reviewed);onDirty(false);setEditing(false)},success:review?'Revisão confirmada. Material pronto para sua conferência e impressão.':'Kit guardado na biblioteca.'})}
 const dupe=useRef(null);
 async function duplicate(row){if(dupe.current?.source!==row.id||dupe.current?.revision!==row.revision)dupe.current={source:row.id,revision:row.revision,id:newId()};await act.execute(endpoint,{action:'duplicate',sourceId:row.id,sourceRevision:row.revision,kitId:dupe.current.id},{after:()=>{dupe.current=null;listing.reload()},success:'Cópia independente criada como rascunho.'})}
 function print(){if(!canPrint)return;requestAnimationFrame(()=>window.PlanejaAndroid?window.PlanejaAndroid.print():window.print())}
 const navLibrary=<button className="secondary" type="button" disabled={act.busy} onClick={()=>go('library')}><Icon name="book"/> Minha biblioteca</button>;
 const navBack=<button className="secondary" type="button" disabled={act.busy} onClick={()=>go('catalog')}>Voltar ao Estúdio</button>;
 const segmentLabel=segments.find(([id])=>id===config.segment)?.[1];
 const ageLabel=creativeAges[config.segment]?.find(([id])=>id===config.age)?.[1];
 const field=(id,label,content)=><div className="field"><label htmlFor={id}>{label}</label>{content}</div>;
 useEffect(()=>{heading.current?.focus()},[view,heading]);
 if(view==='studio2')return <StudioPage post={post} heading={heading} onBusy={onBusy} onDirty={onDirty} dirty={dirty} onBack={()=>go('catalog')}/>;
 if(view==='films'||view==='film-ai')return <AnimationPage initialView={view==='film-ai'?'ideas':'library'} post={post} heading={heading} onBusy={onBusy} onDirty={onDirty} dirty={dirty} onBack={()=>{reset();setView('catalog')}}/>;
 if(view==='ideas')return <CreativeIdeas post={post} heading={heading} onBusy={onBusy} onDirty={onDirty} onBack={()=>go('catalog')} onOpenLibrary={()=>go('library')} initialAge={config.age}/>;
 if(view==='catalog')return <section className="creative-catalog">
  <Heading heading={heading} title="Estúdio Criativo" description="Transforme ideias em experiências para sua turma."/>
  <div className="creative-art-launch"><button type="button" className="primary" onClick={()=>go('studio2')}>Estúdio Criativo 2.2</button><button type="button" className="secondary" aria-expanded={artPromptOpen} onClick={()=>setArtPromptOpen(v=>!v)}><span aria-hidden="true">✦</span> Preparar arte com IA</button></div>{artPromptOpen&&<ArtPromptPanel age={config.age} onClose={()=>setArtPromptOpen(false)}/>}
  <div className="creative-hero"><div><span className="studio-badge">{segmentLabel}</span><h2>Crie um kit pedagógico completo</h2><p>Atividades, materiais e recursos para preparar vivências, explorar e aprender.</p><div className="creative-buttons"><button className="primary" onClick={()=>newKit()}><span aria-hidden="true">+</span> Criar kit pedagógico</button>{navLibrary}</div><small className="creative-offline">Modelos offline disponíveis · IA opcional</small></div><img src={hero} alt="Raposa de papel, livro e lápis coloridos"/></div>
  {config.segment==='infantil'&&<section className="panel film-entry"><h2>Ateliê Criativo</h2><p>O que vamos criar hoje? Imagine personagens, histórias, brincadeiras e filmes.</p><div className="film-actions"><button className="primary" onClick={()=>go('film-ai')}><span aria-hidden="true">✦</span> Criar com IA</button><button className="secondary" onClick={()=>go('films')}>Vídeos animados</button><button className="secondary" onClick={()=>go('ideas')}>Explorar ideias criativas</button></div></section>}
  <div className="creative-filters">
   {field('creative-segment','Segmento de ensino',<select id="creative-segment" value={config.segment} onChange={e=>updateSegment(e.target.value)}>{segments.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>)}
   {field('creative-age','Faixa etária',<select id="creative-age" value={config.age} onChange={e=>setConfig(c=>({...c,age:e.target.value}))}>{creativeAges[config.segment].map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>)}
   {field('creative-theme','Tema',<input id="creative-theme" value={config.theme} maxLength={160} onChange={e=>setConfig(c=>({...c,theme:e.target.value}))}/>)}
   {field('creative-search','Buscar materiais',<input id="creative-search" type="search" placeholder="Busque por atividade ou recurso" value={search} onChange={e=>setSearch(e.target.value)}/>)}
  </div>
  <div className="creative-gallery">{allowed.filter(([,label])=>label.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(([k,l])=><button className="creative-card" key={k} onClick={()=>newKit(k)}><Art index={artIndex(k)}/><strong>{l}</strong><span aria-hidden="true">›</span></button>)}</div>
  {!allowed.some(([,l])=>l.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')))&&<p className="empty-state">Nenhum material neste filtro.</p>}
 </section>;
 if(view==='library')return <section className="creative-library">
 <Heading heading={heading} title="Minha biblioteca" description="Kits guardados neste dispositivo. Reaproveite e adapte sem perder o original." action={navBack}/>
 <div className="section-tools"><h2>Meus kits</h2><button className="primary" onClick={()=>newKit()}><span aria-hidden="true">+</span> Criar kit pedagógico</button></div><FieldError error={listing.error||act.error}/>{act.notice&&<p role="status" className="info">{act.notice}</p>}
 {listing.loading?<p role="status">Consultando biblioteca…</p>:!listing.data?.length?<p>Nenhum kit guardado. Crie seu primeiro material.</p>:<ul className="option-list">{listing.data.map(row=><li key={row.id}><div><strong>{row.draft.theme}</strong>{row.draft.items.length===1&&<small>{row.draft.items[0].title}</small>}<small>{creativeAges[row.draft.segment].find(([k])=>k===row.draft.age)?.[1]} · {row.draft.items.length} materiais · {row.reviewed?'Revisado':'Rascunho'}</small></div><div className="option-actions"><button className="primary" aria-label={'Abrir '+row.draft.theme+(listing.data.filter(x=>x.draft.theme===row.draft.theme).length>1?' — '+row.draft.items[0].title:'')} onClick={()=>act.execute(endpoint,{action:'get',kitId:row.id},{mutating:false,after:open})} disabled={act.busy}>Abrir</button><button className="secondary" aria-label={'Duplicar '+row.draft.theme+(listing.data.filter(x=>x.draft.theme===row.draft.theme).length>1?' — '+row.draft.items[0].title:'')} onClick={()=>duplicate(row)} disabled={act.busy}>Duplicar</button></div></li>)}</ul>}
 </section>;
 if(view==='configure')return <section className="creative-configure"><Heading heading={heading} title="Personalizar kit" description="Combine modelos locais com o planejamento da sua turma." action={navBack}/>
 <form className="panel" onSubmit={compose}>
 <div className="grid two">
 {field('kit-scope','Turma (opcional)',<select id="kit-scope" value={scope} onChange={e=>chooseScope(e.target.value)}><option value="">Sem vínculo com turma</option>{scopeChoices.map(r=><option key={scopeKey(r)} value={scopeKey(r)}>{scopeLabel(r)}</option>)}</select>)}
 {field('kit-segment','Segmento',<select id="kit-segment" value={config.segment} disabled={!!linked} onChange={e=>updateSegment(e.target.value)}>{segments.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>)}
 {field('kit-age','Faixa etária',<select id="kit-age" value={config.age} onChange={e=>setConfig(c=>({...c,age:e.target.value}))}>{creativeAges[config.segment].map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>)}
 {field('kit-theme','Tema',<input id="kit-theme" value={config.theme} required maxLength={160} onChange={e=>setConfig(c=>({...c,theme:e.target.value}))}/>)}
 {field('kit-duration','Duração',<select id="kit-duration" value={config.duration} onChange={e=>setConfig(c=>({...c,duration:e.target.value}))}>{creativeDurations.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>)}
 </div><fieldset className="creative-kinds"><legend>Materiais do kit (até 6)</legend>{allowed.map(([k,l])=><label key={k}><input type="checkbox" checked={config.kinds.includes(k)} disabled={act.busy||(!config.kinds.includes(k)&&config.kinds.length>=6)} onChange={e=>setConfig(c=>({...c,kinds:e.target.checked?[...c.kinds,k]:c.kinds.filter(existing=>existing!==k)}))}/>{l}</label>)}</fieldset>
 <p className="info">Nenhuma chamada externa. Você pode editar os modelos e pedir ajuda opcional de texto na próxima etapa.</p><FieldError error={act.error}/><button className="primary" disabled={act.busy||!config.kinds.length||!config.theme.trim()} type="submit">{act.busy?'Preparando…':'Preparar kit offline'}</button></form></section>;
 return <section className="creative-editor">
 <Heading heading={heading} title={'Kit pedagógico: '+draft.theme} description={segmentLabel+' · '+ageLabel} action={<span className="studio-badge">{saved?.reviewed&&!dirty?'Revisado':'Rascunho · revisar antes de usar'}</span>}/>
 <div className="creative-editor-grid">
 <aside className="panel creative-sidebar no-print"><h2>Personalizar kit</h2><dl><dt>Turma</dt><dd>{linked?scopeLabel(linked):'Sem vínculo'}</dd><dt>Tema</dt><dd>{draft.theme}</dd><dt>Faixa etária</dt><dd>{ageLabel}</dd><dt>Duração</dt><dd>{creativeDurations.find(([k])=>k===draft.duration)?.[1]}</dd></dl><h3>Materiais do kit</h3><div className="creative-side-items">{draft.items.map((item,i)=><button key={item.kind} type="button" className="secondary" aria-pressed={selected===i} onClick={()=>{setSelected(i);setEditing(false);setChoosingArt(false)}}><Icon name="materials"/>{labelForKind(item.kind)}</button>)}</div><p className="help">Modelo inicial offline. A ajuda de IA é opcional e não envia cadastros.</p>{navLibrary}{navBack}</aside>
 <div className="panel creative-workspace">
 <div className="creative-tabs no-print" role="group" aria-label="Materiais do kit">{draft.items.map((item,i)=><button key={item.kind} type="button" className={selected===i?'primary':'secondary'} aria-pressed={selected===i} onClick={()=>{setSelected(i);setEditing(false);setChoosingArt(false)}}>{labelForKind(item.kind)}</button>)}</div>
 <div className="creative-print-preview no-print"><MaterialPreview item={current} theme={draft.theme} age={draft.age} index={selected} economic={economic}/></div>
 <div className="creative-edit-actions no-print"><button className="secondary" type="button" onClick={()=>setEditing(!editing)}>{editing?'Fechar edição':'Editar texto'}</button>{current.kind==='story'&&<button className="secondary" type="button" onClick={()=>setChoosingArt(!choosingArt)}>{choosingArt?'Fechar ilustrações':'Trocar ilustração'}</button>}<AiHelp label="texto do material" kind="materials" segmentOverride={draft.segment} disabled={act.busy} onApply={value=>{const next=current.text+'\n\n'+value;if([...next].length>2200)return false;editItem('text',next);return true}}/></div>
 {choosingArt&&<div className="creative-art-options no-print" role="group" aria-label="Escolher ilustração local">{(animalTheme(draft.theme)?animalNames:creativeKinds.slice(0,6).map(([,label])=>label)).map((label,i)=><button type="button" className="secondary" key={label} aria-pressed={(current.illustration??selected%6)===i} onClick={()=>editItem('illustration',i)}><Art animal={animalTheme(draft.theme)} index={i}/>{label}</button>)}</div>}
 {editing&&<div className="creative-edit-fields no-print">{field('creative-item-title','Título do material',<input id="creative-item-title" maxLength={220} value={current.title} onChange={e=>editItem('title',e.target.value)}/>)}{field('creative-item-text','Texto do material',<textarea id="creative-item-text" rows={5} maxLength={2200} value={current.text} onChange={e=>editItem('text',e.target.value)}/>)}</div>}
 {['story','art','poster'].includes(current.kind)&&<ArtImport key={current.kind} artwork={current.artwork} blocked={draft.items.some((r,i)=>i!==selected&&!!r.artwork)} onChange={value=>editItem('artwork',value)}/>}
 {current.kind==='routine'&&<RoutineEditor items={current.routineItems} onChange={value=>editItem('routineItems',value)}/>}
 <div className={'creative-print '+(economic?'ink-saving':'')} aria-hidden="true">{draft.items.map((item,i)=><MaterialPreview key={item.kind} item={item} theme={draft.theme} age={draft.age} index={i} economic={economic}/>)}</div>
 <div className="no-print creative-export"><FieldError error={act.error}/>{act.notice&&<p role="status" className="info">{act.notice}</p>}<label className="check-row"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Conferi os materiais para uso pedagógico</label><div className="creative-export-actions"><span className="studio-badge">A4</span><label className="check-row"><input type="checkbox" checked={economic} onChange={e=>setEconomic(e.target.checked)}/> Econômico em tinta</label><button className="secondary" disabled={act.busy} onClick={()=>persist(false)}>Salvar na biblioteca</button><button className="secondary" disabled={act.busy||!confirmed} onClick={()=>persist(true)}>Confirmar revisão</button><button className="primary" disabled={!canPrint||act.busy} onClick={print}>Imprimir / salvar PDF</button></div></div>
 </div></div></section>
}
