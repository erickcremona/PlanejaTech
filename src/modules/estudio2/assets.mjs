import {createHash,randomUUID} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {statfsSync} from 'node:fs';
import {openDatabase,studioMigrations,runTransaction} from '../../runtime/database.mjs';
import {conflict,integer,invalid,readTx,shape,text,uuid} from '../acompanhamento/common.mjs';
import {limits,projectAssets} from './validate.mjs';
import {studioMutation} from './operations.mjs';
const formats=new Map([['image/png','image'],['audio/wav','audio'],['audio/wave','audio']]);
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
function wav(range,n){
 if(n<44)invalid('media');const h=range(0,12);if(!h.subarray(0,4).equals(Buffer.from('RIFF'))||h.readUInt32LE(4)!==n-8||!h.subarray(8,12).equals(Buffer.from('WAVE')))invalid('media');
 let pos=12,fmt=null,dataSize=null,iterations=0;
 while(pos+8<=n){
  if(++iterations>1024)invalid('media');const c=range(pos,8),typeBytes=c.subarray(0,4),type=typeBytes.toString('latin1'),length=c.readUInt32LE(4),next=pos+8+length+(length%2);if(next>n||!typeBytes.every(b=>b>=32&&b<=126)||length%2&&range(next-1,1)[0]!==0)invalid('media');
  if(type==='fmt '){if(fmt||dataSize!==null||![16,18].includes(length)||length===18&&range(pos+24,2).readUInt16LE(0)!==0)invalid('media');const f=range(pos+8,16),channels=f.readUInt16LE(2),sampleRate=f.readUInt32LE(4),byteRate=f.readUInt32LE(8),block=f.readUInt16LE(12),bits=f.readUInt16LE(14);
   if(f.readUInt16LE(0)!==1||![1,2].includes(channels)||sampleRate<8000||sampleRate>48000||![8,16,24].includes(bits)||block!==channels*bits/8||byteRate!==sampleRate*block)invalid('media');fmt={byteRate,block};
  }
  if(type==='data'){if(!fmt||dataSize!==null)invalid('media');dataSize=length;}
  pos=next;
 }
 if(pos!==n||!fmt||!dataSize||dataSize%fmt.block)invalid('media');
 const durationMs=Math.round(dataSize/fmt.byteRate*1000);if(durationMs<1||durationMs>180000)invalid('media');return {width:null,height:null,durationMs};
}
const map=row=>({id:row.id,projectId:row.project_id,kind:row.kind,mime:row.mime,bytes:row.byte_count,sha256:row.sha256,authorization:row.authorization,provenance:row.provenance,status:row.status,received:row.received,durationMs:row.duration_ms,width:row.width,height:row.height});
export function openMediaStore(dir,{libraryLimitBytes=limits.libraryBytes,diskStats=statfsSync,operationLimitCount,operationLimitBytes}={}){
 if(!Number.isSafeInteger(libraryLimitBytes)||libraryLimitBytes<1||libraryLimitBytes>limits.libraryBytes||typeof diskStats!=='function')invalid('quota');
 const db=openDatabase(dir,{migrations:studioMigrations});
 let mutateStudio;try{mutateStudio=studioMutation(db,{operationLimitCount,operationLimitBytes});}catch(e){db.close();throw e;}
 const fetch=id=>{const r=db.prepare('SELECT * FROM studio_assets WHERE id=?').get(uuid(id,'assetId'));if(!r)invalid('assetId');return r;};
 const chunks=db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? AND offset<? AND offset+length(bytes)>? ORDER BY offset');
 const verifiedReady=new Set();
 function reserved(){return db.prepare("SELECT coalesce(sum(byte_count),0) AS bytes,coalesce(sum(CASE WHEN status='uploading' THEN byte_count-received ELSE 0 END),0) AS pending FROM studio_assets").get();}
 function diskRoom(bytes){let available;try{const st=diskStats(dir,{bigint:true});available=BigInt(st.bavail)*BigInt(st.bsize);}catch{invalid('storage');}if(available<BigInt(limits.storageReserve)+BigInt(bytes))invalid('storage');}
 function verifyChunks(row){
  const hash=createHash('sha256');let next=0;
  for(const c of db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset').iterate(row.id)){const b=Buffer.from(c.bytes);if(c.offset!==next)invalid('media');hash.update(b);next+=b.length;}
  if(next!==row.byte_count||hash.digest('hex')!==row.sha256)invalid('sha256');
 }

 function range(id,off,len){
  const parts=[];let next=off;
  for(const c of chunks.iterate(id,off+len,off)){const b=Buffer.from(c.bytes),from=Math.max(off-c.offset,0),to=Math.min(off+len-c.offset,b.length);if(c.offset+from!==next||to<=from)invalid('media');parts.push(b.subarray(from,to));next=c.offset+to;}
  if(next!==off+len)invalid('media');return Buffer.concat(parts,len);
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
   const metadata=row.mime==='image/png'?png(read(0,row.byte_count)):wav(read,row.byte_count);
   db.prepare("UPDATE studio_assets SET status='ready',width=?,height=?,duration_ms=? WHERE id=?").run(metadata.width,metadata.height,metadata.durationMs,row.id);
   return map(fetch(row.id));
  });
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
   case 'append':shape(input,['action','assetId','offset','data']);return this.appendChunk(input.assetId,input.offset,canonicalBytes(input.data));
   case 'complete':shape(input,['action','assetId']);return complete(input.assetId);
   case 'abort':shape(input,['action','assetId']);return this.abort(input.assetId);
   case 'read':shape(input,['action','assetId','offset','length']);return this.read(input.assetId,input.offset,input.length);
   case 'inspect':shape(input,['action','assetId']);return readTx(db,()=>map(fetch(input.assetId)));
   default:invalid('action');
  }},
  close(){db.close();}
 };
}
