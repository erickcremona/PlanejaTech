import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';

const steps=['Turma e disciplina','Plano do período','Planejar aulas'];
const blank=()=>({schoolYear:String(new Date().getFullYear()),segment:'fundamental',grade:'',className:'',subjectName:''});
const subjects=['Matemática','Língua Portuguesa','Ciências','História','Geografia','Arte','Educação Física','Outra'];
const year=new Date().getFullYear();
const years=[...new Set([year-1,year,year+1,year+2,2027])].sort((a,b)=>a-b);
const fields={schoolYear:'Ano letivo',segment:'Segmento de ensino',grade:'Ano / série',className:'Nome da turma',subjectName:'Disciplina'};
async function getJson(path,options={}){
 const response=await fetch(path,{...options,credentials:'same-origin',cache:'no-store'});
 const data=await response.json().catch(()=>({error:'invalid_response'}));
 if(!response.ok)throw data;
 return data;
}
function date(){return new Intl.DateTimeFormat('pt-BR',{dateStyle:'long'}).format(new Date())}
function App(){
 const [section,setSection]=useState('home'),[values,setValues]=useState(blank),[records,setRecords]=useState([]),[selected,setSelected]=useState(null),[csrf,setCsrf]=useState(null),[connecting,setConnecting]=useState(true),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[fieldError,setFieldError]=useState(''),[leave,setLeave]=useState(null);
 const heading=useRef(null),operation=useRef(null),inFlight=useRef(false),dialog=useRef(null),returnFocus=useRef(null);
 useEffect(()=>{heading.current?.focus()},[section,connecting]);
 useEffect(()=>{if(leave)dialog.current?.focus()},[leave]);
 useEffect(()=>{
  let cancelled=false;
  const initial=location.hash.slice(1);
  if(initial)history.replaceState(null,'',location.pathname);
  (async()=>{
   try{
    const session=initial?await getJson('/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:initial})}):await getJson('/session');
    if(cancelled)return;
    const list=await getJson('/api/classes');
    if(cancelled)return;
    setRecords(list);setCsrf(session.csrfToken);
   }catch{if(!cancelled)setError('Não foi possível iniciar a sessão. Feche esta janela e abra o PlanejaTech novamente.')}
   finally{if(!cancelled)setConnecting(false);}
  })();
  return ()=>{cancelled=true};
 },[]);
 function change(key,value){
  setValues(v=>({...v,[key]:value}));setDirty(true);setError('');setFieldError('');operation.current=null;
 }
 function guard(action){if(busy)return;if(dirty){returnFocus.current=document.activeElement;setLeave(()=>()=>{setDirty(false);setValues(blank());operation.current=null;action()})}else action();}
 function navigate(next){guard(()=>{setSection(next);setError('');setFieldError('')})}
 function begin(record=null){
  setSelected(record);setValues(record?{schoolYear:String(record.schoolYear),segment:record.segment,grade:String(record.grade),className:record.className,subjectName:record.subjectName}:blank());
  operation.current=null;setDirty(false);setError('');setFieldError('');setSection(record?'period':'class');
 }
 function field(key,options){
  const common={id:key,name:key,value:values[key],onChange:e=>change(key,e.target.value),required:true,disabled:busy,'aria-invalid':fieldError===key?'true':undefined,'aria-describedby':key==='className'?'class-help':undefined};
  return <div className="field"><label htmlFor={key}>{fields[key]}</label>{options?<select {...common}>{options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>:<input {...common} type="text" maxLength={120}/ >}{key==='className'&&<span id="class-help" className="help">Não é necessário cadastrar alunos.</span>}</div>
 }
 async function save(event){
  event.preventDefault();if(inFlight.current||!csrf)return;
  for(const key of Object.keys(fields)){if(!String(values[key]||'').trim()){setFieldError(key);setError('Preencha '+fields[key].toLowerCase()+'.');return;}}
  inFlight.current=true;setBusy(true);setError('');setFieldError('');
  operation.current??=crypto.randomUUID();
  const submitted={operationId:operation.current,schoolYear:Number(values.schoolYear),segment:values.segment,grade:Number(values.grade),className:values.className,subjectName:values.subjectName};
  try{
   const result=await getJson('/api/classes',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(submitted)});
   const list=await getJson('/api/classes');const record=list.find(r=>r.classId===result.classId&&r.subjectId===result.subjectId);
   if(!record)throw {error:'storage_unavailable'};
   setRecords(list);setSelected(record);setDirty(false);operation.current=null;setSection('period');
  }catch(e){
   if(e?.error==='validation_error'){setFieldError(e.field||'');setError('Confira '+(fields[e.field]||'os campos indicados').toLowerCase()+'. Seus dados continuam aqui.');}
   else if(e?.error==='operation_conflict'){setError('Esta operação mudou antes de ser confirmada. Revise os dados antes de tentar novamente.');}
   else setError('Não foi possível confirmar a gravação. Seus dados continuam aqui. Tente novamente.');
  }finally{inFlight.current=false;setBusy(false)}
 }
 function progress(current){return <ol className="steps" aria-label="Progresso da jornada">{steps.map((label,i)=><li key={label} className={i===current?'active':i<current?'done':''} aria-current={i===current?'step':undefined}><span className="number">{i<current?'✓':i+1}</span>{label}</li>)}</ol>}
 const recordText=record=>record.className+' · '+record.subjectName+' · '+record.schoolYear;
 return <><header><div className="brand"><img src="/livro-logo.jpg" alt=""/>PlanejaTech</div><nav aria-label="Menu principal">{[['home','Início'],['plans','Meus planos'],['classes','Turmas'],['settings','Configurações']].map(([id,label])=><button key={id} disabled={connecting||!csrf||busy} aria-current={section===id||id==='home'&&['class','period'].includes(section)?'page':undefined} onClick={()=>navigate(id)}>{label}</button>)}</nav><span className="date">{date()}</span></header>
 <main>
 {connecting?<section className="panel"><h1>Preparando o PlanejaTech</h1><p role="status">Conectando aos seus dados locais…</p></section>:!csrf?<section className="panel"><h1 ref={heading} tabIndex="-1">Não foi possível abrir</h1><p role="alert" className="error">{error}</p></section>:<>
 {leave&&<div ref={dialog} tabIndex="-1" className="discard" role="alertdialog" aria-modal="false" aria-labelledby="leave-title"><h2 id="leave-title">Sair sem salvar?</h2><p>Você tem alterações não salvas. Cancelar mantém o que você digitou.</p><button className="secondary" onClick={()=>{setLeave(null);requestAnimationFrame(()=>returnFocus.current?.focus())}}>Cancelar</button><button className="primary" onClick={()=>{const action=leave;setLeave(null);action()}}>Confirmar saída</button></div>}
 {section==='home'?<><section className="hero"><div><h1 ref={heading} tabIndex="-1">Seu planejamento, passo a passo</h1><p>Organize o período e aproveite o plano nas suas aulas.</p>{progress(0)}</div><img className="hero-art" src="/estudo.jpg" alt=""/></section><section className="panel home"><h2>Comece seu planejamento</h2><p>Cadastre sua turma e disciplina uma vez. Não é necessário cadastrar alunos.</p><div className="actions"><button className="primary" onClick={()=>begin()}>Começar planejamento</button></div></section>
 {records.length>0&&<section className="panel resume"><h2>Turmas registradas</h2><p>Reutilize as informações que já guardou.</p>{records.map(r=><div className="actions" key={r.classId+r.subjectId}><strong>{recordText(r)}</strong><button className="secondary" onClick={()=>begin(r)}>Continuar planejamento</button></div>)}</section>}</>:
 section==='class'?<><section className="hero step-0"><div><h1 ref={heading} tabIndex="-1">Vamos preparar seu planejamento</h1><p>Registre a turma e a disciplina uma vez. Você poderá reutilizar essas informações.</p>{progress(0)}</div><img className="hero-art" src="/estudo.jpg" alt=""/></section><form className="panel" onSubmit={save} noValidate><h2>Turma e disciplina</h2><div className="grid three">{field('schoolYear',years.map(v=>[String(v),String(v)]))}{field('segment',[['fundamental','Ensino Fundamental']])}{field('grade',[['','Selecione…'],...Array.from({length:9},(_,i)=>[String(i+1),(i+1)+'º ano'])])}</div><div className="grid two">{field('className')}{field('subjectName',[['','Selecione…'],...subjects.map(s=>[s,s])])}</div>{error&&<p role="alert" className="error">{error}</p>}<div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>navigate('home')}>Voltar</button><button type="submit" className="primary" disabled={busy}>{busy?'Salvando…':'Salvar e continuar'}</button></div></form></>:
 section==='period'?<><section className="hero step-1"><div><h1 ref={heading} tabIndex="-1">Planeje o período</h1><p>Turma e disciplina já registradas para reaproveitar no planejamento.</p>{progress(1)}</div><img className="hero-art" src="/livros.jpg" alt=""/></section><p className="context">{selected&&recordText(selected)}</p><section className="panel"><h2>Turma e disciplina salvas</h2><p role="status">Registro confirmado neste computador. O formulário de período será disponibilizado no próximo incremento.</p><button className="secondary" onClick={()=>navigate('classes')}>Ver turmas</button></section></>:
 section==='classes'?<section className="panel"><h1 ref={heading} tabIndex="-1">Turmas</h1>{records.length===0?<p>Nenhuma turma cadastrada ainda.</p>:<ul>{records.map(r=><li key={r.classId+r.subjectId}><p>{recordText(r)}</p><button className="secondary" onClick={()=>begin(r)}>Continuar planejamento</button></li>)}</ul>}<button className="primary" onClick={()=>begin()}>Cadastrar turma</button></section>:
 <section className="panel"><h1 ref={heading} tabIndex="-1">{section==='plans'?'Meus planos':'Configurações'}</h1><p>{section==='plans'?'O planejamento do período será disponibilizado no próximo incremento.':'IA desativada. Nenhuma conta externa é necessária.'}</p><button className="secondary" onClick={()=>navigate('home')}>Voltar ao início</button></section>}
 </>}
 </main><footer><span>Dados neste computador</span><span>IA desativada — opcional</span></footer></>;
}
createRoot(document.getElementById('root')).render(<App/>);
