// OFF BAP13 fixture preview only; no files, AI, production authority or schema.
import {createHash} from 'node:crypto';
import {shape,uuid,integer,invalid,conflict,readTx,text} from './common.mjs';
import {interventionScopeForReportLab,currentInterventionForReportLab} from './bussola-intervention-lab.mjs';
const keys=['action','classId','subjectId','schoolYear','enrollmentId'];
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const digest=x=>createHash('sha256').update(JSON.stringify(canonical(x))).digest('hex');
const uid=(v,f)=>{if(uuid(v,f)!==v)invalid(f);return v},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const flags={exported:false,externalTransfer:false,causalAttribution:false,automaticAcademicDecision:false,identityVerified:false,reflectionIncluded:false,portfolioIncluded:false};
function source(db,q,cycleId){const {cycle,authorityContextSha256}=currentInterventionForReportLab(db,{...q,cycleId:uid(cycleId,'cycleId')});if(!cycle.sessions.length||cycle.sessions.length>1||!['done','adapted'].includes(cycle.sessions[0].checkin))invalid('actualSession');return {cycle,authorityContextSha256}}
function selection(c,authorityContextSha256){return {id:c.id,revision:c.revision,sha256:digest({binding:'bap13-current-v1',cycle:c,authorityContextSha256})}}
function makeBlocks(c,summary,nextStep){
 const session=c.sessions[0],review=c.teacherReview,mission=c.mission,comparable=c.scope.segment!=='infantil'&&c.reassessment?.comparable===true;
 return [
  {id:'objective',title:'Objetivo registrado',text:c.objectiveText,source:'recorded'},
  {id:'plan',title:'Plano docente',text:c.plan,source:'recorded'},
  {id:'schedule',title:'Planejamento e realização',text:'Previsto: '+(c.scheduled??'Não registrado')+'\nRealizado: '+session.actualDate+' · '+(session.checkin==='adapted'?'Adaptado':'Realizado conforme relato'),source:'recorded'},
  ...(mission?[{id:'mission',title:'Missão registrada',text:'Data prevista: '+mission.due+'\nPassos: '+mission.steps+'\nMaterial: '+mission.material,source:'recorded'}]:[]),
  {id:'session',title:'Observação da sessão',text:session.observation,source:'recorded'},
  {id:'reassessment',title:'Reavaliação',text:c.scope.segment==='infantil'?'Percurso narrativo; sem nota ou comparação.':c.reassessment?(comparable?'Existe reavaliação com critério comparável. Esta prévia não calcula variação nem atribui causa.':'Critérios não comparáveis. Não há conclusão sobre evolução.'):'Ainda não há reavaliação registrada.',source:'recorded'},
  ...(review?[{id:'decision',title:'Decisão docente registrada',text:review.result+'\nJustificativa: '+review.reason+'\nPróxima ação registrada: '+review.nextStep,source:'recorded'}]:[]),
  {id:'summary',title:'Síntese para o relatório',text:summary,source:'teacher_draft'},
  {id:'nextStep',title:'Próxima oportunidade',text:nextStep,source:'teacher_draft'}
 ];
}
export function reportPreviewLab(db,q){
 if(q?.action==='sources'){shape(q,keys);return readTx(db,()=>{const s=interventionScopeForReportLab(db,q),rows=db.prepare("SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id FROM lab_bussola_cycle WHERE class_id=? AND subject_id=? AND enrollment_id=? ORDER BY id LIMIT 51").all(s.classId,s.subjectId,s.enrollmentId);if(rows.length>50)invalid('quota');const sources=[];for(const row of rows){const {cycle:c,authorityContextSha256}=currentInterventionForReportLab(db,{...q,cycleId:uid(row.id,'cycleId')});if(c.sessions.length===0)continue;if(c.sessions.length!==1||!['done','adapted'].includes(c.sessions[0].checkin))invalid('actualSession');sources.push({...selection(c,authorityContextSha256),actualDate:c.sessions[0].actualDate,objective:c.objectiveText})}if(Buffer.byteLength(JSON.stringify(sources))>128*1024)invalid('quota');return {sources,mode:s.segment==='infantil'?'narrative':'planned_observed',...flags}})}
 if(!['preview','review'].includes(q?.action))invalid('action');shape(q,[...keys,'selection','authority','confirmed','summary','nextStep',...(q.action==='review'?['previewDigest']:[])]);if(q.authority!=='local_teacher'||q.confirmed!==true)invalid('authority');shape(q.selection,['id','revision','sha256']);if(Object.keys(q.selection).length!==3||!hex(q.selection.sha256))invalid('selection');uid(q.selection.id,'selection');integer(q.selection.revision,'selection',1,128);
 const summary=text(q.summary,'summary',{required:true,max:1000}),nextStep=text(q.nextStep,'nextStep',{required:true,max:500});
 return readTx(db,()=>{const {cycle:c,authorityContextSha256}=source(db,q,q.selection.id),actual=selection(c,authorityContextSha256);if(actual.revision!==q.selection.revision||actual.sha256!==q.selection.sha256)conflict();const mode=c.scope.segment==='infantil'?'narrative':'planned_observed',comparable=mode!=='narrative'&&c.reassessment?.comparable===true,blocks=makeBlocks(c,summary,nextStep),hash=digest({scope:c.scope,selection:actual,mode,blocks,authority:'declared_local_teacher'});if(q.action==='review'&&(!hex(q.previewDigest)||q.previewDigest!==hash))conflict();const response={mode,comparable,source:actual,blocks,digest:hash,reviewed:q.action==='review',authority:'declared_local_teacher',...flags};if(Buffer.byteLength(JSON.stringify(response))>128*1024)invalid('quota');return response});
}
