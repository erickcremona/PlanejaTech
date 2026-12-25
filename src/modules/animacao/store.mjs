import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {assertRevision,conflict,integer,invalid,mutate,readTx,shape,text,uuid} from '../acompanhamento/common.mjs';

const ages=new Set(['infantil-1','infantil-2','infantil-3']);
const backgrounds=new Set(['forest','sky','classroom','garden','sea']);
const characters=new Set(['fox','owl','turtle','bird','butterfly','none']);
const motions=new Set(['still','float','walk','pop']);

// Treat captions as plain text, not markup, media sources or external links.
function plain(value,field,options){
 const result=text(value,field,options);
 if(/<\/?[a-z][^>]*>|<[!?][^>]*>|[a-z][a-z0-9+.-]*:\/\/|(?:^|[^\w])(?:www\.|\/\/[a-z0-9]|javascript:|data:[^\s,]*,|file:|blob:|mailto:|tel:[+0-9])/iu.test(result))invalid(field);
 return result;
}
export function validateAnimationDraft(draft){
 shape(draft,['title','age','scenes']);
 if(!ages.has(draft.age))invalid('age');
 const title=plain(draft.title,'title',{required:true,max:120,multiline:false});
 if(!Array.isArray(draft.scenes)||draft.scenes.length<1||draft.scenes.length>12)invalid('scenes');
 let total=0;
 const scenes=draft.scenes.map(scene=>{
  shape(scene,['text','background','character','motion','duration']);
  if(!backgrounds.has(scene.background))invalid('background');
  if(!characters.has(scene.character))invalid('character');
  if(!motions.has(scene.motion))invalid('motion');
  const duration=integer(scene.duration,'duration',1,15);
  total+=duration;
  return {text:plain(scene.text,'text',{max:220}),background:scene.background,character:scene.character,motion:scene.motion,duration};
 });
 if(total>60)invalid('scenes');
 return {title,age:draft.age,scenes};
}
export function openAnimationStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 const select='SELECT id,revision,reviewed,payload_json AS payload FROM animation_projects';
 const map=row=>({id:row.id,revision:row.revision,reviewed:!!row.reviewed,draft:JSON.parse(row.payload)});
 function get(id){
  const row=db.prepare(select+' WHERE id=?').get(uuid(id,'projectId'));
  if(!row)invalid('projectId');
  return map(row);
 }
 function record(id){
  const value=get(id);
  return {value,receipt:{id,revision:value.revision}};
 }
 function replay(receipt){
  const value=get(receipt.id);
  if(value.revision!==receipt.revision)conflict();
  return value;
 }
 return {handle(input){
  switch(input?.action){
   case 'list':
    shape(input,['action']);return readTx(db,()=>db.prepare(select+' ORDER BY rowid DESC').all().map(map));
   case 'get':
    shape(input,['action','projectId']);return readTx(db,()=>get(input.projectId));
   case 'save': {
    shape(input,['action','operationId','projectId','expectedRevision','draft','confirmed']);
    const draft=validateAnimationDraft(input.draft);
    if(typeof input.confirmed!=='boolean')invalid('confirmed');
    return mutate(db,'animation.save',input,()=>{
     const id=uuid(input.projectId,'projectId'),old=db.prepare(select+' WHERE id=?').get(id);
     assertRevision(old,input.expectedRevision);
     db.prepare('INSERT INTO animation_projects (id,revision,reviewed,payload_json) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,reviewed=excluded.reviewed,payload_json=excluded.payload_json').run(id,input.expectedRevision+1,Number(input.confirmed),JSON.stringify(draft));
     return record(id);
    },replay);
   }
   case 'duplicate': {
    shape(input,['action','operationId','sourceId','sourceRevision','projectId']);
    return mutate(db,'animation.duplicate',input,()=>{
     const source=get(input.sourceId),id=uuid(input.projectId,'projectId');
     assertRevision(source,input.sourceRevision);
     if(db.prepare(select+' WHERE id=?').get(id))conflict();
     let i=1,title;const exists=db.prepare("SELECT 1 FROM animation_projects WHERE json_extract(payload_json,'$.title')=? LIMIT 1");
     do{const suffix=' — cópia'+(i===1?'':' '+i);title=[...source.draft.title].slice(0,120-suffix.length).join('').trimEnd()+suffix;i++}while(exists.get(title));
     db.prepare('INSERT INTO animation_projects (id,revision,reviewed,payload_json) VALUES (?,1,0,?)').run(id,JSON.stringify({...source.draft,title}));
     return record(id);
    },replay);
   }
   default:invalid('action');
  }
 },close(){db.close()}};
}
