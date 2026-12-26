# Independent 720p / 180s Windows Media Foundation MP4 verification.
# Never remux or repair; artifact retained on a failing result.
import array,hashlib,json,math,pathlib,subprocess,sys,re
from fractions import Fraction
from mp4_tables import parse_tracks,bind_packets
out=pathlib.Path(sys.argv[1]); expected_sha=sys.argv[2].lower();p=out/'candidate.mp4'
SECONDS=180;WIDTH=1280;HEIGHT=720;FRAMES=SECONDS*24
report={'classification':'standalone-Media-Foundation-native-MP4-long-diagnostic','profile':'1280x720-180s','successorScope':'new SHA-bound runner artifact only; no production promotion','productE2E':'NOT_RUN'}
def check(ok,why):
 if not ok:raise ValueError(why)
def run(args,binary=False):
 return subprocess.run(args,check=True,capture_output=True,text=not binary,timeout=360).stdout
def stamp(i):return (i*10_000_000+12)//24
try:
 sha=(out/'candidate.sha256').read_text().strip().split()[0].lower()
 check(len(sha)==64 and hashlib.sha256(p.read_bytes()).hexdigest()==sha and 0<p.stat().st_size<=64*1024*1024,'native SHA/bytes divergent')
 report['sha256']=sha
 check(re.fullmatch(r'[0-9a-f]{64}',expected_sha) is not None and sha==expected_sha,'expected SHA of observed runner artifact required')
 native=json.loads((out/'run.json').read_text(encoding='utf-8-sig'))
 check(native.get('sourceSHA256')=='35c1b424a8cf12414b0f5fd67c83dccfdd99285ec83808e2108850c4535d7849' and native.get('candidateSha256')==expected_sha and native.get('bytes')==p.stat().st_size and native.get('status')=='CANDIDATE_ONLY_INDEPENDENT_DECODER_PENDING' and native.get('exitCode')==0,'native result manifest/source/bytes binding divergent')
 submitted=(out/'native.stdout.log').read_text(encoding='utf-8',errors='strict')
 check('framesSubmitted=4320 audioSamplesSubmitted=8640000 duration100ns=1800000000' in submitted and 'width=1280 height=720' in submitted,'actual native submitted long profile not confirmed')
 check('requested=0' in submitted and re.search(r'B picture API get=0x00000000 type=19 actual=0',submitted) is not None,'actual no-B encoder readback not confirmed')
 q=json.loads(run(['ffprobe','-v','error','-count_frames','-show_streams','-show_packets','-show_format','-of','json',str(p)]))
 check('mp4' in q['format']['format_name'] and len(q['streams'])==2,'expected MP4 exactly two tracks')
 v,a=next(s for s in q['streams'] if s['codec_type']=='video'),next(s for s in q['streams'] if s['codec_type']=='audio')
 check((v['codec_name'],v['width'],v['height'],int(v['nb_read_frames']))==('h264',WIDTH,HEIGHT,FRAMES),'actual H264 720p 4320 frames')
 check(v.get('has_b_frames')==0,'actual H264 B frames present');check(a['codec_name']=='aac' and int(a['sample_rate'])==48000 and a['channels']==1,'actual AAC 48k mono')
 check(abs(float(q['format']['duration'])-SECONDS)<.05,'native MP4 actual duration')
 vpack=[x for x in q['packets'] if x['stream_index']==v['index']];apack=[x for x in q['packets'] if x['stream_index']==a['index']]
 check(len(vpack)==FRAMES and len(apack)>0,'actual packet counts')
 check(all(int(x['pts'])==int(x['dts']) for x in vpack),'video decode/presentation reorder present')
 for stream in (vpack,apack):
  check(all('dts' in x and 'pts' in x for x in stream),'missing DTS or PTS')
  check(all(int(x['dts'])<int(y['dts']) for x,y in zip(stream,stream[1:])),'decode packet order')
 vf=json.loads(run(['ffprobe','-v','error','-select_streams','v','-show_frames','-show_entries','frame=best_effort_timestamp,pkt_dts,duration','-of','json',str(p)]))['frames']
 check(len(vf)==FRAMES,'presentation frame count')
 vt=Fraction(v['time_base'])*10_000_000;at=Fraction(a['time_base'])/1
 observed=[Fraction(int(x['best_effort_timestamp']))*vt for x in vf];errs=[float(abs(t-stamp(i))) for i,t in enumerate(observed)]
 report.update(videoTimebase=v['time_base'],audioTimebase=a['time_base'],maxVideoPtsError100ns=max(errs),audioFirstPts=apack[0]['pts'],audioLastPts=apack[-1]['pts'],audioPacketCount=len(apack),audioStartTime=a.get('start_time'),audioDuration=a.get('duration'),audioSideData=[x.get('side_data_list') for x in apack if x.get('side_data_list')])
 check(all(e<=float(vt)/2+1 for e in errs),'video PTS diverges beyond half representable tick')
 check(all(x<y for x,y in zip(observed,observed[1:])),'presentation PTS order')
 # Allow codec signaling of initial priming/terminal padding but do not rewrite
 # timestamps, trim/pad PCM, or assume any arbitrary offsets.
 starts=[Fraction(int(x['pts']))*at for x in apack]
 check(abs(float(starts[0]))<=.05,'AAC initial PTS outside bounded priming')
 # The missing FFprobe field is accepted only when the actual nonfragmented
 # MP4 tables independently corroborate every packet's physical identity,
 # all explicit durations, PTS and DTS. No inference from next packet's PTS.
 tables=parse_tracks(p.read_bytes())
 vtable=next(x for x in tables if x['handler']=='vide')
 atable=next(x for x in tables if x['handler']=='soun')
 check(len(vtable['durations'])==FRAMES and all(abs(Fraction(x)*10000000/vtable['timescale']-(stamp(i+1)-stamp(i)))<=Fraction(10000000,vtable['timescale'])/2+1 for i,x in enumerate(vtable['durations'])),'video stts duration cadence divergent')
 check(bind_packets(vtable,v,vpack)==[],'unexpected video packet field omission')
 omissions=bind_packets(atable,a,apack);check(omissions in ([],[0]),'only documented first AAC FFprobe field omission can be corroborated')
 check(atable['durations'][0]==1024,'unexpected first AAC stts duration')
 report['tableCorroboration']={'videoSttsRuns':vtable['sttsRuns'],'videoStszCount':vtable['stszCount'],'videoCttsRuns':vtable['cttsRuns'],'audioMdhdDuration':atable['mdhdDuration'],'audioSttsDuration':atable['sttsDuration'],'ffprobeOmittedDurationIndices':omissions,'trackId':atable['trackId'],'sttsBoxOffset':atable['sttsBoxOffset'],'sttsRuns':atable['sttsRuns'],'stszCount':atable['stszCount'],'cttsRuns':atable['cttsRuns'],'firstSampleDuration':atable['durations'][0],'firstPhysicalOffset':atable['positions'][0],'allPacketsBound':True}
 for i,(left,right) in enumerate(zip(apack,apack[1:])):
  duration=atable['durations'][i];check(duration>0,'AAC packet duration unavailable')
  check(abs(int(right['pts'])-int(left['pts'])-int(duration))<=1,'AAC packet continuity')
 end=float(starts[-1]+Fraction(atable['durations'][-1])*at)
 report['audioPacketEndSeconds']=end;check(abs(end-SECONDS)<.05,'AAC terminal PTS/padding outside bound')
 # Decode every actual visible frame marker, preserving original cadence.
 pixels=run(['ffmpeg','-v','error','-xerror','-err_detect','explode','-i',str(p),'-map','0:v:0','-an','-vf','crop=520:70:40:190,scale=13:1:flags=area,format=gray','-fps_mode','passthrough','-f','rawvideo','-'],True)
 check(len(pixels)==FRAMES*13,'actual decoded marker frame count')
 for i in range(FRAMES):
  for b in range(13):check(pixels[i*13+b]>=180 if (i>>b)&1 else pixels[i*13+b]<=75,'actual decoded video ordinal '+str(i))
 # Native decoder output, exactly as emitted; no resample, no padding.
 pcm=array.array('f');pcm.frombytes(run(['ffmpeg','-v','error','-xerror','-err_detect','explode','-i',str(p),'-map','0:a:0','-vn','-f','f32le','-'],True))
 if sys.byteorder!='little':pcm.byteswap()
 report['decodedAudioSamples']=len(pcm);check(abs(len(pcm)/48000-SECONDS)<.05,'actual decoded audio sample duration')
 def rms(s,e):
  x=pcm[round(s*48000):round(e*48000)];check(len(x)>0 and all(math.isfinite(v) for v in x),'invalid decoder PCM');return math.sqrt(sum(v*v for v in x)/len(x))
 markers=[rms(1.05,1.2),rms(SECONDS-.95,SECONDS-.8)];silence=[rms(.2,.8),rms(1.5,SECONDS-1.25),rms(SECONDS-.5,SECONDS-.1)]
 # Actual marker onset. Twenty-millisecond windows; do not compensate
 # unexplained priming or align to a modified waveform.
 onsets=[]
 for expected in (1,SECONDS-1):
  windows=[i/100 for i in range(round((expected-.1)*100),round((expected+.12)*100)) if rms(i/100,(i+1)/100)>.03]
  check(windows,'decoded marker onset absent');onsets.append(windows[0])
 report.update(markerRms=markers,silenceRms=silence,markerOnsetsSeconds=onsets)
 check(min(markers)>.03 and max(silence)<.005,'decoded audible marker or silence divergent')
 check(all(abs(x-y)<=.03 for x,y in zip(onsets,(1,SECONDS-1))),'decoded marker timing divergent')
 report.update(status='DIAGNOSTIC_LONG_CHECKS_PASS_ONLY',frames=FRAMES,width=WIDTH,height=HEIGHT,seconds=SECONDS,allOrdinalsDecoded=True)
except Exception as e:
 report.update(status='FAILED',firstFailure=str(e));(out/'verify-long.json').write_text(json.dumps(report,indent=2));raise
(out/'verify-long.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
