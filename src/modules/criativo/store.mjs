import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {assertRevision,conflict,invalid,mutate,readTx,scoped,shape,text,uuid} from '../acompanhamento/common.mjs';
import {creativeAges,allowedKinds,creativeDurations,offlineItem,routineDefaults} from './catalog.mjs';
function metadata(input){
 const {segment,age,duration}=input;
 if(!Object.hasOwn(creativeAges,segment)||!creativeAges[segment].some(([k])=>k===age))invalid('age');
 if(!creativeDurations.some(([k])=>k===duration))invalid('duration');
 return {segment,age,theme:text(input.theme,'theme',{required:true,max:160,multiline:false}),duration};
}
function validateKinds(segment,kinds){
 if(!Array.isArray(kinds)||!kinds.length||kinds.length>6||new Set(kinds).size!==kinds.length||kinds.some(k=>!allowedKinds(segment).some(([id])=>id===k)))invalid('kinds');
}
function artwork(value){
 shape(value,['width','height','pixels']);
 const {width,height,pixels}=value;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>320||height>320||typeof pixels!=='string')invalid('artwork');
 const bytes=width*height*3;
 if(pixels.length!==4*Math.ceil(bytes/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(pixels))invalid('artwork');
 const rgb=Buffer.from(pixels,'base64');
 if(rgb.length!==bytes||rgb.toString('base64')!==pixels)invalid('artwork');
 return {width,height,pixels};
}
function summary(row){return {...row,draft:{...row.draft,items:row.draft.items.map(({artwork,...item})=>item)}}}
function validateDraft(draft){
 shape(draft,['segment','age','theme','duration','origin','items']);
 const meta=metadata(draft);if(draft.origin!=='offline'||!Array.isArray(draft.items))invalid('origin');
 validateKinds(meta.segment,draft.items.map(x=>x?.kind));
 if(draft.items.filter(item=>item?.artwork!==undefined).length>1)invalid('artwork');
 return {...meta,origin:'offline',items:draft.items.map(item=>{shape(item,['kind','title','text','illustration','routineItems','artwork']);if(item.artwork!==undefined&&!['story','art','poster'].includes(item.kind))invalid('artwork');if(item.kind!=='routine'&&item.routineItems!==undefined)invalid('routineItems');if(item.illustration!==undefined&&(!Number.isInteger(item.illustration)||item.illustration<0||item.illustration>5))invalid('illustration');let routineItems;if(item.kind==='routine'){const rows=item.routineItems??routineDefaults();if(!Array.isArray(rows)||rows.length<1||rows.length>16)invalid('routineItems');routineItems=rows.map(row=>{shape(row,['label','icon']);if(!Number.isInteger(row.icon)||row.icon<0||row.icon>7)invalid('icon');return {icon:row.icon,label:text(row.label,'label',{required:true,max:60,multiline:false})}})}return {kind:item.kind,...(item.artwork!==undefined?{artwork:artwork(item.artwork)}:{}),...(routineItems?{routineItems}:{}),...(item.illustration!==undefined?{illustration:item.illustration}:{}),title:text(item.title,'title',{required:true,max:220,multiline:false}),text:text(item.text,'text',{required:true,max:2200})}})};
}
export function openCreativeStore(dir){
 const db=openDatabase(dir,{migrations:appMigrations});
 const select='SELECT id,class_id AS classId,subject_id AS subjectId,revision,reviewed,payload_json AS payload FROM creative_kits';
 const mapped=r=>({id:r.id,scope:r.classId?{classId:r.classId,subjectId:r.subjectId}:null,revision:r.revision,reviewed:!!r.reviewed,draft:JSON.parse(r.payload)});
 function get(id){const row=db.prepare(select+' WHERE id=?').get(uuid(id,'kitId'));if(!row)invalid('kitId');return mapped(row)}
 function record(id){const value=get(id);return {value,receipt:{id,revision:value.revision}}}
 function replay(r){const v=get(r.id);if(v.revision!==r.revision)conflict();return v}
 function scope(input,draft){if(input===null)return null;shape(input,['classId','subjectId']);const s=scoped(db,input);if(s.segment!==draft.segment)invalid('scope');return {classId:s.classId,subjectId:s.subjectId}}
 return {handle(input){
  switch(input?.action){
   case 'compose':{shape(input,['action','segment','age','theme','duration','kinds']);const m=metadata(input);validateKinds(m.segment,input.kinds);return {...m,origin:'offline',items:input.kinds.map(k=>offlineItem(k,m.theme,m.age))}}
   case 'list':shape(input,['action']);return readTx(db,()=>db.prepare(select+' ORDER BY rowid DESC').all().map(r=>summary(mapped(r))));
   case 'get':shape(input,['action','kitId']);return readTx(db,()=>get(input.kitId));
   case 'save':{
    shape(input,['action','operationId','kitId','expectedRevision','scope','draft','confirmed']);const draft=validateDraft(input.draft);if(typeof input.confirmed!=='boolean')invalid('confirmed');
    return mutate(db,'creative.save',input,()=>{const id=uuid(input.kitId,'kitId'),s=scope(input.scope,draft),old=db.prepare(select+' WHERE id=?').get(id);assertRevision(old,input.expectedRevision);
     db.prepare('INSERT INTO creative_kits VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET class_id=excluded.class_id,subject_id=excluded.subject_id,revision=excluded.revision,reviewed=excluded.reviewed,payload_json=excluded.payload_json').run(id,s?.classId??null,s?.subjectId??null,input.expectedRevision+1,Number(input.confirmed),JSON.stringify(draft));return record(id)},replay);
   }
   case 'duplicate':{
    shape(input,['action','operationId','sourceId','sourceRevision','kitId']);return mutate(db,'creative.duplicate',input,()=>{const source=get(input.sourceId),id=uuid(input.kitId,'kitId');assertRevision(source,input.sourceRevision);if(db.prepare(select+' WHERE id=?').get(id))conflict();db.prepare('INSERT INTO creative_kits VALUES(?,?,?,?,?,?)').run(id,source.scope?.classId??null,source.scope?.subjectId??null,1,0,JSON.stringify(source.draft));return record(id)},replay);
   }
   default:invalid('action');
  }
 },close(){db.close()}};
}
