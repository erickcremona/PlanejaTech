import {createHash,randomUUID} from 'node:crypto';
import {statfsSync} from 'node:fs';
import {openDatabase,studioMigrations,runTransaction} from '../../runtime/database.mjs';
import {conflict,integer,invalid,readTx,shape,uuid} from '../acompanhamento/common.mjs';
import {assetReferences,assetRangeReader,canonicalAudio,limits,MiB,verifyAssetReferences} from './validate.mjs';
import {studioMutation} from './operations.mjs';
const cap=128*1024,formats=new Set(['mp4-avc-aac','webm-vp8-opus']),resolutions={'720p':[1280,720,64*MiB],'1080p':[1920,1080,128*MiB]};
const reasons=new Set(['encoder_failed','decoder_failed','storage_failed','unsupported','interrupted','encoder','decoder','storage','cancelled']);
export const compositionActions=new Set(['start','status','jobs','cancel','resume','beginOutput','appendOutput','completeOutput','readOutput','fail']);
const digest=b=>createHash('sha256').update(b).digest('hex');
const bad=()=>invalid('media');
function validHash(v){if(typeof v!=='string'||! /^[a-f0-9]{64}$/.test(v))invalid('sha256');return v}
function data(v){if(typeof v!=='string'||!v.length||v.length>4*Math.ceil(cap/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(v))invalid('data');const b=Buffer.from(v,'base64');if(!b.length||b.length>cap||b.toString('base64')!==v)invalid('data');return b}
function map(row,full=true){return {id:row.id,projectId:row.project_id,revision:row.revision,snapshotHash:row.snapshot_hash,resolution:row.resolution,format:row.format,attempt:row.attempt,status:row.status,progress:row.status==='completed'?1:row.byte_count?Math.min(.99,row.received/row.byte_count):0,result:row.result_json?JSON.parse(row.result_json):null,reason:row.reason,...(full?{snapshot:JSON.parse(row.snapshot_json)}:{})}}
export function openCompositionStore(dir,{diskStats=statfsSync}={}){
 const db=openDatabase(dir,{migrations:studioMigrations});let mutate;
 try{
  mutate=studioMutation(db);
  runTransaction(db,()=>{db.exec("DELETE FROM studio_composition_chunks WHERE job_id IN (SELECT id FROM studio_composition_jobs WHERE status IN('queued','running')); UPDATE studio_composition_jobs SET status='interrupted',received=0,byte_count=0,sha256=NULL,result_json=NULL,reason='interrupted' WHERE status IN('queued','running');")});
 }catch(e){db.close();throw e}
 const get=id=>{const r=db.prepare('SELECT * FROM studio_composition_jobs WHERE id=?').get(uuid(id,'jobId'));if(!r)invalid('jobId');return r};
 const findActive=()=>db.prepare("SELECT id FROM studio_composition_jobs WHERE status IN('queued','running')").get();
 const reply=id=>({value:map(get(id)),receipt:{id}});
 const verified=new Map();
 const attempt=(input,row)=>{if(integer(input.attempt,'attempt',1,Number.MAX_SAFE_INTEGER)!==row.attempt)conflict();return row};
 const active=(row)=>{if(!['queued','running'].includes(row.status))conflict();return row};
 const chunks=db.prepare('SELECT offset,bytes FROM studio_composition_chunks WHERE job_id=? AND attempt=? AND offset<? AND offset+length(bytes)>? ORDER BY offset');
 function range(row,off,len){
  let next=off;const parts=[];
  for(const c of chunks.iterate(row.id,row.attempt,off+len,off)){const b=Buffer.from(c.bytes),from=Math.max(0,off-c.offset),to=Math.min(b.length,off+len-c.offset);if(c.offset+from!==next||to<=from)bad();parts.push(b.subarray(from,to));next=c.offset+to}
  if(next!==off+len)bad();return Buffer.concat(parts,len)
 }
 function verifyOutput(row){let offset=0;const hash=createHash('sha256');for(const c of db.prepare('SELECT offset,bytes FROM studio_composition_chunks WHERE job_id=? AND attempt=? ORDER BY offset').iterate(row.id,row.attempt)){if(c.offset!==offset)bad();hash.update(c.bytes);offset+=c.bytes.length}if(offset!==row.byte_count||hash.digest('hex')!==row.sha256)invalid('sha256')}
 function discard(row,status,reason=null){db.prepare('DELETE FROM studio_composition_chunks WHERE job_id=?').run(row.id);db.prepare('UPDATE studio_composition_jobs SET status=?,reason=?,byte_count=0,received=0,sha256=NULL,result_json=NULL WHERE id=?').run(status,reason,row.id)}
 function snapshot(projectId,revision){
  const rec=db.prepare('SELECT payload_json,reviewed FROM studio_revisions WHERE project_id=? AND revision=?').get(projectId,revision);
  if(!rec?.reviewed)invalid('revision');
  const draft=JSON.parse(rec.payload_json);verifyAssetReferences(db,draft,projectId);
  if(draft.kind!=='video'||draft.scenes.length<1||draft.scenes.length>24)invalid('scenes');
  const durationMs=draft.scenes.reduce((n,s)=>n+s.duration*1000,0);if(durationMs<1000||durationMs>180000)invalid('duration');
  if(draft.tracks.some(t=>t.startMs+t.durationMs>durationMs||t.slideId!==null))invalid('tracks');
  const rangeAsset=assetRangeReader(db),assets=[];
  for(const [id,kind] of [...assetReferences(draft)].sort((a,b)=>a[0].localeCompare(b[0]))){
   const row=db.prepare("SELECT * FROM studio_assets WHERE id=? AND status='ready'").get(id);
   if(!row||row.kind!==kind)invalid('assetId');
   let offset=0;const hash=createHash('sha256');
   for(const c of db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset').iterate(id)){if(c.offset!==offset)bad();hash.update(c.bytes);offset+=c.bytes.length}
   if(offset!==row.byte_count||hash.digest('hex')!==row.sha256)bad();
   const lineage=db.prepare('SELECT original_asset_id,profile FROM studio_asset_derivations WHERE derived_asset_id=?').get(id);
   let clipMeta={};
   if(kind==='clip'){
    const saved=db.prepare('SELECT video_codec,audio_codec,frame_count,audio_duration_ms FROM studio_clip_metadata WHERE asset_id=?').get(id);
    const actual=inspectClip((off,len)=>rangeAsset(id,off,len),row.byte_count,row.mime);
    if(!saved||saved.video_codec!==actual.videoCodec||saved.audio_codec!==actual.audioCodec||saved.frame_count!==actual.frameCount||saved.audio_duration_ms!==actual.audioDurationMs||row.width!==actual.width||row.height!==actual.height||row.duration_ms!==actual.durationMs)bad();
    clipMeta={videoCodec:actual.videoCodec,audioCodec:actual.audioCodec,frameCount:actual.frameCount,audioDurationMs:actual.audioDurationMs};
   }
   assets.push({id,projectId:row.project_id,kind,mime:row.mime,bytes:row.byte_count,sha256:row.sha256,authorization:row.authorization,provenance:row.provenance,status:row.status,durationMs:row.duration_ms,width:row.width,height:row.height,...clipMeta,...(kind==='audio'?{canonical:canonicalAudio(row,rangeAsset)}:{}),...(lineage?{originalAssetId:lineage.original_asset_id,profile:lineage.profile}:{})});
  }
  return {draft,assets,durationMs}
 }
 function checkSnapshot(row){const value=snapshot(row.project_id,row.revision);if(digest(JSON.stringify(value))!==row.snapshot_hash)conflict();return value}
 function room(bytes){const q=db.prepare("SELECT (SELECT coalesce(sum(byte_count),0) FROM studio_assets)+(SELECT coalesce(sum(byte_count),0) FROM studio_composition_jobs) AS used,(SELECT coalesce(sum(CASE WHEN status='uploading' THEN byte_count-received ELSE 0 END),0) FROM studio_assets)+(SELECT coalesce(sum(CASE WHEN status='running' THEN byte_count-received ELSE 0 END),0) FROM studio_composition_jobs) AS pending").get();if(q.used+bytes>limits.libraryBytes)invalid('quota');let available;try{const s=diskStats(dir,{bigint:true});available=BigInt(s.bavail)*BigInt(s.bsize)}catch{invalid('storage')}if(available<BigInt(limits.storageReserve+q.pending+bytes))invalid('storage')}
 const run=(input,work)=>mutate('studio2.composition.'+input.action,input,work,receipt=>{const row=get(receipt.id);if(input.attempt!==undefined)attempt(input,row);return map(row)});
 return {handle(input){switch(input?.action){
  case 'start':{
   shape(input,['action','operationId','projectId','expectedRevision','resolution','format']);
   const projectId=uuid(input.projectId,'projectId'),revision=integer(input.expectedRevision,'expectedRevision',1,Number.MAX_SAFE_INTEGER);
   if(typeof input.resolution!=='string'||!Object.hasOwn(resolutions,input.resolution)||!formats.has(input.format))invalid('format');
   return run(input,()=>{const current=db.prepare('SELECT revision,checked_revision FROM studio_projects WHERE id=?').get(projectId);if(!current||current.revision!==revision||current.checked_revision!==revision)conflict();if(findActive())conflict();
    const value=snapshot(projectId,revision),serialized=JSON.stringify(value),quota=db.prepare('SELECT count(*) n,coalesce(sum(length(CAST(snapshot_json AS BLOB))),0) bytes FROM studio_composition_jobs').get();
    if(quota.n>=500||quota.bytes+Buffer.byteLength(serialized)>64*MiB||Buffer.byteLength(serialized)>384*1024)invalid('quota');
    const id=randomUUID();db.prepare("INSERT INTO studio_composition_jobs(id,project_id,revision,snapshot_json,snapshot_hash,resolution,format,attempt,status) VALUES(?,?,?,?,?,?,?,1,'queued')").run(id,projectId,revision,serialized,digest(serialized),input.resolution,input.format);return reply(id)});
  }
  case 'status':shape(input,['action','jobId']);return readTx(db,()=>map(get(input.jobId)));
  case 'jobs':shape(input,['action','projectId','limit']);return readTx(db,()=>db.prepare('SELECT * FROM studio_composition_jobs WHERE project_id=? ORDER BY rowid DESC LIMIT ?').all(uuid(input.projectId,'projectId'),integer(input.limit??50,'limit',1,50)).map(row=>map(row,false)));
  case 'cancel':shape(input,['action','jobId','operationId','attempt']);return run(input,()=>{const r=get(input.jobId);if(input.attempt!==undefined)attempt(input,r);if(r.status==='completed')conflict();discard(r,'cancelled');return reply(r.id)});
  case 'resume':shape(input,['action','jobId','operationId']);return run(input,()=>{const r=get(input.jobId);if(!['cancelled','failed','interrupted'].includes(r.status)||findActive()||r.attempt>=1000)conflict();checkSnapshot(r);discard(r,'queued');db.prepare('UPDATE studio_composition_jobs SET attempt=attempt+1 WHERE id=?').run(r.id);return reply(r.id)});
  case 'beginOutput':shape(input,['action','jobId','attempt','operationId','bytes','sha256']);validHash(input.sha256);return run(input,()=>{const r=active(attempt(input,get(input.jobId))),bytes=integer(input.bytes,'bytes',1,resolutions[r.resolution][2]);if(r.byte_count)conflict();room(bytes);db.prepare("UPDATE studio_composition_jobs SET status='running',byte_count=?,sha256=? WHERE id=?").run(bytes,input.sha256,r.id);return reply(r.id)});
  case 'appendOutput':shape(input,['action','jobId','attempt','offset','data']);return runTransaction(db,()=>{const r=active(attempt(input,get(input.jobId))),b=data(input.data),offset=integer(input.offset,'offset',0,r.byte_count);if(r.status!=='running'||!r.byte_count||offset+b.length>r.byte_count)conflict();if(offset<r.received){const c=db.prepare('SELECT bytes FROM studio_composition_chunks WHERE job_id=? AND attempt=? AND offset=?').get(r.id,r.attempt,offset);if(!c||!Buffer.from(c.bytes).equals(b))conflict();return map(r)}if(offset!==r.received)conflict();
   if(db.prepare('SELECT count(*) n FROM studio_composition_chunks WHERE job_id=?').get(r.id).n>=Math.ceil(r.byte_count/4096)+32)invalid('chunkQuota');
   room(0);db.prepare('INSERT INTO studio_composition_chunks VALUES(?,?,?,?)').run(r.id,r.attempt,offset,b);db.prepare('UPDATE studio_composition_jobs SET received=received+? WHERE id=?').run(b.length,r.id);return map(get(r.id))});
  case 'completeOutput':shape(input,['action','jobId','attempt','operationId']);return run(input,()=>{const r=active(attempt(input,get(input.jobId)));if(r.status!=='running'||!r.byte_count||r.received!==r.byte_count)conflict();verifyOutput(r);const snap=checkSnapshot(r),actual=inspectContainer((off,len)=>range(r,off,len),r.byte_count,r.format,r.resolution,snap);const result={...actual,format:r.format,mime:r.format==='mp4-avc-aac'?'video/mp4':'video/webm',bytes:r.byte_count,sha256:r.sha256};db.prepare("UPDATE studio_composition_jobs SET status='completed',result_json=? WHERE id=?").run(JSON.stringify(result),r.id);return reply(r.id)});
  case 'readOutput':shape(input,['action','jobId','attempt','offset','length']);return readTx(db,()=>{const r=attempt(input,get(input.jobId));if(r.status!=='completed')conflict();const key=r.id+':'+r.attempt;if(verified.get(key)!==r.sha256){verifyOutput(r);verified.set(key,r.sha256)}const off=integer(input.offset,'offset',0,r.byte_count-1),len=integer(input.length,'length',1,Math.min(cap,r.byte_count-off));return {id:r.id,jobId:r.id,offset:off,length:len,sha256:r.sha256,data:range(r,off,len).toString('base64')}});
  case 'fail':shape(input,['action','jobId','attempt','operationId','reason']);if(!reasons.has(input.reason))invalid('reason');return run(input,()=>{const r=attempt(input,get(input.jobId));if(r.status==='failed')return reply(r.id);active(r);discard(r,'failed',input.reason);return reply(r.id)});
  default:invalid('action')
 }},close(){db.close()}}
}

// Structural parsing runs over stored bytes, not renderer metadata. It checks
// actual packet bounds, codecs, timeline and tracks; the platform decoder is
// independently responsible for full bitstream decoding before completion.
export function inspectClip(reader,n,mime){
 if(!['video/mp4','video/webm'].includes(mime)||!Number.isSafeInteger(n)||n<32||n>limits.clip)bad();
 const result=inspectContainer(reader,n,mime==='video/mp4'?'mp4-avc-aac':'webm-vp8-opus',null,null);
 return {...result,videoCodec:mime==='video/mp4'?'h264':'vp8',audioCodec:result.audioCodec?(mime==='video/mp4'?'aac':'opus'):null};
}
function inspectContainer(reader,n,format,resolution,snapshot){
 const clip=!snapshot;let [width,height]=clip?[0,0]:resolutions[resolution],durationMs=snapshot?.durationMs??0;
 const dimensions=(w,h)=>{
  if(clip){if(w<320||h<180||w>1280||h>720||w*9!==h*16||w%2||h%2)bad();width=w;height=h;}
  else if(w!==width||h!==height)bad();
 };
 let base=-1,cache=Buffer.alloc(0);
 const read=(o,l)=>{if(!Number.isSafeInteger(o)||!Number.isSafeInteger(l)||o<0||l<1||o+l>n||l>MiB)bad();if(o<base||o+l>base+cache.length){base=o;cache=reader(o,Math.min(n-o,Math.max(l,128*1024)))}return cache.subarray(o-base,o-base+l)};
 const u=(o)=>read(o,4).readUInt32BE(0),s=(o)=>read(o,4).readInt32BE(0),u16=o=>read(o,2).readUInt16BE(0);
 const u64=o=>{const x=Number(read(o,8).readBigUInt64BE(0));if(!Number.isSafeInteger(x))bad();return x};
 const ascii=(o,l)=>read(o,l).toString('latin1');
 const requiresAudio=!!snapshot&&(snapshot.draft.tracks.length>0||snapshot.draft.scenes.some(x=>x.narrationAssetId||x.clipAudio==='mix'));
 const targetFrames=durationMs*24/1000;
 const timing=(video,audio)=>{
  if(!video||video.width!==width||video.height!==height||!video.count||requiresAudio&&!audio)bad();
  if(clip){if(video.durationMs<1000||video.durationMs>180000||Math.abs(video.count*1000/24-video.durationMs)>85)bad();}
  else if(Math.abs(video.count-targetFrames)>1||Math.abs(video.durationMs-durationMs)>85)bad();
  if(audio&&(!audio.count||Math.abs(audio.durationMs-(clip?video.durationMs:durationMs))>90))bad();
  return {width,height,frameCount:video.count,durationMs:video.durationMs,videoCodec:video.codec,audioCodec:audio?.codec??null,audioDurationMs:audio?.durationMs??null,audioPackets:audio?.count??0};
 };
 if(format==='webm-vp8-opus')return parseWebm();
 return parseMp4();
 function parseMp4(){
  let count=0;
  function boxes(start,end){const out=[];for(let p=start;p<end;){if(++count>100000||end-p<8)bad();let size=u(p),h=8;const type=ascii(p+4,4);if(size===1){size=u64(p+8);h=16}else if(size===0){if(type!=='mdat')bad();size=end-p}if(size<h||p+size>end)bad();out.push({type,p,b:p+h,e:p+size});p+=size}return out}
  const kids=b=>boxes(b.b,b.e),one=(a,t,optional=false)=>{const matches=a.filter(x=>x.type===t);if(matches.length>1||!optional&&!matches.length)bad();return matches[0]};
  const f=b=>{if(b.e-b.b<4)bad();return u(b.b)&0xffffff};
  const top=boxes(0,n),ftyp=one(top,'ftyp'),moov=one(top,'moov'),mdats=top.filter(x=>x.type==='mdat');if(ftyp.p!==0||!mdats.length||ftyp.e-ftyp.b<8)bad();
  const occupied=[];
  function sample(offset,size,track){
   if(!Number.isSafeInteger(size)||size<1||!Number.isSafeInteger(offset)||!mdats.some(m=>offset>=m.b&&offset+size<=m.e))bad();
   occupied.push([offset,offset+size]);
   if(track.kind==='vide'){
    let p=offset,vcl=false;while(p<offset+size){if(offset+size-p<track.nalLength)bad();let bytes=0;for(const x of read(p,track.nalLength))bytes=bytes*256+x;p+=track.nalLength;if(bytes<1||p+bytes>offset+size)bad();const type=read(p,1)[0];if(type&128||!(type&31)||((type&31)>23))bad();if((type&31)>=1&&(type&31)<=5)vcl=true;p+=bytes}if(clip&&!vcl)bad();
   }
  }
  const tracks=new Map();
  for(const trak of kids(moov).filter(x=>x.type==='trak')){
   const tr=kids(trak),tk=one(tr,'tkhd'),md=kids(one(tr,'mdia')),mdhd=one(md,'mdhd'),hdlr=one(md,'hdlr');
   const tkVersion=read(tk.b,1)[0],mdVersion=read(mdhd.b,1)[0];if(tkVersion>1||mdVersion>1||hdlr.e-hdlr.b<12)bad();
   const id=u(tk.b+(tkVersion?20:12)),timescale=u(mdhd.b+(mdVersion?20:12)),kind=ascii(hdlr.b+8,4);
   if(!id||!timescale||timescale>1e9||tracks.has(id)||!['vide','soun'].includes(kind)||[...tracks.values()].some(t=>t.kind===kind))bad();
   const stbl=kids(one(kids(one(md,'minf')),'stbl')),stsd=one(stbl,'stsd');
   if(u(stsd.b+4)!==1)bad();const entry=boxes(stsd.b+8,stsd.e);if(entry.length!==1||entry[0].type!==(kind==='vide'?'avc1':'mp4a'))bad();
   const ent=entry[0],track={id,kind,timescale,stbl,count:0,total:0,lastDts:null,lastPts:null,codec:kind==='vide'?'avc1':'mp4a'};
   if(kind==='vide'){
    if(ent.e-ent.b<78)bad();track.width=u16(ent.b+24);track.height=u16(ent.b+26);dimensions(track.width,track.height);
    const config=one(boxes(ent.b+78,ent.e),'avcC');if(config.e-config.b<7||read(config.b,1)[0]!==1)bad();
    track.nalLength=(read(config.b+4,1)[0]&3)+1;if(![1,2,4].includes(track.nalLength))bad();
    let p=config.b+6;const sps=read(config.b+5,1)[0]&31;if(!sps)bad();
    for(let i=0;i<sps;i++){const l=u16(p);p+=2;if(l<1||p+l>config.e||(read(p,1)[0]&31)!==7)bad();p+=l}
    if(p>=config.e)bad();const pps=read(p++,1)[0];if(!pps)bad();for(let i=0;i<pps;i++){const l=u16(p);p+=2;if(l<1||p+l>config.e||(read(p,1)[0]&31)!==8)bad();p+=l}
   }else{
    if(ent.e-ent.b<28)bad();const channels=u16(ent.b+16),rate=u(ent.b+24)/65536;if(![1,2].includes(channels)||rate<8000||rate>48000)bad();track.sampleRate=rate;
    const esds=one(boxes(ent.b+28,ent.e),'esds');const b=read(esds.b+4,esds.e-esds.b-4);
    // MPEG-4 Audio object type 0x40 and AAC-LC AudioSpecificConfig. Parse
    // descriptor lengths rather than accepting a codec string in a tag.
    function desc(at,end){if(at+2>end)bad();const tag=b[at++];let len=0,done=false;for(let i=0;i<4&&at<end;i++){const x=b[at++];len=len*128+(x&127);if(!(x&128)){done=true;break}}if(!done||at+len>end)bad();return {tag,p:at,e:at+len}}
    const es=desc(0,b.length);if(es.tag!==3||es.e-es.p<3)bad();let p=es.p+3,flags=b[es.p+2];if(flags&128)p+=2;if(flags&64){const l=b[p++];p+=l}if(flags&32)p+=2;
    const dc=desc(p,es.e);if(dc.tag!==4||dc.e-dc.p<14||b[dc.p]!==0x40||((b[dc.p+1]>>2)&63)!==5)bad();const asc=desc(dc.p+13,dc.e);if(asc.tag!==5||asc.e-asc.p<2||b[asc.p]>>3!==2)bad();
   }
   tracks.set(id,track);
  }
  if(!tracks.size||tracks.size>2)bad();
  const trex=new Map(),mvex=one(kids(moov),'mvex',true);
  if(mvex)for(const x of kids(mvex).filter(x=>x.type==='trex')){if(x.e-x.b<24)bad();trex.set(u(x.b+4),{dur:u(x.b+12),size:u(x.b+16)})}
  for(const track of tracks.values()){
   const st=track.stbl,stsz=one(st,'stsz'),stts=one(st,'stts'),stsc=one(st,'stsc');
   const defaultSize=u(stsz.b+4),samples=u(stsz.b+8);if(samples>20000||stsz.e-stsz.b!==12+(defaultSize?0:samples*4))bad();
   const times=u(stts.b+4);if(times>20000||stts.e-stts.b!==8+times*8)bad();let tc=0;for(let i=0;i<times;i++){const k=u(stts.b+8+i*8),dt=u(stts.b+12+i*8);if(!k||!dt||clip&&track.kind==='vide'&&Math.abs(dt*1000/track.timescale-1000/24)>2)bad();tc+=k;track.total+=k*dt;track.lastDts=track.total-dt;track.lastPts=track.lastDts;}if(tc!==samples)bad();
   const offsets=one(st,'stco',true)??one(st,'co64',true);if(!offsets)bad();const wide=offsets.type==='co64',num=u(offsets.b+4),entries=u(stsc.b+4);if(num>20000||entries>20000||offsets.e-offsets.b!==8+num*(wide?8:4)||stsc.e-stsc.b!==8+entries*12)bad();
   if(samples){if(!entries||!num||u(stsc.b+8)!==1)bad();let index=0,row=0;
    for(let c=1;c<=num;c++){
     while(row+1<entries&&u(stsc.b+8+(row+1)*12)<=c)row++;
     const k=u(stsc.b+12+row*12);if(!k||u(stsc.b+16+row*12)!==1)bad();
     let off=wide?u64(offsets.b+8+(c-1)*8):u(offsets.b+8+(c-1)*4);
     for(let j=0;j<k;j++){if(index>=samples)bad();const size=defaultSize||u(stsz.b+12+4*index);sample(off,size,track);off+=size;index++}
    }if(index!==samples)bad();
   }else if(entries||num)bad();
   track.count=samples;
  }
  for(const moof of top.filter(x=>x.type==='moof'))for(const traf of kids(moof).filter(x=>x.type==='traf')){
   const tr=kids(traf),tfhd=one(tr,'tfhd'),flags=f(tfhd),id=u(tfhd.b+4),track=tracks.get(id);if(!track||flags&0x010000)bad();
   let p=tfhd.b+8,baseOffset=moof.p;const defaults=trex.get(id)??{dur:0,size:0};let dur=defaults.dur,size=defaults.size;
   if(flags&1){baseOffset=u64(p);p+=8}else if(!(flags&0x020000))bad();
   if(flags&2){if(u(p)!==1)bad();p+=4}if(flags&8){dur=u(p);p+=4}if(flags&16){size=u(p);p+=4}if(flags&32)p+=4;if(p!==tfhd.e)bad();
   const tfdt=one(tr,'tfdt'),version=read(tfdt.b,1)[0];if(version>1||tfdt.e-tfdt.b!==(version?12:8))bad();
   const decodeTime=version?u64(tfdt.b+4):u(tfdt.b+4);
   // tfdt is an absolute media clock, not a cumulative sum of nominal packet
   // durations. Chromium AAC fragment boundaries have a small positive gap;
   // video nominal final packet duration can extend slightly past next DTS.
   // Accept only bounded per-boundary clock discrepancy AND strictly
   // increasing real sample timestamps. Never accumulate or hide drift.
   if(track.count===0){if(decodeTime>1)bad();}
   else{
    if(track.lastDts===null||decodeTime<=track.lastDts)bad();
    const delta=decodeTime-track.total;
    // One nominal frame for video; a quarter of an AAC-LC 1024-sample packet
    // for positive audio clock gap. Audio overlap is not permitted.
    const boundary=track.kind==='vide'?track.timescale/24:track.timescale*256/track.sampleRate;
    if(track.kind==='vide'?Math.abs(delta)>boundary:delta<0||delta>boundary)bad();
   }
   track.total=decodeTime;let off;
   for(const run of tr.filter(x=>x.type==='trun')){
    const fl=f(run),nSamples=u(run.b+4);if(!nSamples||track.count+nSamples>20000)bad();let q=run.b+8;
    if(fl&1){off=baseOffset+s(q);q+=4}else if(off===undefined)bad();
    if(fl&4)q+=4;
    for(let i=0;i<nSamples;i++){
     const d=fl&256?u(q):dur;if(fl&256)q+=4;const len=fl&512?u(q):size;if(fl&512)q+=4;if(fl&1024)q+=4;
     const runVersion=read(run.b,1)[0];if(runVersion>1)bad();const cto=fl&2048?(runVersion?s(q):u(q)):0;if(fl&2048)q+=4;
     const dts=track.total,pts=dts+cto;
     if(q>run.e||!d||clip&&track.kind==='vide'&&Math.abs(d*1000/track.timescale-1000/24)>2||!Number.isSafeInteger(pts)||pts<0||track.lastDts!==null&&dts<=track.lastDts||track.lastPts!==null&&pts<=track.lastPts)bad();
     if(track.kind==='vide'&&(Math.abs(dts/track.timescale*1000-track.count*1000/24)>(clip?2:85)||Math.abs(pts-dts)>track.timescale/24||d>track.timescale/12))bad();
     sample(off,len,track);off+=len;track.lastDts=dts;track.lastPts=pts;track.total+=d;track.count++;
    }if(q!==run.e)bad();
   }
  }
  occupied.sort((a,b)=>a[0]-b[0]);for(let i=1;i<occupied.length;i++)if(occupied[i][0]<occupied[i-1][1])bad();
  const video=[...tracks.values()].find(t=>t.kind==='vide'),audio=[...tracks.values()].find(t=>t.kind==='soun');
  for(const t of tracks.values()){t.durationMs=Math.round(t.total/t.timescale*1000);if(!t.count||!t.total||!Number.isFinite(t.durationMs))bad()}
  if(video&&audio&&Math.abs(video.durationMs-audio.durationMs)>85)bad();
  return timing(video,audio)
 }
 function parseWebm(){
  let entries=0;
  function vint(o,end,id=false){if(o>=end)bad();const first=read(o,1)[0];let mask=128,len=1;while(!(first&mask)&&len<8){mask>>=1;len++}if(!(first&mask)||o+len>end||id&&len>4)bad();let val=id?first:first&(mask-1),unknown=!id&&val===mask-1;for(let i=1;i<len;i++){const x=read(o+i,1)[0];val=val*256+x;unknown=unknown&&x===255}if(!Number.isSafeInteger(val)&&!unknown)bad();return {val,len,unknown}}
  const segmentSiblings=new Set([0x1f43b675,0x1549a966,0x1654ae6b,0x114d9b74,0x1c53bb6b,0x1254c367,0x1043a770,0x1941a469]);
  const clusterChildren=new Set([0xe7,0xa3,0xa0,0xa7,0xab,0x5854,0xec,0xbf]);
  // A streaming cluster may have unknown size. Find its end only by walking
  // complete, finite-sized EBML children (never searching payload bytes for a
  // Cluster magic sequence); the next parsed Segment-level sibling ends it.
  function unknownClusterEnd(start,end){
   let p=start;
   while(p<end){
    if(++entries>100000)bad();const id=vint(p,end,true);
    if(segmentSiblings.has(id.val))break;
    if(!clusterChildren.has(id.val))bad();
    const size=vint(p+id.len,end),b=p+id.len+size.len,e=b+size.val;
    if(size.unknown||!Number.isSafeInteger(e)||e>end||e<b||e<=p)bad();p=e;
   }
   if(p===start)bad();return p;
  }
  function elements(start,end,scope='child'){
   const out=[];for(let p=start;p<end;){if(++entries>100000)bad();const id=vint(p,end,true),size=vint(p+id.len,end),b=p+id.len+size.len;
    let e;
    if(!size.unknown)e=b+size.val;
    else if(scope==='top'&&id.val===0x18538067)e=end;
    else if(scope==='segment'&&id.val===0x1f43b675)e=unknownClusterEnd(b,end);
    else bad();
    if(!Number.isSafeInteger(e)||e>end||e<b||e<=p)bad();out.push({id:id.val,b,e});p=e;
   }return out;
  }
  function uint(e){if(!e||e.e-e.b<1||e.e-e.b>8)bad();let v=0;for(const x of read(e.b,e.e-e.b))v=v*256+x;if(!Number.isSafeInteger(v))bad();return v}
  const child=(x)=>elements(x.b,x.e),get=(xs,id,opt=false)=>{const a=xs.filter(x=>x.id===id);if(a.length>1||!opt&&!a.length)bad();return a[0]};
  const str=x=>{if(!x||x.e-x.b<1||x.e-x.b>32)bad();return ascii(x.b,x.e-x.b)};
  const top=elements(0,n,'top'),header=child(get(top,0x1a45dfa3));if(str(get(header,0x4282))!=='webm')bad();
  const segmentRoot=get(top,0x18538067),segment=elements(segmentRoot.b,segmentRoot.e,'segment'),info=child(get(segment,0x1549a966)),scale=uint(get(info,0x2ad7b1));if(scale<1||scale>1e9)bad();
  const tracks=new Map();
  for(const entry of child(get(segment,0x1654ae6b)).filter(x=>x.id===0xae)){
   const xs=child(entry),id=uint(get(xs,0xd7)),kind=uint(get(xs,0x83)),codec=str(get(xs,0x86));
   if(tracks.has(id)||[...tracks.values()].some(t=>t.kind===kind)||!(kind===1&&codec==='V_VP8'||kind===2&&codec==='A_OPUS'))bad();
   const t={kind,codec,count:0,last:null,first:null,end:0};
   if(kind===1){const v=child(get(xs,0xe0));t.width=uint(get(v,0xb0));t.height=uint(get(v,0xba));dimensions(t.width,t.height)}
   else{const a=child(get(xs,0xe1)),channels=uint(get(a,0x9f));if(![1,2].includes(channels))bad();const priv=get(xs,0x63a2);if(priv.e-priv.b<19||ascii(priv.b,8)!=='OpusHead'||read(priv.b+9,1)[0]!==channels)bad()}
   tracks.set(id,t)
  }
  if(!tracks.size||tracks.size>2)bad();
  function block(el,time,duration){
   const id=vint(el.b,el.e),track=tracks.get(id.val),p=el.b+id.len;if(!track||p+4>el.e)bad();
   const h=read(p,3),stamp=(time+h.readInt16BE(0))*scale/1e6,off=p+3,len=el.e-off;
   if(h[2]&6||len<1||stamp< -100||track.last!==null&&stamp<=track.last||track.count>=20000)bad();
   if(track.kind===1){
    // Output cadence must not lose two consecutive 24fps opportunities even
    // when global frame count and final duration still match. Allow at most
    // two timecode quantization ticks, capped at 2ms (recorded WebM uses 1ms).
    if(!clip&&track.last!==null&&stamp-track.last>2*1000/24+Math.min(2,2*scale/1e6))bad();
    if(track.first!==null&&Math.abs(stamp-track.first-track.count*1000/24)>85||clip&&track.last!==null&&Math.abs(stamp-track.last-1000/24)>2)bad();const frame=read(off,Math.min(len,10));if(len<3)bad();if(!(frame[0]&1)){if(len<10||frame[3]!==0x9d||frame[4]!==1||frame[5]!==0x2a||(frame.readUInt16LE(6)&0x3fff)!==width||(frame.readUInt16LE(8)&0x3fff)!==height)bad();track.key=true}else if(!track.key)bad();duration=duration??1000/24}
   else{const toc=read(off,Math.min(len,2)),cfg=toc[0]>>3,base=cfg<12?[10,20,40,60][cfg%4]:cfg<16?[10,20][cfg%2]:[2.5,5,10,20][cfg%4],code=toc[0]&3,k=code===0?1:code===3?(toc.length===2?toc[1]&63:0):2;if(!k||base*k>120)bad();const packetDuration=base*k;if(duration!==undefined&&Math.abs(duration-packetDuration)>scale/1e6)bad();duration=packetDuration}
   if(!Number.isFinite(duration)||duration<=0||duration>150)bad();
   track.count++;track.first??=stamp;track.last=stamp;track.end=Math.max(track.end,stamp+duration)
  }
  for(const cluster of segment.filter(x=>x.id===0x1f43b675)){const xs=child(cluster),time=uint(get(xs,0xe7));for(const x of xs){if(x.id===0xa3)block(x,time);if(x.id===0xa0){const g=child(x),d=get(g,0x9b,true);block(get(g,0xa1),time,d?uint(d)*scale/1e6:undefined)}}}
  const video=[...tracks.values()].find(t=>t.kind===1),audio=[...tracks.values()].find(t=>t.kind===2);
  for(const t of tracks.values()){if(!t.count||Math.abs(t.first)>85)bad();t.durationMs=Math.round(t.end-t.first)}
  if(video&&audio&&(Math.abs(video.first-audio.first)>85||Math.abs(video.end-audio.end)>85))bad();
  return timing(video,audio)
 }
}
