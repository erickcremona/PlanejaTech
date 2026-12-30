import React,{useEffect,useRef,useState} from 'react';
import {AiHelp} from './ai-contextual.jsx';
import {Icon} from './estudio.jsx';
export const newId=()=>crypto.randomUUID();
export const dateKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
export const fmtDate=v=>v?v.split('-').reverse().join('/'):'—';
export const scopeKey=r=>r.classId+'|'+r.subjectId;
export const scopeOf=r=>r?{classId:r.classId,subjectId:r.subjectId}:null;
export const scopeLabel=r=>[r.className,r.subjectName,r.schoolName,r.shiftName].filter(Boolean).join(' · ');
export const yearDate=r=>{const d=dateKey(new Date());return r?.schoolYear===Number(d.slice(0,4))?d:(r?.schoolYear??new Date().getFullYear())+'-01-01'};
export const yearRange=r=>({from:(r?.schoolYear??2027)+'-01-01',to:(r?.schoolYear??2027)+'-12-31'});
export const stateLabel={present:'Presente',absent:'Falta',justified:'Justificada',pending:'Pendente',recorded:'Lançado',exempt:'Dispensado',delivered:'Entregue',not_delivered:'Não entregue',in_progress:'Em andamento',closed:'Fechada',draft:'Em preenchimento',cancelled:'Cancelada',completed:'Concluída',open:'Em andamento'};
export const valueLabel=a=>a.result.status!=='recorded'?stateLabel[a.result.status]:a.kind==='numeric'?String(a.result.value/100).replace('.',',')+'/'+String(a.maxScoreUnits/100).replace('.',','):a.kind==='concept'?a.result.label:stateLabel[a.result.value];
export function scopeItems(records){return [...new Map(records.map(r=>[scopeKey(r),r])).values()]}
export function useScope(records,initial){const items=scopeItems(records);const [key,setKey]=useState(initial??'');const selected=items.find(r=>scopeKey(r)===key)??items[0]??null;return {items,selected,key:selected?scopeKey(selected):'',setKey}}
export function ScopeField({items,selected,onChange,label='Turma',id='acomp-scope',disabled=false}){return <div className="field"><label htmlFor={id}>{label}</label><select id={id} value={selected??''} disabled={disabled||!items.length} onChange={e=>onChange(e.target.value)}>{items.length===0?<option value="">Nenhuma turma cadastrada</option>:items.map(r=><option key={scopeKey(r)} value={scopeKey(r)}>{scopeLabel(r)}</option>)}</select></div>}
export function Field({label,id,value,onChange,type='text',maxLength=160,required=false,disabled=false,area=false,children,hint,...rest}){const props={id,value:value??'',onChange:e=>onChange?.(e.target.value),disabled,required,...rest,...(hint?{'aria-describedby':[rest['aria-describedby'],id+'-hint'].filter(Boolean).join(' ')}:{})};return <div className="field"><span className="field-label-row"><label htmlFor={id}>{label}</label>{area&&<AiHelp label={label} kind={/material|recurso/i.test(label)?'materials':/avalia|observa|registro|relat/i.test(label)?'assessment':'plan'} disabled={disabled}/>}</span>{children?<select {...props}>{children}</select>:area?<textarea {...props} maxLength={maxLength} rows={3}/>:<input {...props} type={type} {...(type==='text'?{maxLength}:{})}/>} {hint&&<small id={id+'-hint'} className="help field-hint">{hint}</small>}</div>}
export function PageTitle({heading,title,description,action}){return <div className="page-heading welcome"><div><span className="eyebrow">Estúdio de planejamento</span><h1 ref={heading} tabIndex={-1}>{title}</h1><p>{description}</p></div>{action}</div>}
export function Empty({children='Nenhum registro neste recorte.'}){return <p className="empty-state">{children}</p>}
export function Tabs({items,active,onChange}){return <div className="studio-tabs" role="group" aria-label="Seções">{items.map(([id,label])=><button key={id} type="button" className="secondary" aria-pressed={active===id} onClick={()=>onChange(id)}>{label}</button>)}</div>}
export function Badge({children,tone=''}){return <span className={'studio-badge '+tone}>{children}</span>}
export function NumberBadge({value}){return <span aria-hidden="true" className="number-badge">{value==null?'—':String(value).padStart(2,'0')}</span>}
export function FieldError({error}){return error?<p className="error" role="alert">{error}</p>:null}
function message(e){if(e?.error==='operation_conflict')return 'Outra alteração foi confirmada ou os dados mudaram. Atualize a prévia ou reabra a tela antes de repetir.';if(e?.error==='profile_required')return 'Cadastre seu perfil antes de continuar.';if(e?.error==='validation_error'){const fields={pending:'Existem registros pendentes. Marque todos os alunos antes de fechar.',overlap:'Já existe um vínculo ou número de chamada neste intervalo.',history:'O intervalo não pode excluir registros pedagógicos já existentes.',kind:'Este tipo de avaliação não é permitido para a etapa.',value:'Resultado incompatível com a escala escolhida.',scope:'Recorte muito amplo; escolha um intervalo menor.',enrollmentId:'Selecione um aluno vinculado à turma.',date:'Confira a data e a vigência da turma.',validFrom:'Confira a data de ingresso no ano letivo.',validTo:'Confira a data de encerramento.',reason:'Informe o motivo da alteração.',confirmed:'Confirme a revisão para concluir.',name:'Informe o nome do aluno.',subjectId:'Confira a turma e o componente.',title:'Informe o título.',marks:'Confira os registros dos alunos elegíveis.'};return fields[e.field]??'Confira os campos. A alteração não foi gravada.'}return 'Não foi possível confirmar a operação. Seus registros guardados não foram alterados.'}
export function useRead(post,path,payload){const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[rev,setRev]=useState(0),[shownKey,setShownKey]=useState('');const stable=useRef(post);stable.current=post;
 const key=payload?JSON.stringify(payload):'';
 useEffect(()=>{let canceled=false;setShownKey(key);if(!key){setData(null);setError('');setLoading(false);return}setData(null);setError('');setLoading(true);
 stable.current(path,JSON.parse(key)).then(v=>{if(!canceled)setData(v)}).catch(e=>{if(!canceled)setError(message(e))}).finally(()=>{if(!canceled)setLoading(false)});return()=>{canceled=true}},[path,key,rev]);
 return {data:shownKey===key?data:null,error:shownKey===key?error:'',loading:shownKey!==key||loading,reload:()=>setRev(x=>x+1),setData};
}
export function useAction(post,onBusy){const [error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');const pending=useRef(false),op=useRef(null);
 async function execute(path,payload,{mutating=true,after,success}={}){
  if(pending.current)return null;pending.current=true;setBusy(true);onBusy?.(true);setError('');setNotice('');
  const key=JSON.stringify({path,payload});if(mutating&&op.current?.key!==key)op.current={key,id:newId()};
  try{const result=await post(path,mutating?{...payload,operationId:op.current.id}:payload);if(after)await after(result);op.current=null;if(success)setNotice(success);return result}catch(e){setError(message(e));return null}finally{pending.current=false;setBusy(false);onBusy?.(false)}
 }
 return {execute,error,busy,notice,setError,setNotice};
}
export function ChartsRing({counts}){const total=Object.values(counts).reduce((a,b)=>a+b,0),pct=total?Math.round(counts.present/total*100):null;let offset=0;
 const colors={present:'#299673',absent:'#bd3656',justified:'#e8ad3b',pending:'#a99abd'};
 return <div className="ring-layout"><svg className="ring" viewBox="0 0 100 100" aria-label={pct===null?'Sem registros de presença':pct+' por cento de presença registrada'} role="img"><circle cx="50" cy="50" r="41" stroke="#e8e2f3" fill="none" strokeWidth="10"/>{Object.entries(counts).map(([k,v])=>{const len=total?v/total*100:0,at=offset;offset+=len;return <circle key={k} cx="50" cy="50" r="41" pathLength="100" stroke={colors[k]} strokeWidth="10" fill="none" strokeDasharray={len+' '+(100-len)} strokeDashoffset={-at} transform="rotate(-90 50 50)"/>})}<text x="50" y="49" textAnchor="middle" fontSize="20" fontWeight="750" fill="#301047">{pct===null?'—':pct+'%'}</text><text x="50" y="64" textAnchor="middle" fontSize="9" fill="#645777">presença</text></svg><dl className="ring-legend">{Object.entries(counts).map(([k,v])=><React.Fragment key={k}><dt>{stateLabel[k]}</dt><dd>{v}</dd></React.Fragment>)}</dl></div>
}
export function DownloadButton({format,disabled,onClick,children}){return <button type="button" className={format==='print'?'primary':'secondary'} disabled={disabled} onClick={onClick}><Icon name="plans"/>{children}</button>}
