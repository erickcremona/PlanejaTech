// Candidate local read-only view model; no semantic/diagnostic inference.
const sameScope=(a,b)=>a&&b&&['classId','subjectId','schoolYear','from','to'].every(k=>a[k]===b[k])&&(a.enrollmentId??null)===(b.enrollmentId??null);
const need=x=>{if(!x)throw Error('Resposta do recorte não confirmada.');};
const localStatus={pending:'Pendente',absent:'Ausente',exempt:'Dispensado'};
const num=n=>(n/100).toLocaleString('pt-BR',{maximumFractionDigits:2});
function valueLabel(r){if(r.sourceStatus!=='recorded'){need(Object.hasOwn(localStatus,r.sourceStatus)&&r.observedValue===null);return localStatus[r.sourceStatus]+' — sem valor';}
 if(r.sourceKind==='numeric'){need(Number.isSafeInteger(r.observedValue)&&Number.isSafeInteger(r.sourceMaxScoreUnits)&&r.sourceMaxScoreUnits>0&&r.observedValue>=0&&r.observedValue<=r.sourceMaxScoreUnits);return 'Lançado: '+num(r.observedValue)+' de '+num(r.sourceMaxScoreUnits)}
 if(r.sourceKind==='concept'){need(typeof r.observedValue==='string'&&r.observedValue.length>0&&r.observedValue.length<=170);return 'Conceito lançado — confira o registro de origem'}
 need(r.sourceKind==='task'&&['delivered','not_delivered','in_progress'].includes(r.observedValue));return {delivered:'Tarefa: entregue',not_delivered:'Tarefa: não entregue',in_progress:'Tarefa: em andamento'}[r.observedValue];
}
export function radarModel(data,scope,segment){
 need(sameScope(data?.scope,scope));if(segment==='infantil'){
  need(data.mode==='discovery-narrative-audit'&&Array.isArray(data.narratives)&&data.narratives.length<=5000);
  return {mode:'narrative',rows:data.narratives.map(n=>{need(n&&Object.keys(n).length===5&&['id','enrollmentId','date','revision','content'].every(k=>Object.hasOwn(n,k))&&typeof n.content==='string'&&Number.isSafeInteger(n.revision)&&n.revision>0);return {id:n.id,date:n.date,revision:n.revision,content:n.content};})};
 }
 need(['fundamental','medio'].includes(segment)&&data.mode==='legacy-evidence-audit'&&data.comparability==='insufficient'&&data.objectiveLinkAvailable===false&&Array.isArray(data.eligibleEnrollments)&&Array.isArray(data.evidence)&&data.eligibleEnrollments.length<=500&&data.evidence.length<=5000);
 const ids=new Set(data.eligibleEnrollments.map(e=>e.enrollmentId));need(ids.size===data.eligibleEnrollments.length);
 const actual=new Map(),rows=data.evidence.map(r=>{need(ids.has(r.enrollmentId)&&r.linkStatus==='unlinked'&&r.comparability==='insufficient'&&r.reason==='missing_objective_rubric_version'&&Number.isSafeInteger(r.revision)&&r.revision>0);actual.set(r.enrollmentId,(actual.get(r.enrollmentId)??0)+1);return {key:r.assessmentId+'|'+r.enrollmentId,date:r.date,revision:r.revision,value:valueLabel(r),kind:r.sourceKind,reason:'Objetivo, rubrica e versão não vinculados'}});
 for(const e of data.eligibleEnrollments)need(e.evidenceCount===(actual.get(e.enrollmentId)??0));
 return {mode:'legacy',comparability:'Dados insuficientes para comparar',counts:{records:rows.length,enrollments:ids.size,withoutRecords:data.eligibleEnrollments.filter(e=>e.evidenceCount===0).length},rows};
}
