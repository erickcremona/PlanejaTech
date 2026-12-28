#!/usr/bin/env python3
"""Technical A/V marker calibration. Existing synthetic fixture PCM only."""
import hashlib,json,pathlib,subprocess,sys,wave,zipfile,io,struct
src=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir(exist_ok=False)
sha=lambda b:hashlib.sha256(b).hexdigest()
assert sha(src.read_bytes()) in {'38e0803482fd47b4c5bfbaabee322cbb78c16e8381432ced58913217c239e19d','83a210d6040e835298ebb66c0516ea8bd958b57ec57e5b3f9ce87be8fc58bb00'}
parts=[]
with zipfile.ZipFile(src) as z:
 for i,digest,amp in [(2,'67c37607213190aff085652616cac965a3a9256e29884e356f01284c3e47e3da',3000),(3,'e467738325682e3c1a5db7fa03e321156b8153a9a6e3909d39c9063447debccc',9000)]:
  b=z.read(f'ppt/media/asset{i}.wav');assert sha(b)==digest
  with wave.open(io.BytesIO(b)) as w:
   assert (w.getnchannels(),w.getsampwidth(),w.getframerate(),w.getnframes())==(1,2,48000,96000);data=w.readframes(96000)
  assert set(abs(x[0]) for x in struct.iter_unpack('<h',data))=={amp};parts.append(data)
raw=b''.join(parts);(out/'calibration.pcm').write_bytes(raw);rows=[]
for name,change in [('aligned',200),('delayed-visual',212)]:
 f=out/(name+'.mkv');first=change/100;second=(400-change)/100
 subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-f','lavfi','-i',f'color=c=red:s=320x180:r=100:d={first:.2f}','-f','lavfi','-i',f'color=c=blue:s=320x180:r=100:d={second:.2f}','-f','s16le','-ar','48000','-ac','1','-i',str(out/'calibration.pcm'),'-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-map','2:a','-c:v','ffv1','-c:a','pcm_s16le','-fps_mode','passthrough',str(f)],check=True)
 a=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-i',str(f),'-map','0:a:0','-f','s16le','-']);assert a==raw
 v=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-i',str(f),'-map','0:v:0','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-fps_mode','passthrough','-']);assert len(v)==1200
 colors=['R' if x[0]>190 and x[2]<50 else 'B' if x[2]>190 and x[0]<50 else '?' for x in zip(v[0::3],v[1::3],v[2::3])];assert colors==['R']*change+['B']*(400-change)
 pts=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',str(f)]))['frames'];assert len(pts)==400;assert all(abs(float(x['best_effort_timestamp_time'])-i/100)<.000001 for i,x in enumerate(pts))
 rows.append({'name':name,'sha256':sha(f.read_bytes()),'audio_pcm_sha256':sha(a),'audio_change_sample':96000,'audio_change_s':2.0,'visual_change_frame':change,'visual_change_s':first,'expected_visual_minus_audio_s':round(first-2,3),'frames':400})
(out/'fixture-manifest.json').write_text(json.dumps(rows,indent=2)+'\n')
