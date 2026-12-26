"""Prepare diagnostic-only copy. Exact original hashes required; no scheduler/guard edits."""
import pathlib,sys,hashlib
root=pathlib.Path(sys.argv[1])
composer=root/'frontend/src/studio2/composer-export.mjs'
test=root/'frontend/tests/estudio2-video.spec.mjs'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(composer)=='1f624d0bcae4b787671ca2acd5eca78f3d0749a94fdbf317cf47a71094daf7a8'
assert sha(test)=='ca230b347ff9da17ab51b5f87c70e4b58ffd5c2d6ccf09410f2e48f0b9bae10a'
s=composer.read_text()
def sub(old,new):
 global s
 assert s.count(old)==1,old
 s=s.replace(old,new)
sub(" check(signal);const destination=context.createMediaStreamDestination()", """ // Diagnostic runner copy only: fixed numeric arrays, no per-tick I/O.
 const trace={format,frameCount:c.frameCount,durationMs:c.durationMs,channels:c.channels,audioFrames:c.audioFrames,
  canvas:[c.canvas.width,c.canvas.height],userAgent:navigator.userAgent,sampleRate:context.sampleRate,
  frames:new Float64Array(4320*12).fill(NaN),
  ticks:new Float64Array(50000*3),tickCount:0,tickOverflow:0,events:[],raw:null,rawComplete:false};
 globalThis.__ec04Trace=trace;
 const event=(name,value=null)=>{if(trace.events.length<2048)trace.events.push([name,performance.now(),context.currentTime,value]);};
 const frame=(i,col,v)=>{if(i>=0&&i<4320)trace.frames[i*12+col]=v;};
 event('prep-start'); 
 check(signal);const destination=context.createMediaStreamDestination()""")
sub(" await c.drawFrame(0);const video=", " event('prep-audio-done');frame(0,0,performance.now());await c.drawFrame(0);frame(0,1,performance.now());const video=")
sub("  const blob=await new Promise", "  event('recorder-created');recorder.addEventListener('start',()=>event('recorder-start-event'),{once:true});\n  const blob=await new Promise")
sub("const finish=(e)=>{if(done)return;done=true;clear();", "const finish=(e)=>{if(done)return;done=true;event('finish',e?String(e.message):null);trace.raw=new Blob(parts);trace.rawComplete=!e&&end&&total>0;clear();")
sub("recorder.ondataavailable=e=>{if(done||!e.data.size)return;", "recorder.ondataavailable=e=>{event('chunk',e.data.size);if(done||!e.data.size)return;")
sub("recorder.onstop=()=>{if(!end||!total)", "recorder.onstop=()=>{event('recorder-stop-event');if(!end||!total)")
sub("recorder.start(250);const begin=context.currentTime+.015;source.start(begin);track.requestFrame();",
"event('recorder-start-call');recorder.start(250);const begin=context.currentTime+.015;trace.begin=begin;source.start(begin);event('source-start-scheduled',begin);frame(0,2,performance.now());frame(0,3,context.currentTime);track.requestFrame();frame(0,4,performance.now());")
sub("check(signal);const elapsed=context.currentTime-begin;", """check(signal);const elapsed=context.currentTime-begin;
     const tn=trace.tickCount++;if(tn<50000){trace.ticks[tn*3]=performance.now();trace.ticks[tn*3+1]=elapsed;trace.ticks[tn*3+2]=next;}else trace.tickOverflow++;""")
sub("end=true;recorder.stop();return;", "end=true;event('recorder-stop-call');recorder.stop();return;")
sub("await c.drawFrame(next);if(done)return;check(signal);track.requestFrame();next++;reportBrowserProgress(next,c.frameCount,onProgress);",
"""frame(next,0,performance.now());frame(next,5,elapsed);await c.drawFrame(next);frame(next,1,performance.now());if(done)return;check(signal);frame(next,2,performance.now());frame(next,3,context.currentTime);track.requestFrame();frame(next,4,performance.now());next++;frame(next-1,6,performance.now());reportBrowserProgress(next,c.frameCount,onProgress);frame(next-1,7,performance.now());""")
sub("check(signal);const bytes=new Uint8Array(await blob.arrayBuffer());return format==='webm-vp8-opus'?finalizeWebm(bytes,c.durationMs):bytes;", 
"""check(signal);const bytes=new Uint8Array(await blob.arrayBuffer());event('finalizer-start',bytes.length);
  try{const output=format==='webm-vp8-opus'?finalizeWebm(bytes,c.durationMs):bytes;trace.finalizer='accepted';event('finalizer-end',output.length);trace.output=new Blob([output]);return output;}
  catch(e){trace.finalizer='rejected';event('finalizer-error',String(e.message));throw e;}""")
composer.write_text(s)
# Original test remains exact except two observer calls in the diagnostic copy.
s=test.read_text()
start=s.index("for(const profile of [{resolution:'1080p'")
end=s.index('// Supplement: actual saved clip',start)
section=s[start:end]
needle='  await h.reopen();'
assert section.count(needle)==1
section=section.replace(needle,'  await captureTrace(page);\n'+needle)
needle=' }finally{await h.close();}'
assert section.count(needle)==1
section=section.replace(needle,' }finally{try{await captureTrace(page);}finally{await h.close();}}')
s=s[:start]+section+s[end:]
s += """
// Diagnostic-only receipt. No marker, scene, fixture or assertion modifications.
// Save exact blobs in bounded chunks, without re-encoding or remuxing.
async function captureTrace(page){
 const {mkdir,open,writeFile}=await import('node:fs/promises');
 const {join}=await import('node:path');
 const dir=process.env.EC04_TRACE_OUT;if(!dir)throw Error('missing diagnostic directory');
 await mkdir(dir,{recursive:true});
 const receipt=await page.evaluate(()=>{const t=globalThis.__ec04Trace;if(!t||t.captured)return null;
  const {frames,ticks,raw,output,...rest}=t;return {...rest,frames:Array.from(frames),ticks:Array.from(ticks.subarray(0,Math.min(t.tickCount,50000)*3)),rawBytes:raw?.size??0,outputBytes:output?.size??0};});
 if(!receipt)return;
 await writeFile(join(dir,'trace.json'),JSON.stringify(receipt),{flag:'wx'});
 for(const [field,n] of [['raw',receipt.rawBytes],['output',receipt.outputBytes]]){
  if(!n)continue;if(n>64*1024*1024)throw Error('diagnostic blob exceeds original cap');
  const f=await open(join(dir,field+(receipt.format==='webm-vp8-opus'?'.webm':'.mp4')),'wx');
  try{for(let offset=0;offset<n;offset+=128*1024){
   const data=await page.evaluate(async({field,offset})=>{const b=new Uint8Array(await globalThis.__ec04Trace[field].slice(offset,offset+128*1024).arrayBuffer());let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return btoa(s);},{field,offset});
   const b=Buffer.from(data,'base64');if(b.length!==Math.min(128*1024,n-offset))throw Error('diagnostic chunk length mismatch');await f.writeFile(b);
  }}finally{await f.close();}
 }
 await page.evaluate(()=>{globalThis.__ec04Trace.captured=true;});
}
"""
test.write_text(s)
print('diagnostic-copy hashes',sha(composer),sha(test))
