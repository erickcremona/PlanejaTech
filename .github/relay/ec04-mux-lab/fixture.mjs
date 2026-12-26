export const LIMIT=16*1024*1024,COUNT=1440;
export const RAW_SHA='9815be7995ca1a3eaa60a33cf4aee5fac22baf36b127d45e3ff2903757f1ad3d';
export const META_SHA='3bc52ef46cf0a672c955096f07a32743aab80883f748b9bb308daa6675aa6558';
export const stamp=i=>Math.round(i*1_000_000/24);
function need(v,msg){if(!v)throw Error(msg)}
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
export async function parseFixture(raw,metadata){
 need(raw instanceof Uint8Array&&metadata instanceof Uint8Array&&raw.length===6636489&&metadata.length===138410,'exact fixture bytes');
 need(await sha(raw)===RAW_SHA&&await sha(metadata)===META_SHA,'exact fixture SHA');
 const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(metadata)),dv=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),t=new TextDecoder();
 need(m.classification==='qa-original-packet-transfer'&&m.seconds===60&&m.sha256===RAW_SHA&&m.rawBytes===raw.length&&m.packets.length===COUNT,'fixture metadata');
 need(t.decode(raw.subarray(0,4))==='DKIF'&&dv.getUint16(6,true)===32&&t.decode(raw.subarray(8,12))==='VP80'&&dv.getUint16(12,true)===640&&dv.getUint16(14,true)===360&&dv.getUint32(16,true)===24&&dv.getUint32(20,true)===1&&dv.getUint32(24,true)===COUNT,'IVF header');
 const packets=[];let pos=32;
 for(let i=0;i<COUNT;i++){
  const p=m.packets[i];need(pos+12<=raw.length,'truncated packet header');
  const n=dv.getUint32(pos,true),ordinal=dv.getBigUint64(pos+4,true);pos+=12;
  need(n>=3&&pos+n<=raw.length&&ordinal===BigInt(i)&&p.index===i&&p.bytes===n&&p.actualTimestampUs===stamp(i)&&p.actualDurationUs===stamp(i+1)-stamp(i),'packet timing');
  const data=raw.slice(pos,pos+n);pos+=n;const type=(data[0]&1)?'delta':'key';
  need((data[0]&16)!==0&&type===p.type&&(i%48!==0||type==='key'),'packet flags');
  packets.push({data,type,timestampUs:p.actualTimestampUs,durationUs:p.actualDurationUs,index:i});
 }
 need(pos===raw.length,'trailing packet bytes');return packets;
}
export function boundedWriter(){
 const bytes=new Uint8Array(LIMIT);let end=0,closed=false;const ranges=[];
 const writable=new WritableStream({write(chunk){
  need(!closed&&chunk.type==='write'&&chunk.data instanceof Uint8Array&&Number.isSafeInteger(chunk.position)&&chunk.position>=0&&chunk.position<=LIMIT-chunk.data.length,'output cap/range');
  const limit=chunk.position+chunk.data.length;bytes.set(chunk.data,chunk.position);end=Math.max(end,limit);
  ranges.push([chunk.position,limit]);need(ranges.length<=100000,'write count bound');
 },close(){closed=true},abort(){closed=true}});
 return {writable,finish(){
  need(closed&&end>0&&end<=LIMIT,'unfinished output');let covered=0;
  for(const [start,stop] of ranges.sort((a,b)=>a[0]-b[0])){need(start<=covered,'unwritten output gap');covered=Math.max(covered,stop)}
  need(covered===end,'incomplete output range');return bytes.slice(0,end);
 }};
}
export async function muxFixture(lib,raw,meta){
 const packets=await parseFixture(raw,meta),writer=boundedWriter();
 const target=new lib.StreamTarget(writer.writable,{chunked:false});
 const output=new lib.Output({format:new lib.WebMOutputFormat({appendOnly:false,minimumClusterDuration:1}),target});
 const source=new lib.EncodedVideoPacketSource('vp8');
 output.addVideoTrack(source,{maximumPacketCount:COUNT,frameRate:24});
 output.setMetadataTags({creationTime:null});
 try{
  await output.start();
  for(const p of packets){
   const packet=new lib.EncodedPacket(p.data,p.type,p.timestampUs/1e6,p.durationUs/1e6,p.index);
   need(packet.microsecondTimestamp===p.timestampUs&&packet.microsecondDuration===p.durationUs,'input timing changed');
   await source.add(packet,p.index===0?{decoderConfig:{codec:'vp8',codedWidth:640,codedHeight:360}}:undefined);
  }
  await output.finalize();need(await sha(raw)===RAW_SHA,'input mutated');return writer.finish();
 }catch(e){try{await output.cancel()}catch{};throw e}
}
