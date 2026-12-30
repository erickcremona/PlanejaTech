import React,{useId,useRef,useState} from 'react';
import {segments,kinds,topics} from '../../src/modules/assistente-externo/catalog.mjs';

export function ChatGPTSample({post,state,disabled,onBusy,onState}){
 const prefix=useId(),running=useRef(false);
 const [segment,setSegment]=useState('fundamental'),[kind,setKind]=useState('activities'),[topic,setTopic]=useState('general'),[quote,setQuote]=useState(null),[confirmed,setConfirmed]=useState(false),[credits,setCredits]=useState(false),[attempted,setAttempted]=useState(false),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const done=attempted||state.sampleAttempted,off=disabled||busy;
 function reset(){setQuote(null);setConfirmed(false);setCredits(false);setError('')}
 async function work(payload,after){if(off||running.current)return;running.current=true;setBusy(true);onBusy?.(true);setError('');try{const r=await post('/api/chatgptplan',payload);after(r)}catch{if(payload.action==='generateSample'){setAttempted(true);setError('Não foi possível confirmar a resposta. Não repita a chamada nesta sessão. Confira o uso na sua conta.')}else setError('Não foi possível preparar a solicitação. Confira a conta e o modelo selecionados.')}finally{
  if(payload.action==='generateSample'){try{onState(await post('/api/chatgptplan',{action:'inspect'}))}catch{}}
  running.current=false;setBusy(false);onBusy?.(false)}}
 function prepare(){reset();work({action:'prepareSample',segment,kind,topic},setQuote)}
 function generate(){if(!quote||!confirmed||!credits||done)return;setAttempted(true);work({action:'generateSample',quoteToken:quote.quoteToken,confirmed:true,creditsConfirmed:true},r=>{setQuote(null);if(r.status==='completed')setResult(r.text);else setError(r.status==='usage_limit'?'Limite do plano atingido. Confira o uso no ChatGPT.':r.status==='connection_required'?'A conexão ou a autorização precisa ser renovada.':'Não foi possível confirmar uma resposta completa. Confira o uso no ChatGPT antes de tentar em nova sessão.');})}
 return <section className="ai-preview siwc-sample" aria-label="Experimento pedagógico">
 <h3>✦ <span>Experimentar ajuda pedagógica</span></h3>
 <p className="help">{state.mode==='fixture'?'Ensaio simulado, sem consumo real.':'Uma única tentativa real pelo plano, somente com sua confirmação. Não envia dados de professores, alunos ou turmas.'}</p>
 {done?<><p className="info" role="status">{busy?'Tentativa em andamento.':'Tentativa encerrada nesta sessão.'}</p>{result!==null&&<div className="field"><label htmlFor={prefix+'result'}>Sugestão para revisão</label><textarea id={prefix+'result'} value={result} onChange={e=>setResult(e.target.value)} rows={8}/><p className="help">Revise a sugestão. Nenhum planejamento ou registro foi alterado.</p></div>}</>:<>{state.sharing&&state.models?.some(m=>m.id===state.selectedModel)?<>
 <div className="field"><label htmlFor={prefix+'segment'}>Etapa de ensino do exemplo</label><select id={prefix+'segment'} value={segment} disabled={off} onChange={e=>{const v=e.target.value;setSegment(v);if(v==='infantil'&&['test','rubrics'].includes(kind))setKind('activities');reset()}}>{Object.entries(segments).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></div>
 <div className="field"><label htmlFor={prefix+'kind'}>Tipo de ajuda</label><select id={prefix+'kind'} value={kind} disabled={off} onChange={e=>{setKind(e.target.value);reset()}}>{Object.entries(kinds).filter(([v])=>segment!=='infantil'||!['test','rubrics'].includes(v)).map(([v,k])=><option key={v} value={v}>{k.label}</option>)}</select></div>
 <div className="field"><label htmlFor={prefix+'topic'}>Tema do exemplo</label><select id={prefix+'topic'} value={topic} disabled={off} onChange={e=>{setTopic(e.target.value);reset()}}>{Object.entries(topics).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></div>
 {!quote?<button className="secondary" type="button" disabled={off} onClick={prepare}>Conferir solicitação</button>:<>
 <p className="info">Modelo: {quote.model}. A solicitação expira em 5 minutos e não será reenviada automaticamente.</p>
 <div className="field"><label htmlFor={prefix+'prompt'}>Mensagem exata enviada ao ChatGPT</label><textarea id={prefix+'prompt'} value={quote.prompt} rows={6} readOnly/></div>
 <label className="check-row"><input type="checkbox" checked={confirmed} disabled={off} onChange={e=>setConfirmed(e.target.checked)}/> Conferi a solicitação e autorizo uma tentativa</label>
 <label className="check-row"><input type="checkbox" checked={credits} disabled={off} onChange={e=>setCredits(e.target.checked)}/> Conferi que os créditos adicionais estão desativados na conta ChatGPT</label>
 <p className="help">Para usar somente a franquia, deixe créditos adicionais desativados na conta. Não há troca automática para cobrança por chave.</p>
 <div className="actions"><button className="primary" type="button" disabled={off||!confirmed||!credits} onClick={generate}>Gerar exemplo pelo plano</button><button className="secondary" type="button" disabled={off} onClick={reset}>Cancelar prévia</button></div></>}
 </>:<p className="help">Conecte a conta, autorize o plano e selecione um modelo para continuar.</p>}</>}
 {busy&&<p role="status" className="help">Aguarde… não feche esta tela.</p>}{error&&<p role="alert" className="error">{error}</p>}
 </section>
}
