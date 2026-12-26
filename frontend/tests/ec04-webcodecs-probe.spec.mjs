// Isolated capability probe only. Run on official full Chromium, not product.
import {test,expect} from '@playwright/test';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const sha=b=>createHash('sha256').update(b).digest('hex');
const cap=64*1024*1024;
for(const {width,height,seconds} of [{width:1920,height:1080,seconds:4},{width:1280,height:720,seconds:180}]){
 test('WebCodecs real fixed timestamps '+width+'x'+height+' '+seconds+'s',async({page},info)=>{
  test.setTimeout(900000);
  const srv=createServer((_q,r)=>{r.writeHead(200,{'Content-Type':'text/html'});r.end('<!doctype html><title>Local calibration probe</title>')});
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const denied=[];await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1'){denied.push(u.origin);return r.abort()}return r.continue()});
  let raw=null,offset=0,hashExpected=null,saved=null;
  await page.exposeBinding('qaBytes',async({page:caller,frame},q)=>{expect(caller).toBe(page);expect(frame).toBe(page.mainFrame());expect(new URL(frame.url()).hostname).toBe('127.0.0.1');if(q.type==='begin'){expect(raw).toBeNull();expect(Number.isInteger(q.bytes)&&q.bytes>0&&q.bytes<=cap).toBeTruthy();expect(q.hash).toMatch(/^[a-f0-9]{64}$/);hashExpected=q.hash;raw=Buffer.alloc(q.bytes);return}expect(q.type).toBe('chunk');expect(q.offset).toBe(offset);const b=Buffer.from(q.data,'base64');expect(b.toString('base64')).toBe(q.data);expect(b.length).toBe(Math.min(65536,raw.length-offset));b.copy(raw,offset);offset+=b.length;if(offset===raw.length){expect(sha(raw)).toBe(hashExpected);saved=info.outputPath('actual.webm');await writeFile(saved,raw);await info.attach('actual-webm',{path:saved,contentType:'video/webm'})}});
  try{
   await page.goto('http://127.0.0.1:'+srv.address().port);
   const proof=await page.evaluate(async({width,height,seconds,cap})=>{
    const req=(v,m)=>{if(!v)throw Error(m)};req(isSecureContext&&window.VideoEncoder&&window.AudioEncoder,'WebCodecs unavailable');
    const videoConfig={codec:'vp8',width,height,bitrate:1400000,framerate:24,latencyMode:'quality',hardwareAcceleration:'prefer-software'};
    const audioConfig={codec:'opus',numberOfChannels:1,sampleRate:48000,bitrate:64000,opus:{format:'opus',frameDuration:20000,usedtx:false}};
    const vSupport=await VideoEncoder.isConfigSupported(videoConfig),aSupport=await AudioEncoder.isConfigSupported(audioConfig);req(vSupport.supported&&aSupport.supported,'VP8 or Opus unsupported');
    const cancel=new AbortController();let v,a,metadata=null,audioDecoderConfig=null,packets=[],bytes=0,failure=null,maxV=0,maxA=0;
    const check=()=>{if(cancel.signal.aborted)throw new DOMException('Cancelled','AbortError');if(failure)throw Error('Codec error: '+failure)};
    const output=(type,c,m)=>{const data=new Uint8Array(c.byteLength);c.copyTo(data);bytes+=data.length;if(bytes>cap||packets.length>=20000){failure='bounded output exceeded';return}packets.push({type,t:c.timestamp,d:c.duration,key:c.type==='key',data});if(type===2&&m?.decoderConfig){audioDecoderConfig={codec:m.decoderConfig.codec,sampleRate:m.decoderConfig.sampleRate,numberOfChannels:m.decoderConfig.numberOfChannels};}if(type===2&&m?.decoderConfig?.description){const h=new Uint8Array(m.decoderConfig.description);if(metadata&&metadata.some((x,i)=>x!==h[i]))failure='changed Opus description';metadata=h}};
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');
    v=new VideoEncoder({output:(c,m)=>output(1,c,m),error:e=>failure=e.name});a=new AudioEncoder({output:(c,m)=>output(2,c,m),error:e=>failure=e.name});
    v.configure(videoConfig);a.configure(audioConfig);
    // Backpressure avoids unbounded frame allocations. Authored timestamps are
    // derived solely from integer frames, not real-time scheduling.
    async function capacity(enc){const t=performance.now();while(enc.encodeQueueSize>=6){check();req(performance.now()-t<30000,'Encoder queue stalled');await new Promise(r=>setTimeout(r,5))}check()}
    async function videoFrame(i){await capacity(v);const loud=i>=seconds*12;ctx.fillStyle=loud?'#183fda':'#df181b';ctx.fillRect(0,0,width,height);ctx.fillStyle='white';ctx.fillRect((i%24)*width/24,height*.8,8,40);const t=Math.round(i*1e6/24),d=Math.round((i+1)*1e6/24)-t;const f=new VideoFrame(canvas,{timestamp:t,duration:d});try{v.encode(f,{keyFrame:i%48===0});maxV=Math.max(maxV,v.encodeQueueSize)}finally{f.close()}}
    async function audioFrame(i){await capacity(a);const data=new Float32Array(960),loud=i>=seconds*25;for(let j=0;j<data.length;j++)data[j]=(j%48<24?1:-1)*(loud?.27:.045);const f=new AudioData({format:'f32',sampleRate:48000,numberOfFrames:960,numberOfChannels:1,timestamp:i*20000,data});try{a.encode(f);maxA=Math.max(maxA,a.encodeQueueSize)}finally{f.close()}}
    const begun=performance.now();
    try{for(let i=0,j=0;i<seconds*24||j<seconds*50;){check();if(i<seconds*24&&(j>=seconds*50||i/24<=j/50)){await videoFrame(i++)}else await audioFrame(j++)}await Promise.all([v.flush(),a.flush()]);check()}finally{if(v.state!=='closed')v.close();if(a.state!=='closed')a.close()}
    const encodedMs=performance.now()-begun;
    const vp=packets.filter(p=>p.type===1),op=packets.filter(p=>p.type===2);
    req(vp.length===seconds*24&&vp.every((p,i)=>p.t===Math.round(i*1e6/24)),'Video timestamps/count diverged');
    // Raw WebCodecs Opus registration explicitly defines absent description
    // as no extra metadata and priming samples to discard = 0. Construct
    // standard container identification from the observed decoder config,
    // not an invented encoder preskip. Independent decoder checks unchanged.
    req(audioDecoderConfig?.codec==='opus'&&audioDecoderConfig.sampleRate===48000&&audioDecoderConfig.numberOfChannels===1,'Actual raw Opus decoder config absent');
    if(metadata){const header={length:metadata.length,bytes:Array.from(metadata.subarray(0,64)),signature:new TextDecoder().decode(metadata.subarray(0,8)),observedConfig:audioDecoderConfig,requestedOpusFormat:aSupport.config?.opus?.format,firstAudioTimestamp:op[0]?.t,firstAudioDuration:op[0]?.d,lastAudioTimestamp:op.at(-1)?.t};console.info('EC04_WEB_CODECS_RAW_HEADER '+JSON.stringify(header));req(metadata.length===19&&header.signature==='OpusHead'&&metadata[8]===1&&metadata[9]===audioDecoderConfig.numberOfChannels&&metadata[18]===0,'Unexpected raw Opus header structure');throw Error('Diagnostic only: actual raw Opus returned validated identification header '+JSON.stringify(header));}
    metadata=new Uint8Array(19);metadata.set(new TextEncoder().encode('OpusHead'));metadata[8]=1;metadata[9]=audioDecoderConfig.numberOfChannels;new DataView(metadata.buffer).setUint32(12,audioDecoderConfig.sampleRate,true);
    req(metadata.length===19&&metadata[9]===1,'Invalid raw container identification');
    const preSkip=new DataView(metadata.buffer,metadata.byteOffset,metadata.byteLength).getUint16(10,true),delayUs=preSkip*1e6/48000;
    req(op.length>0&&op.every((p,i)=>p.d===20000&&(!i||p.t===op[i-1].t+20000)),'Opus packet timestamps/durations diverged');
    req(op[0].t===0||Math.abs(op[0].t+delayUs)<=1,'Unexpected Opus priming timestamp');
    const offsetAudio=-op[0].t;
    // Mux exact original packet data. CodecDelay from the emitted header,
    // finite EBML containers, 1ms clock, explicit packet timestamps (rounding
    // at most 0.5ms), no remux cloning or manufactured frames.
    const cat=(...a)=>{const n=a.reduce((s,b)=>s+b.length,0);req(n<=cap,'Mux exceeded cap');const b=new Uint8Array(n);let i=0;for(const x of a){b.set(x,i);i+=x.length}return b};
    const uint=(n,w)=>{let x=BigInt(n);if(!w){w=1;while(x>=(1n<<BigInt(w*8)))w++}const b=new Uint8Array(w);for(let i=w-1;i>=0;i--){b[i]=Number(x&255n);x>>=8n}req(x===0n,'integer overflow');return b};
    const size=n=>{let w=1;while(BigInt(n)>=((1n<<BigInt(w*7))-1n))w++;return uint(BigInt(n)|(1n<<BigInt(w*7)),w)};
    const el=(id,p)=>cat(uint(id),size(p.length),p),u=(id,n)=>el(id,uint(n)),s=(id,x)=>el(id,new TextEncoder().encode(x)),f=(id,n)=>{const b=new Uint8Array(8);new DataView(b.buffer).setFloat64(0,n);return el(id,b)},group=(id,...a)=>el(id,cat(...a));
    const ebml=group(0x1a45dfa3,u(0x4286,1),u(0x42f7,1),u(0x42f2,4),u(0x42f3,8),s(0x4282,'webm'),u(0x4287,4),u(0x4285,2));
    const durationMs=Math.max(Math.round((vp.at(-1).t+vp.at(-1).d)/1000),Math.round((op.at(-1).t+offsetAudio+op.at(-1).d)/1000-delayUs/1000));
    req(Math.abs(durationMs-seconds*1000)<=40,'Actual duration diverged');
    const info=group(0x1549a966,u(0x2ad7b1,1000000),f(0x4489,durationMs),s(0x4d80,'Independent local QA'),s(0x5741,'Independent local QA'));
    const tracks=group(0x1654ae6b,group(0xae,u(0xd7,1),u(0x73c5,1),u(0x83,1),s(0x86,'V_VP8'),u(0x23e383,41666667),group(0xe0,u(0xb0,width),u(0xba,height))),group(0xae,u(0xd7,2),u(0x73c5,2),u(0x83,2),s(0x86,'A_OPUS'),el(0x63a2,metadata),u(0x56aa,Math.round(delayUs*1000)),u(0x56bb,80000000),group(0xe1,f(0xb5,48000),u(0x9f,1))));
    const ordered=packets.map(p=>({...p,ms:Math.round((p.t+(p.type===2?offsetAudio:0))/1000)})).sort((a,b)=>a.ms-b.ms||a.type-b.type);
    const clusters=[];let origin=-1,blocks=[];
    for(const p of ordered){if(origin<0||p.ms-origin>=2000){if(blocks.length)clusters.push(group(0x1f43b675,u(0xe7,origin),...blocks));origin=p.ms;blocks=[]}const rel=p.ms-origin;req(rel>=0&&rel<=32767,'cluster timestamp out of range');blocks.push(el(0xa3,cat(Uint8Array.of(0x80|p.type,rel>>8,rel&255,p.key?128:0),p.data)))}
    if(blocks.length)clusters.push(group(0x1f43b675,u(0xe7,origin),...blocks));
    const raw=cat(ebml,group(0x18538067,info,tracks,...clusters));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),x=>x.toString(16).padStart(2,'0')).join('');
    await window.qaBytes({type:'begin',bytes:raw.length,hash});
    for(let i=0;i<raw.length;i+=65536){let str='';for(let k=i;k<Math.min(raw.length,i+65536);k+=16384)str+=String.fromCharCode(...raw.subarray(k,Math.min(raw.length,i+65536,k+16384)));await window.qaBytes({type:'chunk',offset:i,data:btoa(str)})}
    // Explicit abort proof on an actual independent initialized VP8 encoder.
    const aborted=new AbortController();let cancelled=false,emitted=0;
    const ce=new VideoEncoder({output:()=>emitted++,error:()=>{}});ce.configure(videoConfig);
    try{for(let i=0;i<6;i++){const f=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/24)});try{ce.encode(f)}finally{f.close()}}aborted.abort();if(aborted.signal.aborted){ce.reset();throw new DOMException('Cancelled','AbortError')}}catch(e){cancelled=e.name==='AbortError'}finally{if(ce.state!=='closed')ce.close()}
    req(cancelled&&ce.state==='closed'&&ce.encodeQueueSize===0,'Cancellation failed');
    return {rawOpusDecoderConfig:audioDecoderConfig,metadataOrigin:"container identification derived from observed raw config, no priming discard per W3C",encodedMs,frames:vp.length,audioPackets:op.length,maxV,maxA,preSkip,firstAudio:op[0].t,lastAudio:op.at(-1).t,durationMs,bytes:raw.length,hash,cancelled,postCancelQueue:ce.encodeQueueSize,emittedBeforeCancel:emitted};
   },{width,height,seconds,cap});
   expect(saved).toBeTruthy();expect(offset).toBe(raw.length);expect(denied).toEqual([]);
   const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-show_packets','-show_entries','stream=index,codec_name,codec_type,width,height,nb_read_frames:packet=stream_index,pts_time,dts_time,duration_time','-of','json',saved],{maxBuffer:12*1024*1024,encoding:'utf8'}));
   const vs=probe.streams.find(x=>x.codec_type==='video'),as=probe.streams.find(x=>x.codec_type==='audio');expect(vs.codec_name).toBe('vp8');expect(as.codec_name).toBe('opus');expect(vs.width).toBe(width);expect(vs.height).toBe(height);expect(+vs.nb_read_frames).toBe(seconds*24);
   const vp=probe.packets.filter(p=>p.stream_index===vs.index),ap=probe.packets.filter(p=>p.stream_index===as.index);expect(vp.length).toBe(seconds*24);expect(vp.every((p,i)=>Math.abs(+p.pts_time-i/24)<=.001)).toBeTruthy();
   expect(ap.every((p,i)=>!i||+p.pts_time>+ap[i-1].pts_time)).toBeTruthy();
   execFileSync('ffmpeg',['-nostdin','-v','error','-xerror','-i',saved,'-map','0:v:0','-map','0:a:0','-fps_mode:v','passthrough','-enc_time_base:v','1:1000','-f','null','-'],{timeout:300000,maxBuffer:1024*1024});
   const pcm=execFileSync('ffmpeg',['-v','error','-i',saved,'-map','0:a:0','-f','f32le','-ar','48000','-ac','1','-'],{maxBuffer:64*1024*1024});
   const levels=[];for(let i=0;i+960*4<=pcm.length;i+=960*4){let en=0;for(let k=0;k<960;k++){const x=pcm.readFloatLE(i+k*4);en+=x*x}levels.push(Math.sqrt(en/960))}
   const peak=(a,b)=>Math.max(...levels.slice(Math.round(a*50),Math.round(b*50)));
   expect(peak(.25,seconds/2-.25)).toBeGreaterThan(.015);expect(peak(seconds/2+.25,seconds-.25)).toBeGreaterThan(peak(.25,seconds/2-.25)*2);
   const marker=levels.findIndex((x,i)=>i>seconds/2*50-10&&x>.12)/50;expect(Math.abs(marker-seconds/2)).toBeLessThanOrEqual(2/24+.020);
   const pixels=execFileSync('ffmpeg',['-v','error','-i',saved,'-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-fps_mode','passthrough','-'],{maxBuffer:1024*1024});
   expect(pixels.length).toBe(seconds*24*3);const visual=Array.from({length:seconds*24},(_,i)=>pixels[i*3+2]-pixels[i*3]).findIndex(x=>x>80)/24;expect(Math.abs(visual-seconds/2)).toBeLessThanOrEqual(1/24);expect(Math.abs(marker-visual)).toBeLessThanOrEqual(2/24+.020);
   await writeFile(info.outputPath('proof.json'),JSON.stringify({...proof,independent:{videoFrames:vp.length,audioPackets:ap.length,decodedPcmFrames:pcm.length/4,marker,visual}},null,2));
  }finally{await new Promise(r=>srv.close(r))}
 });
}
