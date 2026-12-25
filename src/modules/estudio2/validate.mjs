import {shape,text,uuid,integer,invalid} from '../acompanhamento/common.mjs';
export const MiB=1024*1024;
export const limits=Object.freeze({image:8*MiB,audio:20*MiB,clip:50*MiB,project:250*MiB,chunk:MiB,projects:500,assetsPerProject:512,historyBytes:16*MiB,libraryBytes:1024*MiB,libraryHistoryBytes:128*MiB,storageReserve:64*MiB,historyRevisions:500,draftBytes:192*1024});
const ages=new Set(['infantil-1','infantil-2','infantil-3']);
const kinds=new Set(['kit','video','slides']);
const sounds=new Set(['narration','music','effect']);
const motions=new Set(['still','float','walk','pop','fade']);
const backgrounds=new Set(['forest','sky','classroom','garden','sea','plain']);
const transitions=new Set(['none','fade','slide','pop']);
const bad=/<\/?[a-z][^>]*>|<[!?][^>]*>|[a-z][a-z0-9+.-]*:\/\/|(?:^|[^\w])(?:www\.|\/\/[a-z0-9]|javascript:|data:[^\s,]*,|file:|blob:|mailto:|tel:[+0-9])/iu;
function plain(v,f,max,required=false){const value=text(v,f,{max,required});if(bad.test(value))invalid(f);return value;}
const maybeUuid=(v,f)=>v===null||v===undefined?null:uuid(v,f);
function list(v,f,max){if(!Array.isArray(v)||v.length>max)invalid(f);return v;}
function enumeration(v,set,f){if(!set.has(v))invalid(f);return v;}
function unique(items,f){if(new Set(items.map(x=>x.id)).size!==items.length)invalid(f);return items;}
export function validateDraft(value){
 shape(value,['title','age','kind','theme','objectives','scenes','slides','tracks','characters','notes','materials']);
 const characters=unique(list(value.characters,'characters',24).map(o=>{
  shape(o,['id','revision','name','description','style','approvedAssetId']);
  return {id:uuid(o.id,'character.id'),revision:integer(o.revision,'character.revision',1,100000),name:plain(o.name,'character.name',80,true),description:plain(o.description,'character.description',600,true),style:plain(o.style??'','character.style',120),approvedAssetId:maybeUuid(o.approvedAssetId,'character.asset')};
 }),'characters');
 const characterRef=(v)=>{const ref=maybeUuid(v,'characterVersionId');if(ref&&!characters.some(x=>x.id===ref))invalid('characterVersionId');return ref;};
 let secs=0;
 const scenes=unique(list(value.scenes,'scenes',24).map(o=>{
  shape(o,['id','text','duration','background','characterVersionId','imageAssetId','motion','clipAssetId','narrationAssetId']);
  const duration=integer(o.duration,'duration',1,30);secs+=duration;
  return {id:uuid(o.id,'scene.id'),text:plain(o.text,'scene.text',600),duration,background:enumeration(o.background,backgrounds,'background'),characterVersionId:characterRef(o.characterVersionId),imageAssetId:maybeUuid(o.imageAssetId,'imageAssetId'),motion:enumeration(o.motion,motions,'motion'),...(o.clipAssetId!==undefined?{clipAssetId:maybeUuid(o.clipAssetId,'clipAssetId')}:{}),...(o.narrationAssetId!==undefined?{narrationAssetId:maybeUuid(o.narrationAssetId,'narrationAssetId')}:{})};
 }),'scenes');if(secs>180)invalid('scenes');
 const slides=unique(list(value.slides,'slides',40).map(o=>{
  shape(o,['id','title','text','imageAssetId','videoAssetId','characterVersionId','transition','duration','audioAssetId','question']);
  return {id:uuid(o.id,'slide.id'),title:plain(o.title,'slide.title',100,true),text:plain(o.text??'','slide.text',1400),imageAssetId:maybeUuid(o.imageAssetId,'slide.image'),videoAssetId:maybeUuid(o.videoAssetId,'slide.video'),characterVersionId:characterRef(o.characterVersionId),transition:enumeration(o.transition??'none',transitions,'slide.transition'),duration:integer(o.duration??6,'slide.duration',1,60),audioAssetId:maybeUuid(o.audioAssetId,'slide.audio'),question:plain(o.question??'','slide.question',600)};
 }),'slides');
 const tracks=unique(list(value.tracks,'tracks',32).map(o=>{
  shape(o,['id','assetId','kind','startMs','durationMs','volume','fadeInMs','fadeOutMs','slideId','ducking']);
  const slideId=maybeUuid(o.slideId,'track.slide');if(slideId&&!slides.some(x=>x.id===slideId))invalid('track.slide');
  const durationMs=integer(o.durationMs,'track.durationMs',1,180000);
  const startMs=integer(o.startMs,'track.startMs',0,180000),fadeInMs=integer(o.fadeInMs??0,'track.fadeInMs',0,durationMs),fadeOutMs=integer(o.fadeOutMs??0,'track.fadeOutMs',0,durationMs);
  if(startMs+durationMs>180000||fadeInMs+fadeOutMs>durationMs||o.ducking!==undefined&&typeof o.ducking!=='boolean')invalid('track.duration');
  return {id:uuid(o.id,'track.id'),assetId:uuid(o.assetId,'track.assetId'),kind:enumeration(o.kind,sounds,'track.kind'),startMs,durationMs,volume:integer(o.volume,'track.volume',0,100),fadeInMs,fadeOutMs,slideId,ducking:o.ducking??false};
 }),'tracks');
 const materials=value.materials===undefined?undefined:unique(list(value.materials,'materials',24).map(o=>{
  shape(o,['id','kind','title','text']);
  return {id:uuid(o.id,'material.id'),kind:enumeration(o.kind,new Set(['story','art','cards','play','game','poster','routine']),'material.kind'),title:plain(o.title,'material.title',160,true),text:plain(o.text,'material.text',2200)};
 }),'materials');
 const result={title:plain(value.title,'title',120,true),age:enumeration(value.age,ages,'age'),kind:enumeration(value.kind,kinds,'kind'),theme:plain(value.theme,'theme',400),objectives:plain(value.objectives,'objectives',1500),scenes,slides,tracks,characters,...(value.notes!==undefined?{notes:plain(value.notes,'notes',5000)}:{}),...(materials!==undefined?{materials}:{})};
 if(Buffer.byteLength(JSON.stringify(result))>limits.draftBytes)invalid('draftSize');return result;
}
export function assetReferences(draft){
 const refs=new Map();
 const put=(id,kind)=>{if(!id)return;if(refs.has(id)&&refs.get(id)!==kind)invalid('assetId');refs.set(id,kind);};
 for(const c of draft.characters)put(c.approvedAssetId,'image');
 for(const s of draft.scenes){put(s.imageAssetId,'image');put(s.clipAssetId,'clip');put(s.narrationAssetId,'audio');}
 for(const s of draft.slides){put(s.imageAssetId,'image');put(s.videoAssetId,'clip');put(s.audioAssetId,'audio');}
 for(const t of draft.tracks)put(t.assetId,'audio');
 return refs;
}
export function projectAssets(db,projectId,draft=null){
 const refs=new Set(db.prepare('SELECT id FROM studio_assets WHERE project_id=?').all(projectId).map(x=>x.id));
 for(const r of db.prepare('SELECT payload_json FROM studio_revisions WHERE project_id=?').iterate(projectId))for(const id of assetReferences(JSON.parse(r.payload_json)).keys())refs.add(id);
 if(draft)for(const id of assetReferences(draft).keys())refs.add(id);
 if(refs.size>limits.assetsPerProject)invalid('quota');
 const get=db.prepare('SELECT * FROM studio_assets WHERE id=?');
 const rows=[...refs].map(id=>{const a=get.get(id);if(!a)invalid('assetId');return a;});
 const bytes=rows.reduce((n,a)=>n+a.byte_count,0);if(bytes>limits.project)invalid('quota');return {rows,bytes};
}
export function verifyAssetReferences(db,draft,projectId){
 const refs=assetReferences(draft);
 const find=db.prepare("SELECT kind,byte_count,duration_ms FROM studio_assets WHERE id=? AND status='ready'");
 for(const [id,kind] of refs){const row=find.get(id);if(!row||row.kind!==kind)invalid('assetId');}
 for(const t of draft.tracks){const row=find.get(t.assetId);if(!row||row.duration_ms!==null&&t.durationMs>row.duration_ms)invalid('track.duration');}
 projectAssets(db,projectId,draft);
}
