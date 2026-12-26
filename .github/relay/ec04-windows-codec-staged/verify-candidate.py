# Proposed independent QA, not executed on browser bytes. No product conversion.
import json,sys,pathlib,hashlib,subprocess
src=pathlib.Path(sys.argv[1]); manifest=pathlib.Path(sys.argv[2]); out=pathlib.Path(sys.argv[3])
assert out.is_file()
receipt=json.loads(pathlib.Path(sys.argv[4]).read_text())
assert receipt['stage']=='success' and receipt['frames']==1440 and receipt['deniedRequests']==0 and receipt['encode']=='NOT_RUN'
assert hashlib.sha256(src.read_bytes()).hexdigest()==receipt['sha256']=='424fba044f41a1439df7fd58e1cf8187e7892a79a3639e660b896f0cdf4423b0'
assert hashlib.sha256(manifest.read_bytes()).hexdigest()==receipt['metaSha256']=='d7404345b30bd6881faa8ca86489a51b214218572396e3bd9252a065d5881262'
assert hashlib.sha256(out.read_bytes()).hexdigest()==receipt['muxSha256']
assert out.stat().st_size==receipt['muxBytes']
m=json.loads(manifest.read_text());assert m['classification']=='qa-original-packet-transfer'
seconds=m['seconds'];assert seconds==60;count=seconds*24
raw=src.read_bytes();assert len(raw)==m['rawBytes']<=16*1024*1024 and hashlib.sha256(raw).hexdigest()==m['sha256']
assert raw[:4]==b'DKIF' and raw[8:12]==b'VP80' and int.from_bytes(raw[6:8],'little')==32 and int.from_bytes(raw[12:14],'little')==640 and int.from_bytes(raw[14:16],'little')==360 and int.from_bytes(raw[24:28],'little')==count and int.from_bytes(raw[16:20],'little')==24 and int.from_bytes(raw[20:24],'little')==1
assert len(m['packets'])==count
stamp=lambda i:round(i*1_000_000/24)
packetHashes=[];flags=[];pos=32
for i,p in enumerate(m['packets']):
 assert set(p)=={'index','actualTimestampUs','actualDurationUs','type','bytes'}
 n=int.from_bytes(raw[pos:pos+4],'little');i2=int.from_bytes(raw[pos+4:pos+12],'little');pos+=12
 b=raw[pos:pos+n];pos+=n
 assert i2==i==p['index'] and n==p['bytes']==len(b) and n>=3 and b[0]&16
 assert p['actualTimestampUs']==stamp(i) and p['actualDurationUs']==stamp(i+1)-stamp(i)
 key=(b[0]&1)==0;assert p['type']==('key' if key else 'delta') and (i%48!=0 or key)
 packetHashes.append('SHA256:'+hashlib.sha256(b).hexdigest());flags.append(key)
assert pos==len(raw)
def run(args,binary=False):
 return subprocess.run(args,check=True,capture_output=True,text=not binary,timeout=120).stdout
# Existing independent tool only. Staging file, reject/delete on failure;
# never product saving or a production dependency.
try:
 assert 0<out.stat().st_size<=16*1024*1024
 q=json.loads(run(['ffprobe','-v','error','-count_frames','-show_streams','-show_packets','-show_data_hash','sha256','-show_format','-of','json',str(out)]))
 assert 'webm' in q['format']['format_name'] and len(q['streams'])==1 and len(q['packets'])==count
 v=q['streams'][0];assert (v['codec_name'],v['codec_type'],v['width'],v['height'],int(v['nb_read_frames']))==('vp8','video',640,360,count)
 assert v['avg_frame_rate']=='24/1' or v['r_frame_rate']=='24/1'
 errors=[]
 for i,p in enumerate(q['packets']):
  assert p['data_hash']==packetHashes[i] and ('K'in p['flags'])==flags[i] and p['pts']==p['dts']
  if i:assert float(p['pts_time'])>float(q['packets'][i-1]['pts_time'])
  errors.append(abs(round(float(p['pts_time'])*1e6)-stamp(i)))
 assert max(errors)<=500 and abs(float(q['format']['duration'])-seconds)<=.001
 # Decode actual synthetic binary frame-index bars in every frame; no timestamp
 # declaration can substitute for real content. 12 samples per frame only.
 pixels=run(['ffmpeg','-v','error','-xerror','-i',str(out),'-map','0:v:0','-an','-vf','crop=528:70:40:190,scale=12:1:flags=area,format=gray','-f','rawvideo','-'],True)
 assert len(pixels)==count*12
 for i in range(count):
  for b in range(12):
   value=pixels[i*12+b]
   assert value>=180 if ((i>>b)&1) else value<=75,(i,b,value)
 print(json.dumps({'classification':'candidate-mux-independent-FFmpeg-decode-no-remux','productE2E':'NOT_RUN','format':'webm','codec':'vp8','frames':count,'audioTracks':0,'bytes':out.stat().st_size,'maxPtsErrorUs':max(errors),'exactMicrosecondOracle':'PASS' if not any(errors) else 'NOT_MET','proposedQuantizationBoundOnly':True,'allBinaryIndexMarkersDecoded':True}))
except BaseException:
 pass # retain failure artifact quarantined
 raise
