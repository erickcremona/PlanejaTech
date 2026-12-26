"""Independent raw/final byte observation; no remux, no timestamp changes."""
import hashlib,json,pathlib,subprocess,sys
d=pathlib.Path(sys.argv[1]); result={}
def command(args, name):
 # cap time, file size (shell ulimit is applied by workflow).
 p=d/name
 with p.open('wb') as o,(d/(name+'.stderr')).open('wb') as e:
  try:
   r=subprocess.run(args,stdout=o,stderr=e,timeout=180)
   return r.returncode
  except subprocess.TimeoutExpired:return 124
for kind in ('raw','output'):
 files=list(d.glob(kind+'.webm'))+list(d.glob(kind+'.mp4'))
 if len(files)!=1:
  result[kind]={'observed':False};continue
 f=files[0]; assert f.stat().st_size<=64*1024**2
 row=result[kind]={'observed':True,'bytes':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}
 row['packetsExit']=command(['ffprobe','-v','error','-show_packets','-show_streams','-show_entries','packet=stream_index,pts,pts_time,dts,dts_time,duration_time,size,flags,data_hash:stream=index,codec_type,codec_name,width,height,time_base','-show_data_hash','sha256','-of','json',str(f)],kind+'-packets.json')
 row['decoderExit']=command(['ffmpeg','-v','error','-xerror','-i',str(f),'-map','0:v:0','-map','0:a:0','-f','null','-'],kind+'-decode.txt')
 row['historicOracleExit']=command(['python3',str(pathlib.Path(sys.argv[2])) ,str(f),'--format','webm-vp8-opus' if f.suffix=='.webm' else 'mp4-avc-aac','--duration','180','--width','1280','--height','720'],kind+'-historic-oracle.json')
 if row['packetsExit']==0:
  obj=json.loads((d/(kind+'-packets.json')).read_text())
  streams=obj.get('streams',[]); video=next((s['index'] for s in streams if s['codec_type']=='video'),None)
  timestamps=[float(p['pts_time']) for p in obj.get('packets',[]) if p['stream_index']==video and 'pts_time' in p]
  gaps=[(b-a,a,b) for a,b in zip(timestamps,timestamps[1:])]
  row.update(videoPacketCount=len(timestamps),largestGaps=sorted(gaps,reverse=True)[:20],nonIncreasing=sum(x[0]<=0 for x in gaps))
if all(result.get(k,{}).get('packetsExit')==0 for k in ('raw','output')):
 def packets(k):
  return [(p.get('stream_index'),p.get('pts_time'),p.get('dts_time'),p.get('size'),p.get('data_hash')) for p in json.loads((d/(k+'-packets.json')).read_text()).get('packets',[])]
 result['rawFinalPacketIdentity']=packets('raw')==packets('output')
(d/'independent-summary.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result,indent=2))
