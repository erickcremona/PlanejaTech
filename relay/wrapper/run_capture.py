#!/usr/bin/env python3
"""PROSPECTIVE isolated runner. Never invoke outside reviewed dedicated lab.
The program cannot authenticate its host/authorization; external launcher,
reviewer, signed runtime lock and one-use reservation remain mandatory.
"""
import os,sys,time,threading,subprocess,json,hashlib,ctypes as C,signal,re
from pathlib import Path
from array import array
from analyzer import *
from capture_contract import *
from observation_contract import shutdown_capture,PresentationTrace,owned_members,cleanup_contract,validate_event_timing,validate_capture_end
import fixture
# No import/init in unit tests; only reviewed real runner invocation.
import gi
gi.require_version('Gst','1.0');gi.require_version('GstVideo','1.0')
from gi.repository import Gst,GstVideo
from PIL import Image
Gst.init(None)
ROOT=Path(__file__).resolve().parent
NSEC=Gst.SECOND
def req(ok,code):need(ok,code)
def sha_file(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dump(p,v):
 b=(json.dumps(v,sort_keys=True,indent=2)+'\n').encode();bounded(evidence_size(),len(b));p.write_bytes(b)
def evidence_size():return sum(p.stat().st_size for p in OUT.rglob('*') if p.is_file())
def cmd(args,timeout=10):
 r=subprocess.run(args,capture_output=True,text=True,timeout=timeout,check=True)
 req(len(r.stdout.encode())<65536 and len(r.stderr.encode())<65536,'command_output_bound')
 return r.stdout
def check_system_clock(clock):
 b=time.monotonic_ns();gst=clock.get_time();a=time.monotonic_ns()
 req(b-5_000_000<=gst<=a+5_000_000,'system_clock_not_monotonic')
 return dict(monotonic_before_ns=b,system_clock_ns=gst,monotonic_after_ns=a)
def check_runtime():
 req(os.environ.get('DISPLAY')==':95' and os.environ.get('PULSE_SINK')=='ec05_fixture_sink','dedicated_display_and_sink_required')
 req(Gst.version_string()=='GStreamer 1.24.2' and int(Gst.BufferFlags.DISCONT)==64,'runtime_version')
 req(cmd(['libreoffice','--version']).strip()=='LibreOffice 24.2.7.2 420(Build:2)','exact_reader_version')
 req('dimensions:    1280x720 pixels' in cmd(['xdpyinfo']),'display_geometry')
 req(SYSTEM_CLOCK is not None,'system_clock_unavailable')
 return check_system_clock(SYSTEM_CLOCK)
class Capture:
 def __init__(self,name,visual):
  self.name=name;self.visual=visual;self.d=OUT/name;self.d.mkdir()
  self.raw=bytearray();self.rows={'audio':[],'video':[]};self.lock=threading.Lock();self.errors=[];self.signatures={};self.callback_active=0;self.shutdown=None
  desc=('pulsesrc name=pa device=ec05_fixture_sink.monitor provide-clock=true slave-method=none buffer-time=100000 latency-time=10000 ! audio/x-raw,format=S16LE,rate=48000,channels=1,layout=interleaved ! appsink name=audio emit-signals=true sync=false drop=false max-buffers=100')
  if visual:desc+=' ximagesrc name=xcap startx=0 starty=35 endx=819 endy=164 use-damage=false show-pointer=false ! video/x-raw,framerate=100/1 ! videoconvert ! video/x-raw,format=RGB ! appsink name=video emit-signals=true sync=false drop=false max-buffers=100'
  self.pipe=Gst.parse_launch(desc);self.base=None;self.clock=None;self.clock_samples=[];self.imgs={}
  self.handlers=[]
  for kind in ('audio','video') if visual else ('audio',):
   sink=self.pipe.get_by_name(kind);self.handlers.append((sink,sink.connect('new-sample',self.callback,kind)))
 def callback(self,sink,kind):
  before=time.monotonic_ns()
  with self.lock:self.callback_active+=1
  try:
   sm=sink.emit('pull-sample');req(sm is not None,'sample_unavailable');b=sm.get_buffer();seg=sm.get_segment();cs=sm.get_caps()
   req(cs.is_fixed() and cs.get_size()==1,'caps_not_fixed');cap=cs.get_structure(0)
   c={'media':cap.get_name(),'format':cap.get_string('format')}
   if kind=='audio':c.update(rate=cap.get_value('rate'),channels=cap.get_value('channels'),layout=cap.get_string('layout'))
   else:
    ok,fn,fd=cap.get_fraction('framerate');req(ok,'missing_framerate');c.update(width=cap.get_value('width'),height=cap.get_value('height'),fps_n=fn,fps_d=fd)
   req(seg.format==Gst.Format.TIME,'segment_format')
   smeta={k:getattr(seg,k) for k in ('rate','applied_rate','start','stop','time','base','offset')};smeta.update(format='time',flags=int(seg.flags))
   rt=seg.to_running_time(Gst.Format.TIME,b.pts);req(rt!=Gst.CLOCK_TIME_NONE and rt==segment_running(smeta,b.pts),'segment_mapping')
   data=b.extract_dup(0,b.get_size());after=time.monotonic_ns();validate_caps(kind,c,len(data),b.duration)
   entry=dict(pts_ns=b.pts,running_ns=rt,duration_ns=b.duration,flags=int(b.get_flags()), arrival_before_ns=before,arrival_after_ns=after,bytes=len(data))
   observed=dict(segment=smeta,segment_position=seg.position,segment_duration=seg.duration,caps=c,caps_native=cs.to_string(),offset=int(b.offset),offset_end=int(b.offset_end),dts_ns=int(b.dts))
   with self.lock:
    sig=(smeta,c,cs.to_string());req(kind not in self.signatures or self.signatures[kind]==sig,'changed_caps_or_segment');self.signatures[kind]=sig
    req(len(self.rows[kind])<MAX_BUFFERS,'buffer_limit')
    if kind=='audio':
     req(len(self.raw)+len(data)<MAX_BYTES,'pcm_limit')
     entry.update(first_sample=len(self.raw)//2,samples=len(data)//2)
     # Offset is often NONE for appsink; disclose original offsets independently;
     # never replace them with synthetic source offsets.
     req((observed['offset']==NONE)==(observed['offset_end']==NONE),'partial_native_offsets')
     if observed['offset']!=NONE:
      req(observed['offset_end']-observed['offset']==entry['samples'],'native_sample_offset')
      if self.rows[kind]:req(self.rows[kind][-1]['native']['offset_end']==observed['offset'],'native_offset_discontinuity')
     elif self.rows[kind]:req(self.rows[kind][-1]['native']['offset']==NONE,'native_offset_availability_changed')
     self.raw.extend(data)
    else:
     h=sha256(data).hexdigest();entry['raw_sha256']=h
     if h not in self.imgs:
      req(len(self.imgs)<64,'distinct_frame_cap');self.imgs[h]=data
    self.rows[kind].append(dict(values=entry,native=observed))
   return Gst.FlowReturn.OK
  except Exception as ex:
   with self.lock:self.errors.append(str(ex)[:300])
   return Gst.FlowReturn.ERROR
  finally:
   with self.lock:self.callback_active-=1
 def begin(self):
  req(self.pipe.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE,'capture_playing')
  deadline=time.monotonic_ns()+6_000_000_000
  while time.monotonic_ns()<deadline:
   if self.errors:raise Invalid(self.errors[0])
   if len(self.rows['audio'])>=15 and (not self.visual or len(self.rows['video'])>=20):break
   time.sleep(.05)
  else:raise Invalid('capture_warmup')
  self.base=self.pipe.get_base_time();self.clock=self.pipe.get_clock();self.check()
  time.sleep(.65);self.check()
 def check(self):
  req(not self.errors,'collector_error:'+str(self.errors[:1]))
  m=self.pipe.get_bus().pop_filtered(Gst.MessageType.ERROR|Gst.MessageType.CLOCK_LOST|Gst.MessageType.NEW_CLOCK)
  while m:
   req(m.type==Gst.MessageType.NEW_CLOCK and m.parse_new_clock()==self.clock,'capture_bus_clock_or_error')
   m=self.pipe.get_bus().pop_filtered(Gst.MessageType.ERROR|Gst.MessageType.CLOCK_LOST|Gst.MessageType.NEW_CLOCK)
  clock=self.pipe.get_clock();src=self.pipe.get_by_name('pa').provide_clock()
  req(clock is not None and src is not None and clock==src==self.clock and clock.get_name()==src.get_name()==CLOCK,'capture_source_clock_identity')
  req(self.pipe.get_base_time()==self.base,'capture_base_time_changed')
  b=time.monotonic_ns();g=clock.get_time();a=time.monotonic_ns()
  req(integer(g) and (not self.clock_samples or g>=self.clock_samples[-1]['capture_ns']),'capture_clock_regressed')
  req(len(self.clock_samples)<100,'clock_observation_bound')
  self.clock_samples.append(dict(capture_ns=g,base_ns=self.base,mono_before_ns=b,mono_after_ns=a,system=check_system_clock(SYSTEM_CLOCK)))
 def wait(self,deadline,observe=None):
  last=0;last_observed=0
  while time.monotonic_ns()<deadline:
   if self.errors:raise Invalid(self.errors[0])
   if time.monotonic_ns()-last>=250_000_000:self.check();last=time.monotonic_ns()
   if observe is not None and time.monotonic_ns()-last_observed>=100_000_000:observe();last_observed=time.monotonic_ns()
   time.sleep(.025)
  self.check()
  if observe is not None:observe()
 def errors_after(self):
  with self.lock:
   return list(self.errors)+(['callback_still_active'] if self.callback_active else [])
 def stop_capture(self,error=None):
  # Deliberately separate confirmed capture NULL from disk/OCR work so
  # focus observer is alive throughout physical capture and shutdown.
  if self.shutdown is not None:return self.shutdown
  confirmed_ns=None
  def stop():return self.pipe.set_state(Gst.State.NULL)!=Gst.StateChangeReturn.FAILURE
  def wait_null():
   nonlocal confirmed_ns
   ret,st,pending=self.pipe.get_state(3*NSEC)
   if ret==Gst.StateChangeReturn.SUCCESS and st==Gst.State.NULL and pending==Gst.State.VOID_PENDING:
    confirmed_ns=time.monotonic_ns()
   return ('success' if ret==Gst.StateChangeReturn.SUCCESS else str(ret),
           'null' if st==Gst.State.NULL else str(st),'void' if pending==Gst.State.VOID_PENDING else str(pending))
  shutdown=shutdown_capture(stop,wait_null,self.errors_after,error)
  shutdown['null_confirmed_ns']=confirmed_ns
  if shutdown['clean']:
   try:
    for sink,handler in self.handlers:sink.disconnect(handler)
   except Exception as e:shutdown['errors'].append('disconnect_failed:'+str(e)[:200]);shutdown['clean']=False
   shutdown['errors'].extend(self.errors_after());shutdown['clean']=shutdown['clean'] and not shutdown['errors']
  self.shutdown=shutdown
  return shutdown
 def finish(self,start,error,focus=None):
  shutdown=self.stop_capture(error)
  # A focus observation error after capture stop still invalidates result.
  if error:shutdown['prior_error']=error;shutdown['clean']=False
  # Stable partial snapshot under lock even on failed shutdown; never analyze
  # a partial/suspect recording. The external supervisor may need cleanup.
  with self.lock:
   raw_snapshot=bytes(self.raw);row_snapshot={k:list(v) for k,v in self.rows.items()};image_snapshot=dict(self.imgs)
  bounded(evidence_size(),len(raw_snapshot));(self.d/'capture.pcm').write_bytes(raw_snapshot)
  for k in row_snapshot:dump(self.d/(k+'-buffers.json'),row_snapshot[k])
  dump(self.d/'capture-state.json',dict(start_ns=start,clock_samples=self.clock_samples,capture_base_ns=self.base,errors=shutdown['errors'],error=error,shutdown=shutdown,clock_object_equality_observed=bool(self.clock_samples),source_clock=CLOCK if self.clock_samples else None))
  for h,raw in image_snapshot.items():
   dest=OUT/'frames'/f'{h}.rgb'
   if dest.exists():req(dest.read_bytes()==raw,'frame_collision')
   else:bounded(evidence_size(),len(raw));dest.write_bytes(raw)
  if not shutdown['clean']:raise Invalid(error or 'capture_shutdown_or_late_callback_error')
  if self.name in CASES[4:]:req(focus is not None,'reader_capture_end_focus_missing')
  if focus is not None:
   trace,teardown=focus
   end_proof=validate_capture_end(trace,shutdown,teardown,row_snapshot)
   dump(self.d/'capture-end-proof.json',end_proof)
  visual=None
  if self.visual:
   visual=[];ocr={};classes={}
   for h,raw in image_snapshot.items():
    post=any(r['values']['raw_sha256']==h and r['values']['arrival_after_ns']>=start for r in row_snapshot['video'])
    if self.name in CASES[:2]:
     # Pixel markers independently recorded by the exact historical calibration.
     # A new possible red/blue marker with changed bits is not a valid other.
     label=classify('cal',h,posttrigger=post)
     if label=='other':
      triples=[tuple(raw[(y*820+x)*3:(y*820+x)*3+3]) for y,x in [(30,100),(30,410),(65,410),(100,700),(100,100)]]
      req(not all(r>190 and g<60 and b<60 for r,g,b in triples) and not all(b>190 and r<60 and g<60 for r,g,b in triples),'unknown_color_marker')
     ocr[h]=label
    else:
     png=self.d/'ocr-temp.png'
     Image.frombytes('RGB',(820,130),raw).save(png)
     try:t=' '.join(cmd(['tesseract',str(png),'stdout','-l','eng','--psm','11']).lower().split())
     finally:png.unlink(missing_ok=True)
     ocr[h]=t;label=classify('reader',h,t,posttrigger=post)
    classes[h]=label
   for r in row_snapshot['video']:
    e=r['values'];h=e['raw_sha256'];visual.append(dict(running_ns=e['running_ns'],arrival_before_ns=e['arrival_before_ns'],arrival_after_ns=e['arrival_after_ns'],raw_sha256=h,classification=classes[h]))
   dump(self.d/'classification.json',dict(ocr=ocr,classes=classes))
  samples=array('h');samples.frombytes(raw_snapshot)
  if sys.byteorder!='little':samples.byteswap()
  late=self.errors_after()
  if late:
   shutdown['errors'].extend(late);shutdown['clean']=False;dump(self.d/'late-callback-error.json',shutdown);raise Invalid('callback_after_shutdown')
  return dict(name=self.name,samples=samples,buffers=[x['values'] for x in row_snapshot['audio']],visual=visual,
              host_binding=HOST,clock_name=CLOCK,source_clock_name=CLOCK,clock_object_equal=True,start_ns=start,discont_mask=64)
def measure(name,visual,callback):
 c=Capture(name,visual);start=None;error=None
 try:c.begin();start,deadline,stop=callback(c);c.wait(deadline);stop()
 except Exception as e:error=str(e)[:500]
 except BaseException:
  c.pipe.set_state(Gst.State.NULL);raise
 # Any live playback/reader process must be stopped by caller outer finally.
 return c.finish(start,error)
def ensure_player_state(player):
 ret,state,_=player.get_state(8*NSEC);req(state==Gst.State.PLAYING and ret!=Gst.StateChangeReturn.FAILURE,'player_not_playing')
def player_measure(name,player,duration,visual=False):
 before=env_inventory()
 try:
  def start(c):
   t=time.monotonic_ns();req(player.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE,'player_start');ensure_player_state(player)
   req(player.get_clock()==SYSTEM_CLOCK,'player_clock_identity')
   def done():
    m=player.get_bus().pop_filtered(Gst.MessageType.EOS|Gst.MessageType.ERROR)
    req(m is not None and m.type==Gst.MessageType.EOS,'player_eos_missing_or_error')
   return t,t+duration,done
  return measure(name,visual,start)
 finally:
  def stop():return player.set_state(Gst.State.NULL)!=Gst.StateChangeReturn.FAILURE
  def wait_null():
   ret,st,pending=player.get_state(3*NSEC)
   return ('success' if ret==Gst.StateChangeReturn.SUCCESS else str(ret),'null' if st==Gst.State.NULL else str(st),'void' if pending==Gst.State.VOID_PENDING else str(pending))
  observed=shutdown_capture(stop,wait_null,lambda:[],None);after=None
  try:
   for _ in range(20):
    after=env_inventory()
    if after==before:break
    time.sleep(.1)
   cleanup_contract([],before,after)
  except Exception as e:observed['errors'].append(str(e)[:300]);observed['clean']=False
  dump(OUT/name/'player-cleanup.json',dict(shutdown=observed,before=before,after=after))
  req(observed['clean'],'player_cleanup_unverified')
def direct_case(name,p):
 player=Gst.parse_launch('filesrc name=input ! wavparse ! pulsesink name=pa sync=true device=ec05_fixture_sink')
 player.get_by_name('input').set_property('location',str(p.resolve()));player.use_clock(SYSTEM_CLOCK)
 return player_measure(name,player,15*NSEC)
# Calibrated window/overlay setup follows exact historical clock probe (X11,
# runtime only; never substitute screenshots for timed source records).
class CalWindow:
 def __enter__(self):
  X=self.X=C.CDLL('libX11.so.6');D=C.c_void_p;L=C.c_ulong;I=C.c_int
  X.XOpenDisplay.argtypes=[C.c_char_p];X.XOpenDisplay.restype=D
  X.XDefaultRootWindow.argtypes=[D];X.XDefaultRootWindow.restype=L
  X.XCreateSimpleWindow.argtypes=[D,L,I,I,C.c_uint,C.c_uint,C.c_uint,L,L];X.XCreateSimpleWindow.restype=L
  X.XStoreName.argtypes=[D,L,C.c_char_p];X.XMapRaised.argtypes=[D,L];X.XSync.argtypes=[D,I];X.XDestroyWindow.argtypes=[D,L];X.XCloseDisplay.argtypes=[D]
  self.display=X.XOpenDisplay(None);req(self.display,'X11_display')
  self.window=X.XCreateSimpleWindow(self.display,X.XDefaultRootWindow(self.display),0,0,1280,720,0,0,0)
  req(self.window,'X11_window');X.XStoreName(self.display,self.window,b'EC05 independent A/V calibration');X.XMapRaised(self.display,self.window);X.XSync(self.display,0)
  try:
   cmd(['wmctrl','-ir',hex(self.window),'-b','add,fullscreen'])
   for _ in range(30):
    geo=cmd(['xdotool','getwindowgeometry',str(self.window)])
    if 'Geometry: 1280x720' in geo:
     cmd(['wmctrl','-ia',hex(self.window)])
     if 'Map State: IsViewable' in cmd(['xwininfo','-id',str(self.window)]) and cmd(['xdotool','getactivewindow']).strip()==str(self.window):break
    time.sleep(.1)
   else:raise Invalid('calibration_window_geometry')
   return self
  except BaseException:self.__exit__(None,None,None);raise
 def __exit__(self,*args):
  self.X.XDestroyWindow(self.display,self.window);self.X.XCloseDisplay(self.display)
def calibrated_case(name,p,win):
 player=Gst.ElementFactory.make('playbin');req(player is not None,'playbin_not_available');player.use_clock(SYSTEM_CLOCK)
 sink=Gst.ElementFactory.make('ximagesink');audio_sink=Gst.ElementFactory.make('pulsesink');req(sink is not None and audio_sink is not None,'cal_sinks')
 sink.set_property('sync',True);sink.set_property('force-aspect-ratio',False);audio_sink.set_property('sync',True);audio_sink.set_property('device','ec05_fixture_sink')
 GstVideo.VideoOverlay.set_window_handle(sink,win);player.set_property('video-sink',sink);player.set_property('audio-sink',audio_sink);player.set_property('uri',p.resolve().as_uri())
 GstVideo.VideoOverlay.set_window_handle(player,win)
 events=[]
 def overlay(bus,message,_):
  if GstVideo.is_video_overlay_prepare_window_handle_message(message):
   GstVideo.VideoOverlay.set_window_handle(message.src,win);events.append(dict(source=message.src.get_name(),xid=int(win)))
   return Gst.BusSyncReply.DROP
  return Gst.BusSyncReply.PASS
 player.get_bus().set_sync_handler(overlay,None)
 try:return player_measure(name,player,5*NSEC,True)
 finally:dump(OUT/name/'overlay-events.json',events)
def setup_editor(name):
 # Bounded passive wait. Dismiss only the observed first-start tip, before
 # presentation. Never click or resend F5; never mask a modal after F5.
 stable=0;actions=[]
 for _ in range(120):
  windows=cmd(['wmctrl','-lG'],5);tips=[l for l in windows.splitlines() if 'Tip of the Day:' in l]
  if tips:
   req(len(tips)==1 and not actions,'unexpected_tip_or_repeated_dismissal')
   tip=tips[0].split()[0];cmd(['wmctrl','-ia',tip]);req(cmd(['xdotool','getactivewindow']).strip()==str(int(tip,16)),'tip_focus')
   img=OUT/name/'tip.png'
   cmd(['ffmpeg','-nostdin','-loglevel','error','-y','-f','x11grab','-video_size','1280x720','-i',os.environ['DISPLAY'],'-frames:v','1',str(img)])
   req(evidence_size()<=64*1024*1024,'evidence_bound');cmd(['xdotool','key','Escape']);actions.append(dict(action='observed_tip_escape',image_sha256=sha_file(img)))
   stable=0
  else:
   ed=[l for l in windows.splitlines() if name+'.pptx' in l.lower() and 'LibreOffice Impress' in l and 'Presenting:' not in l]
   if len(ed)==1:
    editor=ed[0].split()[0];cmd(['wmctrl','-ia',editor]);stable=stable+1 if cmd(['xdotool','getactivewindow']).strip()==str(int(editor,16)) else 0
    if stable>=10:dump(OUT/name/'editor-setup.json',dict(actions=actions,stable_count=stable,window=editor,window_list=windows));return editor
   else:stable=0
  time.sleep(.5)
 raise Invalid('editor_not_stable')
def proc_record(pid):
    # /proc/stat parenthesized comm may contain spaces or parentheses. Last
    # ')' delimits comm; starting field after it is state (field 3).
    d=Path('/proc')/str(pid)
    try:
     st=d.stat();v=(d/'stat').read_text();tail=v[v.rfind(')')+2:].split()
    except FileNotFoundError:return None
    req(int(v.split(' ',1)[0])==pid and len(tail)>=20,'proc_identity_parse')
    return dict(pid=pid,group=int(tail[2]),session=int(tail[3]),uid=st.st_uid,starttime=int(tail[19]),state=tail[0])
def inventory_scope(scope):
    rows=[];scanned=0
    for p in Path('/proc').iterdir():
     if not p.name.isdecimal():continue
     scanned+=1;req(scanned<=8192,'proc_inventory_bound')
     try:r=proc_record(int(p.name))
     except ProcessLookupError:continue
     if r is not None:rows.append(r)
    return owned_members(scope,rows)
def capture_scope(proc):
    r=proc_record(proc.pid)
    req(r is not None and r['pid']==r['group']==r['session']==proc.pid and r['uid']==os.getuid(),'reader_scope_identity_unproven')
    return {k:r[k] for k in ('group','session','uid','starttime')}
def env_inventory():
    inputs=['sink:'+x for x in cmd(['pactl','list','short','sink-inputs'],2).splitlines()]+['source:'+x for x in cmd(['pactl','list','short','source-outputs'],2).splitlines()]
    windows=cmd(['wmctrl','-lpG'],2).splitlines()
    req(len(inputs)<=32 and len(windows)<=64,'case_inventory_bound')
    return dict(inputs=sorted(inputs),windows=sorted(int(x.split()[0],16) for x in windows))
def clean_owned(scope,proc,d,before):
    rows=[];residual=[];failure=None;after=None
    try:
     # pidfds target exact processes, never a reused PID or unrelated PGID.
     req(hasattr(os,'pidfd_open') and hasattr(signal,'pidfd_send_signal'),'pidfd_unavailable')
     for sig in (signal.SIGTERM,signal.SIGKILL):
      members=inventory_scope(scope)
      if not members:break
      for r in members:
       try:fd=os.pidfd_open(r['pid'],0)
       except ProcessLookupError:continue
       try:
        current=proc_record(r['pid'])
        if current is None or current['state']=='Z':continue
        req(current==r or {k:v for k,v in current.items() if k!='state'}=={k:v for k,v in r.items() if k!='state'},'pidfd_scope_changed')
        signal.pidfd_send_signal(fd,sig,None,0);rows.append(dict(signal=int(sig),member=r))
       except ProcessLookupError:pass
       finally:os.close(fd)
      deadline=time.monotonic_ns()+3*NSEC
      while time.monotonic_ns()<deadline:
       if not inventory_scope(scope):break
       time.sleep(.05)
     residual=inventory_scope(scope)
     try:proc.wait(timeout=1)
     except subprocess.TimeoutExpired:raise Invalid('launcher_not_reaped')
     # Wait read-only for destroyed windows and sink streams to disappear.
     for _ in range(20):
      after=env_inventory()
      if after==before:break
      time.sleep(.1)
     cleanup_contract(residual,before,after)
    except Exception as e:failure=str(e)[:500]
    dump(d/'cleanup.json',dict(scope=scope,signals=rows,residual=residual,before=before,after=after,error=failure,verified=failure is None))
    req(failure is None,'reader_cleanup_unverified:'+str(failure))
def window_observation(editor,group,name):
    b=time.monotonic_ns()
    wid=int(cmd(['xdotool','getactivewindow'],1).strip())
    props=cmd(['xprop','-id',hex(wid),'_NET_WM_PID','_NET_WM_NAME','_NET_WM_STATE','WM_CLASS'],1)
    mm=re.findall(r'^_NET_WM_PID\(CARDINAL\) = (\d+)$',props,re.M);req(len(mm)==1,'window_pid_unknown')
    pid=int(mm[0]);r=proc_record(pid);req(r is not None,'window_owner_gone')
    title=cmd(['xdotool','getwindowname',str(wid)],1).strip()
    geometry=cmd(['xwininfo','-id',hex(wid)],1)
    def field(key):
     vals=re.findall(r'^\s*'+re.escape(key)+r':\s*(-?\d+)\s*$',geometry,re.M)
     req(len(vals)==1,'window_geometry_unknown');return int(vals[0])
    geo=[field(k) for k in ('Absolute upper-left X','Absolute upper-left Y','Width','Height')]
    role='editor' if wid==editor and name+'.pptx' in title.lower() and 'LibreOffice Impress' in title and 'Presenting:' not in title else 'presentation' if wid!=editor and 'Presenting:' in title and name+'.pptx' in title.lower() and '_NET_WM_STATE_FULLSCREEN' in props else 'unknown'
    active=int(cmd(['xdotool','getactivewindow'],1).strip())
    a=time.monotonic_ns()
    return dict(before_ns=b,after_ns=a,window=wid,pid=pid,role=role,geometry=geo,group=r['group'],pid_starttime=r['starttime'],viewable='Map State: IsViewable' in geometry,active_confirmed=wid==active),dict(title=title,properties=props,geometry_raw=geometry,process=r)
class FocusEvents:
    def __enter__(self):
     self.rows=[];self.errors=[];self.lock=threading.Lock();self.teardown=None
     self.p=subprocess.Popen(['xprop','-spy','-root','_NET_ACTIVE_WINDOW'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
     def read():
      try:
       for line in self.p.stdout:
        t=time.monotonic_ns();m=re.fullmatch(r'_NET_ACTIVE_WINDOW\(WINDOW\): window id # (0x[0-9a-fA-F]+)\s*',line)
        with self.lock:
         if not m or len(self.rows)>=256:self.errors.append('invalid_or_excess_focus_event');break
         self.rows.append(dict(observed_ns=t,window=int(m[1],16),raw=line.strip()))
      except Exception as e:
       with self.lock:self.errors.append(str(e)[:200])
     self.thread=threading.Thread(target=read,daemon=True);self.thread.start();return self
    def snapshot(self):
     with self.lock:return list(self.rows),list(self.errors)
    def initial(self,editor):
     deadline=time.monotonic_ns()+1*NSEC
     while time.monotonic_ns()<deadline:
      rows,err=self.snapshot();req(not err and self.p.poll() is None,'focus_observer_failed')
      if rows:req([r['window'] for r in rows]==[editor],'focus_observer_initial_editor');return
      time.sleep(.01)
     raise Invalid('focus_observer_start_timeout')
    def close(self):
     # This PID belongs to the subprocess we just started; never a global kill.
     close_start=time.monotonic_ns()
     if self.p.poll() is not None:self.errors.append('focus_observer_exited_early')
     else:
      self.p.terminate()
      try:self.p.wait(timeout=2)
      except subprocess.TimeoutExpired:self.p.kill();self.p.wait(timeout=2);self.errors.append('focus_observer_forced_cleanup')
     self.thread.join(timeout=2)
     if self.thread.is_alive():self.errors.append('focus_observer_thread_not_joined')
     close_end=time.monotonic_ns()
     _,err=self.snapshot();self.teardown=dict(start_ns=close_start,end_ns=close_end,clean=not err)
    def __exit__(self,*args):self.close()
def reader_case(name,p):
 folder=WORK/(name+'-relocated');folder.mkdir(mode=0o700);dest=folder/(name+'.pptx');p.rename(dest)
 expected=FIXED[dest.name]['sha256'];req(sha_file(dest)==expected and not p.exists(),'relocated_source_identity')
 log=OUT/(name+'-reader.log');profile=(folder/'profile').as_uri()
 before=env_inventory()
 with log.open('wb') as f:
  proc=subprocess.Popen(['libreoffice','-env:UserInstallation='+profile,'--norestore','--nodefault','--nofirststartwizard',str(dest)],stdout=f,stderr=f,start_new_session=True)
  # If this identity can't be captured, never signal an unknown process.
  # External isolated supervisor must clean and stop on this failure.
  scope=capture_scope(proc)
  c=None
  try:
   c=Capture(name,True);start=None;err=None;trace=None;native=[];event_rows=[];event_errors=[];observer=None
   try:
    editor=setup_editor(name);c.begin();req('Tip of the Day:' not in cmd(['wmctrl','-lG']) and cmd(['xdotool','getactivewindow']).strip()==str(int(editor,16)),'editor_not_foreground')
    editor=int(editor,16)
    with FocusEvents() as observer:
     observer.initial(editor);prior,raw=window_observation(editor,scope['group'],name)
     native.append(dict(record=prior,raw=raw));start=time.monotonic_ns()
     trace=PresentationTrace(editor,scope['group'],start,start+15*NSEC);trace.observe(prior)
     req(raw['process']['session']==scope['session'] and raw['process']['uid']==scope['uid'] and raw['process']['starttime']>=scope['starttime'],'editor_owner_outside_scope')
     cmd(['xdotool','key','F5'])
     def passive():
      r,raw=window_observation(editor,scope['group'],name);native.append(dict(record=r,raw=raw))
      req(raw['process']['session']==scope['session'] and raw['process']['uid']==scope['uid'] and raw['process']['starttime']>=scope['starttime'],'window_owner_outside_scope')
      trace.observe(r);rows,errors=observer.snapshot();req(not errors and observer.p.poll() is None,'focus_event_observer_failed')
      req(all(v['window'] in (editor,trace.presentation_window) for v in rows) if trace.presentation_window else len({v['window'] for v in rows})<=2,'unexpected_focus_event')
     try:
      c.wait(start+15*NSEC,passive)
      stop_result=c.stop_capture()
      req(stop_result['clean'],'capture_shutdown_or_late_callback_error')
      # The final read-only focus observation is after actual NULL.
      # If synchronous shutdown creates a sampling gap, STOP.
      passive()
     finally:
      if c.shutdown is None:c.stop_capture('capture_or_focus_interrupted')
      event_rows,event_errors=observer.snapshot()
    # Snapshot after event thread joined, include late failure/events. No
    # focus event after final stable observed presentation is ignored.
    event_rows,event_errors=observer.snapshot()
    req(not event_errors,'focus_event_observer_shutdown')
    proof=trace.finalize(validate_event_timing(event_rows,editor,trace.presentation_window,start,start+15*NSEC))
    req(observer.teardown is not None,'focus_observer_teardown_missing')
    dump(c.d/'focus-proof.json',proof)
   except Exception as e:err=str(e)[:500]
   except BaseException:c.pipe.set_state(Gst.State.NULL);raise
   finally:
    if observer is not None:event_rows,event_errors=observer.snapshot()
    dump(c.d/'focus-observations.json',dict(rows=trace.rows if trace else [],native=native,events=event_rows,errors=event_errors,error=err,teardown=observer.teardown if observer is not None else None))
   result=c.finish(start,err,focus=(trace,observer.teardown) if err is None else None)
   # Exact pixel markers only while observed presentation is established;
   # no pre-presentation marker may be silently discarded. Frame arrival
   # and focus events are different observations, not timing compensation.
   first_window_seen=next(row['observed_ns'] for row in event_rows if row['window']==trace.presentation_window)
   req(all(v['arrival_after_ns']>=first_window_seen for v in result['visual'] if v['classification'] in ('first','second')),'slide_pixels_before_presentation_observation')
   req(sha_file(dest)==expected,'reader_changed_file');return result
  finally:
   # Inspect verified session even when direct launcher has already exited.
   clean_owned(scope,proc,OUT/name if c is not None else OUT,before)
def main():
 global OUT,WORK,HOST,SYSTEM_CLOCK,FIXED
 req(len(sys.argv)==3,'usage: run_capture.py NEW_DISPOSABLE_WORK NEW_EVIDENCE_DIR')
 req(not os.environ.get('PYTHONOPTIMIZE') and __debug__,'no_optimized_checks')
 WORK=Path(sys.argv[1]).resolve();OUT=Path(sys.argv[2]).resolve()
 req(WORK!=OUT and WORK not in OUT.parents and OUT not in WORK.parents,'evidence_work_separate')
 temp=Path(os.environ['RUNNER_TEMP']).resolve();req(temp in WORK.parents and temp in OUT.parents,'runner_temp_scope')
 # This is a local safety guard, not authorization. External runner provides
 # nonlinear one-run reservation, verified source+host+package inventory.
 req(os.environ.get('EC05_EXTERNAL_PRECHECK')=='qualified_once','external_precheck_missing')
 WORK.mkdir(mode=0o700);OUT.mkdir(mode=0o700);(OUT/'frames').mkdir()
 SYSTEM_CLOCK=Gst.SystemClock.obtain();reference=check_runtime()
 host_observed=dict(boot_id=Path('/proc/sys/kernel/random/boot_id').read_text().strip(),run=os.environ['GITHUB_RUN_ID'],attempt=os.environ['GITHUB_RUN_ATTEMPT'],source=os.environ['GITHUB_SHA'],image=os.environ['ImageVersion'],clock=reference)
 req(host_observed['attempt']=='1' and host_observed['image']=='20261129.29.1','unexpected_runner_identity')
 HOST=sha256(json.dumps(host_observed,sort_keys=True).encode()).hexdigest()
 dump(OUT/'host.json',dict(observed=host_observed,sha256=HOST,authority='none'))
 FIXED=json.loads((ROOT/'expected-fixture-manifest.json').read_text());obs=fixture.prepare(WORK/'fixtures')
 req(obs==FIXED,'fixture_byte_binding');dump(OUT/'fixture-manifest.json',obs)
 # Exact historical calibration generator, bounded inputs, known marker PCM.
 cmd([sys.executable,str(ROOT/'ec05-calibration-fixtures.py'),str(ROOT/'perSlide.pptx'),str(WORK/'cal')],60)
 cm=json.loads((WORK/'cal'/'fixture-manifest.json').read_text())
 req([x['expected_visual_minus_audio_s'] for x in cm]==[0,.12] and all(x['audio_pcm_sha256']=='d1668706ad0069acf28007c9287e26dd429cc978757c8e142eaabaaedd95e324' for x in cm),'calibration_fixture_source')
 for x in cm:req(sha_file(WORK/'cal'/(x['name']+'.mkv'))==x['sha256'],'calibration_container_changed')
 dump(OUT/'calibration-fixtures.json',cm)
 source=array('h');source.frombytes(fixture.source_pcm())
 if sys.byteorder!='little':source.byteswap()
 digest=FIXED['source_pcm_sha256'];cases=[];status=[]
 def accept(c):
  cases.append(c);name=c['name']
  if name in CASES[:2]:
   d=calibration(c)
   if name=='aligned':req(0<max(abs(d['low_ns']),abs(d['high_ns']))<=50_000_000,'calibration_uncertainty')
  elif name in CASES[2:4]:d=direct(c,source,digest,name=='direct-negative')
  else:d=reader(c,source,digest)
  status.append(dict(name=name,numeric=d));dump(OUT/'progress.json',dict(cases=status,authority='none',gate_effect='none',evidence_status='not_verified'))
 try:
  with CalWindow() as w:
   for name in CASES[:2]:accept(calibrated_case(name,WORK/'cal'/(name+'.mkv'),w.window))
  for name,f in [('direct-positive','source.wav'),('direct-negative','restart.wav')]:
   p=WORK/'fixtures'/f;req(sha_file(p)==FIXED[f]['sha256'],'direct_file_binding');accept(direct_case(name,p));req(sha_file(p)==FIXED[f]['sha256'],'direct_file_changed')
  # Remove the standalone source and negative WAV from the dedicated lab
  # path before any reader starts; original historic 4s template isn't the
  # new media. No external links in either package, exact relocation.
  for f in ['source.wav','restart.wav']:
   p=WORK/'fixtures'/f;p.unlink();req(not p.exists(),'external_source_still_present')
  for name in CASES[4:]:accept(reader_case(name,WORK/'fixtures'/(name+'.pptx')))
  result=evaluate_six(cases,source,digest);dump(OUT/'result.json',result)
  req(result['review_status']=='all_numeric_controls_satisfied','aggregate_numeric_controls')
 except Exception as e:
  dump(OUT/'stop.json',dict(reason=str(e)[:500],completed=[x['name'] for x in status],authority='none',gate_effect='none',evidence_status='not_verified'))
  raise
if __name__=='__main__':main()
