"""Decode actual copied file, never repair timestamps or infer media from UI."""
import hashlib,json,math,subprocess,sys
from pathlib import Path
root=Path(sys.argv[1]);p=json.loads((root/'media-ec04-legacy-proof.json').read_text());r=json.loads((root/'result.json').read_text())
assert r['mode']=='ec04-legacy-only' and r['status']=='passed' and r['product_e2e']=='NOT_RUN' and not r['release']
assert p['saved'] and p['reopened'] and p['reopenScope']=='legacy-project-and-native-file-hash'
assert p['artifact'] in ['media-ec04-legacy-Filme-Android-QA.webm','media-ec04-legacy-Filme-Android-QA.mp4'];movie=root/p['artifact'];data=movie.read_bytes();assert len(data)==p['bytes'] and hashlib.sha256(data).hexdigest()==p['sha256']
probe=json.loads(subprocess.run(['ffprobe','-v','error','-select_streams','v:0','-show_streams','-show_frames','-show_format','-of','json',str(movie)],check=True,capture_output=True,text=True,timeout=30).stdout)
s=probe['streams'];assert len(s)==1 and s[0]['width']==640 and s[0]['height']==360 and s[0]['codec_name'] in ('vp8','vp9','h264')
frames=probe['frames'];assert len(frames)>=24;pts=[float(f['best_effort_timestamp_time']) for f in frames];assert all(math.isfinite(x) for x in pts) and all(b>a for a,b in zip(pts,pts[1:]));gap=max(b-a for a,b in zip(pts,pts[1:]));assert gap<=0.5
# WebM may omit container duration; derive real decoded frame span and require the observed end near 2 seconds, no synthetic padding.
last=frames[-1].get('duration_time') or frames[-1].get('pkt_duration_time');interval=float(last) if last not in (None,'N/A') else pts[-1]-pts[-2];assert math.isfinite(interval) and 0<interval<=0.5
span=pts[-1]-pts[0]+interval;assert 1.75<=span<=2.25
container=probe['format'].get('duration');container=float(container) if container not in (None,'N/A') else None
if container is not None:assert math.isfinite(container) and 1.75<=container<=2.25
subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(movie),'-map','0:v:0','-f','null','-'],check=True,timeout=30)
(root/'media-ec04-legacy-independent.json').write_text(json.dumps({'classification':'actual independent decode of copied legacy file only','sha256':p['sha256'],'bytes':len(data),'codec':s[0]['codec_name'],'frames':len(frames),'firstPts':pts[0],'lastPts':pts[-1],'durationSeconds':span,'containerDurationSeconds':container,'maxGapSeconds':gap,'reopenScope':p['reopenScope'],'actualDecoded':True,'product_e2e':'NOT_RUN','release':False},indent=2)+'\n')
