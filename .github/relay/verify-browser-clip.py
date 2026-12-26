"""Independent, exact saved fictional WebM clip decode; no output generation."""
import pathlib,subprocess,json,hashlib,math,array,sys,re
f=pathlib.Path(sys.argv[1]);m=re.fullmatch(r'clip-mixed-([0-9a-f]{64})\.webm',f.name)
assert m and hashlib.sha256(f.read_bytes()).hexdigest()==m.group(1),'saved output hash mismatch'
def run(args):
 r=subprocess.run(args,capture_output=True,check=True,timeout=120)
 assert not r.stderr.strip(),r.stderr[-500:]
 return r.stdout
run(['ffmpeg','-nostdin','-v','error','-xerror','-i',str(f),'-map','0:v','-map','0:a','-fps_mode','passthrough','-enc_time_base:v','1:1000','-f','null','-'])
data=json.loads(run(['ffprobe','-v','error','-count_frames','-show_streams','-of','json',str(f)]))
assert len(data['streams'])==2
v,a=next(x for x in data['streams'] if x['codec_type']=='video'),next(x for x in data['streams'] if x['codec_type']=='audio')
assert (v['codec_name'],a['codec_name'],v['width'],v['height'])==('vp8','opus',1280,720)
q=json.loads(run(['ffprobe','-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,pkt_duration_time','-of','json',str(f)]))
pts=[float(x['best_effort_timestamp_time']) for x in q['frames']]
assert len(pts)==48 and all(b>a for a,b in zip(pts,pts[1:]))
gap=max(b-a for a,b in zip(pts,pts[1:]));offset=max(abs(p-pts[0]-i/24) for i,p in enumerate(pts))
assert gap<=2/24+.002 and offset<=.085
px=run(['ffmpeg','-v','error','-xerror','-i',str(f),'-map','0:v','-vf','scale=1:1','-pix_fmt','rgb24','-fps_mode','passthrough','-enc_time_base:v','1:1000','-f','rawvideo','-'])
pcm=array.array('h');pcm.frombytes(run(['ffmpeg','-v','error','-xerror','-i',str(f),'-map','0:a','-f','s16le','-ac','1','-ar','48000','-']))
def rms(s):return math.sqrt(sum((x/32768)**2 for x in s)/len(s))
colors=[list(px[i:i+3]) for i in range(0,len(px),3)]
assert len(colors)==48 and all(r-b>80 for r,g,b in colors[:24]) and all(b-r>80 for r,g,b in colors[24:])
rmsval=[rms(pcm[:len(pcm)//2]),rms(pcm[len(pcm)//2:])]
assert min(rmsval)>.005
ad=len(pcm)/48000;vd=pts[-1]-pts[0]+float(q['frames'][-1].get('pkt_duration_time',1/24))
assert abs(ad-2)<=.085 and abs(vd-2)<=.085 and abs(ad-vd)<=.085
print(json.dumps({'sha':m.group(1),'bytes':f.stat().st_size,'codecs':['vp8','opus'],'dimensions':[1280,720],'frames':48,'allFirst24Red':True,'allLast24Blue':True,'maxGap':gap,'maxGlobalOffset':offset,'audioSamples':len(pcm),'videoDuration':vd,'audioDuration':ad,'rms':rmsval},indent=2))
