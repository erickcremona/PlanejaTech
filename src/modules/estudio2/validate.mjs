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
  shape(o,['id','text','duration','background','characterVersionId','imageAssetId','motion','clipAssetId','clipStartMs','clipAudio','narrationAssetId','transition']);
  const duration=integer(o.duration,'duration',1,30);secs+=duration;
  const clipId=maybeUuid(o.clipAssetId,'clipAssetId');
  let clipFields={};
  if(clipId)clipFields={clipAssetId:clipId,clipStartMs:integer(o.clipStartMs,'clipStartMs',0,180000),clipAudio:enumeration(o.clipAudio,new Set(['mix','silent']),'clipAudio')};
  else{if(o.clipStartMs!==undefined||o.clipAudio!==undefined)invalid('clipAssetId');if(o.clipAssetId!==undefined)clipFields={clipAssetId:null};}
  return {id:uuid(o.id,'scene.id'),text:plain(o.text,'scene.text',600),duration,background:enumeration(o.background,backgrounds,'background'),characterVersionId:characterRef(o.characterVersionId),imageAssetId:maybeUuid(o.imageAssetId,'imageAssetId'),motion:enumeration(o.motion,motions,'motion'),...(o.transition!==undefined?{transition:enumeration(o.transition,transitions,'scene.transition')}:{}),...clipFields,...(o.narrationAssetId!==undefined?{narrationAssetId:maybeUuid(o.narrationAssetId,'narrationAssetId')}:{})};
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

// PCM original inspection and canonicality are shared by uploads, derivation
// and draft reference validation. No filename/MIME alone authorizes playback.
export function inspectPcmWav(range,n,{historicalReady=false}={}){
 if(!Number.isSafeInteger(n)||n<44||n>limits.audio)invalid('media');const h=range(0,12);if(!h.subarray(0,4).equals(Buffer.from('RIFF'))||h.readUInt32LE(4)!==n-8||!h.subarray(8,12).equals(Buffer.from('WAVE')))invalid('media');
 let pos=12,fmt=null,dataSize=null,dataOffset=null,iterations=0,fmtLength=0;
 while(pos+8<=n){
  if(++iterations>1024)invalid('media');const c=range(pos,8),typeBytes=c.subarray(0,4),type=typeBytes.toString('latin1'),length=c.readUInt32LE(4),next=pos+8+length+(length%2);if(next>n||!typeBytes.every(b=>b>=32&&b<=126)||length%2&&range(next-1,1)[0]!==0)invalid('media');
  if(type==='fmt '){if(fmt||dataSize!==null||![16,18].includes(length)||length===18&&range(pos+24,2).readUInt16LE(0)!==0)invalid('media');const f=range(pos+8,16),channels=f.readUInt16LE(2),sampleRate=f.readUInt32LE(4),byteRate=f.readUInt32LE(8),block=f.readUInt16LE(12),bits=f.readUInt16LE(14);
   if(f.readUInt16LE(0)!==1||![1,2].includes(channels)||sampleRate<8000||sampleRate>48000||![8,16,24].includes(bits)||block!==channels*bits/8||byteRate!==sampleRate*block)invalid('media');fmt={byteRate,block,channels,sampleRate,bits};fmtLength=length;
  }
  if(type==='data'){if(!fmt||dataSize!==null)invalid('media');dataSize=length;dataOffset=pos+8;}
  pos=next;
 }
 if(pos!==n||!fmt||!dataSize||dataSize%fmt.block)invalid('media');
 const frames=dataSize/fmt.block;
 const withinLimit=frames<=180*fmt.sampleRate;
 const durationMs=Math.round(frames/fmt.sampleRate*1000);
 // Older ready originals were accepted by rounded milliseconds; still allow
 // them to be inspected/preserved, but never mark oversize PCM playable or
 // derive/save it with a silent truncation. All new input uses the exact cap.
 if(durationMs<1||durationMs>180000||(!withinLimit&&!historicalReady))invalid('media');
 return {...fmt,dataSize,dataOffset,frames,durationMs,width:null,height:null,canonical:withinLimit&&iterations===2&&fmtLength===16&&dataOffset===44};
}
export function assetRangeReader(db){
 const chunks=db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? AND offset<? AND offset+length(bytes)>? ORDER BY offset');
 return (id,off,len)=>{
  const parts=[];let next=off;
  for(const c of chunks.iterate(id,off+len,off)){const b=Buffer.from(c.bytes),from=Math.max(off-c.offset,0),to=Math.min(off+len-c.offset,b.length);if(c.offset+from!==next||to<=from)invalid('media');parts.push(b.subarray(from,to));next=c.offset+to;}
  if(next!==off+len)invalid('media');return Buffer.concat(parts,len);
 };
}
export function canonicalAudio(row,range){
 if(row.kind!=='audio'||row.status!=='ready'||!['audio/wav','audio/wave'].includes(row.mime)||row.byte_count<44||row.byte_count>limits.audio)return false;
 const read=(off,len)=>range(row.id,off,len);
 // Avoid scanning ancillary metadata on a library listing: a canonical file
 // must place its sole fmt and data chunks at these exact offsets.
 const h=read(0,44);
 if(!h.subarray(12,16).equals(Buffer.from('fmt '))||h.readUInt32LE(16)!==16||!h.subarray(36,40).equals(Buffer.from('data'))||44+h.readUInt32LE(40)+(h.readUInt32LE(40)%2)!==row.byte_count)return false;
 const info=inspectPcmWav(read,row.byte_count);
 return info.canonical&&info.durationMs===row.duration_ms;
}
export function verifyAssetReferences(db,draft,projectId){
 const refs=assetReferences(draft);
 const find=db.prepare("SELECT * FROM studio_assets WHERE id=? AND status='ready'");
 const range=assetRangeReader(db);
 for(const [id,kind] of refs){const row=find.get(id);if(!row||row.kind!==kind)invalid('assetId');if(kind==='audio'&&!canonicalAudio(row,range))invalid('assetId');}
 for(const scene of draft.scenes)if(scene.clipAssetId){
  const row=find.get(scene.clipAssetId),meta=db.prepare('SELECT audio_codec FROM studio_clip_metadata WHERE asset_id=?').get(scene.clipAssetId);
  if(!row||!meta||!Number.isSafeInteger(scene.clipStartMs)||scene.clipStartMs<0||!['mix','silent'].includes(scene.clipAudio)||scene.clipStartMs+scene.duration*1000>row.duration_ms||scene.clipAudio==='mix'&&!meta.audio_codec)invalid('clip.duration');
 }
 for(const t of draft.tracks){const row=find.get(t.assetId);if(!row||row.duration_ms!==null&&t.durationMs>row.duration_ms)invalid('track.duration');}
 projectAssets(db,projectId,draft);
}
