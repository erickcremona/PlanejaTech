"""Independent exact source/decoded clip regression for fictional QA only.
Android native encoder has deterministic 24-fps output. Windows MediaRecorder
is realtime but must meet the approved cadence and exact frame-count limits.
"""
import pathlib,sys,subprocess,json,hashlib,struct,math
src,out=map(pathlib.Path,sys.argv[1:3]);mode=sys.argv[3];profile=sys.argv[4]
assert mode in ('silent','mix') and profile in ('android-deterministic','windows-realtime')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(src)=='0bbadcb428197223cfd7b7b0fd723a307a100848e734f6ca112e8d96e7482d27','Source calibration SHA mismatch'
def run(*a):
 r=subprocess.run(a,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
 assert r.returncode==0,f'{a[0]} decoder failed: {r.stderr[-500:].decode(errors="replace")}'
 assert not r.stderr.strip(),f'{a[0]} decoder warning: {r.stderr[-500:].decode(errors="replace")}'
 return r.stdout
def observe(p):
 meta=json.loads(run('ffprobe','-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,pkt_duration_time','-of','json',str(p)))
 ts=[float(x['best_effort_timestamp_time']) for x in meta['frames']]
 # Millisecond inspection output timebase preserves source decoded frame order;
 # it does not retime or regenerate the tested artifact. No warning suppressed.
 b=run('ffmpeg','-v','error','-xerror','-i',str(p),'-map','0:v:0','-vf','scale=1:1','-pix_fmt','rgb24','-fps_mode','passthrough','-enc_time_base:v','1:1000','-f','rawvideo','-')
 assert len(b)==3*len(ts),'Independent pixel/frame count mismatch'
 return [{'pts':t,'rgb':list(b[i*3:i*3+3]),'duration':float(meta['frames'][i].get('pkt_duration_time',1/24))} for i,t in enumerate(ts)]
def clock(frames,count,kind):
 assert len(frames)==count,'Output exact frame count mismatch'
 ts=[x['pts'] for x in frames];gaps=[b-a for a,b in zip(ts,ts[1:])];assert all(math.isfinite(x) for x in ts+gaps)
 assert all(x>0 for x in gaps),'Nonmonotonic decoded frame time'
 offset=max(abs(t-i/24) for i,t in enumerate(ts));gap=max(gaps)
 if kind=='android-deterministic': assert offset<.002,'Deterministic output frame timestamp divergent'
 else:
  assert gap<=2/24+.002+1e-9,'Realtime output local gap exceeds two frames plus 2 ms'
  assert offset<=.085+1e-9,'Realtime output global phase error exceeds 85 ms'
 return {'maxGap':gap,'maxNominalOffset':offset,'start':ts[0],'end':ts[-1]+frames[-1]['duration']}
s=observe(src);v=observe(out)
red=lambda f:f['rgb'][0]-f['rgb'][2]>80
blue=lambda f:f['rgb'][2]-f['rgb'][0]>80
assert len(s)==48 and red(s[23]) and blue(s[24]) and abs(s[23]['pts']-23/24)<.001 and abs(s[24]['pts']-1)<.001,'Exact source boundary not observed'
assert all(abs(f['pts']-i/24)<.001 for i,f in enumerate(s)) and all(red(f) for f in s[:24]) and all(blue(f) for f in s[24:]),'Source frames divergent'
count=24 if mode=='silent' else 48; timing=clock(v,count,profile); duration=count/24
pcm=run('ffmpeg','-v','error','-xerror','-i',str(out),'-map','0:a:0','-ar','48000','-ac','1','-f','f32le','-')
samples=[x[0] for x in struct.iter_unpack('<f',pcm)];assert samples and all(math.isfinite(x) for x in samples),'Decoded PCM missing/invalid'
a=json.loads(run('ffprobe','-v','error','-select_streams','a:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,nb_samples','-of','json',str(out)))['frames'];assert len(a)>1
at=[float(x['best_effort_timestamp_time']) for x in a];assert all(math.isfinite(x) for x in at) and all(y>x for x,y in zip(at,at[1:])),'Nonmonotonic decoded audio time'
vd=timing['end']-timing['start'];ad=len(samples)/48000;tol=2/24+.002
assert abs(vd-duration)<=tol and abs(ad-duration)<=tol,'Decoded clip duration divergent'
assert abs(timing['start']-at[0])<=2/24 and abs(timing['end']-(at[0]+ad))<=2/24,'Decoded clip A/V start/end alignment divergent'
peak=max(map(abs,samples));rms=math.sqrt(sum(x*x for x in samples)/len(samples))
if mode=='silent':
 assert peak<.001,'Explicit silent trim not silent'
 assert all(blue(f) for f in v),'Trim starts with wrong decoded color or contains outside-trim frame'
else:
 assert all(red(f) for f in v[:24]) and all(blue(f) for f in v[24:]),'Mix does not match exact source boundary frame24'
 assert peak>.01 and rms>.01,'Mixed clip PCM absent'
proof={'profile':profile,'mode':mode,'sourceSha':sha(src),'outputSha':sha(out),'sourceBoundary':s[23:25],'decodedOutput':v,'decodedFrames':len(v),'timing':timing,'videoDuration':vd,'audioDuration':ad,'audioStart':at[0],'pcmSamples':len(samples),'pcmPeak':peak,'pcmRms':rms}
print(json.dumps(proof,indent=2),flush=True)
