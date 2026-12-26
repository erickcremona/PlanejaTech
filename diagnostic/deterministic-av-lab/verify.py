# Independent verification; no remux, no retiming, no output repair.
import hashlib,json,pathlib,subprocess,sys,math,array
out=pathlib.Path(sys.argv[1]);manifest=json.loads((out/'manifest.json').read_text());fmt=manifest['format'];seconds=manifest['seconds'];p=out/('candidate.'+fmt)
resolution=sys.argv[2]; sizes={'720p':(1280,720),'1080p':(1920,1080)}; width,height=sizes[resolution]
def need(ok,why):
 if not ok: raise ValueError(why)
def run(cmd,binary=False): return subprocess.run(cmd,check=True,capture_output=True,text=not binary,timeout=360).stdout
def sha(b):return hashlib.sha256(b).hexdigest()
try:
 need(fmt in ('mp4','webm') and seconds in (4,180) and (resolution!='1080p' or seconds==4) and manifest['resolution']==resolution and (manifest['width'],manifest['height'])==(width,height),'fixture metadata')
 need(p.stat().st_size==manifest['bytes']<=64*1024*1024 and sha(p.read_bytes())==manifest['sha256'],'exact downloaded bytes')
 q=json.loads(run(['ffprobe','-v','error','-count_frames','-show_packets','-show_streams','-show_format','-show_data_hash','sha256','-of','json',str(p)]))
 need(len(q['streams'])==2,'exact two tracks required')
 v,a=next(s for s in q['streams'] if s['codec_type']=='video'),next(s for s in q['streams'] if s['codec_type']=='audio')
 need(v['codec_name']==('vp8' if fmt=='webm' else 'h264') and a['codec_name']==('opus' if fmt=='webm' else 'aac'),'codec identity')
 count=seconds*24
 need((v['width'],v['height'],int(v['nb_read_frames']))==(width,height,count),'actual decoded frame count/profile')
 need(int(a['sample_rate'])==48000 and a['channels']==1,'audio profile')
 need(abs(float(q['format']['duration'])-seconds)<.2,'container duration')
 vp=[x for x in q['packets'] if x['stream_index']==v['index']];ap=[x for x in q['packets'] if x['stream_index']==a['index']]
 ev=manifest['observed']['video'];ea=manifest['observed']['audio'];need(len(vp)==len(ev)==count and len(ap)==len(ea)>0,'packet count')
 # Container quantization must be observable and bounded to half its tick.
 from fractions import Fraction
 vt=Fraction(v['time_base'])*1000000;at=Fraction(a['time_base'])*1000000
 ve=[];ae=[]
 for i,(x,y) in enumerate(zip(vp,ev)):
  stamp=round(i*1_000_000/24);need(y['timestampUs']==stamp and y['durationUs']==round((i+1)*1e6/24)-stamp,'original video PTS')
  need(x['data_hash']=='SHA256:'+y['sha256'],'video packet payload changed')
  need(x['pts']==x['dts'],'video decode/presentation order divergent')
  if i:need(x['pts']>vp[i-1]['pts'],'video PTS not increasing')
  err=abs(Fraction(x['pts'])*vt-stamp);ve.append(float(err));need(err<=vt/2+1,'video PTS exceeds representable tick')
 for i,(x,y) in enumerate(zip(ap,ea)):
  need(x['data_hash']=='SHA256:'+y['sha256'],'audio packet payload changed')
  if i:need(x['pts']>ap[i-1]['pts'],'audio PTS not increasing')
  err=abs(Fraction(x['pts'])*at-y['timestampUs']);ae.append(float(err));need(err<=at/2+1,'audio PTS exceeds representable tick; inspect encoder priming/metadata without rewriting')
 pixels=run(['ffmpeg','-v','error','-xerror','-i',str(p),'-map','0:v:0','-an','-vf','crop=520:70:40:190,scale=13:1:flags=area,format=gray','-fps_mode','passthrough','-f','rawvideo','-'],True)
 need(len(pixels)==count*13,'decoded marker count')
 for i in range(count):
  for b in range(13):need(pixels[i*13+b]>=180 if (i>>b)&1 else pixels[i*13+b]<=75,'decoded video index marker '+str(i))
 pcm=array.array('f');pcm.frombytes(run(['ffmpeg','-v','error','-xerror','-i',str(p),'-map','0:a:0','-vn','-f','f32le','-'],True))
 if sys.byteorder!='little':pcm.byteswap()
 need(abs(len(pcm)/48000-seconds)<.05,'actual decoded audio sample duration')
 def rms(s,e):
  l=pcm[round(s*48000):round(e*48000)];need(len(l)>0 and all(math.isfinite(x) for x in l),'invalid decoded PCM');return math.sqrt(sum(x*x for x in l)/len(l))
 first,last=rms(1.05,1.2),rms(seconds-.95,seconds-.8);silences=[rms(.2,.8),rms(1.5,seconds-1.25),rms(seconds-.5,seconds-.1)]
 need(first>.03 and last>.03 and max(silences)<.005,'actual decoded marker/silence divergent')
 report={'status':'PASS','classification':'independent_ffprobe_ffmpeg_no_remux','format':fmt,'seconds':seconds,'resolution':resolution,'width':width,'height':height,'frames':count,'audioSamples':len(pcm),'markerRms':[first,last],'silenceRms':silences,'maxVideoPtsErrorUs':max(ve),'maxAudioPtsErrorUs':max(ae),'videoTimebase':v['time_base'],'audioTimebase':a['time_base'],'exactMicrosecondVideoOracle':'PASS' if not any(ve) else 'NOT_MET','sha256':manifest['sha256'],'productE2E':'NOT_RUN'}
 (out/'verify.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
except Exception as e:
 (out/'verify.json').write_text(json.dumps({'status':'FAILED','firstFailure':str(e),'productE2E':'NOT_RUN'},indent=2));raise
