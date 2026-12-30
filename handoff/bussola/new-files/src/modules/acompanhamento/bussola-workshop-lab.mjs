// OFF Oficina: deterministic generic illustrative catalog, never a decision
// algorithm. Teacher explicitly picks family and edits/accepts; no student
// data, names, evidence, criterion, free text or network enter catalog matching.
import {createHash} from 'node:crypto';
import {runTransaction} from '../../runtime/database.mjs';
import {shape,invalid,conflict,uuid,integer,text,readTx} from './common.mjs';
import {workshopSourceLab} from './bussola-intervention-lab.mjs';
const cap=128*1024,keys=['action','classId','subjectId','schoolYear','enrollmentId','cycleId','workshopId'];
const fields={propose:['cycleRevision','family','minutes','materials','access'],requestNew:['cycleRevision','family','minutes','materials','access'],accept:['origin','edit'],reject:[]};
const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x,wire=x=>JSON.stringify(canon(x)),sha=x=>createHash('sha256').update(wire(x)).digest('hex'),equal=(a,b)=>wire(a)===wire(b);
const uid=(x,f)=>{if(uuid(x,f)!==x)invalid(f);return x};const str=(x,f,max)=>text(x,f,{required:true,max});
const C=Object.freeze([
 {id:'represent-concrete',family:'representation',minutes:10,materials:['paper'],access:['visual'],title:'Representar ideias',steps:['Desenhar exemplos','Explicar a representação'],check:'Ouvir como a representação foi construída.'},
 {id:'represent-language',family:'representation',minutes:12,materials:['pencil'],access:['visual'],title:'Explicar a estratégia',steps:['Escrever uma explicação','Compartilhar uma alternativa'],check:'Conferir a estratégia, sem classificação automática.'},
 {id:'represent-context',family:'representation',minutes:15,materials:['paper','pencil'],access:['visual'],title:'Experimentar um contexto',steps:['Escolher um contexto','Representar a solução'],check:'Registrar a observação docente.'},
 {id:'play-colors',family:'narrative-play',minutes:10,materials:['paper'],access:['visual'],title:'Explorar imagens e cores',steps:['Oferecer materiais','Acompanhar a exploração'],check:'Descrever como a criança explorou.'},
 {id:'play-lines',family:'narrative-play',minutes:12,materials:['pencil'],access:['visual'],title:'Contar com traços',steps:['Convidar a criar traços','Ouvir o relato'],check:'Registrar a vivência sem nota.'},
 {id:'play-story',family:'narrative-play',minutes:15,materials:['paper','pencil'],access:['visual'],title:'Inventar uma pequena história',steps:['Disponibilizar papel','Convidar a desenhar e narrar'],check:'Observar e documentar a expressão.'}
]);
const catalogSha=sha(C);
function parse(raw){if(typeof raw!=='string'||Buffer.byteLength(raw)>cap)invalid('workshopIntegrity');try{const v=JSON.parse(raw);if(wire(v)!==raw)invalid('workshopIntegrity');return v}catch{invalid('workshopIntegrity')}}
function tags(x,allowed,f){if(!Array.isArray(x)||x.length>allowed.length||new Set(x).size!==x.length||x.some(v=>!allowed.includes(v)))invalid(f);return [...x]}
function options(s,q){const family=s.scope.segment==='infantil'?'narrative-play':'representation';if(q.family!==family)invalid('family');const minutes=integer(q.minutes,'minutes',1,180),materials=tags(q.materials,['paper','pencil','printer','blocks'],'materials'),access=tags(q.access,['visual','auditory','tactile'],'access');return {family,minutes,materials,access,options:C.filter(o=>o.family===family&&o.minutes<=minutes&&o.materials.every(m=>materials.includes(m))&&access.every(a=>o.access.includes(a))).slice(0,3)}}
function material(db,s,id){const r=db.prepare('SELECT id,class_id,subject_id,revision,active,kind,source_id,CASE WHEN length(CAST(title AS BLOB))<=640 THEN title END AS title,CASE WHEN length(CAST(content AS BLOB))<=40000 THEN content END AS content FROM teaching_materials WHERE id=? AND class_id=? AND subject_id=?').get(uid(id,'materialId'),s.classId,s.subjectId);if(!r||r.active!==1||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.title!=='string'||typeof r.content!=='string')invalid('materialUnavailable');return {id:r.id,revision:r.revision,sha256:sha({...r}),source:'catalog'};}
function checkMaterial(db,s,r){if(r===null)return 'manual';try{const now=material(db,s,r.id);return equal(now,{id:r.id,revision:r.revision,sha256:r.sha256,source:r.source})?'available':'requires_review'}catch(e){if(e.code==='validation_error')return 'requires_review';throw e}}
function edit(db,s,v){shape(v,['title','steps','check','material']);if(Object.keys(v).length!==4||!Array.isArray(v.steps)||v.steps.length<1||v.steps.length>12)invalid('edit');const out={title:str(v.title,'title',160),steps:v.steps.map(x=>str(x,'steps',500)),check:str(v.check,'check',500),material:null};if(v.material!==null){shape(v.material,['id','revision','sha256','source','purpose']);if(Object.keys(v.material).length!==5||v.material.source!=='catalog'||checkMaterial(db,s,v.material)!=='available')invalid('materialUnavailable');out.material={...v.material,purpose:str(v.material.purpose,'purpose',160)}}return out}
function history(db,id,rev){const h=db.prepare('SELECT CASE WHEN length(CAST(snapshot_json AS BLOB))<=? THEN snapshot_json END AS snapshot_json,snapshot_sha256 FROM lab_bussola_workshop_history WHERE workshop_id=? AND revision=?').get(cap,id,rev);if(!h)invalid('workshopIntegrity');const r=parse(h.snapshot_json);if(r.id!==id||r.revision!==rev||h.snapshot_sha256!==sha(r))invalid('workshopIntegrity');return r}
function current(db,source,id){const h=db.prepare('SELECT cycle_id,revision,CASE WHEN length(CAST(snapshot_json AS BLOB))<=? THEN snapshot_json END AS snapshot_json,snapshot_sha256 FROM lab_bussola_workshop WHERE id=?').get(cap,id);if(!h||h.cycle_id!==source.cycleId)invalid('workshopId');const r=parse(h.snapshot_json);if(r.id!==id||r.cycleId!==source.cycleId||r.revision!==h.revision||!equal(r.scope,source.scope)||h.snapshot_sha256!==sha(r)||!equal(history(db,id,h.revision),r))invalid('workshopIntegrity');return r}
function receipt(db,op){return db.prepare('SELECT operation_id,workshop_id,revision,CASE WHEN length(CAST(payload_json AS BLOB))<=? THEN payload_json END AS payload_json,payload_sha256,result_sha256,CASE WHEN length(CAST(scope_json AS BLOB))<=8192 THEN scope_json END AS scope_json FROM lab_bussola_workshop_receipt WHERE operation_id=?').get(cap,op)}
const expectedReceipt=(source,q,r)=>({operation_id:q.operationId,workshop_id:r.id,revision:r.revision,payload_json:wire(q),payload_sha256:sha(q),result_sha256:sha(r),scope_json:wire(source.scope)});
function verifyReceipt(db,source,q,r){const a=receipt(db,q.operationId);if(!a||!equal({...a},expectedReceipt(source,q,r))||r.id!==q.workshopId||r.revision!==q.expectedRevision+1||!equal(r.scope,source.scope))invalid('workshopIntegrity')}
function save(db,source,q,r,isNew){const content=wire(r),hash=sha(r);if(Buffer.byteLength(content)>cap||r.revision>128)invalid('workshopQuota');if(isNew)db.prepare('INSERT INTO lab_bussola_workshop VALUES(?,?,?,?,?)').run(r.id,r.cycleId,r.revision,content,hash);else db.prepare('UPDATE lab_bussola_workshop SET revision=?,snapshot_json=?,snapshot_sha256=? WHERE id=?').run(r.revision,content,hash,r.id);db.prepare('INSERT INTO lab_bussola_workshop_history VALUES(?,?,?,?)').run(r.id,r.revision,content,hash);db.prepare('INSERT INTO lab_bussola_workshop_receipt VALUES(?,?,?,?,?,?,?)').run(...Object.values(expectedReceipt(source,q,r)));
 if(!equal(current(db,source,r.id),r)||!equal(history(db,r.id,r.revision),r))invalid('workshopIntegrity');verifyReceipt(db,source,q,r);
}
const sourceMatches=(source,r)=>source.valid&&source.cycleRevision===r.cycleRevision&&source.sourceSha256===r.sourceSha256&&equal(source.criterion,r.criterion)&&source.goal===r.goal;
function viewed(db,source,r){return {...r,sourceStatus:sourceMatches(source,r)?'current':'requires_review',catalogStatus:r.catalogSha256===catalogSha?'current':'requires_review',materialStatus:r.selection?checkMaterial(db,source.scope,r.selection.material):'manual'}}
export function workshopLab(db,q){
 if(q?.action==='list'){shape(q,['action','classId','subjectId','schoolYear','enrollmentId','cycleId']);return readTx(db,()=>{const source=workshopSourceLab(db,q),rows=db.prepare("SELECT CASE WHEN typeof(id)='text' AND length(CAST(id AS BLOB))=36 THEN id END AS id FROM lab_bussola_workshop WHERE cycle_id=? ORDER BY id LIMIT 51").all(source.cycleId);if(rows.length>50)invalid('workshopQuota');let excluded=0;const choices=[];for(const row of rows){try{const w=viewed(db,source,current(db,source,uid(row.id,'workshopId')));choices.push({id:w.id,revision:w.revision,draftStatus:w.draftStatus,sourceStatus:w.sourceStatus});}catch(e){if(!['validation_error','operation_conflict'].includes(e.code))throw e;excluded++}}return {choices,excluded,automaticSelection:false};})}

 if(q?.action==='read'){shape(q,keys);return readTx(db,()=>{const s=workshopSourceLab(db,q);return viewed(db,s,current(db,s,uid(q.workshopId,'workshopId')))})}
 if(q?.action==='inspectMaterial'){shape(q,[...keys,'materialId']);return readTx(db,()=>{const s=workshopSourceLab(db,q);return {reference:material(db,s.scope,q.materialId),contentIncluded:false,studio:{state:'unavailable'}}})}
 if(!Object.hasOwn(fields,q?.action))invalid('action');shape(q,[...keys,'authority','confirmed','operationId','expectedRevision',...fields[q.action]]);if(q.authority!=='local_teacher'||q.confirmed!==true)invalid('authority');const id=uid(q.workshopId,'workshopId'),op=uid(q.operationId,'operationId');integer(q.expectedRevision,'expectedRevision',0,127);
 return runTransaction(db,()=>{
  const s=workshopSourceLab(db,q),old=receipt(db,op);if(old){if(old.payload_json!==wire(q)||old.payload_sha256!==sha(q))conflict();if(old.workshop_id!==id||old.revision!==q.expectedRevision+1||old.scope_json!==wire(s.scope))invalid('workshopIntegrity');current(db,s,id);const r=history(db,id,old.revision);verifyReceipt(db,s,q,r);return viewed(db,s,r)}
  if(db.prepare('SELECT count(*) n FROM lab_bussola_workshop_receipt').get().n>=10000)invalid('workshopQuota');
  let r,isNew=false;
  if(q.action==='propose'){if(q.expectedRevision!==0||db.prepare('SELECT 1 FROM lab_bussola_workshop WHERE id=?').get(id))conflict();if(!s.valid||s.cycleRevision!==q.cycleRevision)invalid('sourceEvidence');r={id,scope:s.scope,cycleId:s.cycleId,cycleRevision:s.cycleRevision,sourceSha256:s.sourceSha256,goal:s.goal,criterion:s.criterion,revision:1,catalogSha256:catalogSha,selection:null,acceptedHistory:[],manual:true,studio:{state:'unavailable',manualAlternative:true},draftStatus:'open',authority:'declared_local_teacher',identityVerified:false,automaticSelection:false};isNew=true}
  else{r=current(db,s,id);if(r.revision!==q.expectedRevision)conflict();if(!sourceMatches(s,r))invalid('sourceEvidence');if(['requestNew','accept'].includes(q.action)&&r.catalogSha256!==catalogSha)conflict();r.revision++}
  if(q.action==='propose'||q.action==='requestNew'){if(q.cycleRevision!==s.cycleRevision)invalid('sourceEvidence');const d=options(s,q);r.context={family:d.family,minutes:d.minutes,materials:d.materials,access:d.access};r.options=d.options;r.shortfall=3-d.options.length;r.draftStatus='open'}
  else if(q.action==='reject'){if(r.draftStatus!=='open')conflict();r.draftStatus='rejected'}
  else if(q.action==='accept'){if(r.draftStatus!=='open')conflict();if(q.origin!=='manual'&&!r.options.some(x=>x.id===q.origin))invalid('origin');const v=edit(db,s.scope,q.edit);r.selection={origin:q.origin,...v,teacherConfirmed:true,acceptedAtRevision:r.revision};r.acceptedHistory.push(r.selection);r.draftStatus='accepted'}
  save(db,s,q,r,isNew);
  // Same transaction, AFTER final receipt/write readback: authoritative source
  // cycle/current evidence must remain exactly the context used for decision.
  const fresh=workshopSourceLab(db,q);if(!equal(fresh,s)||!sourceMatches(fresh,r))invalid('sourceEvidence');
  // A new explicit material acceptance must still match the exact scope,
  // revision and bytes. Reject/requestNew only preserve older selections and
  // deliberately do not make old stale material current.
  if(q.action==='accept'&&r.selection.material!==null&&checkMaterial(db,fresh.scope,r.selection.material)!=='available')invalid('materialUnavailable');
  return viewed(db,fresh,r)
 });
}
