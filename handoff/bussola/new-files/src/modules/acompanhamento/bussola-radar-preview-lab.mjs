// Narrow prospective CER02 deterministic hypothesis, not a product policy.
// Reference sha fe65e1ac... from prior synthetic Python oracle; no ranking,
// diagnosis, action, automatic intervention or persistent classification.
import {invalid,shape,integer,date} from './common.mjs';
import {createHash} from 'node:crypto';
const fields=['version','status','min_results','min_days','span_days','window_days','delta_pp','goal','fifth_label','oscillation'];
const labels=['vale_conferir','sem_sinal','inconclusivo','progresso_observado','dados_insuficientes'];
const day=d=>Date.parse(d+'T00:00:00Z')/86400000;
const sort=v=>Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(sort(v))).digest('hex');
export function checkedPreviewPolicy(p){
 shape(p,fields);if(Object.keys(p).length!==fields.length||p.status!=='UNAPPROVED_SYNTHETIC_HYPOTHESIS'||p.oscillation!=='opposing_steps_at_least_delta'||typeof p.fifth_label!=='boolean')invalid('previewPolicy');
 integer(p.version,'version',1,1000000);integer(p.min_results,'min_results',2,500);integer(p.min_days,'min_days',2,60);integer(p.span_days,'span_days',1,60);integer(p.window_days,'window_days',1,60);integer(p.delta_pp,'delta_pp',1,100);
 if(p.window_days<p.span_days||p.min_days>p.window_days+1||p.goal!==null&&(!Number.isSafeInteger(p.goal)||p.goal<0||p.goal>100))invalid('previewPolicy');
 return {...p};
}
export function radarPreview({scope,criterion,policy,asOf,members,sources,excludedSources}){
 const p=checkedPreviewPolicy(policy);date(asOf,'asOf');const max=criterion.maxScoreUnits;
 integer(max,'maximum',1,1000000);if(members.length>500||sources.length>5000||excludedSources.length>5000)invalid('periodTooBroad');
 const enrolled=new Map(members.map(m=>[m.enrollmentId,m]));if(enrolled.size!==members.length||new Set(members.map(m=>m.studentId)).size!==members.length||members.some(m=>typeof m.studentId!=='string'||m.studentId.length!==36))invalid('sourceEvidence');
 const obs=new Map(members.map(m=>[m.enrollmentId,[]])),exclusions=Object.create(null),assessmentExclusions=Object.create(null),seen=new Set();let scopedRows=0;
 for(const x of excludedSources)assessmentExclusions[x.reason]=(assessmentExclusions[x.reason]??0)+1;
 for(const r of sources){if(!enrolled.has(r.enrollmentId))continue;
  const key=r.assessmentId+'|'+r.enrollmentId;if(seen.has(key))invalid('sourceEvidence');seen.add(key);if(++scopedRows>5000)invalid('periodTooBroad');
  if(!['recorded','pending','absent','exempt'].includes(r.sourceStatus))invalid('sourceEvidence');
  if(r.sourceStatus!=='recorded'){if(r.observedValue!==null)invalid('sourceEvidence');exclusions[r.sourceStatus]=(exclusions[r.sourceStatus]??0)+1;continue;}
  integer(r.observedValue,'sourceEvidence',0,max);obs.get(r.enrollmentId).push(r);
 }
 const cats=Object.fromEntries(labels.filter(k=>p.fifth_label||k!=='progresso_observado').map(k=>[k,0]));
 let valid=0,sufficient=0,analyzable=0;
 const students=members.map(m=>{
  const rows=obs.get(m.enrollmentId).sort((a,b)=>a.date.localeCompare(b.date)||a.assessmentId.localeCompare(b.assessmentId));
  const values=rows.map(x=>x.observedValue),dates=new Set(rows.map(x=>x.date));valid+=values.length;
  let label='dados_insuficientes',reason;
  if(dates.size!==values.length)reason='multiple_same_day_needs_policy';
  else if(p.goal===null)reason='missing_goal';
  else if(values.length<p.min_results||dates.size<p.min_days||day(rows.at(-1).date)-day(rows[0].date)<p.span_days)reason='minimum_temporal_evidence';
  else{
   analyzable++;sufficient+=values.length;
   // Same exact scale: use integer cross multiplication; percentages are
   // display only, never threshold inputs.
   const delta=p.delta_pp*max,goal=p.goal*max,steps=values.slice(1).map((v,i)=>(v-values[i])*100),change=(values.at(-1)-values[0])*100,highest=Math.max(...values)*100,lowest=Math.min(...values)*100;
   if(steps.some(x=>x>=delta)&&steps.some(x=>x<=-delta)){label='inconclusivo';reason='opposing_steps_hypothesis';}
   else if(change>=delta){if(!p.fifth_label)invalid('taxonomy_unresolved');label='progresso_observado';reason='observed_delta_hypothesis';}
   else if(highest<goal&&change<delta){label='vale_conferir';reason='below_goal_hypothesis';}
   else if(lowest>=goal&&highest-lowest<delta){label='sem_sinal';reason='stable_above_goal_hypothesis';}
   else{label='inconclusivo';reason='other_pattern_needs_review';}
  }
  cats[label]++;
  return {enrollmentId:m.enrollmentId,label,reason,points:rows.map(x=>({id:x.assessmentId,revision:x.revision,date:x.date,original:x.observedValue,percent:x.observedValue*100/max}))};
 });
 const summary={classification:'prospective_preview_unapproved',approved:false,teacher_decision:false,scope,criterion,policy:p,asOf,digest:hash({scope,criterion,policy:p,asOf,members,sources,assessmentExclusions}),eligible:members.length,analyzable,insufficient:members.length-analyzable,valid_evidence:valid,sufficient_series_evidence:sufficient,scoped_rows:scopedRows,categories:cats,exclusions,assessment_exclusions:assessmentExclusions,students,guidance:'Hipótese de conferência pedagógica, não diagnóstico nem aprovação. Não indica domínio ou causa; nenhuma ação foi decidida ou gravada. Registros sem valor e fora do critério não entram no cálculo.'};
 if(Buffer.byteLength(JSON.stringify(summary))>1024*1024)invalid('periodTooBroad');return summary;
}
