import {createHash} from 'node:crypto';
import {appMigrations,openDatabase,runTransaction,storageProblem as problem} from '../../runtime/database.mjs';
import {catalogNames,catalogKey} from './essential-catalogs.mjs';
import {areas} from './segmentos.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&(uuid.test(v)||/^seed-[a-z0-9-]{1,160}$/.test(v));
const invalid=field=>{throw problem('validation_error',field)};
function clean(v,field){if(typeof v!=='string'||/[\u0000-\u001f\u007f-\u009f]/u.test(v)||!v.isWellFormed())invalid(field);const s=v.trim().normalize('NFC');if(!s||[...s].length>120)invalid(field);return s;}
const result=row=>({id:row.id,group:row.group_id,label:row.label,area:row.area,kind:row.kind,active:!!row.active,revision:row.revision,seed:!!row.seed,origin:row.seed?'initial':'custom',seedVersion:row.seed_version});
export function selectedOption(db,{group,label,id}){
 if(id!==undefined&&!validId(id))invalid('subjectName');
 const row=id===undefined?db.prepare('SELECT * FROM essential_options WHERE group_id=? AND label_key=? AND active=1').get(group,catalogKey(label)):db.prepare('SELECT * FROM essential_options WHERE id=? AND group_id=? AND active=1').get(id,group);
 if(!row||catalogKey(row.label)!==catalogKey(label))invalid('subjectName');
 return result(row);
}
export function openEssentialStore(dataDirectory){
 const db=openDatabase(dataDirectory,{migrations:appMigrations});
 return {
  list(){return db.prepare('SELECT * FROM essential_options ORDER BY group_id,label_key,id').all().map(result);},
  save(input){
   if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['operationId','id','group','expectedRevision','label','active','area'].includes(k)))invalid('input');
   const {operationId:rawOperationId,id,group,expectedRevision,active,area=''}=input;
   if(typeof rawOperationId!=='string'||!uuid.test(rawOperationId))invalid('operationId');
   const operationId=rawOperationId.toLowerCase();
   if(!validId(id)||!Object.hasOwn(catalogNames,group)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER||typeof active!=='boolean')invalid('input');
   if(typeof area!=='string'||(group==='medio'?!Object.hasOwn(areas,area):area!==''))invalid('area');
   const label=clean(input.label,'label'),labelKey=catalogKey(label);
   const hash=createHash('sha256').update(JSON.stringify({id,group,expectedRevision,label,active,area})).digest('hex');
   return runTransaction(db,()=>{
    const previous=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get('saveEssentialOption',operationId);
    if(previous){if(previous.payload_hash!==hash)throw problem('operation_conflict');return JSON.parse(previous.result_json);}
    const current=db.prepare('SELECT * FROM essential_options WHERE id=?').get(id);
    if((current?.revision??0)!==expectedRevision||current&&current.group_id!==group||current&&current.area!==area)throw problem('operation_conflict');
    if(!current&&!uuid.test(id))invalid('id');
    if(db.prepare('SELECT id FROM essential_options WHERE group_id=? AND label_key=? AND id<>?').get(group,labelKey,id))invalid('label');
    const revision=expectedRevision+1,kind=current?.kind??(group==='medio'?'fgb':group==='periods'?'outro':'');
    db.prepare('INSERT INTO essential_options(id,group_id,label,label_key,area,kind,active,revision,seed,seed_version) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,label_key=excluded.label_key,active=excluded.active,revision=excluded.revision')
      .run(id,group,label,labelKey,area,kind,Number(active),revision,current?.seed??0,current?.seed_version??null);
    const saved=result(db.prepare('SELECT * FROM essential_options WHERE id=?').get(id));
    db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run('saveEssentialOption',operationId,hash,JSON.stringify(saved));return saved;
   });
  },
  close(){db.close();}
 };
}
