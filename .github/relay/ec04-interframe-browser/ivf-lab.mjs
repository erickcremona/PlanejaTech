// QA transfer wrapper, NOT a playable product format or production muxer.
export const LIMIT=16*1024*1024, WIDTH=640, HEIGHT=360, FPS=24;
export const stamp=i=>Math.round(i*1_000_000/FPS);
const req=(v,m)=>{if(!v)throw Error(m)};
function valid(x,i){
 req(x.timestamp===stamp(i)&&x.duration===stamp(i+1)-stamp(i),'indexed timestamp mismatch');
 const b=x.data;req(b instanceof Uint8Array&&b.length>=3&&(b[0]&16)===16,'unshown or invalid VP8 packet');
 const key=(b[0]&1)===0;req(x.type===(key?'key':'delta'),'actual flag mismatch');req(i%48!==0||key,'requested keyframe absent');
 if(key)req(b.length>=10&&b[3]===0x9d&&b[4]===1&&b[5]===0x2a&&((b[6]|b[7]<<8)&0x3fff)===640&&((b[8]|b[9]<<8)&0x3fff)===360,'keyframe dimensions mismatch');
}
export function packIvf(chunks,count){
 req(Number.isInteger(count)&&count>=24&&count<=1440&&count===chunks.length,'frame count bound');
 let size=32;for(let i=0;i<count;i++){valid(chunks[i],i);size+=chunks[i].data.length+12;req(size<=LIMIT,'QA packet transfer byte bound')}
 const b=new Uint8Array(size),view=new DataView(b.buffer);
 b.set(new TextEncoder().encode('DKIF'),0);view.setUint16(6,32,true);b.set(new TextEncoder().encode('VP80'),8);
 view.setUint16(12,640,true);view.setUint16(14,360,true);view.setUint32(16,24,true);view.setUint32(20,1,true);view.setUint32(24,count,true);
 let pos=32;const manifest=[];
 for(let i=0;i<count;i++){let x=chunks[i];view.setUint32(pos,x.data.length,true);view.setBigUint64(pos+4,BigInt(i),true);pos+=12;b.set(x.data,pos);pos+=x.data.length;
 manifest.push({index:i,actualTimestampUs:x.timestamp,actualDurationUs:x.duration,type:x.type,bytes:x.data.length})}
 return {bytes:b,manifest};
}
