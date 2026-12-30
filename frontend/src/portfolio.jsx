import React,{useState} from 'react';
import {isPortfolioCategory,isPortfolioObservation} from '../../src/modules/acompanhamento/portfolio-catalog.mjs';
import {newId,scopeOf,yearDate,fmtDate,Field,FieldError,Empty,Badge,useAction} from './acomp-common.jsx';

export function PortfolioPane({s,enrollment,range,observations,options,post,onBusy,onDirty,dirty,reload,onDocument}){
 const categories=options.filter(o=>o.active&&o.group==='observationKinds'&&isPortfolioCategory(o.id,o.label));
 const [date,setDate]=useState(()=>yearDate(s)>=range.from&&yearDate(s)<=range.to?yearDate(s):range.from);
 const [category,setCategory]=useState(categories[0]?.id??''),[recordId,setRecordId]=useState(newId),[content,setContent]=useState('');
 const act=useAction(post,onBusy),rows=observations.filter(isPortfolioObservation);
 const selected=categories.some(c=>c.id===category)?category:categories[0]?.id??'';
 function edit(fn,value){fn(value);onDirty(true)}
 async function save(e){e.preventDefault();if(!selected||!content.trim()||date<range.from||date>range.to)return;
  await act.execute('/api/followup',{action:'saveObservation',...scopeOf(s),recordId,expectedRevision:0,enrollmentId:enrollment,date,categoryId:selected,content},{after:()=>{setRecordId(newId());setContent('');onDirty(false);reload()},success:'Registro de portfólio guardado.'});
 }
 return <div className="acomp-columns">
 <section className="panel"><div className="section-tools"><h2>Portfólio pedagógico</h2><Badge>{rows.length} registros</Badge></div><p>Produções, expressões e vivências observadas neste período, sem notas ou classificação.</p>
 {rows.length?<ul className="option-list">{rows.map(r=><li key={r.id}><div><Badge>{r.categoryLabel} · {fmtDate(r.date)}</Badge><p className="report-text">{r.content}</p></div></li>)}</ul>:<Empty>Nenhum registro de portfólio no recorte.</Empty>}
 <div className="actions"><button type="button" className="secondary" disabled={dirty||act.busy} onClick={()=>onDocument('portfolio')}>Preparar portfólio</button><button type="button" className="secondary" disabled={dirty||act.busy} onClick={()=>onDocument('family_note')}>Preparar comunicado à família</button></div>
 <p className="help">Documentos revisáveis. Não há envio automático nem uso de IA sobre registros individuais.</p></section>
 <form className="panel stack-form" onSubmit={save}><h2>Registrar uma experiência</h2><Field id="portfolio-date" label="Data da experiência" type="date" value={date} min={range.from} max={range.to} onChange={v=>edit(setDate,v)}/>
 <Field id="portfolio-kind" label="Tipo de registro" value={selected} onChange={v=>edit(setCategory,v)}>{categories.length?categories.map(c=><option value={c.id} key={c.id}>{c.label}</option>):<option value="">Nenhuma categoria ativa</option>}</Field>
 <div className="field"><label htmlFor="portfolio-content">Descrição observada</label><textarea id="portfolio-content" rows={5} maxLength={3000} required value={content} onChange={e=>edit(setContent,e.target.value)}/></div>
 <p className="help">Descreva o que ocorreu e o que foi produzido ou expresso pela criança. Não inclua diagnósticos, dados familiares ou imagens reais neste ensaio.</p>
 <FieldError error={act.error}/>{act.notice&&<p role="status" className="info">{act.notice}</p>}
 <button className="primary" disabled={act.busy||!selected||!content.trim()||date<range.from||date>range.to}>Guardar no portfólio</button></form></div>
}
