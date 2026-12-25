// Engineering sample: only non-musical synthetic test tones and geometric shapes.
exports.capture = async function capture(){
 const formats=['video/mp4;codecs=avc1.42001f,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus'];
 const supported=Object.fromEntries(formats.map(m=>[m,MediaRecorder.isTypeSupported(m)]));
 const clips=[];
 for(const [width,height] of [[1280,720],[1920,1080]])for(const mime of formats){
   if(!supported[mime])continue;
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');
   const ac=new AudioContext();await ac.resume();const mix=ac.createMediaStreamDestination();const tone=ac.createOscillator(),gain=ac.createGain();tone.frequency.value=440;gain.gain.value=.1;tone.connect(gain).connect(mix);tone.start();
   const stream=canvas.captureStream(24);stream.addTrack(mix.stream.getAudioTracks()[0]);
   let tHandle,recorder;
   try{
    recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2500000,audioBitsPerSecond:96000});const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=e=>reject(e.error)});const started=performance.now();
    const draw=()=>{const t=performance.now()-started;ctx.fillStyle=t<1000?'#ba4455':'#387ea1';ctx.fillRect(0,0,width,height);ctx.fillStyle='#fff';ctx.fillRect(t/2,100,100,100);};
    draw();tHandle=setInterval(draw,1000/24);recorder.start(200);await new Promise(r=>setTimeout(r,2200));recorder.stop();await stopped;
    const blob=new Blob(chunks,{type:recorder.mimeType});if(blob.size<1000||blob.size>8*1024*1024)throw Error('unexpected output size');
    const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.slice(r.result.lastIndexOf(',')+1));r.onerror=reject;r.readAsDataURL(blob)});
    clips.push({width,height,mimeRequested:mime,mimeActual:recorder.mimeType,bytes:blob.size,elapsedMs:Math.round(performance.now()-started),data});
   }catch(err){clips.push({width,height,mimeRequested:mime,error:String(err?.name??'Error')});}
   finally{clearInterval(tHandle);if(recorder?.state==='recording')recorder.stop();stream.getTracks().forEach(t=>t.stop());tone.stop();await ac.close();}
 }
 return {supported,clips,speechSynthesis:!!window.speechSynthesis,voices:window.speechSynthesis?.getVoices().length??0};
};
exports.save=async function save(result,out,kind){const fs=require('node:fs/promises'),path=require('node:path');await fs.mkdir(out,{recursive:true});for(let i=0;i<result.clips.length;i++){const {data,...clip}=result.clips[i];if(data){const file=kind+'-'+i+'-'+clip.height+(clip.mimeActual.includes('mp4')?'.mp4':'.webm');await fs.writeFile(path.join(out,file),Buffer.from(data,'base64'));clip.file=file}result.clips[i]=clip}await fs.writeFile(path.join(out,kind+'.json'),JSON.stringify(result,null,2));if(!result.clips.some(x=>x.file))throw Error('no actual recording');};
