import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {segments,infantFields,areas,itinerary,referenceArea,gradeOptions} from '../../src/modules/curriculo/segmentos.mjs';

const steps=['Turma e disciplina','Plano do período','Planejar aulas'];
const blank=()=>({schoolYear:String(new Date().getFullYear()),segment:'fundamental',grade:'',className:'',subjectName:''});
const subjects=['Matemática','Língua Portuguesa','Ciências','História','Geografia','Arte','Educação Física','Outra'];
const year=new Date().getFullYear(),years=[...new Set([year-1,year,year+1,year+2,2027])].sort((a,b)=>a-b);
const baseFields={schoolYear:'Ano letivo',segment:'Segmento de ensino',grade:'Ano / série',className:'Nome da turma',subjectName:'Disciplina'};
const basePeriodLabels={periodicity:'Periodicidade',startDate:'Data inicial',endDate:'Data final',objective:'Objetivos do período',content:'Conteúdos do período'};
const baseLessonLabels={title:'Título da aula',date:'Data da aula',duration:'Duração (minutos)',objective:'Objetivo da aula',content:'Conteúdo da aula',methodology:'Metodologia',activities:'Atividades',resources:'Recursos',assessment:'Avaliação'};
const periodKinds=[['semanal','Semanal'],['','Selecione…'],['mensal','Mensal'],['bimestral','Bimestral'],['trimestral','Trimestral'],['semestral','Semestral'],['outro','Outro período']];
const formatDate=value=>value?/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('/'):value:'Não definida';
const recordText=r=>r?r.className+' · '+r.subjectName+' · '+r.schoolYear+(' · '+segments.find(([v])=>v===r.segment)?.[1]+' · '+gradeOptions(r.segment).find(([v])=>v===String(r.grade))?.[1]+(r.segment==='medio'?' · '+(r.subjectName.startsWith('Itinerário de aprofundamento')?'IFA':'Formação geral básica')+' · '+referenceArea(r.subjectName):'')):'';
const periodTitle=p=>(p.periodicity?periodKinds.find(x=>x[0]===p.periodicity)?.[1]:'Período')+' · '+formatDate(p.startDate)+' a '+formatDate(p.endDate);
const newPeriod=r=>({id:crypto.randomUUID(),expectedRevision:0,classId:r.classId,subjectId:r.subjectId,periodicity:'',startDate:'',endDate:'',objective:'',content:'',skillId:null});
const editPeriod=p=>({id:p.id,expectedRevision:p.revision,classId:p.classId,subjectId:p.subjectId,periodicity:p.periodicity,startDate:p.startDate,endDate:p.endDate,objective:p.objective,content:p.content,skillId:p.skillId});
const newLesson=p=>({id:crypto.randomUUID(),expectedRevision:0,periodId:p.id,title:'',date:'',duration:'',objective:p.objective,content:p.content,methodology:'',activities:'',resources:'',assessment:''});
const editLesson=l=>({id:l.id,expectedRevision:l.revision,periodId:l.periodId,title:l.title,date:l.date,duration:l.duration===null?'':String(l.duration),objective:l.objective,content:l.content,methodology:l.methodology,activities:l.activities,resources:l.resources,assessment:l.assessment});
// Session storage is scoped to this origin (including port) and browser tab.
// Never send the bearer token automatically to other local HTTP services.
const sessionKey='planejatech.session.v2';
let localSession=null;
const validSession=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
function resumeSession(){try{const value=sessionStorage.getItem(sessionKey);return validSession(value)?value:null}catch{return null}}
function rememberSession(value){localSession=validSession(value)?value:null;try{if(localSession)sessionStorage.setItem(sessionKey,localSession);else sessionStorage.removeItem(sessionKey)}catch{/* Privacy mode can prevent reload; present-tab session still works. */}}
// Only the exact same origin (scheme, host and port) shares this channel.
 // An authenticated tab can hand its ephemeral session to another open tab;
 // no token is placed in localStorage, cookies, URLs, logs or a network call.
 // The server still verifies the bearer, instance and CSRF on every request.
let sessionReady=false;
let sessionChannel=null;
try{
 sessionChannel=new BroadcastChannel('planejatech.session.v2');
 sessionChannel.addEventListener('message',({data})=>{
  if(!sessionReady||!validSession(localSession)||data?.kind!=='session-request'||typeof data.nonce!=='string'||!(/^[a-f0-9-]{36}$/).test(data.nonce))return;
  sessionChannel.postMessage({kind:'session-response',nonce:data.nonce,token:localSession});
 });
}catch{/* Browser may disable the channel; fail closed and ask to reopen. */}
function resumeFromOpenTab(){
 if(!sessionChannel)return Promise.resolve(null);
 return new Promise(resolve=>{
  const nonce=crypto.randomUUID();
  let timer;
  const finish=value=>{clearTimeout(timer);sessionChannel.removeEventListener('message',receive);resolve(value);};
  const receive=({data})=>{if(data?.kind==='session-response'&&data.nonce===nonce&&validSession(data.token))finish(data.token)};
  sessionChannel.addEventListener('message',receive);
  timer=setTimeout(()=>finish(null),1500);
  try{sessionChannel.postMessage({kind:'session-request',nonce})}catch{finish(null)}
 });
}
async function getJson(path,options={}){
 if(!/^\/(?:session|api\/[a-z]+)$/.test(path))throw {error:'invalid_path'};
 const headers=new Headers(options.headers);
 if(localSession&&!(path==='/session'&&options.method==='POST'))headers.set('Authorization','Bearer '+localSession);
 const response=await fetch(path,{...options,headers,credentials:'omit',redirect:'error',cache:'no-store'});
 const data=await response.json().catch(()=>({error:'invalid_response'}));if(!response.ok)throw data;return data;
}
function App(){
 const [section,setSection]=useState('home'),[values,setValues]=useState(blank),[records,setRecords]=useState([]),[selected,setSelected]=useState(null),[csrf,setCsrf]=useState(null),[connecting,setConnecting]=useState(true),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[fieldError,setFieldError]=useState(''),[leave,setLeave]=useState(null);
 const [plans,setPlans]=useState({periods:[],lessons:[]}),[periodForm,setPeriodForm]=useState(null),[chosenPeriod,setChosenPeriod]=useState(null),[lessonForm,setLessonForm]=useState(null),[chosenLesson,setChosenLesson]=useState(null),[notice,setNotice]=useState(''),[plansLoading,setPlansLoading]=useState(false);
 const [mediumType,setMediumType]=useState(''),[mediumArea,setMediumArea]=useState('');
 const activeSegment=section==='class'?values.segment:['period','period-saved','lesson','lesson-saved'].includes(section)?selected?.segment:null;
 const infantil=activeSegment==='infantil';
 const fields={...baseFields,...(values.segment==='infantil'?{grade:'Grupo etário',subjectName:'Campo de experiências'}:values.segment==='medio'?{subjectName:'Componente curricular'}:{})};
 const periodLabels=infantil?{...basePeriodLabels,objective:'Objetivos de aprendizagem e desenvolvimento',content:'Propostas e rotina'}:basePeriodLabels;
 const lessonLabels=infantil?{...baseLessonLabels,title:'Título da vivência',date:'Data da vivência',duration:'Duração (minutos, opcional)',objective:'Objetivos de aprendizagem e desenvolvimento',content:'Propostas e rotina',methodology:'Mediação',activities:'Interações e brincadeiras',resources:'Espaços e materiais',assessment:'Observação e registro pedagógico'}:baseLessonLabels;
 const lessonName=infantil?'vivência':'aula';
 const heading=useRef(null),operation=useRef(null),inFlight=useRef(false),dialog=useRef(null),returnFocus=useRef(null);
 useEffect(()=>{heading.current?.focus()},[section,connecting]);
 useEffect(()=>{if(leave)dialog.current?.querySelector('button')?.focus()},[leave]);
 useEffect(()=>{if(!dirty)return;const handler=e=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',handler);return()=>window.removeEventListener('beforeunload',handler)},[dirty]);
 useEffect(()=>{
  let cancelled=false;const initial=location.hash.slice(1);if(initial)history.replaceState(null,'',location.pathname);
  (async()=>{try{
   sessionReady=false;if(initial)rememberSession(null);else{localSession=resumeSession();if(!localSession)rememberSession(await resumeFromOpenTab());}
   const session=initial?await getJson('/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:initial})}):await getJson('/session');
   if(initial){if(!validSession(session.sessionToken))throw {error:'invalid_response'};rememberSession(session.sessionToken);}
   const [list,stored]=await Promise.all([getJson('/api/classes'),getJson('/api/plans')]);if(cancelled)return;
   sessionReady=true;setRecords(list);setPlans(stored);setCsrf(session.csrfToken);
  }catch{sessionReady=false;rememberSession(null);if(!cancelled)setError('Não foi possível iniciar a sessão. Feche esta janela e abra o PlanejaTech novamente.')}
  finally{if(!cancelled)setConnecting(false)}})();return()=>{cancelled=true};
 },[]);
 useEffect(()=>{
  if(section!=='plans'||!csrf)return;
  let cancelled=false;setPlansLoading(true);
  Promise.all([getJson('/api/classes'),getJson('/api/plans')]).then(([list,stored])=>{if(!cancelled){setRecords(list);setPlans(stored)}}).catch(()=>{if(!cancelled)setError('Não foi possível atualizar os planos. Volte e tente novamente.')}).finally(()=>{if(!cancelled)setPlansLoading(false)});
  return()=>{cancelled=true};
 },[section,csrf]);
 function clear(){setDirty(false);setError('');setFieldError('');setNotice('');operation.current=null}
 function changed(setter,key,value){if(leave||busy)return;setter(v=>({...v,[key]:value}));setDirty(true);setError('');setFieldError('');setNotice('');operation.current=null}
 function guard(action){if(busy||leave)return;if(dirty){returnFocus.current=document.activeElement;setLeave(()=>()=>{clear();action()})}else action()}
 function navigate(next){guard(()=>{clear();setSection(next)})}
 function startClass(record=null){clear();setMediumType('');setMediumArea('');setSelected(record);setValues(record?{schoolYear:String(record.schoolYear),segment:record.segment,grade:String(record.grade),className:record.className,subjectName:record.subjectName}:blank());if(record){setPeriodForm(newPeriod(record));setChosenPeriod(null)}setSection(record?'period':'class')}
 function begin(record=null){guard(()=>startClass(record))}
 function findClass(p){return records.find(r=>r.classId===p.classId&&r.subjectId===p.subjectId)||null}
 function openPeriod(p){guard(()=>{clear();setSelected(findClass(p));setChosenPeriod(p);setPeriodForm(editPeriod(p));setSection(p.status==='saved'?'period-saved':'period')})}
 function startPeriodEdit(p){guard(()=>{clear();setSelected(findClass(p));setPeriodForm(editPeriod(p));setChosenPeriod(p);setSection('period')})}
 function startLesson(p){guard(()=>{clear();setChosenPeriod(p);setSelected(findClass(p));setLessonForm(newLesson(p));setChosenLesson(null);setSection('lesson')})}
 function openLesson(l){guard(()=>{const p=plans.periods.find(x=>x.id===l.periodId);if(!p){setError('Não foi possível localizar o período vinculado.');return}clear();setChosenPeriod(p);setSelected(findClass(p));setChosenLesson(l);setLessonForm(editLesson(l));setSection(l.status==='saved'?'lesson-saved':'lesson')})}
 function cancelLeave(){setLeave(null);requestAnimationFrame(()=>returnFocus.current?.focus())}
 function dialogKey(e){if(e.key==='Escape'){e.preventDefault();cancelLeave();return}if(e.key==='Tab'){const buttons=dialog.current?.querySelectorAll('button');if(!buttons?.length)return;const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}}}
 function changeClass(key,value){if(key==='segment'){setMediumType('');setMediumArea('');changed(setValues,'segment',value);setValues(v=>({...v,grade:'',subjectName:''}));}else changed(setValues,key,value)}
 function mediumReference(){return <><div className="field"><label htmlFor="medium-type">Tipo de planejamento</label><select id="medium-type" value={mediumType} aria-invalid={fieldError==='mediumType'||undefined} disabled={busy} onChange={e=>{setMediumType(e.target.value);setMediumArea('');changed(setValues,'subjectName','')}}><option value="">Selecione…</option><option value="fgb">Formação geral básica (FGB)</option><option value="ifa">Itinerário de aprofundamento (IFA)</option></select></div>{mediumType&&<div className="field"><label htmlFor="medium-area">Área do conhecimento</label><select id="medium-area" value={mediumArea} aria-invalid={fieldError==='mediumArea'||undefined} disabled={busy} onChange={e=>{const area=e.target.value;setMediumArea(area);changed(setValues,'subjectName',mediumType==='ifa'&&area?itinerary(area):'')}}><option value="">Selecione…</option>{Object.keys(areas).map(a=><option key={a}>{a}</option>)}</select></div>}{mediumType==='fgb'&&mediumArea&&field('subjectName',[['','Selecione…'],...areas[mediumArea].map(v=>[v,v])])}{mediumType==='ifa'&&<p className="help">Escolha uma área oferecida pela escola. Indique o projeto local no plano; a oferta varia por rede.</p>}{mediumType&&<p className="help">Nenhuma habilidade BNCC será presumida.</p>}</>}
 function field(key,options){const common={id:key,name:key,value:values[key],onChange:e=>changeClass(key,e.target.value),required:true,disabled:busy||!!leave,'aria-invalid':fieldError===key?'true':undefined,'aria-describedby':key==='className'?'class-help':key==='grade'&&values.segment==='infantil'?'infant-group-help':undefined};return <div className="field"><label htmlFor={key}>{fields[key]}</label>{options?<select {...common}>{options.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>:<input {...common} type="text" maxLength={120}/>}{key==='className'&&<span id="class-help" className="help">Não é necessário cadastrar alunos.</span>}{key==='grade'&&values.segment==='infantil'&&<span id="infant-group-help" className="help">{gradeOptions('infantil').find(([v])=>v===values.grade)?.[1]||'Escolha o grupo etário.'} Grupos etários orientam o planejamento; respeite o desenvolvimento das crianças.</span>}</div>}
 function planField(key,form,setter,labels,{options,type='text',area=false,max=1400}={}){
  const id=section+'-'+key,common={id,name:key,value:form[key]??'',onChange:e=>changed(setter,key,e.target.value),disabled:busy||!!leave,'aria-invalid':fieldError===key?'true':undefined,'aria-describedby':type==='date'?id+'-date-help':undefined};
  return <div className="field"><label htmlFor={id}>{labels[key]}</label>{options?<select {...common}>{options.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>:area?<textarea {...common} rows={2} maxLength={max}/>:<input {...common} type={type} {...(type==='number'?{min:1,max:1440,step:1}:type==='text'?{maxLength:max}:{})}/>}{infantil&&key==='assessment'&&<span className="help">Registre observações pedagógicas, sem nomes de crianças, classificação ou promoção.</span>}{infantil&&key==='duration'&&<span className="help">Duração flexível conforme a rotina e o interesse das crianças.</span>}{type==='date'&&<span id={id+'-date-help'} className="date-help">{form[key]?'Data selecionada: '+formatDate(form[key]):'Use o calendário; a ordem dos campos segue o idioma do navegador.'}</span>}</div>
 }
 function err(e,labels){if(e?.error==='validation_error'){setFieldError(e.field||'');setError('Confira '+(labels[e.field]||'os campos indicados').toLowerCase()+'. Seus dados continuam aqui.')}else if(e?.error==='operation_conflict')setError('Outra alteração foi confirmada ou esta operação mudou. Seus dados continuam aqui. Confira Meus planos antes de tentar novamente.');else setError('Não foi possível confirmar a gravação. Seus dados continuam aqui. Tente novamente.')}
 const post=(path,data)=>getJson(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(data)});
 function operationId(payload){const key=JSON.stringify(payload);if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID()};return operation.current.id}
 async function saveClass(event){event.preventDefault();if(inFlight.current||!csrf||leave)return;
  for(const k of Object.keys(fields)){if(k==='subjectName'&&values.segment==='medio'){if(!mediumType){setFieldError('mediumType');setError('Preencha tipo de planejamento.');return}if(!mediumArea){setFieldError('mediumArea');setError('Preencha área do conhecimento.');return}}if(!String(values[k]||'').trim()){setFieldError(k);setError('Preencha '+fields[k].toLowerCase()+'.');return}}
  inFlight.current=true;setBusy(true);setError('');setFieldError('');
  const submitted={schoolYear:Number(values.schoolYear),segment:values.segment,grade:Number(values.grade),className:values.className,subjectName:values.subjectName};
  try{const result=await post('/api/classes',{...submitted,operationId:operationId(submitted)});const list=await getJson('/api/classes');const record=list.find(r=>r.classId===result.classId&&r.subjectId===result.subjectId);if(!record)throw {error:'storage_unavailable'};setRecords(list);setLeave(null);startClass(record)}catch(e){err(e,fields)}finally{inFlight.current=false;setBusy(false)}
 }
 function upsert(k,record){setPlans(p=>({...p,[k]:[...p[k].filter(x=>x.id!==record.id),record]}))}
 async function savePlanning(kind,status,event){event?.preventDefault();if(inFlight.current||!csrf||leave)return;
  const isPeriod=kind==='period',form=isPeriod?periodForm:lessonForm,labels=isPeriod?periodLabels:lessonLabels;
  if(!form)return;inFlight.current=true;setBusy(true);setError('');setFieldError('');setNotice('');
  const data={...form,status,...(!isPeriod?{duration:form.duration===''?null:Number(form.duration)}:{})};
  try{const result=await post(isPeriod?'/api/periods':'/api/lessons',{...data,operationId:operationId(data)});
   upsert(isPeriod?'periods':'lessons',result);clear();setLeave(null);
   if(isPeriod){setChosenPeriod(result);setPeriodForm(editPeriod(result));if(status==='saved')setSection('period-saved');else setNotice('Rascunho guardado neste computador.')}
   else{setChosenLesson(result);setLessonForm(editLesson(result));if(status==='saved')setSection('lesson-saved');else setNotice('Rascunho guardado neste computador.')}
  }catch(e){err(e,labels)}finally{inFlight.current=false;setBusy(false)}
 }
 function progress(current){return <ol className="steps" aria-label="Progresso da jornada">{(infantil?['Turma e experiências','Plano do período','Planejar vivências']:activeSegment==='medio'?['Turma e referência','Plano do período','Planejar aulas']:steps).map((label,i)=><li key={label} className={i===current?'active':i<current?'done':''} aria-current={i===current?'step':undefined}><span className="number">{i<current?'✓':i+1}</span>{label}</li>)}</ol>}
 const hero=(current,title,description,art)=><section className={'hero step-'+current}><div><h1 ref={heading} tabIndex="-1">{title}</h1><p>{description}</p>{progress(current)}</div><img className="hero-art" src={art} alt=""/></section>;
 const feedback=<>{error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="info">{notice}</p>}</>;
 const actions=(kind,back,label)=><div className="actions"><button className="secondary" type="button" disabled={busy} onClick={back}>Voltar</button>{!(kind==='period'?chosenPeriod?.status==='saved'&&periodForm?.id===chosenPeriod.id:chosenLesson?.status==='saved'&&lessonForm?.id===chosenLesson.id)&&<button className="secondary" type="button" disabled={busy} onClick={e=>savePlanning(kind,'draft',e)}>Guardar rascunho</button>}<button className="primary" type="submit" disabled={busy}>{busy?'Salvando…':label}</button></div>;
 const datesOutsideYear=periodForm&&selected&&[periodForm.startDate,periodForm.endDate].some(value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number(value.slice(0,4))!==selected.schoolYear);
 const renderPeriodForm=()=>periodForm&&<form className="panel" noValidate onSubmit={e=>savePlanning('period','saved',e)}><h2>Plano do período</h2><div className="grid three">{planField('periodicity',periodForm,setPeriodForm,periodLabels,{options:periodKinds.filter(([v])=>infantil||v!=='semanal')})}{planField('startDate',periodForm,setPeriodForm,periodLabels,{type:'date'})}{planField('endDate',periodForm,setPeriodForm,periodLabels,{type:'date'})}</div>{datesOutsideYear&&<p role="status" className="info">As datas informadas incluem um ano diferente do ano letivo {selected.schoolYear}. Confira se isso é intencional; você pode continuar.</p>}<div className="grid two">{planField('objective',periodForm,setPeriodForm,periodLabels,{area:true})}{planField('content',periodForm,setPeriodForm,periodLabels,{area:true})}</div><section className="info" aria-label="Habilidade curricular"><strong>Habilidade BNCC</strong><p>Catálogo BNCC oficial ainda não conferido. Você pode continuar sem selecionar habilidade. Referência curricular pendente.</p></section>{feedback}{actions('period',()=>navigate('classes'),'Salvar período')}</form>;
 const renderLessonForm=()=>lessonForm&&<form className="panel" noValidate onSubmit={e=>savePlanning('lesson','saved',e)}><h2>Plano de {lessonName}</h2><div className="grid lesson">{planField('title',lessonForm,setLessonForm,lessonLabels,{max:160})}{planField('date',lessonForm,setLessonForm,lessonLabels,{type:'date'})}{planField('duration',lessonForm,setLessonForm,lessonLabels,{type:'number'})}</div><div className="grid two">{['objective','content','methodology','activities','resources','assessment'].map(k=><React.Fragment key={k}>{planField(k,lessonForm,setLessonForm,lessonLabels,{area:true})}</React.Fragment>)}</div>{feedback}{actions('lesson',()=>openPeriod(chosenPeriod),'Salvar '+lessonName)}</form>;
 const periodList=ps=>ps.length>0&&<section className="panel"><h2>Períodos guardados</h2>{ps.map(p=><div className="actions" key={p.id}><div><strong>{periodTitle(p)}</strong><p>{recordText(findClass(p))}</p> <span>({p.status==='draft'?'Rascunho':'Salvo'})</span><p>{p.objective||'Sem objetivo definido'}</p></div><button className="secondary" onClick={()=>openPeriod(p)}>{p.status==='draft'?'Retomar período':'Ver período'}</button></div>)}</section>;
 const lessonList=ls=>ls.length>0&&<section className="panel"><h2>Aulas e vivências</h2>{ls.map(l=><div className="actions" key={l.id}><div><strong>{l.title||'Plano sem título'}</strong><p>{recordText(findClass(plans.periods.find(p=>p.id===l.periodId)||{}))}</p><p>{formatDate(l.date)} · {l.status==='draft'?'Rascunho':'Salva'}</p></div><button className="secondary" onClick={()=>openLesson(l)}>{(l.status==='draft'?'Retomar ':'Ver ')+(findClass(plans.periods.find(p=>p.id===l.periodId)||{})?.segment==='infantil'?'vivência':'aula')}</button></div>)}</section>;
 return <><header inert={!!leave}><div className="brand"><img src="/livro-logo.jpg" alt=""/>PlanejaTech</div><nav aria-label="Menu principal">{[['home','Início'],['plans','Meus planos'],['classes','Turmas'],['settings','Configurações']].map(([id,label])=><button key={id} disabled={connecting||!csrf||busy} aria-current={section===id||id==='home'&&['class','period','period-saved','lesson','lesson-saved'].includes(section)?'page':undefined} onClick={()=>navigate(id)}>{label}</button>)}</nav><span className="date">{new Intl.DateTimeFormat('pt-BR',{dateStyle:'long'}).format(new Date())}</span></header>
 {leave&&<div className="modal-overlay"><div ref={dialog} className="discard" role="alertdialog" aria-modal="true" aria-labelledby="leave-title" onKeyDown={dialogKey}><h2 id="leave-title">Sair sem salvar?</h2><p>Você tem alterações não salvas. Cancelar mantém o que você digitou.</p><button className="secondary" onClick={cancelLeave}>Cancelar</button><button className="primary" onClick={()=>{const action=leave;setLeave(null);action();requestAnimationFrame(()=>heading.current?.focus())}}>Confirmar saída</button></div></div>}
 <main inert={!!leave}>
 {connecting?<section className="panel"><h1>Preparando o PlanejaTech</h1><p role="status">Conectando aos seus dados locais…</p></section>:!csrf?<section className="panel"><h1 ref={heading} tabIndex="-1">Não foi possível abrir</h1><p role="alert" className="error">{error}</p></section>:<>
 {section==='home'?<>{hero(0,'Seu planejamento, passo a passo','Organize o período e aproveite o plano nas suas aulas.','/estudo.jpg')}<section className="panel home"><h2>Comece seu planejamento</h2><p>Cadastre sua turma e referência de planejamento uma vez. Não é necessário cadastrar alunos.</p><div className="actions"><button className="primary" onClick={()=>begin()}>Começar planejamento</button></div></section>{records.length>0&&<section className="panel resume"><h2>Turmas registradas</h2><p>Reutilize as informações que já guardou.</p>{records.map(r=><div className="actions" key={r.classId+r.subjectId}><strong>{recordText(r)}</strong><button className="secondary" onClick={()=>begin(r)}>Continuar planejamento</button></div>)}</section>}{(plans.periods.some(p=>p.status==='draft')||plans.lessons.some(l=>l.status==='draft'))&&<section className="panel"><h2>Continue de onde parou</h2><button className="secondary" onClick={()=>navigate('plans')}>Ver rascunhos</button></section>}</>:
 section==='class'?<>{hero(0,'Vamos preparar seu planejamento','Registre a turma e a referência pedagógica uma vez. Você poderá reutilizar essas informações.','/estudo.jpg')}<form className="panel" onSubmit={saveClass} noValidate><h2>{values.segment==='fundamental'?'Turma e disciplina':infantil?'Turma e experiências':'Turma e referência curricular'}</h2><div className="grid three">{field('schoolYear',years.map(v=>[String(v),String(v)]))}{field('segment',segments)}{field('grade',[['','Selecione…'],...(infantil?gradeOptions(values.segment).map(([v,label])=>[v,label.split(' (')[0]]):gradeOptions(values.segment))])}</div><div className="grid two">{field('className')}{values.segment==='medio'?mediumReference():field('subjectName',[['','Selecione…'],...(infantil?infantFields:subjects).map(s=>[s,s])])}</div>{feedback}<div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>navigate('home')}>Voltar</button><button type="submit" className="primary" disabled={busy}>{busy?'Salvando…':'Salvar e continuar'}</button></div></form></>:
 section==='period'?<>{hero(1,'Planeje o período','Turma e referência já registradas para reaproveitar no planejamento.','/livros.jpg')}<p className="context">{recordText(selected)}</p><section className="panel"><h2>{selected?.segment==='fundamental'?'Turma e disciplina salvas':'Turma e referência salvas'}</h2><p>Registro confirmado neste computador.</p><button className="secondary" onClick={()=>navigate('classes')}>Ver turmas</button></section>{renderPeriodForm()}{periodList(plans.periods.filter(p=>p.classId===selected?.classId&&p.subjectId===selected?.subjectId))}</>:
 section==='period-saved'&&chosenPeriod?<>{hero(1,'Planeje o período','Seu plano está disponível para reaproveitar no planejamento.','/livros.jpg')}<p className="context">{recordText(selected)}</p><section className="panel success"><h2>Plano do período salvo</h2><p role="status">Registro confirmado neste computador.</p><dl><dt>Período</dt><dd>{periodTitle(chosenPeriod)}</dd><dt>{infantil?periodLabels.objective:'Objetivos'}</dt><dd>{chosenPeriod.objective}</dd><dt>{infantil?periodLabels.content:'Conteúdos'}</dt><dd>{chosenPeriod.content}</dd><dt>Habilidade curricular</dt><dd>{chosenPeriod.skill?.text||'Não selecionada — referência pendente'}</dd></dl><div className="actions"><button className="secondary" onClick={()=>startPeriodEdit(chosenPeriod)}>Editar período</button><button className="primary" onClick={()=>startLesson(chosenPeriod)}>Planejar {lessonName}</button></div></section>{lessonList(plans.lessons.filter(l=>l.periodId===chosenPeriod.id))}</>:
 section==='lesson'?<>{hero(2,'Planeje uma '+lessonName,'Aproveite o plano do período e adapte os objetivos à sua turma.','/livros.jpg')}<p className="context">{recordText(selected)} · {chosenPeriod&&periodTitle(chosenPeriod)}</p>{renderLessonForm()}</>:
 section==='lesson-saved'&&chosenLesson?<>{hero(2,'Seu plano está salvo','Você pode consultar e reaproveitar seu planejamento a qualquer momento.','/livros.jpg')}<p className="context">{recordText(selected)}</p><section className="panel success"><h2>Plano de {lessonName} salvo</h2><p role="status">Registro confirmado neste computador.</p><dl>{Object.entries(lessonLabels).map(([k,label])=><React.Fragment key={k}><dt>{label}</dt><dd>{k==='date'?formatDate(chosenLesson[k]):k==='duration'?chosenLesson[k]===null?'Flexível':chosenLesson[k]+' min':chosenLesson[k]}</dd></React.Fragment>)}</dl><div className="actions"><button className="secondary" onClick={()=>navigate('plans')}>Voltar à lista</button><button className="secondary" onClick={()=>{clear();setLessonForm(editLesson(chosenLesson));setSection('lesson')}}>Editar {lessonName}</button><button className="primary" onClick={()=>startLesson(chosenPeriod)}>Planejar outra {lessonName}</button></div></section></>:
 section==='classes'?<section className="panel"><h1 ref={heading} tabIndex="-1">Turmas</h1>{records.length===0?<p>Nenhuma turma cadastrada ainda.</p>:<ul>{records.map(r=><li key={r.classId+r.subjectId}><p>{recordText(r)}</p><button className="secondary" onClick={()=>begin(r)}>Continuar planejamento</button></li>)}</ul>}<button className="primary" onClick={()=>begin()}>Cadastrar turma</button></section>:
 section==='plans'?<><section className="panel"><h1 ref={heading} tabIndex="-1">Meus planos</h1><p>Consulte seus planejamentos guardados e retome os rascunhos.</p>{plans.periods.length===0&&<p>Nenhum período registrado ainda.</p>}{feedback}<button className="secondary" onClick={()=>navigate('home')}>Voltar ao início</button></section>{plansLoading?<p role="status">Atualizando os planos…</p>:error?null:<>{periodList(plans.periods)}{lessonList(plans.lessons)}</>}</>:
 <section className="panel"><h1 ref={heading} tabIndex="-1">Configurações</h1><p>IA desativada. Nenhuma conta externa é necessária.</p><button className="secondary" onClick={()=>navigate('home')}>Voltar ao início</button></section>}
 </>}
 </main><footer inert={!!leave}><span>Dados neste computador</span><span>IA desativada — opcional</span></footer></>;
}
createRoot(document.getElementById('root')).render(<App/>);
