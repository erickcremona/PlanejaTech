import React,{useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {catalogKey,catalogNames} from '../../src/modules/curriculo/essential-catalogs.mjs';

// The approved Estúdio picker stays in the current form. The same catalog
// endpoint enforces uniqueness, revision, allowed groups and area on disk.
export function CatalogPicker({fieldId,label,group,options,area='',kind='',eligible=()=>true,disabled,post,onSaved,onPick,canPick=()=>true}){
 const uid=useId(),dialog=useRef(null),origin=useRef(null),queryInput=useRef(null),pending=useRef(false),operation=useRef(null),focus=useRef(null);
 const [query,setQuery]=useState(''),[name,setName]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const inScope=o=>o.group===group&&(!area||o.area===area)&&(!kind||o.kind===kind)&&eligible(o);
 const visible=options.filter(o=>o.active&&inScope(o)&&catalogKey(o.label).includes(catalogKey(query)));
 function show(){if(disabled||pending.current)return;setQuery('');setName('');setError('');operation.current=null;focus.current=origin.current;dialog.current.showModal();queryInput.current.focus()}
 function close(target=origin.current){if(pending.current)return;focus.current=target;dialog.current.close()}
 function apply(option){if(!canPick(option)){setError('O campo ficaria muito longo. Reduza o texto antes de adicionar.');return false}onPick(option);close(document.getElementById(fieldId));return true}
 async function add(){
  if(pending.current||disabled)return;
  const label=name.trim().normalize('NFC');
  if(!label||[...label].length>100||/[\u0000-\u001f\u007f-\u009f]/u.test(label)||!label.isWellFormed()){setError('Informe um nome válido de até 100 caracteres.');return}
  const match=options.find(o=>o.group===group&&catalogKey(o.label)===catalogKey(label));
  if(match){if(!match.active){setError('Esta opção está inativa. Reative em Cadastros.');return}if(!inScope(match)){setError('A opção já pertence a outra área ou tipo. Escolha uma opção compatível.');return}apply(match);return}
  const draft={label,group,area,kind:group==='periods'?'outro':group==='medio'?'fgb':'',active:true};
  if(!canPick(draft)){setError('O campo ficaria muito longo. Reduza o texto antes de adicionar.');return}
  if(!operation.current||operation.current.label!==label)operation.current={label,id:crypto.randomUUID(),operationId:crypto.randomUUID()};
  const {id,operationId}=operation.current;
  pending.current=true;setSaving(true);setError('');
  try{
   const saved=await post('/api/options',{id,operationId,group,area,label,active:true,expectedRevision:0});
   onSaved(saved);
   pending.current=false;apply(saved);
  }catch(e){setError(e?.error==='validation_error'?'Confira o nome; essa opção pode já existir. Seus dados continuam aqui.':'Não foi possível confirmar a gravação. Seus dados continuam aqui; tente novamente.')}
  finally{pending.current=false;setSaving(false)}
 }
 return <><button ref={origin} type="button" className="catalog-inline-link" aria-label={'Buscar / adicionar '+label} disabled={disabled} onClick={show}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg> Buscar / adicionar</button>{createPortal(<dialog ref={dialog} className="catalog-picker" aria-label={'Escolher opção — '+catalogNames[group]} onCancel={e=>{e.preventDefault();close()}} onClose={()=>focus.current?.focus()} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close();return}if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();if(e.target.id===uid+'-new')add()}}}>
 <h2 id={uid+'-title'}>{catalogNames[group]}</h2>
 <div className="field"><label htmlFor={uid+'-query'}>Pesquisar na lista</label><input ref={queryInput} id={uid+'-query'} type="search" value={query} disabled={saving} onChange={e=>setQuery(e.target.value)}/></div>
 <div className="catalog-picker-choices">{visible.length?visible.map(o=><button type="button" key={o.id} className="secondary muted-button" disabled={saving} onClick={()=>apply(o)}>{o.label}</button>):<p className="help">Nenhuma opção encontrada.</p>}</div>
 <div className="field"><label htmlFor={uid+'-new'}>Adicionar opção personalizada</label><input id={uid+'-new'} maxLength={100} value={name} disabled={saving} onChange={e=>{setName(e.target.value);setError('')}}/></div>
 {error&&<p className="error" role="alert">{error}</p>}
 <div className="actions"><button type="button" className="secondary muted-button" disabled={saving} onClick={()=>close()}>Cancelar</button><button type="button" className="primary" disabled={saving} onClick={add}>{saving?'Salvando…':'Adicionar e selecionar'}</button></div>
 </dialog>,document.body)}</>
}
