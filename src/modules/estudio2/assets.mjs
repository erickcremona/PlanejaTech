import {createHash,randomUUID} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {statfsSync} from 'node:fs';
import {openDatabase,studioMigrations,runTransaction} from '../../runtime/database.mjs';
import {conflict,integer,invalid,readTx,shape,text,uuid} from '../acompanhamento/common.mjs';
import {limits,projectAssets,inspectPcmWav,assetRangeReader} from './validate.mjs';
import {studioMutation} from './operations.mjs';
import {inspectClip} from './validate.mjs';
const formats=new Map([['image/png','image'],['audio/wav','audio'],['audio/wave','audio'],['video/mp4','clip'],['video/webm','clip']]);
const authorizations=new Set(['own','original','authorized']);
const shaExpression=/^[a-f0-9]{64}$/;
function canonicalBytes(value){
 if(typeof value!=='string'||value.length>4*Math.ceil(limits.chunk/3)||!value.length||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))invalid('data');
 const b=Buffer.from(value,'base64');if(!b.length||b.length>limits.chunk||b.toString('base64')!==value)invalid('data');return b;
}
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function png(bytes){
 if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))invalid('media');
 let pos=8,width=0,height=0,depth=0,color=0,seenIhdr=false,ended=false,seenPalette=false,paletteEntries=0,seenTransparency=false,seenData=false,dataEnded=false,totalChunks=0;const data=[],ancillary=new Set();
 while(pos+12<=bytes.length){
  if(++totalChunks>4096)invalid('media');
  const n=bytes.readUInt32BE(pos),typeBytes=bytes.subarray(pos+4,pos+8),next=pos+12+n;if(next>bytes.length||!typeBytes.every(b=>(b>=65&&b<=90)||(b>=97&&b<=122))||typeBytes[2]>90||crc32(bytes.subarray(pos+4,pos+8+n))!==bytes.readUInt32BE(pos+8+n))invalid('media');const type=typeBytes.toString('ascii');
  if(!seenIhdr&&type!=='IHDR')invalid('media');
  // Supported static PNG subset: only inspected pixel, palette, transparency,
  // resolution and colour chunks. Re-export other PNGs without metadata/APNG.
  const critical=['IHDR','PLTE','IDAT','IEND'];
  if(!critical.includes(type)){
   if(!['tRNS','pHYs','sRGB','gAMA','cHRM','sBIT','bKGD'].includes(type)||seenData||ancillary.has(type))invalid('media');
   ancillary.add(type);
   const v=bytes.subarray(pos+8,pos+8+n);
   if(['sRGB','gAMA','cHRM','sBIT'].includes(type)&&seenPalette)invalid('media');
   if(type==='pHYs'&&(n!==9||v[8]>1||v.readUInt32BE(0)===0||v.readUInt32BE(4)===0))invalid('media');
   if(type==='sRGB'&&(n!==1||v[0]>3))invalid('media');
   if(type==='gAMA'&&(n!==4||v.readUInt32BE(0)===0))invalid('media');
   if(type==='cHRM'&&(n!==32||[0,8,16,24].some(k=>v.readUInt32BE(k)+v.readUInt32BE(k+4)>100000)))invalid('media');
   if(type==='sBIT'&&(n!==({0:1,2:3,3:3,4:2,6:4}[color])||!v.every(b=>b>=1&&b<=8)))invalid('media');
   if(type==='bKGD'&&(color===3&&(!seenPalette||n!==1||v[0]>=paletteEntries)||[0,4].includes(color)&&(n!==2||v.readUInt16BE(0)>255)||[2,6].includes(color)&&(n!==6||[0,2,4].some(k=>v.readUInt16BE(k)>255))))invalid('media');
  }
  if(type==='IHDR'){
   if(seenIhdr||n!==13)invalid('media');seenIhdr=true;width=bytes.readUInt32BE(pos+8);height=bytes.readUInt32BE(pos+12);depth=bytes[pos+16];color=bytes[pos+17];
   if(!width||!height||width>4096||height>4096||width*height>12_000_000||depth!==8||![0,2,3,4,6].includes(color)||bytes[pos+18]!==0||bytes[pos+19]!==0||bytes[pos+20]!==0)invalid('media');
  }
  if(type==='PLTE'){if(seenPalette||seenData||seenTransparency||ancillary.has('bKGD')||![2,3,6].includes(color)||n<3||n>768||n%3)invalid('media');seenPalette=true;paletteEntries=n/3;}
  if(type==='tRNS'){
   if(seenTransparency||seenData||![0,2,3].includes(color))invalid('media');seenTransparency=true;
   if(color===3&&(!seenPalette||n<1||n>paletteEntries)||color===0&&(n!==2||bytes.readUInt16BE(pos+8)>255)||color===2&&(n!==6||[0,2,4].some(k=>bytes.readUInt16BE(pos+8+k)>255)))invalid('media');
  }
  if(type==='IDAT'){if(dataEnded||color===3&&!seenPalette)invalid('media');seenData=true;if(n)data.push(bytes.subarray(pos+8,pos+8+n));}
  else if(seenData&&type!=='IEND')dataEnded=true;
  if(type==='IEND'){if(n!==0||next!==bytes.length)invalid('media');ended=true;break;}
  pos=next;
 }
 if(!seenIhdr||!ended||!data.length||color===3&&!seenPalette)invalid('media');
 const channels={0:1,2:3,3:1,4:2,6:4}[color];const stride=width*channels+1,expected=stride*height;
 try{const compressed=Buffer.concat(data),decoded=inflateSync(compressed,{maxOutputLength:expected,info:true}),pixels=decoded.buffer;if(pixels.length!==expected||decoded.engine.bytesWritten!==compressed.length)invalid('media');
  let previous=color===3?Buffer.alloc(width):null,current=color===3?Buffer.alloc(width):null;
  for(let i=0;i<pixels.length;i+=stride){const filter=pixels[i];if(filter>4)invalid('media');if(color!==3)continue;
   for(let x=0;x<width;x++){const left=x?current[x-1]:0,up=previous[x],upperLeft=x?previous[x-1]:0;let predictor=0;
    if(filter===1)predictor=left;else if(filter===2)predictor=up;else if(filter===3)predictor=(left+up)>>>1;else if(filter===4){const p=left+up-upperLeft,a=Math.abs(p-left),b=Math.abs(p-up),c=Math.abs(p-upperLeft);predictor=a<=b&&a<=c?left:b<=c?up:upperLeft;}
    const index=(pixels[i+1+x]+predictor)&255;if(index>=paletteEntries)invalid('media');current[x]=index;
   }[previous,current]=[current,previous];
  }
 }catch{invalid('media');}
 return {width,height,durationMs:null};
}
const assetMetadata=row=>({id:row.id,projectId:row.project_id,kind:row.kind,mime:row.mime,bytes:row.byte_count,sha256:row.sha256,authorization:row.authorization,provenance:row.provenance,status:row.status,received:row.received,durationMs:row.duration_ms,width:row.width,height:row.height});
const audioProfiles=Object.freeze({
 'speech-mono-48k':Object.freeze({sampleRate:48000,channels:1}),
 'stereo-24k':Object.freeze({sampleRate:24000,channels:2})
});
const pcmBlockFrames=32768;
function pcmHeader({sampleRate,channels},frames){
 const dataBytes=frames*channels*2,b=Buffer.alloc(44);
 b.write('RIFF',0);b.writeUInt32LE(36+dataBytes,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);b.writeUInt16LE(channels,22);b.writeUInt32LE(sampleRate,24);b.writeUInt32LE(sampleRate*channels*2,28);
 b.writeUInt16LE(channels*2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(dataBytes,40);
 return b;
}
function pcmSample(bytes,off,bits){
 if(bits===8)return (bytes[off]-128)*256;
 if(bits===16)return bytes.readInt16LE(off);
 return bytes.readIntLE(off,3)/256;
}
// Resample on a single global frame clock. Interpolate upsampling and average
// source coverage when reducing rate. Process bounded blocks rather than
// materializing the entire original and derivative together.
function pcmBlock(read,info,target,start,count){
 const {sampleRate:sourceRate,channels:sourceChannels,block,bits,dataOffset,frames}=info;
 const {sampleRate:targetRate,channels:targetChannels}=target;
 const first=Math.floor(start*sourceRate/targetRate);
 const last=Math.min(frames-1,Math.ceil((start+count)*sourceRate/targetRate)+1);
 const input=read(dataOffset+first*block,(last-first+1)*block);
 if(sourceRate===targetRate&&sourceChannels===targetChannels&&bits===16)return input.subarray(0,count*block);
 const out=Buffer.alloc(count*targetChannels*2);
 const channelAt=(frame,channel)=>{
  const offset=(Math.max(first,Math.min(frames-1,frame))-first)*block;
  if(targetChannels===1&&sourceChannels===2)return (pcmSample(input,offset,bits)+pcmSample(input,offset+bits/8,bits))/2;
  return pcmSample(input,offset+(sourceChannels===1?0:channel*bits/8),bits);
 };
 for(let index=0;index<count;index++){
  const frame=start+index;
  const left=frame*sourceRate/targetRate;
  const right=Math.min(frames,(frame+1)*sourceRate/targetRate);
  for(let channel=0;channel<targetChannels;channel++){
   let value;
   if(sourceRate>targetRate){
    let sum=0,weight=0;
    for(let n=Math.floor(left);n<Math.ceil(right)&&n<frames;n++){
     const coverage=Math.min(right,n+1)-Math.max(left,n);
     if(coverage>0){sum+=channelAt(n,channel)*coverage;weight+=coverage;}
    }
    value=weight?sum/weight:channelAt(Math.floor(left),channel);
   }else{
    const n=Math.floor(left),fraction=left-n;
    value=channelAt(n,channel)*(1-fraction)+channelAt(n+1,channel)*fraction;
   }
   out.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(value))),(index*targetChannels+channel)*2);
  }
 }
 return out;
}
export function openMediaStore(dir,{libraryLimitBytes=limits.libraryBytes,diskStats=statfsSync,operationLimitCount,operationLimitBytes}={}){
 if(!Number.isSafeInteger(libraryLimitBytes)||libraryLimitBytes<1||libraryLimitBytes>limits.libraryBytes||typeof diskStats!=='function')invalid('quota');
 const db=openDatabase(dir,{migrations:studioMigrations});
 let mutateStudio;try{mutateStudio=studioMutation(db,{operationLimitCount,operationLimitBytes});}catch(e){db.close();throw e;}
 const fetch=id=>{const r=db.prepare('SELECT * FROM studio_assets WHERE id=?').get(uuid(id,'assetId'));if(!r)invalid('assetId');return r;};
 const range=assetRangeReader(db);
 const relation=db.prepare('SELECT original_asset_id,profile FROM studio_asset_derivations WHERE derived_asset_id=?');
 function map(row){
  const value=assetMetadata(row);
  if(row.kind==='audio'&&row.status==='ready'){
   // Parse validated header fields only. Read ahead just one bounded window
   // to avoid one SQLite query per tiny auxiliary chunk when listing assets.
   let start=-1,window=Buffer.alloc(0);
   const read=(offset,length)=>{
    if(start<0||offset<start||offset+length>start+window.length){
     start=offset;window=range(row.id,offset,Math.min(row.byte_count-offset,Math.max(length,64*1024)));
    }
    return window.subarray(offset-start,offset-start+length);
   };
   const info=inspectPcmWav(read,row.byte_count,{historicalReady:true});
   if(info.durationMs!==row.duration_ms)invalid('media');
   Object.assign(value,{canonical:info.canonical,channels:info.channels,sampleRate:info.sampleRate,bits:info.bits,frames:info.frames});
   const derived=relation.get(row.id);if(derived){value.originalAssetId=derived.original_asset_id;value.profile=derived.profile;}
  }
  if(row.kind==='clip'&&row.status==='ready'){
   const c=db.prepare('SELECT * FROM studio_clip_metadata WHERE asset_id=?').get(row.id);if(!c)invalid('media');
   Object.assign(value,{validation:'structural',videoCodec:c.video_codec,audioCodec:c.audio_codec,frameCount:c.frame_count,audioDurationMs:c.audio_duration_ms});
  }
  return value;
 }
 const verifiedReady=new Set();
 function reserved(){return db.prepare("SELECT (SELECT coalesce(sum(byte_count),0) FROM studio_assets)+(SELECT coalesce(sum(byte_count),0) FROM studio_composition_jobs) AS bytes,(SELECT coalesce(sum(CASE WHEN status='uploading' THEN byte_count-received ELSE 0 END),0) FROM studio_assets)+(SELECT coalesce(sum(CASE WHEN status='running' THEN byte_count-received ELSE 0 END),0) FROM studio_composition_jobs) AS pending").get();}
 function diskRoom(bytes){let available;try{const st=diskStats(dir,{bigint:true});available=BigInt(st.bavail)*BigInt(st.bsize);}catch{invalid('storage');}if(available<BigInt(limits.storageReserve)+BigInt(bytes))invalid('storage');}
 function verifyChunks(row){
  const hash=createHash('sha256');let next=0;
  for(const c of db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset').iterate(row.id)){const b=Buffer.from(c.bytes);if(c.offset!==next)invalid('media');hash.update(b);next+=b.length;}
  if(next!==row.byte_count||hash.digest('hex')!==row.sha256)invalid('sha256');
 }

 function begin(input){
  shape(input,['action','operationId','projectId','kind','mime','bytes','sha256','authorization','provenance']);
  if(input.action!==undefined&&input.action!=='begin')invalid('action');
  const projectId=uuid(input.projectId,'projectId'),kind=input.kind,mime=input.mime;
  if(!formats.has(mime)||formats.get(mime)!==kind||!authorizations.has(input.authorization)||typeof input.sha256!=='string'||!shaExpression.test(input.sha256))invalid('media');uuid(input.operationId,'operationId');
  const bytes=integer(input.bytes,'bytes',1,limits[kind]),provenance=text(input.provenance,'provenance',{max:500,required:true});
  return mutateStudio('studio2.upload.begin',input,()=>{
   if(!db.prepare('SELECT 1 FROM studio_projects WHERE id=?').get(projectId))invalid('projectId');
   const used=projectAssets(db,projectId);
   if(used.bytes+bytes>limits.project||used.rows.length>=limits.assetsPerProject)invalid('quota');
   const total=reserved();if(total.bytes+bytes>libraryLimitBytes)invalid('quota');diskRoom(total.pending+bytes);
   const id=randomUUID();
   db.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received) VALUES(?,?,?,?,?,?,?,?,'uploading',0)").run(id,projectId,kind,mime,bytes,input.sha256,input.authorization,provenance);
   return {value:map(fetch(id)),receipt:{id}};
  },receipt=>map(fetch(receipt.id)));
 }
 function complete(id){
  return runTransaction(db,()=>{
   const row=fetch(id);if(row.status==='ready')return map(row);
   if(row.received!==row.byte_count)conflict();
   verifyChunks(row);
   const read=(off,len)=>range(row.id,off,len);
   const metadata=row.mime==='image/png'?png(read(0,row.byte_count)):row.kind==='clip'?inspectClip(read,row.byte_count,row.mime):inspectPcmWav(read,row.byte_count);
   if(row.kind==='clip')db.prepare('INSERT INTO studio_clip_metadata(asset_id,video_codec,audio_codec,frame_count,audio_duration_ms) VALUES(?,?,?,?,?)').run(row.id,metadata.videoCodec,metadata.audioCodec,metadata.frameCount,metadata.audioDurationMs);
   db.prepare("UPDATE studio_assets SET status='ready',width=?,height=?,duration_ms=? WHERE id=?").run(metadata.width,metadata.height,metadata.durationMs,row.id);
   return map(fetch(row.id));
  });
 }
 function deriveAudio(input){
  shape(input,['action','originalAssetId','profile','operationId']);
  const sourceId=uuid(input.originalAssetId,'originalAssetId');uuid(input.operationId,'operationId');
  if(typeof input.profile!=='string'||!Object.hasOwn(audioProfiles,input.profile))invalid('profile');
  const target=audioProfiles[input.profile];
  function sourceContract(){
   const original=fetch(sourceId);
   if(original.status!=='ready'||original.kind!=='audio'||!formats.has(original.mime)||formats.get(original.mime)!=='audio')invalid('originalAssetId');
   verifyChunks(original);
   const read=(off,len)=>range(original.id,off,len),info=inspectPcmWav(read,original.byte_count);
   if(info.durationMs!==original.duration_ms)invalid('media');
   const frames=Math.round(info.frames*target.sampleRate/info.sampleRate);
   const header=pcmHeader(target,frames),byteCount=44+frames*target.channels*2;
   integer(byteCount,'bytes',45,limits.audio);
   if(!frames||frames>target.sampleRate*180)invalid('media');
   return {original,read,info,frames,header,byteCount};
  }
  function verifiedDerivative(id,{original,frames,byteCount}){
   const row=fetch(id),link=relation.get(row.id);
   if(!link||link.original_asset_id!==original.id||link.profile!==input.profile||
    row.kind!=='audio'||row.mime!=='audio/wav'||row.status!=='ready'||
    row.project_id!==original.project_id||row.authorization!==original.authorization||
    row.provenance!==original.provenance||row.byte_count!==byteCount||row.received!==byteCount||
    row.width!==null||row.height!==null)invalid('media');
   verifyChunks(row);
   const actual=inspectPcmWav((off,len)=>range(row.id,off,len),byteCount);
   if(!actual.canonical||actual.channels!==target.channels||actual.sampleRate!==target.sampleRate||
    actual.bits!==16||actual.frames!==frames||actual.durationMs!==row.duration_ms)invalid('media');
   return map(row);
  }
  return mutateStudio('studio2.audio.derive',input,()=>{
   const contract=sourceContract(),{original,read,info,frames,header,byteCount}=contract;
   // The transaction serializes different operation IDs too. Pick the first
   // existing lineage deterministically; preserve any historical duplicates
   // and their exact receipts. Corruption fails closed, never creates a copy.
   const existing=db.prepare('SELECT d.derived_asset_id AS id FROM studio_asset_derivations d JOIN studio_assets a ON a.id=d.derived_asset_id WHERE d.original_asset_id=? AND d.profile=? ORDER BY a.rowid LIMIT 1').get(original.id,input.profile);
   if(existing)return {value:verifiedDerivative(existing.id,contract),receipt:{id:existing.id}};
   const used=projectAssets(db,original.project_id);
   if(used.bytes+byteCount>limits.project||used.rows.length>=limits.assetsPerProject)invalid('quota');
   const total=reserved();if(total.bytes+byteCount>libraryLimitBytes)invalid('quota');
   diskRoom(total.pending+byteCount);
   const id=randomUUID();
   // This row is transaction-private until all output chunks and its hash,
   // validation and lineage exist; no failed/partial ready asset is exposed.
   db.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received) VALUES(?,?,'audio','audio/wav',?,?,?,?,'uploading',0)").run(id,original.project_id,byteCount,'0'.repeat(64),original.authorization,original.provenance);
   const insert=db.prepare('INSERT INTO studio_asset_chunks(asset_id,offset,bytes) VALUES(?,?,?)');
   const hash=createHash('sha256');let offset=0;
   const append=b=>{insert.run(id,offset,b);hash.update(b);offset+=b.length;};
   append(header);
   for(let frame=0;frame<frames;frame+=pcmBlockFrames)append(pcmBlock(read,info,target,frame,Math.min(pcmBlockFrames,frames-frame)));
   if(offset!==byteCount)invalid('media');
   const actual=inspectPcmWav((off,len)=>range(id,off,len),byteCount);
   if(!actual.canonical||actual.channels!==target.channels||actual.sampleRate!==target.sampleRate||actual.bits!==16||actual.frames!==frames)invalid('media');
   db.prepare("UPDATE studio_assets SET status='ready',received=?,sha256=?,duration_ms=? WHERE id=?").run(byteCount,hash.digest('hex'),actual.durationMs,id);
   db.prepare('INSERT INTO studio_asset_derivations(derived_asset_id,original_asset_id,profile) VALUES(?,?,?)').run(id,original.id,input.profile);
   return {value:map(fetch(id)),receipt:{id}};
  },receipt=>verifiedDerivative(receipt.id,sourceContract()));
 }
 return {
  beginUpload(meta){return begin(meta);},
  appendChunk(id,offset,b){
   if(!Buffer.isBuffer(b)||!b.length||b.length>limits.chunk)invalid('data');
   return runTransaction(db,()=>{const row=fetch(id);integer(offset,'offset',0,row.byte_count);if(row.status!=='uploading')conflict();
    if(offset<row.received){const existing=db.prepare('SELECT bytes FROM studio_asset_chunks WHERE asset_id=? AND offset=?').get(row.id,offset);if(!existing||!Buffer.from(existing.bytes).equals(b))conflict();return map(row);}
    if(row.received!==offset)conflict();if(offset+b.length>row.byte_count)invalid('bytes');
    const cap=Math.max(32,Math.ceil(row.byte_count/65536));
    if(db.prepare('SELECT count(*) n FROM studio_asset_chunks WHERE asset_id=?').get(row.id).n>=cap)invalid('chunkQuota');
    diskRoom(reserved().pending+b.length);
    db.prepare('INSERT INTO studio_asset_chunks(asset_id,offset,bytes) VALUES(?,?,?)').run(row.id,offset,b);db.prepare('UPDATE studio_assets SET received=? WHERE id=?').run(offset+b.length,row.id);return map(fetch(row.id));});
  },
  complete,abort(id){return runTransaction(db,()=>{const assetId=uuid(id,'assetId'),row=db.prepare('SELECT status FROM studio_assets WHERE id=?').get(assetId);if(row&&row.status!=='uploading')conflict();if(row)db.prepare('DELETE FROM studio_assets WHERE id=?').run(assetId);return {aborted:true,id:assetId};});},
  read(id,offset,length){return readTx(db,()=>{const row=fetch(id);if(row.status!=='ready')invalid('assetId');if(!verifiedReady.has(row.id)){verifyChunks(row);verifiedReady.add(row.id);}integer(offset,'offset',0,row.byte_count-1);integer(length,'length',1,Math.min(row.byte_count-offset,limits.chunk));return {id:row.id,offset,length,mime:row.mime,sha256:row.sha256,data:range(row.id,offset,length).toString('base64')};});},
  handle(input){switch(input?.action){
   case 'list':shape(input,['action','projectId']);return readTx(db,()=>projectAssets(db,uuid(input.projectId,'projectId')).rows.map(map));
   case 'begin':return begin(input);
   case 'deriveAudio':return deriveAudio(input);
   case 'append':shape(input,['action','assetId','offset','data']);return this.appendChunk(input.assetId,input.offset,canonicalBytes(input.data));
   case 'complete':shape(input,['action','assetId']);return complete(input.assetId);
   case 'abort':shape(input,['action','assetId']);return this.abort(input.assetId);
   case 'read':shape(input,['action','assetId','offset','length']);return this.read(input.assetId,input.offset,input.length);
   case 'clipFrameMap':shape(input,['action','assetId']);return readTx(db,()=>{
    const row=fetch(input.assetId);if(row.kind!=='clip'||row.status!=='ready')invalid('assetId');verifyChunks(row);
    const actual=inspectClip((off,len)=>range(row.id,off,len),row.byte_count,row.mime);
    const saved=db.prepare('SELECT * FROM studio_clip_metadata WHERE asset_id=?').get(row.id);
    if(!saved||saved.video_codec!==actual.videoCodec||saved.audio_codec!==actual.audioCodec||saved.frame_count!==actual.frameCount||saved.audio_duration_ms!==actual.audioDurationMs||row.width!==actual.width||row.height!==actual.height||row.duration_ms!==actual.durationMs)invalid('media');
    const {frameMapSha256,framePtsUs,endUs}=actual;return {assetId:row.id,sha256:row.sha256,frameMapSha256,framePtsUs,endUs};
   });
   case 'inspect':shape(input,['action','assetId']);return readTx(db,()=>map(fetch(input.assetId)));
   default:invalid('action');
  }},
  close(){db.close();}
 };
}
