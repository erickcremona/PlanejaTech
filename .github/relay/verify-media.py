#!/usr/bin/env python3
"""Independent QA verifier (draft, not product dependency or formal receipt).
Use only fictional known QA artifacts. No network or media generation.
Example: verify-media.py FILE --format mp4-avc-aac --duration 4 --width 1280 --height 720 --marker 2
Native deterministic codec path: --exact-frames. Browser realtime: tolerance 2 frames.
"""
import argparse, array, hashlib, json, math, pathlib, subprocess, tempfile, statistics, sys
p=argparse.ArgumentParser()
p.add_argument('artifact',type=pathlib.Path)
p.add_argument('--format',required=True,choices=['mp4-avc-aac','webm-vp8-opus'])
p.add_argument('--duration',required=True,type=float)
p.add_argument('--width',required=True,type=int)
p.add_argument('--height',required=True,type=int)
p.add_argument('--fps',type=int,default=24)
p.add_argument('--exact-frames',action='store_true')
p.add_argument('--marker',type=float,help='Expected visual step and audio amplitude marker; omit for old lab clips without this fixture')
args=p.parse_args()
def require(ok,msg):
 if not ok:raise AssertionError(msg)
def run(cmd,timeout=180):
 r=subprocess.run(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
 require(r.returncode==0,f'{cmd[0]} exit {r.returncode}: {r.stderr[-1000:].decode(errors="replace")}')
 require(not r.stderr.strip(),f'{cmd[0]} unexpected decoder warning: {r.stderr[-1000:].decode(errors="replace")}')
 return r.stdout
def ffprobe(*flags):
 return json.loads(run(['ffprobe','-v','error',*flags,'-of','json',str(args.artifact)]))
def codec_time(s,key,default=None):
 try:return float(s[key])
 except (ValueError,KeyError,TypeError):return default
require(0<args.duration<=180,'duration invalid')
require((args.width,args.height) in [(1280,720),(1920,1080)],'resolution unsupported')
require(args.fps==24,'approved clock 24fps')
cap=64*1024**2 if args.width==1280 else 128*1024**2
require(args.artifact.is_file() and 0<args.artifact.stat().st_size<=cap,'size bound')
# Decode BOTH streams, fail on any actual decoder or nonmonotonic mux output.
run(['ffmpeg','-v','error','-xerror','-i',str(args.artifact),'-map','0:v:0','-map','0:a:0','-fps_mode','passthrough','-enc_time_base:v','1:1000','-f','null','-'])
o=ffprobe('-count_frames','-count_packets','-show_streams','-show_format')
streams=o['streams'];require(len(streams)==2,'exactly video and audio; no arbitrary tracks')
v=next(s for s in streams if s['codec_type']=='video');a=next(s for s in streams if s['codec_type']=='audio')
expect=('h264','aac') if args.format=='mp4-avc-aac' else ('vp8','opus')
require((v['codec_name'],a['codec_name'])==expect,f'codec mismatch {(v["codec_name"],a["codec_name"])} expected {expect}')
require((v['width'],v['height'])==(args.width,args.height),'decoded dimension mismatch')
require(args.artifact.suffix.lower()==('.mp4' if args.format=='mp4-avc-aac' else '.webm'),'extension/profile mismatch')
v_frames=ffprobe('-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,pkt_duration_time')['frames']
a_frames=ffprobe('-select_streams','a:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,nb_samples')['frames']
vt=[float(f['best_effort_timestamp_time']) for f in v_frames]
at=[float(f['best_effort_timestamp_time']) for f in a_frames]
require(len(vt)>1 and len(at)>1,'decoded frames absent')
require(all(y>x for x,y in zip(vt,vt[1:])),'nonmonotonic video timestamps')
require(all(y>x for x,y in zip(at,at[1:])),'nonmonotonic audio timestamps')
frame_tol=0 if args.exact_frames else 2
require(abs(len(vt)-round(args.duration*args.fps))<=frame_tol,f'frame count {len(vt)} expected {round(args.duration*args.fps)} ±{frame_tol}')
frame_interval=1/args.fps
require(max(y-x for x,y in zip(vt,vt[1:]))<=2*frame_interval+.002,'video gap >2 frames')
vd=vt[-1]-vt[0]+codec_time(v_frames[-1],'pkt_duration_time',frame_interval)
# Decode actual PCM to temp, avoid captured raw bytes in log, bound duration.
rate=int(a['sample_rate']);channels=int(a['channels']);require(rate>0 and channels in (1,2),'audio channels/rate')
with tempfile.TemporaryDirectory(prefix='ec04-proof-') as tmp:
 ap=pathlib.Path(tmp)/'decoded.pcm'
 run(['ffmpeg','-v','error','-xerror','-i',str(args.artifact),'-map','0:a:0','-f','s16le','-acodec','pcm_s16le',str(ap)])
 samples=array.array('h');samples.frombytes(ap.read_bytes())
 if sys.byteorder!='little':samples.byteswap()
 require(len(samples)%channels==0,'truncated PCM')
 n=len(samples)//channels;ad=n/rate
 duration_tol=2*frame_interval+(.002 if args.exact_frames else .02)
 require(abs(vd-args.duration)<=duration_tol and abs(ad-args.duration)<=duration_tol,f'decoded duration video={vd:.6f} audio={ad:.6f} expected={args.duration}')
 require(abs(vt[0]-at[0])<=2*frame_interval,'audio/video initial alignment >2 frames')
 require(abs((vt[0]+vd)-(at[0]+ad))<=2*frame_interval,'audio/video final alignment >2 frames')
 def rms_region(start,end):
  lo=max(0,round(start*rate))*channels;hi=min(n,round(end*rate))*channels
  v=samples[lo:hi];require(len(v)>0,'empty PCM sampling region')
  return math.sqrt(sum((x/32768)**2 for x in v)/len(v))
 early=rms_region(.25,min(.75,args.duration-.10));late=rms_region(max(.10,args.duration-.75),args.duration-.25)
 require(early>.001 and late>.001,'decoded start/end silent')
 report={'sha256':hashlib.sha256(args.artifact.read_bytes()).hexdigest(),'bytes':args.artifact.stat().st_size,'codec':expect,'dimensions':[v['width'],v['height']],'decodedFrames':len(vt),'videoDuration':vd,'audioDuration':ad,'pcmSamplesPerChannel':n,'startRms':early,'endRms':late,'startPts':[vt[0],at[0]],'maxFrameGap':max(y-x for x,y in zip(vt,vt[1:]))}
 if args.marker is not None:
  require(.5<args.marker<args.duration-.5,'marker outside valid region')
  require(late>early*2,'nonmusical amplitude marker absent')
  window=.02
  threshold=(early+late)/2
  acoustic=next((i*window+at[0] for i in range(round((args.marker-.4)/window),round((args.marker+.4)/window)) if rms_region(i*window,(i+1)*window)>threshold),None)
  require(acoustic is not None,'acoustic marker absent')
  vp=pathlib.Path(tmp)/'pixels.rgb'
  run(['ffmpeg','-v','error','-xerror','-i',str(args.artifact),'-map','0:v:0','-vf','scale=32:18','-pix_fmt','rgb24','-fps_mode','passthrough','-enc_time_base:v','1:1000','-f','rawvideo',str(vp)])
  frame_size=32*18*3;buf=vp.read_bytes();require(len(buf)==len(vt)*frame_size,'independent decoded frame count mismatch')
  def frame(i):return buf[i*frame_size:(i+1)*frame_size]
  def idx(when):return min(range(len(vt)),key=lambda i:abs(vt[i]-vt[0]-when))
  def delta(a,b):return statistics.mean(abs(x-y) for x,y in zip(a,b))
  first,last=frame(idx(args.marker-.25)),frame(idx(args.marker+.25));distance=delta(first,last)
  require(distance>5,'independent frames lack scene change')
  visual=next((t for i,t in enumerate(vt) if args.marker-.4<t-vt[0]<args.marker+.4 and delta(first,frame(i))>distance*.5),None)
  require(visual is not None,'visual marker absent')
  require(abs(visual-acoustic)<=2*frame_interval+window,f'marker offset {abs(visual-acoustic):.6f} >2 frames + sampling window')
  report.update(acousticMarker=acoustic,visualMarker=visual,markerDelta=abs(visual-acoustic),markerPixelDelta=distance)
print(json.dumps(report,ensure_ascii=False,indent=2))
