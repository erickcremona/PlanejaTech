import React,{useEffect,useRef,useState} from 'react';
import {previewView} from './radar-preview-view.mjs';
const labels={vale_conferir:'Vale conferir',sem_sinal:'Sem sinal neste recorte',inconclusivo:'Inconclusivo',progresso_observado:'Progresso observado',dados_insuficientes:'Dados insuficientes'};
export function RadarPreviewPane({bound,post}){
 const [result,setResult]=useState(null),[error,setError]=useState(false),[loading,setLoading]=useState(false),serial=useRef(0);
 useEffect(()=>()=>{serial.current++},[]);
 async function consult(){
  const n=++serial.current;setResult(null);setError(false);setLoading(true);
  try{const d=await post('/api/bussola/radar-preview',{...bound.scope,objectiveId:bound.criterion.objectiveId,objectiveVersion:bound.criterion.objectiveVersion,rubricId:bound.criterion.rubricId,rubricVersion:bound.criterion.rubricVersion,asOf:bound.asOf,policy:bound.policy,confirmed:true});const model=previewView(d,bound);if(n===serial.current)setResult(model)}catch{if(n===serial.current)setError(true)}finally{if(n===serial.current)setLoading(false)}
 }
 return <section className="bussola-card bussola-preview" aria-label="Prévia fictícia de indicadores"><div className="bussola-heading"><h2>Onde concentrar atenção</h2><span className="bussola-note">Prévia · fictícia · sem aprovação</span></div>
 <p>Objetivo e critério vinculados no recorte de ensaio. Consulta de {bound.policy.window_days} dias até {bound.asOf.split('-').reverse().join('/')}.</p><p>Critérios do ensaio: pelo menos {bound.policy.min_results} resultados em {bound.policy.min_days} dias distintos, com intervalo total mínimo de {bound.policy.span_days} dias; variação de {bound.policy.delta_pp} pontos percentuais; referência {bound.policy.goal===null?'não definida':bound.policy.goal+'%'}. Não são regras pedagógicas aprovadas.</p>
 <button className="secondary" type="button" onClick={consult} disabled={loading}>Conferir indicadores da prévia</button>
 {loading&&<p role="status">Conferindo vínculos e registros…</p>}{error&&<p role="alert">Não foi possível confirmar os indicadores deste recorte. Nenhum dado foi alterado.</p>}
 {result&&<div aria-label="Indicadores agregados"><p className="bussola-note">Hipótese de conferência pedagógica, não diagnóstico.</p><div className="bussola-counters"><div className="bussola-card"><strong>{result.eligible}</strong><span>Matrículas no recorte</span></div><div className="bussola-card"><strong>{result.analyzable}</strong><span>Séries com evidências suficientes</span></div><div className="bussola-card"><strong>{result.insufficient}</strong><span>Séries sem evidências suficientes</span><small>Não significa dificuldade.</small></div></div>
 <ul className="bussola-preview-categories">{Object.entries(result.categories).map(([k,n])=><li key={k}><span>{labels[k]}</span><strong data-testid={'category-'+k}>{n}</strong></li>)}</ul>
 <div className="bussola-preview-exclusions"><p>Registros válidos: <strong>{result.validEvidence}</strong></p><p>Pendentes: <strong data-testid="pending">{result.pending}</strong> · Ausentes: <strong>{result.absent}</strong> · Dispensados: <strong>{result.exempt}</strong></p><p>Avaliações excluídas do cálculo: <strong data-testid="excluded-assessments">{result.excludedAssessments}</strong></p></div>
 <p>Sem ranking, diagnóstico, ação automática ou comparação entre crianças. Confira o contexto antes de tomar qualquer decisão.</p></div>}
 </section>
}
