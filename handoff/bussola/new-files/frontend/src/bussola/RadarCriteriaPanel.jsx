// Disposable, explicit hypothesis preview. No global injection, no approved
// pedagogical defaults, no learner data or automatic selection/decision.
import React,{useEffect,useRef,useState} from 'react';
import {RadarPreviewPane} from './RadarPreviewPane.jsx';
const same=(a,b)=>Object.keys(a??{}).length===3&&['classId','subjectId','schoolYear'].every(k=>a[k]===b[k]);
const plain=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
const keys=(x,ks)=>plain(x)&&Object.keys(x).sort().join('|')===ks.slice().sort().join('|');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const n=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const t=(x,max)=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max;
function catalogView(d,s){
 if(!keys(d,['kind','scope','policyStatus','objectives'])||d.kind!=='criteria_catalog_preview'||d.policyStatus!=='unapproved_hypothesis'||!same(d.scope,s)||!Array.isArray(d.objectives)||d.objectives.length>500)throw Error('catalog');
 const seen=new Set(),rs=new Set(),choices=[];let pending=0,unavailable=0;
 for(const o of d.objectives){
  if(!keys(o,['objectiveId','objectiveVersion','description','criteria','inactiveCriteria'])||!uuid(o.objectiveId)||seen.has(o.objectiveId)||!n(o.objectiveVersion,1,1000000)||!t(o.description,300)||!Array.isArray(o.criteria)||!n(o.inactiveCriteria,0,500))throw Error('catalog');
  seen.add(o.objectiveId);if(!o.criteria.length)pending++;unavailable+=o.inactiveCriteria;
  for(const r of o.criteria){if(!keys(r,['rubricId','rubricVersion','criterion','instrumentId','maxScoreUnits','policySha256'])||!uuid(r.rubricId)||rs.has(r.rubricId)||!n(r.rubricVersion,1,1000000)||!t(r.criterion,300)||!t(r.instrumentId,170)||!n(r.maxScoreUnits,1,1000000)||typeof r.policySha256!=='string'||!/^[a-f0-9]{64}$/.test(r.policySha256))throw Error('catalog');
   rs.add(r.rubricId);choices.push({key:o.objectiveId+'|'+r.rubricId,label:o.description+' — '+r.criterion,criterion:{objectiveId:o.objectiveId,objectiveVersion:o.objectiveVersion,rubricId:r.rubricId,rubricVersion:r.rubricVersion,instrumentId:r.instrumentId,maxScoreUnits:r.maxScoreUnits,policySha256:r.policySha256}})
  }
 }
 if(choices.length+unavailable>500)throw Error('catalog');return {choices,pending,unavailable};
}
const empty={min_results:'',min_days:'',span_days:'',delta_pp:'',goal:''};
export function RadarCriteriaPanel({scope,from,to,post}){
 const [catalog,setCatalog]=useState(null),[attempted,setAttempted]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(false),[key,setKey]=useState(''),[form,setForm]=useState(empty),[fifth,setFifth]=useState(false),[bound,setBound]=useState(null),[formError,setFormError]=useState(false);
 const generation=useRef(0),active=useRef(true);
 async function load(){const seq=++generation.current;setCatalog(null);setKey('');setBound(null);setError(false);setAttempted(true);setLoading(true);
 try{const view=catalogView(await post('/api/bussola/criteria',scope),scope);if(active.current&&seq===generation.current)setCatalog(view)}catch{if(active.current&&seq===generation.current)setError(true)}finally{if(active.current&&seq===generation.current)setLoading(false)}}
 useEffect(()=>{active.current=true;return()=>{active.current=false;generation.current++}},[]);
 const choice=catalog?.choices.find(x=>x.key===key);
 function changed(k,v){setBound(null);setFormError(false);setForm(x=>({...x,[k]:v}))}
 function prepare(e){e.preventDefault();setBound(null);setFormError(false);
  const window_days=(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000,vals={};
  for(const k of ['min_results','min_days','span_days','delta_pp','goal']){if(k==='goal'&&form[k]===''){vals[k]=null;continue}if(!/^\d+$/.test(form[k])){setFormError(true);return;}vals[k]=Number(form[k])}
  if(!choice||!n(window_days,1,60)||!n(vals.min_results,2,500)||!n(vals.min_days,2,60)||!n(vals.span_days,1,window_days)||vals.min_days>window_days+1||!n(vals.delta_pp,1,100)||(vals.goal!==null&&!n(vals.goal,0,100))){setFormError(true);return}
  const policy={version:1,status:'UNAPPROVED_SYNTHETIC_HYPOTHESIS',...vals,window_days,fifth_label:fifth,oscillation:'opposing_steps_at_least_delta'};
  setBound({scope,criterion:choice.criterion,policy,asOf:to});
 }
 const fields=[['min_results','Mínimo de resultados',2,500],['min_days','Mínimo de dias distintos',2,60],['span_days','Intervalo mínimo em dias',1,60],['delta_pp','Variação em pontos percentuais',1,100],['goal','Referência percentual',0,100]];
 return <><section className="bussola-card bussola-preview" aria-label="Critérios do recorte"><h2>Objetivos e critérios</h2><p>Somente vínculos confirmados neste recorte. A análise quantitativa é uma prévia fictícia, não uma regra pedagógica aprovada.</p>
 {loading&&<p role="status">Consultando critérios locais…</p>}{error&&<p role="alert">Não foi possível confirmar os critérios. Nenhum resultado anterior será utilizado.</p>}
 <button className="secondary" type="button" onClick={load} disabled={loading}>{attempted?'Atualizar critérios':'Consultar critérios confirmados'}</button>
 {catalog&&!catalog.choices.length&&<p>Nenhum objetivo e critério disponível para esta prévia. Confira os vínculos antes de continuar.</p>}
 {catalog&&catalog.pending>0&&<p>Objetivos sem critério disponível: {catalog.pending}.</p>}{catalog&&catalog.unavailable>0&&<p>Critérios com instrumento indisponível: {catalog.unavailable}.</p>}
 {catalog&&catalog.choices.length>0&&<form onSubmit={prepare} className="bussola-criteria-form">
 <div className="field"><label htmlFor="bussola-confirmed-criteria">Objetivo e critério confirmados</label><select id="bussola-confirmed-criteria" value={key} onChange={e=>{setKey(e.target.value);setBound(null);setFormError(false)}}><option value="">Selecione explicitamente</option>{catalog.choices.map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select></div>
 {choice&&<><p>Informe parâmetros explícitos para este ensaio, sem valores recomendados. Use um período entre 1 e 60 dias.</p><div className="bussola-criteria-fields">{fields.map(([k,label,min,max])=><div className="field" key={k}><label htmlFor={'hyp-'+k}>{label}</label><input id={'hyp-'+k} type="number" min={min} max={max} step="1" value={form[k]} onChange={e=>changed(k,e.target.value)} required={k!=='goal'}/></div>)}</div>
 <label><input type="checkbox" checked={fifth} onChange={e=>{setFifth(e.target.checked);setBound(null);setFormError(false)}}/> Exibir progresso observado nesta hipótese</label>
 <button className="secondary" type="submit">Preparar prévia fictícia</button></>}
 {formError&&<p role="alert">Confira os parâmetros e o período. Esta etapa não altera registros.</p>}</form>}
 </section>{bound&&<RadarPreviewPane key={JSON.stringify(bound)} bound={bound} post={post}/>}</>
}
