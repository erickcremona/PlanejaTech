const inputChunk=256*1024,outputChunk=128*1024,limit=64*1024*1024;
const abort=()=>Object.assign(Error('Composição cancelada.'),{name:'AbortError'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=/^[0-9a-f]{64}$/;
function encode(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);}
function decode(data,length){if(typeof data!=='string'||data.length!==4*Math.ceil(length/3))throw Error('Bloco inválido.');const s=atob(data);if(s.length!==length||btoa(s)!==data)throw Error('Bloco inválido.');return Uint8Array.from(s,c=>c.charCodeAt(0));}
function channel(event,id,signal){
 let pending=null;
 const receive=({detail:d})=>{if(!d||d.id!==id||!pending)return;const p=pending;if(['failed','cancelled','timeout','busy'].includes(d.state)){
  // Only the final copy request may report a known user picker cancellation.
  // A write cancellation or unknown reason remains an unconfirmed copy.
  if(event==='planeja-android-studio-video-copy'&&p.match.pickerCancel===true&&d.state==='cancelled'&&d.reason==='picker_cancelled')p.done(Object.assign(Error('Seleção de destino cancelada.'),{code:'picker_cancelled'}));
  else p.done(Error('Falha na codificação ou cópia nativa.'));
  return;
 }try{if(!p.match(d))throw Error('Resposta nativa divergente.');p.done(null,d);}catch(e){p.done(e);}};
 window.addEventListener(event,receive);
 function request(send,match){if(signal?.aborted)return Promise.reject(abort());if(pending)return Promise.reject(Error('Operação nativa pendente.'));
 return new Promise((resolve,reject)=>{
  const cancel=()=>done(abort()),timer=setTimeout(()=>done(Error('Tempo de resposta nativa excedido.')),match.timeout??(match.long?90000:30000));
  const done=(err,d)=>{if(pending?.done!==done)return;pending=null;clearTimeout(timer);signal?.removeEventListener('abort',cancel);err?reject(err):resolve(d);};pending={match,done};signal?.addEventListener('abort',cancel,{once:true});try{send();}catch(e){done(e);}
 });}
 return {request,close(){pending?.done(abort());window.removeEventListener(event,receive);}};
}
export async function encodeNativeVideo({metadata:m,getFrame,getAudio,signal,onEncoded=()=>{},onChunk=()=>{},onProgress=()=>{}}){
 if(!m||Object.keys(m).some(k=>!['jobId','attemptId','snapshotHash','width','height','fps','frameCount','sampleRate','channels','audioFrames','format'].includes(k))||!uuid.test(m.jobId)||!uuid.test(m.attemptId)||!hash.test(m.snapshotHash)||![[1280,720],[1920,1080]].some(([w,h])=>m.width===w&&m.height===h)||m.fps!==24||!Number.isInteger(m.frameCount)||m.frameCount<24||m.frameCount>4320||m.sampleRate!==48000||![1,2].includes(m.channels)||m.audioFrames!==m.frameCount*2000||m.format!=='mp4-avc-aac')throw Error('Perfil de vídeo inválido.');
 if(signal?.aborted)throw abort();
 const n=window.PlanejaAndroid,id=m.attemptId,c=channel('planeja-android-studio-video',id,signal);let complete=false;
 const wait=(send,match)=>c.request(send,match);
 try{
  await wait(()=>n.startStudioVideo(id,JSON.stringify(m)),d=>d.state==='ready');
  let audioOffset=0;
  for(let i=0;i<m.frameCount;i++){
   const f=await getFrame(i);if(!(f instanceof Uint8Array||f instanceof Uint8ClampedArray)||f.length!==m.width*m.height*4)throw Error('Quadro inválido.');
   for(let offset=0;offset<f.length;offset+=inputChunk){const b=f.subarray(offset,offset+inputChunk);await wait(()=>n.writeStudioVideoFrame(id,i,offset,encode(b)),d=>d.state==='frame-ack'&&d.index===i&&d.offset===offset+b.length);}
   const samples=await getAudio(i*2000,2000);if(!(samples instanceof Uint8Array)||samples.length!==2000*m.channels*2)throw Error('PCM inválido.');
   for(let pos=0;pos<samples.length;pos+=inputChunk){const b=samples.subarray(pos,pos+inputChunk),offset=audioOffset;await wait(()=>n.writeStudioVideoAudio(id,offset,encode(b)),d=>d.state==='audio-ack'&&d.offset===offset+b.length);audioOffset+=b.length;}
   onProgress((i+1)/m.frameCount*.85);
  }
  const match=d=>d.state==='encoded'&&d.format===m.format&&Number.isInteger(d.bytes)&&d.bytes>0&&d.bytes<=limit&&hash.test(d.sha256)&&d.width===m.width&&d.height===m.height&&d.frameCount===m.frameCount&&Math.abs(d.durationMs-m.frameCount*1000/24)<=125;match.timeout=Math.min(480000,120000+m.frameCount*1000/24*2);
  const result=await wait(()=>n.finishStudioVideo(id),match);await onEncoded(result);
  for(let offset=0;offset<result.bytes;offset+=outputChunk){const length=Math.min(outputChunk,result.bytes-offset),d=await wait(()=>n.readStudioVideo(id,offset,length),d=>d.state==='result-chunk'&&d.offset===offset),bytes=decode(d.data,length);await onChunk({offset,bytes});onProgress(.85+.14*(offset+length)/result.bytes);}
  n.closeStudioVideo(id);complete=true;return result;
 }finally{c.close();if(!complete)try{n.cancelStudioVideo(id);}catch{}}
}
export async function saveNativeVideo({metadata,bytes,signal}){
 if(!metadata||!(bytes instanceof Uint8Array)||!Number.isInteger(metadata.bytes)||metadata.bytes!==bytes.length||bytes.length<32||bytes.length>limit||typeof metadata.sha256!=='string'||!hash.test(metadata.sha256))throw Error('Metadados da cópia inválidos.');
 // Capture expected values before sending; a successful native event alone
 // does not attest that the chosen destination contains the verified output.
 const expectedBytes=metadata.bytes,expectedSha=metadata.sha256;
 if(signal?.aborted)throw abort();
 const n=window.PlanejaAndroid,id=crypto.randomUUID(),c=channel('planeja-android-studio-video-copy',id,signal);let complete=false;
 try{
  await c.request(()=>n.beginStudioVideoCopy(id,JSON.stringify(metadata)),d=>d.state==='ready');
  for(let offset=0;offset<bytes.length;offset+=outputChunk){const b=bytes.subarray(offset,offset+outputChunk);await c.request(()=>n.writeStudioVideoCopy(id,offset,encode(b)),d=>d.state==='copy-ack'&&d.offset===offset+b.length);}
  const match=d=>d.state==='saved'&&d.bytes===expectedBytes&&d.sha256===expectedSha;
  match.long=true;match.pickerCancel=true;const receipt=await c.request(()=>n.finishStudioVideoCopy(id),match);complete=true;return receipt;
 }finally{c.close();if(!complete)try{n.cancelStudioVideoCopy(id);}catch{}}
}
