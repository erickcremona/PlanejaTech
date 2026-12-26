import {createHash} from 'node:crypto';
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
export function validateDraft(value,{preserveHistoricalSlideAudio=false}={}){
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
 if(!preserveHistoricalSlideAudio&&value.kind==='slides'&&tracks.length&&slides.some(s=>s.audioAssetId))invalid('slideAudioMode');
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
 const clipMaps=new Map();
 for(const scene of draft.scenes)if(scene.clipAssetId){
  const row=find.get(scene.clipAssetId),meta=db.prepare('SELECT audio_codec FROM studio_clip_metadata WHERE asset_id=?').get(scene.clipAssetId);
  if(!row||!meta||!Number.isSafeInteger(scene.clipStartMs)||scene.clipStartMs<0||!['mix','silent'].includes(scene.clipAudio)||scene.clipStartMs+scene.duration*1000>row.duration_ms||scene.clipAudio==='mix'&&!meta.audio_codec)invalid('clip.duration');
  let map=clipMaps.get(row.id);if(!map){map=inspectClip((off,len)=>range(row.id,off,len),row.byte_count,row.mime);clipMaps.set(row.id,map);}
  if(scene.clipStartMs*1000<map.framePtsUs[0]||scene.clipStartMs+scene.duration*1000>Math.round(map.endUs/1000))invalid('clip.duration');
 }
 for(const t of draft.tracks){const row=find.get(t.assetId);if(!row||row.duration_ms!==null&&t.durationMs>row.duration_ms)invalid('track.duration');}
 projectAssets(db,projectId,draft);
}

// Structural parsing runs over stored bytes, not renderer metadata. It checks
// actual packet bounds, codecs, timeline and tracks; the platform decoder is
// independently responsible for full bitstream decoding before completion.
export function inspectClip(reader,n,mime){
 if(!['video/mp4','video/webm'].includes(mime)||!Number.isSafeInteger(n)||n<32||n>limits.clip)mediaBad();
 const result=inspectContainer(reader,n,mime==='video/mp4'?'mp4-avc-aac':'webm-vp8-opus',null,null);
 return {...result,videoCodec:mime==='video/mp4'?'h264':'vp8',audioCodec:result.audioCodec?(mime==='video/mp4'?'aac':'opus'):null};
}
const resolutions={'720p':[1280,720],'1080p':[1920,1080]};
const mediaBad=()=>invalid('media');
function roundRational(n,d){
 if(d<=0n)mediaBad();
 const x=n>=0n?(n+d/2n)/d:-((-n+d/2n)/d),out=Number(x);
 if(!Number.isSafeInteger(out))mediaBad();return out;
}
function presentationMap(framePtsUs,endUs){
 if(!Array.isArray(framePtsUs)||!framePtsUs.length||framePtsUs.length>4320||!Number.isSafeInteger(endUs)||endUs>180000000||endUs<=framePtsUs.at(-1))mediaBad();
 for(let i=0;i<framePtsUs.length;i++){
  const pts=framePtsUs[i];if(!Number.isSafeInteger(pts)||pts<0||pts>=endUs||i&&(pts<=framePtsUs[i-1]||Math.abs(pts-framePtsUs[i-1]-1000000/24)>2000))mediaBad();
 }
 const frameMapSha256=createHash('sha256').update(JSON.stringify({framePtsUs,endUs})).digest('hex');
 return {framePtsUs,endUs,frameMapSha256};
}
export function inspectContainer(reader,n,format,resolution,snapshot){
 const clip=!snapshot;let [width,height]=clip?[0,0]:resolutions[resolution],durationMs=snapshot?.durationMs??0;
 const dimensions=(w,h)=>{
  if(clip){if(w<320||h<180||w>1280||h>720||w*9!==h*16||w%2||h%2)mediaBad();width=w;height=h;}
  else if(w!==width||h!==height)mediaBad();
 };
 let base=-1,cache=Buffer.alloc(0);
 const read=(o,l)=>{if(!Number.isSafeInteger(o)||!Number.isSafeInteger(l)||o<0||l<1||o+l>n||l>MiB)mediaBad();if(o<base||o+l>base+cache.length){base=o;cache=reader(o,Math.min(n-o,Math.max(l,128*1024)))}return cache.subarray(o-base,o-base+l)};
 const u=(o)=>read(o,4).readUInt32BE(0),s=(o)=>read(o,4).readInt32BE(0),u16=o=>read(o,2).readUInt16BE(0);
 const u64=o=>{const x=Number(read(o,8).readBigUInt64BE(0));if(!Number.isSafeInteger(x))mediaBad();return x};
 const i64=o=>{const x=Number(read(o,8).readBigInt64BE(0));if(!Number.isSafeInteger(x))mediaBad();return x};
 const ascii=(o,l)=>read(o,l).toString('latin1');
 const requiresAudio=!!snapshot&&(snapshot.draft.tracks.length>0||snapshot.draft.scenes.some(x=>x.narrationAssetId||x.clipAudio==='mix'));
 const targetFrames=durationMs*24/1000;
 const timing=(video,audio)=>{
  if(!video||video.width!==width||video.height!==height||!video.count||requiresAudio&&!audio)mediaBad();
  if(clip){if(video.durationMs<1000||video.durationMs>180000||Math.abs(video.count*1000/24-video.durationMs)>85)mediaBad();}
  else if(Math.abs(video.count-targetFrames)>1||Math.abs(video.durationMs-durationMs)>85)mediaBad();
  if(audio&&(!audio.count||Math.abs(audio.durationMs-(clip?video.durationMs:durationMs))>90))mediaBad();
  return {width,height,frameCount:video.count,durationMs:video.durationMs,videoCodec:video.codec,audioCodec:audio?.codec??null,audioDurationMs:audio?.durationMs??null,audioPackets:audio?.count??0,...(clip?video.presentation:{})};
 };
 if(format==='webm-vp8-opus')return parseWebm();
 return parseMp4();
 function parseMp4(){
  let count=0;
  function boxes(start,end){const out=[];for(let p=start;p<end;){if(++count>100000||end-p<8)mediaBad();let size=u(p),h=8;const type=ascii(p+4,4);if(size===1){size=u64(p+8);h=16}else if(size===0){if(type!=='mdat')mediaBad();size=end-p}if(size<h||p+size>end)mediaBad();out.push({type,p,b:p+h,e:p+size});p+=size}return out}
  const kids=b=>boxes(b.b,b.e),one=(a,t,optional=false)=>{const matches=a.filter(x=>x.type===t);if(matches.length>1||!optional&&!matches.length)mediaBad();return matches[0]};
  const f=b=>{if(b.e-b.b<4)mediaBad();return u(b.b)&0xffffff};
  const top=boxes(0,n),ftyp=one(top,'ftyp'),moov=one(top,'moov'),mdats=top.filter(x=>x.type==='mdat'&&x.b<x.e);if(ftyp.p!==0||!mdats.length||ftyp.e-ftyp.b<8)mediaBad();
  // Top-level box parsing yields sorted disjoint payload ranges; empty boxes
  // can never contain a nonempty sample. Check this invariant once, then use
  // predecessor search instead of scanning all boxes for every sample.
  for(let i=1;i<mdats.length;i++)if(mdats[i].b<mdats[i-1].e)mediaBad();
  function containsSample(offset,size){
   let lo=0,hi=mdats.length;
   while(lo<hi){const mid=lo+Math.floor((hi-lo)/2);if(mdats[mid].b<=offset)lo=mid+1;else hi=mid;}
   return lo>0&&offset+size<=mdats[lo-1].e;
  }
  const occupied=[];
  function sample(offset,size,track){
   if(!Number.isSafeInteger(size)||size<1||!Number.isSafeInteger(offset)||!containsSample(offset,size))mediaBad();
   occupied.push([offset,offset+size]);
   if(track.kind==='vide'){
    let p=offset,vcl=false;while(p<offset+size){if(offset+size-p<track.nalLength)mediaBad();let bytes=0;for(const x of read(p,track.nalLength))bytes=bytes*256+x;p+=track.nalLength;if(bytes<1||p+bytes>offset+size)mediaBad();const type=read(p,1)[0];if(type&128||!(type&31)||((type&31)>23))mediaBad();if((type&31)>=1&&(type&31)<=5)vcl=true;p+=bytes}if(clip&&!vcl)mediaBad();
   }
  }
  const tracks=new Map();
  let movieScale;
  if(clip){const mv=one(kids(moov),'mvhd'),version=read(mv.b,1)[0],o=mv.b+(version?20:12);if(version>1||o+4>mv.e)mediaBad();movieScale=u(o);if(!movieScale||movieScale>1e9)mediaBad();}
  for(const trak of kids(moov).filter(x=>x.type==='trak')){
   const tr=kids(trak),tk=one(tr,'tkhd'),md=kids(one(tr,'mdia')),mdhd=one(md,'mdhd'),hdlr=one(md,'hdlr');
   const tkVersion=read(tk.b,1)[0],mdVersion=read(mdhd.b,1)[0];if(tkVersion>1||mdVersion>1||hdlr.e-hdlr.b<12)mediaBad();
   const id=u(tk.b+(tkVersion?20:12)),timescale=u(mdhd.b+(mdVersion?20:12)),kind=ascii(hdlr.b+8,4);
   if(!id||!timescale||timescale>1e9||tracks.has(id)||!['vide','soun'].includes(kind)||[...tracks.values()].some(t=>t.kind===kind))mediaBad();
   const stbl=kids(one(kids(one(md,'minf')),'stbl')),stsd=one(stbl,'stsd');
   if(u(stsd.b+4)!==1)mediaBad();const entry=boxes(stsd.b+8,stsd.e);if(entry.length!==1||entry[0].type!==(kind==='vide'?'avc1':'mp4a'))mediaBad();
   const ent=entry[0],track={id,kind,timescale,stbl,count:0,total:0,lastDts:null,lastPts:null,rawFrames:[],edit:null,codec:kind==='vide'?'avc1':'mp4a'};
   if(kind==='vide'){
    if(ent.e-ent.b<78)mediaBad();track.width=u16(ent.b+24);track.height=u16(ent.b+26);dimensions(track.width,track.height);
    if(clip){
     const edits=one(tr,'edts',true);
     if(edits){
      const el=one(kids(edits),'elst'),version=read(el.b,1)[0],n=u(el.b+4),step=version?20:12;
      if(version>1||n<1||n>2||el.e-el.b!==8+n*step)mediaBad();
      let empty=0,mediaTime=null,segmentDuration=0;
      for(let j=0;j<n;j++){
       const p=el.b+8+j*step,duration=version?u64(p):u(p),media=version?i64(p+8):s(p+4),rate=p+(version?16:8);
       if(!duration||duration>180*movieScale||u16(rate)!==1||u16(rate+2)!==0)mediaBad();
       if(media===-1&&j===0&&n===2){empty=duration;continue;}
       if(media<0||mediaTime!==null||j!==n-1)mediaBad();mediaTime=media;segmentDuration=duration;
      }
      if(mediaTime===null)mediaBad();track.edit={empty,mediaTime,segmentDuration};
     }
    }
    const config=one(boxes(ent.b+78,ent.e),'avcC');if(config.e-config.b<7||read(config.b,1)[0]!==1)mediaBad();
    track.nalLength=(read(config.b+4,1)[0]&3)+1;if(![1,2,4].includes(track.nalLength))mediaBad();
    let p=config.b+6;const sps=read(config.b+5,1)[0]&31;if(!sps)mediaBad();
    for(let i=0;i<sps;i++){const l=u16(p);p+=2;if(l<1||p+l>config.e||(read(p,1)[0]&31)!==7)mediaBad();p+=l}
    if(p>=config.e)mediaBad();const pps=read(p++,1)[0];if(!pps)mediaBad();for(let i=0;i<pps;i++){const l=u16(p);p+=2;if(l<1||p+l>config.e||(read(p,1)[0]&31)!==8)mediaBad();p+=l}
   }else{
    if(ent.e-ent.b<28)mediaBad();const channels=u16(ent.b+16),rate=u(ent.b+24)/65536;if(![1,2].includes(channels)||rate<8000||rate>48000)mediaBad();track.sampleRate=rate;
    const esds=one(boxes(ent.b+28,ent.e),'esds');const b=read(esds.b+4,esds.e-esds.b-4);
    // MPEG-4 Audio object type 0x40 and AAC-LC AudioSpecificConfig. Parse
    // descriptor lengths rather than accepting a codec string in a tag.
    function desc(at,end){if(at+2>end)mediaBad();const tag=b[at++];let len=0,done=false;for(let i=0;i<4&&at<end;i++){const x=b[at++];len=len*128+(x&127);if(!(x&128)){done=true;break}}if(!done||at+len>end)mediaBad();return {tag,p:at,e:at+len}}
    const es=desc(0,b.length);if(es.tag!==3||es.e-es.p<3)mediaBad();let p=es.p+3,flags=b[es.p+2];if(flags&128)p+=2;if(flags&64){const l=b[p++];p+=l}if(flags&32)p+=2;
    const dc=desc(p,es.e);if(dc.tag!==4||dc.e-dc.p<14||b[dc.p]!==0x40||((b[dc.p+1]>>2)&63)!==5)mediaBad();const asc=desc(dc.p+13,dc.e);if(asc.tag!==5||asc.e-asc.p<2||b[asc.p]>>3!==2)mediaBad();
   }
   tracks.set(id,track);
  }
  if(!tracks.size||tracks.size>2)mediaBad();
  const trex=new Map(),mvex=one(kids(moov),'mvex',true);
  if(mvex)for(const x of kids(mvex).filter(x=>x.type==='trex')){if(x.e-x.b<24)mediaBad();trex.set(u(x.b+4),{dur:u(x.b+12),size:u(x.b+16)})}
  for(const track of tracks.values()){
   const st=track.stbl,stsz=one(st,'stsz'),stts=one(st,'stts'),stsc=one(st,'stsc');
   const defaultSize=u(stsz.b+4),samples=u(stsz.b+8);if(samples>20000||stsz.e-stsz.b!==12+(defaultSize?0:samples*4))mediaBad();
   const times=u(stts.b+4);if(times>20000||stts.e-stts.b!==8+times*8)mediaBad();let tc=0;for(let i=0;i<times;i++){const k=u(stts.b+8+i*8),dt=u(stts.b+12+i*8);if(!k||!dt||tc+k>20000||clip&&track.kind==='vide'&&(Math.abs(dt*1000/track.timescale-1000/24)>2||tc+k>4320))mediaBad();
    if(clip&&track.kind==='vide')for(let j=0;j<k;j++)track.rawFrames.push({pts:track.total+j*dt,duration:dt});
    tc+=k;track.total+=k*dt;track.lastDts=track.total-dt;track.lastPts=track.lastDts;}if(tc!==samples)mediaBad();
   const offsets=one(st,'stco',true)??one(st,'co64',true);if(!offsets)mediaBad();const wide=offsets.type==='co64',num=u(offsets.b+4),entries=u(stsc.b+4);if(num>20000||entries>20000||offsets.e-offsets.b!==8+num*(wide?8:4)||stsc.e-stsc.b!==8+entries*12)mediaBad();
   if(samples){if(!entries||!num||u(stsc.b+8)!==1)mediaBad();let index=0,row=0;
    for(let c=1;c<=num;c++){
     while(row+1<entries&&u(stsc.b+8+(row+1)*12)<=c)row++;
     const k=u(stsc.b+12+row*12);if(!k||u(stsc.b+16+row*12)!==1)mediaBad();
     let off=wide?u64(offsets.b+8+(c-1)*8):u(offsets.b+8+(c-1)*4);
     for(let j=0;j<k;j++){if(index>=samples)mediaBad();const size=defaultSize||u(stsz.b+12+4*index);sample(off,size,track);off+=size;index++}
    }if(index!==samples)mediaBad();
   }else if(entries||num)mediaBad();
   if(clip&&track.kind==='vide'){
    const ctts=one(st,'ctts',true);if(ctts){const version=read(ctts.b,1)[0],entries=u(ctts.b+4);if(version>1||entries>4320||ctts.e-ctts.b!==8+entries*8)mediaBad();let idx=0;
     for(let i=0;i<entries;i++){const k=u(ctts.b+8+i*8),offset=version?s(ctts.b+12+i*8):u(ctts.b+12+i*8);if(!k||idx+k>samples||Math.abs(offset)>track.timescale)mediaBad();for(let j=0;j<k;j++,idx++)track.rawFrames[idx].pts+=offset;}
     if(idx!==samples)mediaBad();
    }
   }
   track.count=samples;
  }
  for(const moof of top.filter(x=>x.type==='moof'))for(const traf of kids(moof).filter(x=>x.type==='traf')){
   const tr=kids(traf),tfhd=one(tr,'tfhd'),flags=f(tfhd),id=u(tfhd.b+4),track=tracks.get(id);if(!track||flags&0x010000)mediaBad();
   let p=tfhd.b+8,baseOffset=moof.p;const defaults=trex.get(id)??{dur:0,size:0};let dur=defaults.dur,size=defaults.size;
   if(flags&1){baseOffset=u64(p);p+=8}else if(!(flags&0x020000))mediaBad();
   if(flags&2){if(u(p)!==1)mediaBad();p+=4}if(flags&8){dur=u(p);p+=4}if(flags&16){size=u(p);p+=4}if(flags&32)p+=4;if(p!==tfhd.e)mediaBad();
   const tfdt=one(tr,'tfdt'),version=read(tfdt.b,1)[0];if(version>1||tfdt.e-tfdt.b!==(version?12:8))mediaBad();
   const decodeTime=version?u64(tfdt.b+4):u(tfdt.b+4);
   // tfdt is an absolute media clock, not a cumulative sum of nominal packet
   // durations. Chromium AAC fragment boundaries have a small positive gap;
   // video nominal final packet duration can extend slightly past next DTS.
   // Accept only bounded per-boundary clock discrepancy AND strictly
   // increasing real sample timestamps. Never accumulate or hide drift.
   if(track.count===0){if(decodeTime>1)mediaBad();}
   else{
    if(track.lastDts===null||decodeTime<=track.lastDts)mediaBad();
    const delta=decodeTime-track.total;
    // One nominal frame for video; a quarter of an AAC-LC 1024-sample packet
    // for positive audio clock gap. Audio overlap is not permitted.
    const boundary=track.kind==='vide'?track.timescale/24:track.timescale*256/track.sampleRate;
    if(track.kind==='vide'?Math.abs(delta)>boundary:delta<0||delta>boundary)mediaBad();
   }
   track.total=decodeTime;let off;
   for(const run of tr.filter(x=>x.type==='trun')){
    const fl=f(run),nSamples=u(run.b+4);if(!nSamples||track.count+nSamples>20000)mediaBad();let q=run.b+8;
    if(fl&1){off=baseOffset+s(q);q+=4}else if(off===undefined)mediaBad();
    if(fl&4)q+=4;
    for(let i=0;i<nSamples;i++){
     const d=fl&256?u(q):dur;if(fl&256)q+=4;const len=fl&512?u(q):size;if(fl&512)q+=4;if(fl&1024)q+=4;
     const runVersion=read(run.b,1)[0];if(runVersion>1)mediaBad();const cto=fl&2048?(runVersion?s(q):u(q)):0;if(fl&2048)q+=4;
     const dts=track.total,pts=dts+cto;
     if(q>run.e||!d||clip&&track.kind==='vide'&&Math.abs(d*1000/track.timescale-1000/24)>2||!Number.isSafeInteger(pts)||pts<0||track.lastDts!==null&&dts<=track.lastDts||track.lastPts!==null&&pts<=track.lastPts)mediaBad();
     if(track.kind==='vide'&&(Math.abs(dts/track.timescale*1000-track.count*1000/24)>(clip?2:85)||Math.abs(pts-dts)>track.timescale/24||d>track.timescale/12))mediaBad();
     if(clip&&track.kind==='vide'){if(track.rawFrames.length>=4320)mediaBad();track.rawFrames.push({pts,duration:d});}
     sample(off,len,track);off+=len;track.lastDts=dts;track.lastPts=pts;track.total+=d;track.count++;
    }if(q!==run.e)mediaBad();
   }
  }
  occupied.sort((a,b)=>a[0]-b[0]);for(let i=1;i<occupied.length;i++)if(occupied[i][0]<occupied[i-1][1])mediaBad();
  const video=[...tracks.values()].find(t=>t.kind==='vide'),audio=[...tracks.values()].find(t=>t.kind==='soun');
  for(const t of tracks.values()){t.durationMs=Math.round(t.total/t.timescale*1000);if(!t.count||!t.total||!Number.isFinite(t.durationMs))mediaBad()}
  if(video&&audio&&Math.abs(video.durationMs-audio.durationMs)>85)mediaBad();
  if(clip&&video){
   const frames=video.rawFrames.sort((a,b)=>a.pts-b.pts);if(frames.length!==video.count||!frames.length)mediaBad();
   const scale=BigInt(video.timescale),edit=video.edit;
   const mapped=edit?(pts=>roundRational((BigInt(pts-edit.mediaTime)*BigInt(movieScale)+BigInt(edit.empty)*scale)*1000000n,scale*BigInt(movieScale))):(pts=>roundRational(BigInt(pts)*1000000n,scale));
   if(edit&&frames[0].pts<edit.mediaTime)mediaBad();
   let endUs=mapped(frames.at(-1).pts+frames.at(-1).duration);
   if(edit){const editEnd=roundRational(BigInt(edit.empty+edit.segmentDuration)*1000000n,BigInt(movieScale)),quantization=Math.ceil(1000000/movieScale+1000000/video.timescale);if(Math.abs(endUs-editEnd)>quantization)mediaBad();endUs=Math.min(endUs,editEnd);}
   video.presentation=presentationMap(frames.map(x=>mapped(x.pts)),endUs);
  }
  return timing(video,audio)
 }
 function parseWebm(){
  let entries=0;
  function vint(o,end,id=false){if(o>=end)mediaBad();const first=read(o,1)[0];let mask=128,len=1;while(!(first&mask)&&len<8){mask>>=1;len++}if(!(first&mask)||o+len>end||id&&len>4)mediaBad();let val=id?first:first&(mask-1),unknown=!id&&val===mask-1;for(let i=1;i<len;i++){const x=read(o+i,1)[0];val=val*256+x;unknown=unknown&&x===255}if(!Number.isSafeInteger(val)&&!unknown)mediaBad();return {val,len,unknown}}
  const segmentSiblings=new Set([0x1f43b675,0x1549a966,0x1654ae6b,0x114d9b74,0x1c53bb6b,0x1254c367,0x1043a770,0x1941a469]);
  const clusterChildren=new Set([0xe7,0xa3,0xa0,0xa7,0xab,0x5854,0xec,0xbf]);
  // A streaming cluster may have unknown size. Find its end only by walking
  // complete, finite-sized EBML children (never searching payload bytes for a
  // Cluster magic sequence); the next parsed Segment-level sibling ends it.
  function unknownClusterEnd(start,end){
   let p=start;
   while(p<end){
    if(++entries>100000)mediaBad();const id=vint(p,end,true);
    if(segmentSiblings.has(id.val))break;
    if(!clusterChildren.has(id.val))mediaBad();
    const size=vint(p+id.len,end),b=p+id.len+size.len,e=b+size.val;
    if(size.unknown||!Number.isSafeInteger(e)||e>end||e<b||e<=p)mediaBad();p=e;
   }
   if(p===start)mediaBad();return p;
  }
  function elements(start,end,scope='child'){
   const out=[];for(let p=start;p<end;){if(++entries>100000)mediaBad();const id=vint(p,end,true),size=vint(p+id.len,end),b=p+id.len+size.len;
    let e;
    if(!size.unknown)e=b+size.val;
    else if(scope==='top'&&id.val===0x18538067)e=end;
    else if(scope==='segment'&&id.val===0x1f43b675)e=unknownClusterEnd(b,end);
    else mediaBad();
    if(!Number.isSafeInteger(e)||e>end||e<b||e<=p)mediaBad();out.push({id:id.val,b,e});p=e;
   }return out;
  }
  function uint(e){if(!e||e.e-e.b<1||e.e-e.b>8)mediaBad();let v=0;for(const x of read(e.b,e.e-e.b))v=v*256+x;if(!Number.isSafeInteger(v))mediaBad();return v}
  const child=(x)=>elements(x.b,x.e),get=(xs,id,opt=false)=>{const a=xs.filter(x=>x.id===id);if(a.length>1||!opt&&!a.length)mediaBad();return a[0]};
  const str=x=>{if(!x||x.e-x.b<1||x.e-x.b>32)mediaBad();return ascii(x.b,x.e-x.b)};
  const top=elements(0,n,'top'),header=child(get(top,0x1a45dfa3));if(str(get(header,0x4282))!=='webm')mediaBad();
  const segmentRoot=get(top,0x18538067),segment=elements(segmentRoot.b,segmentRoot.e,'segment'),info=child(get(segment,0x1549a966)),scale=uint(get(info,0x2ad7b1));if(scale<1||scale>1e9)mediaBad();
  const tracks=new Map();
  for(const entry of child(get(segment,0x1654ae6b)).filter(x=>x.id===0xae)){
   const xs=child(entry),id=uint(get(xs,0xd7)),kind=uint(get(xs,0x83)),codec=str(get(xs,0x86));
   if(tracks.has(id)||[...tracks.values()].some(t=>t.kind===kind)||!(kind===1&&codec==='V_VP8'||kind===2&&codec==='A_OPUS'))mediaBad();
   const t={kind,codec,count:0,last:null,first:null,end:0,rawPtsUs:[]};
   if(kind===1){const v=child(get(xs,0xe0));t.width=uint(get(v,0xb0));t.height=uint(get(v,0xba));dimensions(t.width,t.height);
    // Only the approved simple video clock, no hidden track timestamp shifts.
    if(clip){const shift=get(xs,0x537f,true),delay=get(xs,0x56aa,true),timeScale=get(xs,0x23314f,true);
     if(shift&&uint(shift)!==0||delay&&uint(delay)!==0)mediaBad();
     if(timeScale){const bytes=read(timeScale.b,timeScale.e-timeScale.b);if(bytes.length!==4&&bytes.length!==8)mediaBad();if((bytes.length===4?bytes.readFloatBE(0):bytes.readDoubleBE(0))!==1)mediaBad();}
    }
   }
   else{const a=child(get(xs,0xe1)),channels=uint(get(a,0x9f));if(![1,2].includes(channels))mediaBad();const priv=get(xs,0x63a2);if(priv.e-priv.b<19||ascii(priv.b,8)!=='OpusHead'||read(priv.b+9,1)[0]!==channels)mediaBad()}
   tracks.set(id,t)
  }
  if(!tracks.size||tracks.size>2)mediaBad();
  function block(el,time,duration){
   const id=vint(el.b,el.e),track=tracks.get(id.val),p=el.b+id.len;if(!track||p+4>el.e)mediaBad();
   const h=read(p,3),stamp=(time+h.readInt16BE(0))*scale/1e6,off=p+3,len=el.e-off;
   if(h[2]&6||len<1||stamp< -100||track.last!==null&&stamp<=track.last||track.count>=20000)mediaBad();
   if(track.kind===1){
    // Output cadence must not lose two consecutive 24fps opportunities even
    // when global frame count and final duration still match. Allow at most
    // two timecode quantization ticks, capped at 2ms (recorded WebM uses 1ms).
    if(!clip&&track.last!==null&&stamp-track.last>2*1000/24+Math.min(2,2*scale/1e6))mediaBad();
    if(track.first!==null&&Math.abs(stamp-track.first-track.count*1000/24)>85||clip&&track.last!==null&&Math.abs(stamp-track.last-1000/24)>2)mediaBad();const frame=read(off,Math.min(len,10));if(len<3)mediaBad();if(!(frame[0]&1)){if(len<10||frame[3]!==0x9d||frame[4]!==1||frame[5]!==0x2a||(frame.readUInt16LE(6)&0x3fff)!==width||(frame.readUInt16LE(8)&0x3fff)!==height)mediaBad();track.key=true}else if(!track.key)mediaBad();duration=duration??1000/24}
   else{const toc=read(off,Math.min(len,2)),cfg=toc[0]>>3,base=cfg<12?[10,20,40,60][cfg%4]:cfg<16?[10,20][cfg%2]:[2.5,5,10,20][cfg%4],code=toc[0]&3,k=code===0?1:code===3?(toc.length===2?toc[1]&63:0):2;if(!k||base*k>120)mediaBad();const packetDuration=base*k;if(duration!==undefined&&Math.abs(duration-packetDuration)>scale/1e6)mediaBad();duration=packetDuration}
   if(!Number.isFinite(duration)||duration<=0||duration>150)mediaBad();
   if(clip&&track.kind===1){if(track.rawPtsUs.length>=4320)mediaBad();track.rawPtsUs.push(roundRational(BigInt(time+h.readInt16BE(0))*BigInt(scale),1000n));}
   track.count++;track.first??=stamp;track.last=stamp;track.end=Math.max(track.end,stamp+duration)
  }
  for(const cluster of segment.filter(x=>x.id===0x1f43b675)){const xs=child(cluster),time=uint(get(xs,0xe7));for(const x of xs){if(x.id===0xa3)block(x,time);if(x.id===0xa0){const g=child(x),d=get(g,0x9b,true);block(get(g,0xa1),time,d?uint(d)*scale/1e6:undefined)}}}
  const video=[...tracks.values()].find(t=>t.kind===1),audio=[...tracks.values()].find(t=>t.kind===2);
  for(const t of tracks.values()){if(!t.count||Math.abs(t.first)>85)mediaBad();t.durationMs=Math.round(t.end-t.first)}
  if(video&&audio&&(Math.abs(video.first-audio.first)>85||Math.abs(video.end-audio.end)>85))mediaBad();
  if(clip&&video)video.presentation=presentationMap(video.rawPtsUs,Math.round(video.end*1000));
  return timing(video,audio)
 }
}
