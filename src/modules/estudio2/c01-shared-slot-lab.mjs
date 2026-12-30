// OFF fixture-only cross-profile authority. No schema creation, migration or
// production selection. Local slots are transactional projections, not authority.
import {createHash} from 'node:crypto';
import {runTransaction,storageProblem} from '../../runtime/database.mjs';
import {conflict,invalid,uuid} from '../acompanhamento/common.mjs';
import {c01Lab} from './c01-lab-intents.mjs';
import {audioPresentationLab} from './c01-audio-bearing-lab.mjs';
import {btext,optText,optional,boundedOptionalId,boundedIntent,intentCols} from './c01-shared-bounded-lab.mjs';
const MiB=1024*1024,MAX=Number.MAX_SAFE_INTEGER,H=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),isId=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x),isGen=x=>Number.isSafeInteger(x)&&x>=0&&x<=MAX;
const cfg={silent:{slot:'studio_presentation_slot',id:'active_intent_id',intents:'studio_presentation_intents',exports:'studio_presentation_exports',size:'byte_count',status:'presentationIntentStatus',reserve:'reservePresentationIntent',prepare:'prepareReservedPresentation',read:'readReservedPresentation',close:'closePresentationIntent',fence:'fenceEmptyPresentationIntent'},audio:{slot:'lab_audio_presentation_slot',id:'active_id',intents:'lab_audio_presentation_intents',exports:'lab_audio_presentation_outputs',size:'bytes',status:'status',reserve:'reserve',prepare:'prepare',read:'read',close:'close'}};
export function sharedPresentationFixtureLab(db){
 function projection(kind){const c=cfg[kind],rows=db.prepare('SELECT singleton,generation,'+optText(c.id,36,'active_id')+' FROM '+c.slot+' LIMIT 2').all().map(r=>boundedOptionalId(r,'active_id'));if(rows.length!==1||rows[0].singleton!==1||!isGen(rows[0].generation)||!(rows[0].active_id===null||isId(rows[0].active_id)))throw storageProblem();const rowsActive=db.prepare("SELECT "+intentCols(kind)+" FROM "+c.intents+" WHERE status!='closed' LIMIT 2").all().map(r=>boundedIntent(r,kind)),r=rowsActive[0],s=rows[0];if(rowsActive.length!==Number(s.active_id!==null)||r&&(r.id!==s.active_id||r.generation!==s.generation||!['reserved','ready'].includes(r.status)||r.status==='reserved'&&r.export_id!==null||r.status==='ready'&&!isId(r.export_id)))throw storageProblem();const max=db.prepare("SELECT max(generation) n FROM "+c.intents+" WHERE status='closed'").get().n;if(max!==null&&(!isGen(max)||max>=s.generation))throw storageProblem();return {...s}}
 function observe(){intentCount();totals();const rows=db.prepare('SELECT singleton,generation,'+optText('active_profile',8)+','+optText('active_id',36)+' FROM lab_shared_presentation_authority LIMIT 2').all().map(r=>boundedOptionalId(optional(r,'active_profile',x=>['silent','audio'].includes(x)),'active_id')),s=rows[0];if(rows.length!==1||s.singleton!==1||!isGen(s.generation)||!([null,'silent','audio'].includes(s.active_profile))||!(s.active_id===null||isId(s.active_id))||(s.active_profile===null)!==(s.active_id===null))throw storageProblem();
  for(const kind of Object.keys(cfg)){const p=projection(kind);if(p.generation!==s.generation||p.active_id!==(s.active_profile===kind?s.active_id:null))throw storageProblem()}
  if(db.prepare('SELECT 1 FROM studio_presentation_intents a JOIN lab_audio_presentation_intents b ON a.id=b.id OR a.generation=b.generation LIMIT 1').get()||db.prepare('SELECT 1 FROM studio_presentation_exports a JOIN lab_audio_presentation_outputs b ON a.id=b.id LIMIT 1').get())throw storageProblem();
  return {...s}
 }
 const uuidSql=c=>`typeof(${c})='text' AND length(CAST(${c} AS BLOB))=36 AND length(replace(${c},'-',''))=32 AND substr(${c},9,1)='-' AND substr(${c},14,1)='-' AND substr(${c},19,1)='-' AND substr(${c},24,1)='-' AND substr(${c},15,1)='4' AND substr(${c},20,1) GLOB '[89ab]' AND replace(${c},'-','') NOT GLOB '*[^0-9a-f]*'`;
 const hashSql=c=>`typeof(${c})='text' AND length(CAST(${c} AS BLOB))=64 AND ${c} NOT GLOB '*[^0-9a-f]*'`;
 function totals(){let count=0,bytes=0;for(const c of Object.values(cfg)){const r=db.prepare(`SELECT count(*) n,coalesce(sum(length(data)),0) bytes,coalesce(sum(CASE WHEN typeof(data)='blob' AND typeof(${c.size})='integer' AND length(data)=${c.size} AND ${c.size} BETWEEN 1 AND 67108864 AND ${uuidSql('id')} AND ${uuidSql('project_id')} AND ${hashSql('sha256')} AND typeof(revision)='integer' AND revision>0 THEN 0 ELSE 1 END),0) invalid FROM ${c.exports}`).get();if(r.invalid||!Number.isSafeInteger(r.n)||!Number.isSafeInteger(r.bytes))throw storageProblem();count+=r.n;bytes+=r.bytes}if(count>100||bytes>250*MiB)throw storageProblem();return {count,bytes}}
 function intentCount(){let n=0;for(const [kind,c] of Object.entries(cfg)){const r=db.prepare(`SELECT count(*) n,coalesce(sum(CASE WHEN ${uuidSql('id')} AND ${uuidSql('project_id')} AND ${hashSql('choice_sha256')} AND ${hashSql(kind==='silent'?'snapshot_sha256':'source_sha256')} AND typeof(revision)='integer' AND revision>0 AND typeof(generation)='integer' AND generation BETWEEN 0 AND ${MAX} AND status IN ('reserved','ready','closed') AND (export_id IS NULL OR (${uuidSql('export_id')})) AND (status!='reserved' OR export_id IS NULL) AND (status!='ready' OR export_id IS NOT NULL) THEN 0 ELSE 1 END),0) invalid FROM ${c.intents}`).get();if(r.invalid||!Number.isSafeInteger(r.n))throw storageProblem();n+=r.n}if(!Number.isSafeInteger(n)||n>1000)throw storageProblem();return n}
 const hooks={transaction:fn=>fn(),boundedShared:true,beforeReserve(){if(intentCount()>=1000)invalid('presentationIntentQuota')},beforeExport(n){const t=totals();if(!Number.isSafeInteger(n)||n<1||n>64*MiB||t.count>=100||t.bytes+n>250*MiB)invalid('presentationQuota')}};
 observe();
 const engines={silent:c01Lab(db,hooks),audio:audioPresentationLab(db,hooks)};
 function row(kind,id){return boundedIntent(db.prepare('SELECT '+intentCols(kind)+' FROM '+cfg[kind].intents+' WHERE id=?').get(id),kind)}
 function retained(kind,id){if(id===null)return null;const c=cfg[kind];if(!isId(id))throw storageProblem();const r=db.prepare('SELECT '+btext('id',36)+','+btext('project_id',36)+',revision,'+btext('sha256',64)+','+c.size+' AS bytes,length(data) AS actual,typeof(data) AS storage FROM '+c.exports+' WHERE id=?').get(id);if(!r||r.id!==id||r.storage!=='blob'||r.actual!==r.bytes||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>64*MiB||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256))throw storageProblem();const h=createHash('sha256'),get=db.prepare('SELECT substr(data,?,?) AS data FROM '+c.exports+' WHERE id=?');for(let o=0;o<r.bytes;o+=128*1024){const n=Math.min(128*1024,r.bytes-o),b=get.get(o+1,n,id)?.data;if(!(b instanceof Uint8Array)||b.length!==n)throw storageProblem();h.update(b)}if(h.digest('hex')!==r.sha256)throw storageProblem();return H(r)}
 function handle(kind,q){return runTransaction(db,()=>{
  const s=observe(),initialTotals=totals(),initialCount=intentCount(),c=cfg[kind],other=kind==='silent'?'audio':'silent',a=q?.action;
  if(![c.status,c.reserve,c.prepare,c.read,c.close,...(c.fence?[c.fence]:[])].includes(a))invalid('action');
  const old=a===c.close&&isId(q.intentId)?row(kind,q.intentId):null,oldClose=old?.status==='closed'&&old.generation===q.expectedGeneration;
  if(s.active_profile!==null&&s.active_profile!==kind&&!oldClose)conflict();
  if(a===c.reserve&&isId(q.intentId)&&row(other,q.intentId))conflict();
  const active=s.active_profile===kind?row(kind,s.active_id):null;
  const retainedId=active?.status==='ready'?active.export_id:null,retainedBefore=retained(kind,retainedId);
  const result=engines[kind].handle(q);let next={...s};
  if(a===c.reserve&&s.active_id===null)next={...s,active_profile:kind,active_id:q.intentId};
  if(a===c.close&&!oldClose||a===c.fence)next={...s,generation:s.generation+1,active_profile:null,active_id:null};
  const expectedProjection={singleton:1,generation:next.generation,active_id:next.active_profile===kind?next.active_id:null};
  if(!eq(projection(kind),expectedProjection))conflict();
  // Advance inactive projection only after the owner engine completed the exact
  // transition, then CAS authoritative row. All writes remain within same tx.
  if(next.generation!==s.generation){const o=cfg[other];if(db.prepare('UPDATE '+o.slot+' SET generation=? WHERE singleton=1 AND generation=? AND '+o.id+' IS NULL').run(next.generation,s.generation).changes!==1)conflict()}
  if(!eq(next,s)&&db.prepare('UPDATE lab_shared_presentation_authority SET generation=?,active_profile=?,active_id=? WHERE singleton=1 AND generation=? AND active_profile IS ? AND active_id IS ?').run(next.generation,next.active_profile,next.active_id,s.generation,s.active_profile,s.active_id).changes!==1)conflict();
  if(!eq(observe(),next)||retained(kind,retainedId)!==retainedBefore)conflict();
  const finalTotals=totals(),finalCount=intentCount(),prepared=a===c.prepare&&active?.status==='reserved';
  if(finalCount!==initialCount+Number(a===c.reserve&&s.active_id===null)||finalTotals.count!==initialTotals.count+Number(prepared)||finalTotals.bytes!==initialTotals.bytes+(prepared?result.manifest?.bytes:0))conflict();
  if(a===c.reserve||a===c.prepare||a===c.status){const reread=engines[kind].handle({action:c.status});if(!eq(reread,result))conflict()}
  if(a===c.close&&!oldClose){const closed=row(kind,s.active_id);if(!active||H(closed)!==H({...active,status:'closed'}))conflict()}
  return result
 })}
 observe();totals();intentCount();
 return {bound:id=>{observe();const v=uuid(id,'exportId');return !!db.prepare('SELECT 1 FROM studio_presentation_intents WHERE export_id=? UNION ALL SELECT 1 FROM lab_audio_presentation_intents WHERE export_id=? LIMIT 1').get(v,v)},handle:q=>handle('silent',q),audioHandle:q=>handle('audio',q)};
}
