#!/usr/bin/env python3
"""Independent aligned and +120ms marker controls. No offset estimation applied."""
import ctypes as C,hashlib,json,pathlib,os,sys,time,threading,struct,itertools,math,subprocess,wave
from PIL import Image
import gi
gi.require_version('Gst','1.0');gi.require_version('GstVideo','1.0')
from gi.repository import Gst,GstVideo
Gst.init(None); N=Gst.SECOND; NONE=Gst.CLOCK_TIME_NONE
fixtures=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir(exist_ok=True)
sha=lambda b:hashlib.sha256(b).hexdigest()
manifest=json.loads((fixtures/'fixture-manifest.json').read_text());assert [x['expected_visual_minus_audio_s'] for x in manifest]==[0,.12]
assert all(x['audio_pcm_sha256']=='d1668706ad0069acf28007c9287e26dd429cc978757c8e142eaabaaedd95e324' for x in manifest)
assert all(sha((fixtures/(x['name']+'.mkv')).read_bytes())==x['sha256'] for x in manifest)
# Independent marker display, isolated Xvfb window. Actual pixels will be captured.
X=C.CDLL('libX11.so.6');D=C.c_void_p;L=C.c_ulong;I=C.c_int
X.XOpenDisplay.argtypes=[C.c_char_p];X.XOpenDisplay.restype=D
X.XDefaultRootWindow.argtypes=[D];X.XDefaultRootWindow.restype=L
X.XCreateSimpleWindow.argtypes=[D,L,I,I,C.c_uint,C.c_uint,C.c_uint,L,L];X.XCreateSimpleWindow.restype=L
X.XStoreName.argtypes=[D,L,C.c_char_p];X.XMapRaised.argtypes=[D,L];X.XSync.argtypes=[D,I];X.XDestroyWindow.argtypes=[D,L];X.XCloseDisplay.argtypes=[D]
display=X.XOpenDisplay(None);assert display;root=X.XDefaultRootWindow(display)
window=X.XCreateSimpleWindow(display,root,0,0,1280,720,0,0,0);assert window
X.XStoreName(display,window,b'EC05 independent A/V calibration');X.XMapRaised(display,window);X.XSync(display,0)
for _ in range(30):
 w=subprocess.run(['wmctrl','-ir',hex(window),'-b','add,fullscreen'],capture_output=True,text=True)
 geo=subprocess.run(['xdotool','getwindowgeometry',str(window)],capture_output=True,text=True)
 if w.returncode==0 and 'Geometry: 1280x720' in geo.stdout:
  activate=subprocess.run(['wmctrl','-ia',hex(window)],capture_output=True,text=True)
  view=subprocess.run(['xwininfo','-id',str(window)],capture_output=True,text=True)
  active=subprocess.run(['xdotool','getactivewindow'],capture_output=True,text=True)
  if activate.returncode==0 and view.returncode==0 and 'Map State: IsViewable' in view.stdout and active.stdout.strip()==str(window):break
 time.sleep(.1)
else:raise RuntimeError('Calibration window geometry not established')
(out/'window-geometry.txt').write_text(geo.stdout+'\n'+view.stdout+'\nActive window: '+active.stdout)
time.sleep(.3)
clock=Gst.SystemClock.obtain();assert clock
m0=time.monotonic_ns();g=clock.get_time();m1=time.monotonic_ns();assert m0-5_000_000<=g<=m1+5_000_000,'GStreamer system clock not verified to be monotonic epoch'
(out/'clock-reference.json').write_text(json.dumps({'gstreamer':Gst.version_string(),'clock_name':clock.get_name(),'gstreamer_ns':g,'monotonic_before_ns':m0,'monotonic_after_ns':m1},indent=2)+'\n')

def capture_one(case):
 name=case['name'];d=out/name;d.mkdir();lock=threading.Lock();errors=[];audio_bytes=bytearray();ab=[];vb=[];images={};MAX=1200
 desc=('pulsesrc name=pa device=ec05_fixture_sink.monitor provide-clock=true slave-method=none buffer-time=100000 latency-time=10000 ! audio/x-raw,format=S16LE,rate=48000,channels=1 ! appsink name=audio emit-signals=true sync=false drop=false max-buffers=100 '
       'ximagesrc name=xcap startx=0 starty=35 endx=819 endy=164 use-damage=false show-pointer=false ! video/x-raw,framerate=100/1 ! videoconvert ! video/x-raw,format=RGB ! appsink name=video emit-signals=true sync=false drop=false max-buffers=100')
 # R1 measured an audio timestamp origin about 1.9 s behind video when
 # forcing system clock while refusing clock slaving. Select actual audio
 # source clock as capture master, per standard GStreamer capture model.
 # No resampling, no retrospective PTS shifts, no fitted calibration offset.
 capture=Gst.parse_launch(desc)
 def cb(sink,kind):
  before=time.monotonic_ns()
  try:
   sample=sink.emit('pull-sample');b=sample.get_buffer();pts=b.pts;dur=b.duration;assert pts!=NONE
   seg=sample.get_segment();rt=seg.to_running_time(Gst.Format.TIME,pts);assert rt!=NONE
   raw=b.extract_dup(0,b.get_size());after=time.monotonic_ns();flags=int(b.get_flags());caps=sample.get_caps().get_structure(0)
   rec={'pts_ns':pts,'running_ns':rt,'duration_ns':dur,'flags':flags,'arrival_before_ns':before,'arrival_after_ns':after,'bytes':len(raw)}
   with lock:
    if kind=='audio':
     assert caps.get_string('format')=='S16LE' and caps.get_value('rate')==48000 and caps.get_value('channels')==1 and len(raw)%2==0
     rec['first_sample']=len(audio_bytes)//2;rec['samples']=len(raw)//2;audio_bytes.extend(raw);ab.append(rec)
     assert len(audio_bytes)<2_500_000 and len(ab)<=MAX
    else:
     assert caps.get_string('format')=='RGB' and caps.get_value('width')==820 and caps.get_value('height')==130 and len(raw)==820*130*3
     digest=sha(raw);rec['raw_sha256']=digest;images.setdefault(digest,raw);vb.append(rec);assert len(vb)<=MAX and len(images)<=MAX
   return Gst.FlowReturn.OK
  except Exception as e:
   errors.append(str(e));return Gst.FlowReturn.ERROR
 capture.get_by_name('audio').connect('new-sample',cb,'audio');capture.get_by_name('video').connect('new-sample',cb,'video')
 assert capture.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE
 player=Gst.ElementFactory.make('playbin');assert player;player.use_clock(clock)
 sink=Gst.ElementFactory.make('ximagesink');audio_sink=Gst.ElementFactory.make('pulsesink');assert sink and audio_sink
 sink.set_property('sync',True);sink.set_property('force-aspect-ratio',False);audio_sink.set_property('sync',True);audio_sink.set_property('device','ec05_fixture_sink')
 GstVideo.VideoOverlay.set_window_handle(sink,window);player.set_property('video-sink',sink);player.set_property('audio-sink',audio_sink);player.set_property('uri',(fixtures/(name+'.mkv')).resolve().as_uri())
 # Calibration R1-in-joint captured only black on actual X11 display despite
 # valid PCM. Bind BOTH the playbin proxy and the actual sink's synchronous
 # prepare-window-handle message to the already realized XID; no window API
 # calls from the streaming thread and no display mutation after PLAYING.
 GstVideo.VideoOverlay.set_window_handle(player,window)
 overlay_events=[]
 def overlay_handler(bus,message,_):
  if GstVideo.is_video_overlay_prepare_window_handle_message(message):
   GstVideo.VideoOverlay.set_window_handle(message.src,window)
   overlay_events.append({'source':message.src.get_name(),'xid':int(window)})
   return Gst.BusSyncReply.DROP
  return Gst.BusSyncReply.PASS
 player.get_bus().set_sync_handler(overlay_handler,None)
 error=None;capture_base=None;player_base=None;capture_clock_name=None;source_clock_name=None
 try:
  deadline=time.monotonic_ns()+5_000_000_000
  while time.monotonic_ns()<deadline:
   if errors:raise RuntimeError('capture error: '+str(errors))
   if len(ab)>=15 and len(vb)>=20:break
   time.sleep(.05)
  assert len(ab)>=15 and len(vb)>=20,'capture sources not ready';capture_base=capture.get_base_time()
  actual_clock=capture.get_clock();source_clock=capture.get_by_name('pa').provide_clock()
  assert actual_clock is not None and source_clock is not None,'audio source clock not available'
  capture_clock_name=actual_clock.get_name();source_clock_name=source_clock.get_name()
  assert actual_clock==source_clock,'capture did not adopt the actual audio source clock'
  time.sleep(.25)
  assert player.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE
  ret,state,pending=player.get_state(8*N);assert state==Gst.State.PLAYING and ret!=Gst.StateChangeReturn.FAILURE
  player_base=player.get_base_time();assert player.get_clock().get_name()==clock.get_name()
  # Independent full-display screenshots diagnose black capture without
  # synthesizing expected colors or using these snapshots as timing evidence.
  for label,delay in [('early',.75),('late',1.5)]:
   time.sleep(delay)
   wd=subprocess.run(['wmctrl','-lG'],capture_output=True,text=True)
   (d/(label+'-windows.txt')).write_text(wd.stdout+wd.stderr)
   capture_image=subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-y','-f','x11grab','-video_size','1280x720','-i',os.environ['DISPLAY'],'-frames:v','1',str(d/(label+'-display.png'))],capture_output=True,text=True,timeout=5)
   (d/(label+'-display.log')).write_text(str(capture_image.returncode)+'\n'+capture_image.stderr)
  msg=player.get_bus().timed_pop_filtered(10*N,Gst.MessageType.EOS|Gst.MessageType.ERROR)
  assert msg is not None,'Playback timeout'
  if msg.type==Gst.MessageType.ERROR:raise RuntimeError(str(msg.parse_error()))
  time.sleep(.4)
  msg=capture.get_bus().pop_filtered(Gst.MessageType.ERROR)
  if msg is not None:raise RuntimeError(str(msg.parse_error()))
  assert not errors,errors
 except Exception as e:error=str(e)
 finally:
  player.set_state(Gst.State.NULL);capture.set_state(Gst.State.NULL)
 # Preserve actual bytes, source PTS, and raw representative visuals even on failure.
 (d/'capture.pcm').write_bytes(audio_bytes);(d/'audio-buffers.json').write_text(json.dumps(ab,indent=2)+'\n');(d/'video-buffers.json').write_text(json.dumps(vb,indent=2)+'\n')
 (d/'capture-state.json').write_text(json.dumps({'errors':errors,'error':error,'capture_base_ns':capture_base,'playback_base_ns':player_base,'capture_clock_name':capture_clock_name,'source_clock_name':source_clock_name,'overlay_events':overlay_events,'audio_buffer_count':len(ab),'video_buffer_count':len(vb)},indent=2)+'\n')
 for digest,raw in images.items():Image.frombytes('RGB',(820,130),raw).save(d/(digest+'.png'))
 if error:raise RuntimeError(error)
 # All timestamp positions use actual segment-derived running time, no fitted offset.
 # Preserve integrity of sample sequence, flags, and PTS continuity across marker.
 samples=[abs(x[0]) for x in struct.iter_unpack('<h',audio_bytes)];runs=[];idx=0
 for level,group in itertools.groupby(samples):
  n=sum(1 for _ in group)
  if level:runs.append([level,idx,idx+n,n])
  idx+=n
 assert [r[0] for r in runs]==[3000,9000] and set(samples)<={0,3000,9000},'unexpected PCM levels/order'
 assert all(abs(r[3]/48000-2)<=.1 for r in runs),'incomplete control clip'
 assert len(ab)>100 and len(vb)>100
 residuals=[(b['running_ns']-a['running_ns']-a['samples']*N/48000)/N for a,b in zip(ab,ab[1:])];max_res=max(map(abs,residuals));assert max_res<=.002,'PCM source PTS not contiguous within 2ms'
 assert all(b['first_sample']==a['first_sample']+a['samples'] for a,b in zip(ab,ab[1:]))
 # Refuse any flagged discontinuity around actual audio marker.
 def event_time(sample):
  b=next((b for b in ab if b['first_sample']<=sample<b['first_sample']+b['samples']),None);assert b
  return b['running_ns']+(sample-b['first_sample'])*N/48000
 a_end=event_time(runs[0][2]-1)+N/48000;b_start=event_time(runs[1][1]);alo=min(a_end,b_start);ahi=max(a_end,b_start)
 assert ahi-alo<=50_000_000,'calibration audio marker uncertain/discontinuous'
 assert not any(b['flags']&int(Gst.BufferFlags.DISCONT) for b in ab if alo-100_000_000<=b['running_ns']<=ahi+100_000_000)
 def color(raw):
  triples=[tuple(raw[(y*820+x)*3:(y*820+x)*3+3]) for y,x in [(30,100),(30,410),(65,410),(100,700),(100,100)]]
  if all(r>190 and b<60 and g<60 for r,g,b in triples):return 'R'
  if all(b>190 and r<60 and g<60 for r,g,b in triples):return 'B'
  return '?'
 classes={k:color(v) for k,v in images.items()};first=next(i for i,b in enumerate(vb) if classes[b['raw_sha256']]=='R');second=next(i for i in range(first+1,len(vb)) if classes[vb[i]['raw_sha256']]=='B');last=max(i for i in range(first,second) if classes[vb[i]['raw_sha256']]=='R')
 vlo=vb[last]['running_ns'];vhi=vb[second]['running_ns'];assert 0<vhi-vlo<=25_000_000,'visual marker interval not bounded'
 # Account for actual acquisition frame interval, PCM transition interval and 2ms max admitted residual; no offset correction.
 lo=(vlo-ahi)/N-.002;hi=(vhi-alo)/N+.002;expected=case['expected_visual_minus_audio_s'];passed=expected-.05<=lo<=hi<=expected+.05
 return {'name':name,'expected_delta_s':expected,'measured_delta_interval_s':[lo,hi],'pass':passed,'audio_marker_running_ns':[alo,ahi],'visual_marker_running_ns':[vlo,vhi],'audio_runs':runs,'audio_max_pts_residual_s':max_res,'video_marker_width_s':(vhi-vlo)/N,'first_red_sha':vb[first]['raw_sha256'],'last_red_sha':vb[last]['raw_sha256'],'first_blue_sha':vb[second]['raw_sha256'],'actual_capture_pcm_sha256':sha(audio_bytes)}
results=[]
try:
 for case in manifest:
  result=capture_one(case);results.append(result);(out/'result.json').write_text(json.dumps({'calibration_only':True,'results':results,'all_pass':len(results)==2 and all(x['pass'] for x in results),'no_offset_applied':True,'product_not_tested':True},indent=2)+'\n')
finally:X.XDestroyWindow(display,window);X.XCloseDisplay(display)
if not all(x['pass'] for x in results):raise SystemExit('Independent marker calibration not confirmed; do not use to adjudicate reader')
