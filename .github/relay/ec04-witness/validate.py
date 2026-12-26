import json,subprocess,sys,pathlib
out={}
for k in ('complete','truncated'):
 p=str(pathlib.Path(sys.argv[1])/(k+'.webm'))
 a=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_frames','-of','json',p]))
 s=a['streams']; assert len(s)==1 and s[0]['codec_name']=='vp8' and s[0]['width']==640 and s[0]['height']==360
 t=[float(x['best_effort_timestamp_time']) for x in a['frames']]
 span=t[-1]-t[0]+t[-1]-t[-2]
 assert all(x<y for x,y in zip(t,t[1:]))
 assert (len(t)==48 and 1.99<=span<=2.01) if k=='complete' else (len(t)==27 and 1.2<=span<=1.25)
 subprocess.run(['ffmpeg','-v','error','-xerror','-i',p,'-f','null','-'],check=True)
 out[k]={'frames':len(t),'span':span,'pts':t}
print(json.dumps(out,indent=2))
