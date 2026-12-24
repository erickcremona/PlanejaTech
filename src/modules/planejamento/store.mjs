import {createHash} from 'node:crypto';
import {appMigrations,openDatabase,runTransaction,storageProblem as problem} from '../../runtime/database.mjs';
import {unavailableCatalog} from '../curriculo/catalogo.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid=field=>{throw problem('validation_error',field)};
const id=(v,f)=>typeof v==='string'&&uuid.test(v)?v.toLowerCase():invalid(f);
const text=(v,f,required=false,max=1400)=>{if(typeof v!=='string'||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v))invalid(f);const s=v.trim().normalize('NFC');if((required&&!s)||[...s].length>max)invalid(f);return s;};
const date=(v,f,required)=>{if(v===''&&!required)return '';if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number(v.slice(0,4))<1900||Number(v.slice(0,4))>2200)invalid(f);const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)invalid(f);return v;};
function base(input,fields){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!fields.includes(k)&&!['id','operationId','expectedRevision','status'].includes(k)))invalid('input');
 if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=Number.MAX_SAFE_INTEGER||!['draft','saved'].includes(input.status))invalid('revision');
 return {id:id(input.id,'id'),operationId:id(input.operationId,'operationId'),expectedRevision:input.expectedRevision,status:input.status};
}
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const parsed=row=>({...JSON.parse(row.payload_json),id:row.id,revision:row.revision,status:row.status});
export function openPlanningStore(dataDirectory,{catalog=unavailableCatalog(),enforceCatalog=false}={}){
 const db=openDatabase(dataDirectory,{migrations:appMigrations});
 function save(action,input,normalize,work){
  const {operationId,expectedRevision,...payload}=normalize(input),hash=digest({expectedRevision,...payload});
  return runTransaction(db,()=>{
   const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get(action,operationId);
   if(previous){if(previous.payload_hash!==hash)throw problem('operation_conflict');return JSON.parse(previous.result_json);}
   const result=work(payload,expectedRevision);
   db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run(action,operationId,hash,JSON.stringify(result));
   return result;
  });
 }
 function normalizePeriod(input){
  const b=base(input,['classId','subjectId','periodicity','periodicityCatalogId','startDate','endDate','objective','content','skillId']),saved=b.status==='saved';
  if(!['semanal','mensal','bimestral','trimestral','semestral','outro',''].includes(input.periodicity)||saved&&!input.periodicity)invalid('periodicity');
  const startDate=date(input.startDate,'startDate',saved),endDate=date(input.endDate,'endDate',saved);
  if(saved&&startDate>endDate)invalid('endDate');
  const skillId=input.skillId===null?null:text(input.skillId,'skillId',true,100);
  return {...b,classId:id(input.classId,'classId'),subjectId:id(input.subjectId,'subjectId'),periodicity:input.periodicity,...(input.periodicityCatalogId!==undefined?{periodicityCatalogId:input.periodicityCatalogId===null?null:text(input.periodicityCatalogId,'periodicity',true,165)}:{}),startDate,endDate,objective:text(input.objective,'objective',saved),content:text(input.content,'content',saved),skillId};
 }
 function normalizeLesson(input){
  const b=base(input,['periodId','title','date','duration','objective','content','methodology','activities','resources','assessment']),saved=b.status==='saved';
  if(input.duration!==null){if(!Number.isInteger(input.duration)||input.duration<1||input.duration>1440)invalid('duration');}
  return {...b,periodId:id(input.periodId,'periodId'),title:text(input.title,'title',saved,160),date:date(input.date,'date',saved),duration:input.duration,objective:text(input.objective,'objective',saved),content:text(input.content,'content',saved),methodology:text(input.methodology,'methodology',saved),activities:text(input.activities,'activities',saved),resources:text(input.resources,'resources',saved),assessment:text(input.assessment,'assessment',saved)};
 }
 function existing(table,payload,expected){
  // Only internal constants reach this SQL identifier.
  const row=db.prepare('SELECT * FROM '+table+' WHERE id=?').get(payload.id);
  if((!row&&expected!==0)||(row&&row.revision!==expected))throw problem('operation_conflict');
  return row;
 }
 return {
  savePeriod(input){return save('savePeriod',input,normalizePeriod,(p,expected)=>{
   const cls=db.prepare('SELECT c.segment,cs.catalog_id,s.name AS subject_snapshot FROM class_subjects cs JOIN classes c ON c.id=cs.class_id JOIN subjects s ON s.id=cs.subject_id WHERE cs.class_id=? AND cs.subject_id=?').get(p.classId,p.subjectId);
   if(!cls)invalid('classId');
   if(p.periodicity==='semanal'&&cls.segment!=='infantil')invalid('periodicity');
   const prev=existing('periods',p,expected);if(prev&&(prev.class_id!==p.classId||prev.subject_id!==p.subjectId))throw problem('operation_conflict');
   if(prev?.status==='saved'&&p.status==='draft')invalid('status');
   if(enforceCatalog){
    if(!prev){const current=cls.catalog_id?db.prepare("SELECT label,active FROM essential_options WHERE id=? AND group_id=?").get(cls.catalog_id,cls.segment):null;if(!current||!current.active||current.label.normalize('NFC').toLocaleLowerCase('pt-BR')!==cls.subject_snapshot.normalize('NFC').toLocaleLowerCase('pt-BR'))invalid('subjectId');}
    const old=prev?parsed(prev):null;
    if(!p.periodicity){if(p.periodicityCatalogId)invalid('periodicity');}
    else if(old?.periodicity===p.periodicity&&(old.periodicityCatalogId??null)===(p.periodicityCatalogId??null)){if(old.periodicityCatalogId)p={...p,periodicityCatalogId:old.periodicityCatalogId,periodicityLabel:old.periodicityLabel};}
    else{
     const selectedId=p.periodicityCatalogId??'seed-periods-'+p.periodicity;
     const option=db.prepare("SELECT id,label,kind FROM essential_options WHERE id=? AND group_id='periods' AND active=1").get(selectedId);
     if(!option||option.kind!==p.periodicity)invalid('periodicity');
     p={...p,periodicityCatalogId:option.id,periodicityLabel:option.label};
    }
   }
   const skill=p.skillId===null?null:catalog.lookup(p.skillId);if(p.skillId!==null&&!skill)invalid('skillId');p={...p,skill:skill?{...skill}:null};
   const linked=db.prepare('SELECT payload_json,status FROM lessons WHERE period_id=?').all(p.id);
   if(linked.length&&(p.status!=='saved'||linked.some(r=>{const l=JSON.parse(r.payload_json);return r.status==='saved'&&(l.date<p.startDate||l.date>p.endDate)})))invalid('endDate');
   const result={...p,revision:expected+1};const body=JSON.stringify(p);
   if(prev)db.prepare('UPDATE periods SET revision=?,status=?,payload_json=? WHERE id=?').run(result.revision,p.status,body,p.id);
   else db.prepare('INSERT INTO periods(id,class_id,subject_id,revision,status,payload_json) VALUES(?,?,?,?,?,?)').run(p.id,p.classId,p.subjectId,result.revision,p.status,body);
   return result;
  });},
  saveLesson(input){return save('saveLesson',input,normalizeLesson,(p,expected)=>{
   const parent=db.prepare('SELECT p.*,c.segment FROM periods p JOIN classes c ON c.id=p.class_id WHERE p.id=?').get(p.periodId);
   if(!parent||parent.status!=='saved')invalid('periodId');
   const period=parsed(parent);
   if(p.status==='saved'&&p.duration===null&&parent.segment!=='infantil')invalid('duration');
   if(p.status==='saved'&&(p.date<period.startDate||p.date>period.endDate))invalid('date');
   const prev=existing('lessons',p,expected);if(prev&&prev.period_id!==p.periodId)throw problem('operation_conflict');
   if(prev?.status==='saved'&&p.status==='draft')invalid('status');
   const result={...p,revision:expected+1};const body=JSON.stringify(p);
   if(prev)db.prepare('UPDATE lessons SET revision=?,status=?,payload_json=? WHERE id=?').run(result.revision,p.status,body,p.id);
   else db.prepare('INSERT INTO lessons(id,period_id,revision,status,payload_json) VALUES(?,?,?,?,?)').run(p.id,p.periodId,result.revision,p.status,body);
   return result;
  });},
  listPlans(){let begun=false;try{db.exec('BEGIN');begun=true;const result={periods:db.prepare('SELECT * FROM periods ORDER BY rowid').all().map(parsed),lessons:db.prepare('SELECT * FROM lessons ORDER BY rowid').all().map(parsed)};db.exec('COMMIT');begun=false;return result;}catch{if(begun)try{db.exec('ROLLBACK')}catch{}throw problem();}},
  catalogInfo(){return catalog.info;},
  close(){db.close();}
 };
}
