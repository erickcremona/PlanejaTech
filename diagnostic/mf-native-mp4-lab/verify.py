# Independent 1080p / 4s Windows Media Foundation MP4 verification.
# Never remux or repair; artifact retained on a failing result.
import array,hashlib,json,math,pathlib,subprocess,sys
from fractions import Fraction
out=pathlib.Path(sys.argv[1]);p=out/'candidate.mp4'
report={'classification':'standalone-Media-Foundation-native-MP4-diagnostic','productE2E':'NOT_RUN'}
def check(ok,why):
 if not ok:raise ValueError(why)
def run(args,binary=False):
 return subprocess.run(args,check=True,capture_output=True,text=not binary,timeout=120).stdout
def stamp(i):return (i*10_000_000+12)//24
try:
 sha=(out/'candidate.sha256').read_text().strip().split()[0].lower()
 check(len(sha)==64 and hashlib.sha256(p.read_bytes()).hexdigest()==sha and 0<p.stat().st_size<=64*1024*1024,'native SHA/bytes divergent')
 report['sha256']=sha
 q=json.loads(run(['ffprobe','-v','error','-count_frames','-show_streams','-show_packets','-show_format','-of','json',str(p)]))
 check('mp4' in q['format']['format_name'] and len(q['streams'])==2,'expected MP4 exactly two tracks')
 v,a=next(s for s in q['streams'] if s['codec_type']=='video'),next(s for s in q['streams'] if s['codec_type']=='audio')
 check((v['codec_name'],v['width'],v['height'],int(v['nb_read_frames']))==('h264',1920,1080,96),'actual H264 1080p 96 frames')
 check(a['codec_name']=='aac' and int(a['sample_rate'])==48000 and a['channels']==1,'actual AAC 48k mono')
 check(abs(float(q['format']['duration'])-4)<.05,'native MP4 actual duration')
 vpack=[x for x in q['packets'] if x['stream_index']==v['index']];apack=[x for x in q['packets'] if x['stream_index']==a['index']]
 check(len(vpack)==96 and len(apack)>0,'actual packet counts')
 for stream in (vpack,apack):
  check(all('dts' in x and 'pts' in x for x in stream),'missing DTS or PTS')
  check(all(int(x['dts'])<int(y['dts']) for x,y in zip(stream,stream[1:])),'decode packet order')
 vf=json.loads(run(['ffprobe','-v','error','-select_streams','v','-show_frames','-show_entries','frame=best_effort_timestamp,pkt_dts,duration','-of','json',str(p)]))['frames']
 check(len(vf)==96,'presentation frame count')
 vt=Fraction(v['time_base'])*10_000_000;at=Fraction(a['time_base'])/1
 observed=[Fraction(int(x['best_effort_timestamp']))*vt for x in vf];errs=[float(abs(t-stamp(i))) for i,t in enumerate(observed)]
 report.update(videoTimebase=v['time_base'],audioTimebase=a['time_base'],maxVideoPtsError100ns=max(errs),audioFirstPts=apack[0]['pts'],audioLastPts=apack[-1]['pts'],audioPacketCount=len(apack),audioStartTime=a.get('start_time'),audioDuration=a.get('duration'),audioSideData=[x.get('side_data_list') for x in apack if x.get('side_data_list')])
 check(all(e<=float(vt)/2+1 for e in errs),'video PTS diverges beyond half representable tick')
 check(all(x<y for x,y in zip(observed,observed[1:])),'presentation PTS order')
 # Allow codec signaling of initial priming/terminal padding but do not rewrite
 # timestamps, trim/pad PCM, or assume any arbitrary offsets.
 starts=[Fraction(int(x['pts']))*at for x in apack]
 check(abs(float(starts[0]))<=.05,'AAC initial PTS outside bounded priming')
 for left,right in zip(apack,apack[1:]):
  duration=left.get('duration');check(duration is not None and int(duration)>0,'AAC packet duration unavailable')
  check(abs(int(right['pts'])-int(left['pts'])-int(duration))<=1,'AAC packet continuity')
 end=float(starts[-1]+Fraction(int(apack[-1]['duration']))*at)
 report['audioPacketEndSeconds']=end;check(abs(end-4)<.05,'AAC terminal PTS/padding outside bound')
 # Decode every actual visible frame marker, preserving original cadence.
 pixels=run(['ffmpeg','-v','error','-xerror','-err_detect','explode','-i',str(p),'-map','0:v:0','-an','-vf','crop=520:70:40:190,scale=13:1:flags=area,format=gray','-fps_mode','passthrough','-f','rawvideo','-'],True)
 check(len(pixels)==96*13,'actual decoded marker frame count')
 for i in range(96):
  for b in range(13):check(pixels[i*13+b]>=180 if (i>>b)&1 else pixels[i*13+b]<=75,'actual decoded video ordinal '+str(i))
 # Native decoder output, exactly as emitted; no resample, no padding.
 pcm=array.array('f');pcm.frombytes(run(['ffmpeg','-v','error','-xerror','-err_detect','explode','-i',str(p),'-map','0:a:0','-vn','-f','f32le','-'],True))
 if sys.byteorder!='little':pcm.byteswap()
 report['decodedAudioSamples']=len(pcm);check(abs(len(pcm)/48000-4)<.05,'actual decoded audio sample duration')
 def rms(s,e):
  x=pcm[round(s*48000):round(e*48000)];check(len(x)>0 and all(math.isfinite(v) for v in x),'invalid decoder PCM');return math.sqrt(sum(v*v for v in x)/len(x))
 markers=[rms(1.05,1.2),rms(3.05,3.2)];silence=[rms(.2,.8),rms(1.5,2.75),rms(3.5,3.9)]
 # Actual marker onset. Twenty-millisecond windows; do not compensate
 # unexplained priming or align to a modified waveform.
 onsets=[]
 for expected in (1,3):
  windows=[i/100 for i in range(round((expected-.1)*100),round((expected+.12)*100)) if rms(i/100,(i+1)/100)>.03]
  check(windows,'decoded marker onset absent');onsets.append(windows[0])
 report.update(markerRms=markers,silenceRms=silence,markerOnsetsSeconds=onsets)
 check(min(markers)>.03 and max(silence)<.005,'decoded audible marker or silence divergent')
 check(all(abs(x-y)<=.03 for x,y in zip(onsets,(1,3))),'decoded marker timing divergent')
 report.update(status='PASS',frames=96,width=1920,height=1080,seconds=4,allOrdinalsDecoded=True)
except Exception as e:
 report.update(status='FAILED',firstFailure=str(e));(out/'verify.json').write_text(json.dumps(report,indent=2));raise
(out/'verify.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
