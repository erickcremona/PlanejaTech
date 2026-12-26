import hashlib,json,pathlib,subprocess,sys
from fractions import Fraction as Q
path=pathlib.Path(sys.argv[1]);seconds=int(sys.argv[2]);n=seconds*24;receipt=json.loads(pathlib.Path(sys.argv[3]).read_text())
assert receipt['status']=='native-qualified' and receipt['seconds']==seconds and receipt['frames']==receipt['nativeDecodedMarkerCount']==n
assert receipt['videoTracks']==1 and receipt['audioTracks']==0 and receipt['width']==640 and receipt['height']==360 and receipt['fps']==24
sha=hashlib.sha256(path.read_bytes()).hexdigest();assert sha==receipt['sha256'] and path.stat().st_size==receipt['bytes'] and 32<=path.stat().st_size<=16*1024*1024
a=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-show_frames','-of','json',str(path)]))
streams=a['streams'];assert len(streams)==1;v=streams[0]
assert v['codec_type']=='video' and v['codec_name']=='h264' and v['width']==640 and v['height']==360
assert Q(v['time_base'])>0 and Q(v['time_base'])<=Q(1,1000)
base=Q(v['time_base']);tol=base+Q(2,1000000)
frames=a['frames'];assert len(frames)==n
t=[int(f['best_effort_timestamp']) * base for f in frames]
assert all(f['media_type']=='video' and f['width']==640 and f['height']==360 for f in frames)
assert all(abs(x-Q(i,24))<=tol for i,x in enumerate(t)),[(i,str(x),str(Q(i,24))) for i,x in enumerate(t) if abs(x-Q(i,24))>tol][:5]
assert all(x<y for x,y in zip(t,t[1:]))
packets=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_packets','-of','json',str(path)]))['packets']
assert len(packets)==n
for i,pkt in enumerate(packets):
 assert pkt['codec_type']=='video' and abs(int(pkt['pts'])*base-Q(i,24))<=tol and abs(int(pkt['dts'])*base-Q(i,24))<=tol
 assert int(pkt['duration'])>0 and abs(int(pkt['duration'])*base-Q(1,24))<=tol

assert abs(Q(v['duration'])-seconds)<=Q(1,24)+tol
assert abs(Q(a['format']['duration'])-seconds)<=Q(1,24)+tol
# Independently decode every pixel frame, verify unique marker and ordering.
proc=subprocess.Popen(['ffmpeg','-v','error','-xerror','-i',str(path),'-map','0:v:0','-an','-pix_fmt','gray','-fps_mode','passthrough','-f','rawvideo','pipe:1'],stdout=subprocess.PIPE)
try:
 for i in range(n):
  frame=proc.stdout.read(640*360);assert len(frame)==640*360,(i,len(frame))
  marker=0
  for bit in range(11):
   avg=sum(frame[(64+dy)*640+64+bit*48+dx] for dy in range(-2,3) for dx in range(-2,3))/25
   if avg>170:marker|=1<<bit
   else:assert avg<85,(i,bit,avg)
  assert marker==i,(marker,i)
 assert proc.stdout.read(1)==b'', 'unexpected extra decoded frames'
 assert proc.wait(timeout=20)==0
finally:
 if proc.poll() is None:proc.kill();proc.wait()
print(json.dumps({'seconds':seconds,'sha256':sha,'bytes':path.stat().st_size,'frames':n,'nativeMarkers':n,'independentDecodedMarkers':n,'codec':v['codec_name'],'width':640,'height':360,'audioTracks':0,'timeBase':str(base),'firstPts':str(t[0]),'lastPts':str(t[-1]),'maxGap':str(max(b-a for a,b in zip(t,t[1:]))),'streamDuration':v['duration'],'containerDuration':a['format']['duration'],'status':'standalone-capability-qualified'},indent=2))
