import gi
gi.require_version('Gst','1.0');gi.require_version('GstVideo','1.0')
from gi.repository import Gst,GstVideo
import time,sys,json,os,array,pathlib,subprocess,signal
from Xlib import X,Xatom,display
from threading import Lock
from oracle import measure,classify,relative_bound
from calibration_contract import assess
from diagnostic import diagnose
import hashlib
Gst.init(None)
mode=sys.argv[1];out=pathlib.Path(sys.argv[2]).resolve();fixture=pathlib.Path(sys.argv[3]).resolve();out.mkdir(exist_ok=True)
assert os.environ['DISPLAY']==':93' and os.environ['PULSE_SINK']=='ec05_owned_sink' and mode=='0'
p=Gst.parse_launch('pulsesrc device=ec05_owned_sink.monitor provide-clock=false do-timestamp=false buffer-time=10000 latency-time=5000 ! audio/x-raw,format=S16LE,rate=48000,channels=1 ! appsink name=aud emit-signals=true sync=false max-buffers=16 drop=false ximagesrc display-name=:93 xid=0 use-damage=false show-pointer=false ! video/x-raw,framerate=100/1 ! videoconvert ! video/x-raw,format=RGB ! appsink name=vid emit-signals=true sync=false max-buffers=6 drop=false')
clock=Gst.SystemClock.obtain();p.use_clock(clock);pcm=array.array('h');buffers=[];frames=[];errors=[];pictures=set();lock=Lock();acq={'audio':[],'video':[]};negotiated={};owned_seen=False;window_history=[];D=None;root=None
owner_lock=Lock()
win=None;player=None;phase='setup';played=False;eos=False;clean=False;own_id=None;pulse_owned=False
def owned_fullscreen():
    with owner_lock:
        a=root.get_full_property(D.intern_atom('_NET_ACTIVE_WINDOW'),Xatom.WINDOW)
        clients=root.get_full_property(D.intern_atom('_NET_CLIENT_LIST'),Xatom.WINDOW)
        if a is None or list(a.value)!=[own_id] or clients is None or list(clients.value)!=[own_id]:return False
        w=D.create_resource_object('window',own_id)
        pid=w.get_full_property(D.intern_atom('_NET_WM_PID'),Xatom.CARDINAL)
        states=w.get_full_property(D.intern_atom('_NET_WM_STATE'),Xatom.ATOM)
        g=w.get_geometry();xy=root.translate_coords(w,0,0)
        return own_id if pid is not None and list(pid.value)==[os.getpid()] and states is not None and D.intern_atom('_NET_WM_STATE_FULLSCREEN') in states.value and (g.width,g.height,xy.x,xy.y)==(640,360,0,0) and w.get_attributes().map_state==X.IsViewable else False
def source_latency(kind,s):
 peer=s.get_static_pad('sink').get_peer();q=Gst.Query.new_latency()
 if peer is None or not peer.query(q):raise RuntimeError('source latency unavailable')
 live,lo,hi=q.parse_latency()
 if not live or hi==Gst.CLOCK_TIME_NONE or not 0<=lo<=hi<=20_000_000:raise RuntimeError('unbounded negotiated source latency')
 return lo,hi
def sink(s,kind):
    global owned_seen
    try:
        base=p.get_base_time();same_clock=(p.get_clock()==clock);lo=clock.get_time()-base;sample=s.emit('pull-sample');b=sample.get_buffer();seg=sample.get_segment();pts=seg.to_running_time(Gst.Format.TIME,b.pts)
        if pts==Gst.CLOCK_TIME_NONE or b.has_flags(Gst.BufferFlags.DISCONT) and (buffers if kind=='audio' else frames):raise RuntimeError('capture discontinuity')
        data=b.extract_dup(0,b.get_size());hi=clock.get_time()-base;latency=source_latency(kind,s);negotiated[kind]=latency
        stable=same_clock and p.get_clock()==clock and p.get_base_time()==base
        if not stable:raise RuntimeError('pipeline clock/base changed')
        acq[kind].append({'pts':pts,'lo':lo,'hi':hi,'latencyMin':latency[0],'latencyMax':latency[1],'base':base,'segmentStart':seg.start,'segmentTime':seg.time,'segmentBase':seg.base,'segmentOffset':seg.offset,'segmentStop':seg.stop,'segmentRate':seg.rate,'segmentAppliedRate':seg.applied_rate,'segmentFormat':seg.format.value_nick,'duration':b.duration,'clockStable':stable,'caps':sample.get_caps().to_string()})
        with lock:
            if kind=='audio':
                if len(data)%2 or len(pcm)+len(data)//2>16*48000:raise RuntimeError('PCM bound')
                pcm.frombytes(data);buffers.append((pts,len(data)//2))
            else:
                info=GstVideo.VideoInfo.new_from_caps(sample.get_caps());w,h=info.width,info.height
                if (w,h)!=(640,360) or len(frames)>=1600:raise RuntimeError('frame bound/geometry')
                pix=[]
                for y in range(180,197,4):
                    for x in range(472,489,4):
                        i=info.offset[0]+y*info.stride[0]+x*3;pix.append(data[i:i+3])
                label=classify(pix,data);owner=owned_fullscreen();window_history.append({'pts':pts,'owner':owner,'label':label})
                if label=='unknown' or owner!=own_id:raise RuntimeError('ownership_or_pixels')
                if label!='black':owned_seen=True
                frames.append((pts,label))
        return Gst.FlowReturn.OK
    except Exception as e:
        allowed={'source latency unavailable','unbounded negotiated source latency','capture discontinuity','pipeline clock/base changed','PCM bound','frame bound/geometry','ownership_or_pixels'}
        errors.append(str(e) if isinstance(e,RuntimeError) and str(e) in allowed else 'sample_rejected');return Gst.FlowReturn.ERROR
def pulse_ownership():
    def listing(kind):
        q=subprocess.run(['pactl','--format=json','list',kind],check=True,timeout=1,capture_output=True)
        if len(q.stdout)>65536:raise RuntimeError('pulse_scope')
        return json.loads(q.stdout)
    def ids(kind,expected):
        entries=listing(kind)
        return isinstance(entries,list) and len(entries)==len(expected) and sorted(int(x['properties']['application.process.id']) for x in entries)==sorted(expected)
    sinks=listing('sinks');sources=listing('sources')
    if len(sinks)!=1 or len(sources)!=1 or sinks[0].get('name')!='ec05_owned_sink' or sources[0].get('name')!='ec05_owned_sink.monitor':return False
    return ids('sink-inputs',[os.getpid(),int(os.environ['EC05_ZERO_PID'])]) and ids('source-outputs',[os.getpid()])
def require(ok,reason):
    if not ok:raise RuntimeError(reason)
from Xlib import protocol
p.get_by_name('aud').connect('new-sample',sink,'audio');p.get_by_name('vid').connect('new-sample',sink,'video')
def stop(*args):raise SystemExit(125)
signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
try:
 phase='fixture'
 fixture_hash='785ff4b288d35528f6aaac8b74d8993f1127dba28a5a42d5ecd57faac7bb9485'
 require(hashlib.sha256(fixture.read_bytes()).hexdigest()==fixture_hash,'fixture')
 phase='window'
 D=display.Display(':93');root=D.screen().root
 geom=root.get_geometry();require((geom.width,geom.height)==(640,360),'root_geometry')
 atom=D.intern_atom
 def prop(w,n,t):return w.get_full_property(atom(n),t)
 def clients():
  x=prop(root,'_NET_CLIENT_LIST',Xatom.WINDOW)
  return [] if x is None else [int(i) for i in x.value]
 require(clients()==[],'foreign_clients')
 win=root.create_window(0,0,640,360,0,D.screen().root_depth,X.InputOutput,X.CopyFromParent,background_pixel=D.screen().black_pixel,event_mask=X.StructureNotifyMask)
 win.set_wm_name('EC05 QA owned startup only');win.set_wm_class('ec05-owned-startup','ec05-owned-startup')
 win.change_property(atom('_NET_WM_PID'),Xatom.CARDINAL,32,[os.getpid()])
 win.change_property(atom('_NET_WM_STATE'),Xatom.ATOM,32,[atom('_NET_WM_STATE_FULLSCREEN')])
 win.map();D.sync()
 root.send_event(protocol.event.ClientMessage(window=win,client_type=atom('_NET_WM_STATE'),data=(32,[1,atom('_NET_WM_STATE_FULLSCREEN'),0,1,0])),event_mask=X.SubstructureRedirectMask|X.SubstructureNotifyMask)
 root.send_event(protocol.event.ClientMessage(window=win,client_type=atom('_NET_ACTIVE_WINDOW'),data=(32,[1,X.CurrentTime,0,0,0])),event_mask=X.SubstructureRedirectMask|X.SubstructureNotifyMask);D.sync()
 def owned():
  pid=prop(win,'_NET_WM_PID',Xatom.CARDINAL);active=prop(root,'_NET_ACTIVE_WINDOW',Xatom.WINDOW);state=prop(win,'_NET_WM_STATE',Xatom.ATOM);g=win.get_geometry();xy=root.translate_coords(win,0,0)
  return bool(pid is not None and list(pid.value)==[os.getpid()] and active is not None and list(active.value)==[win.id] and state is not None and atom('_NET_WM_STATE_FULLSCREEN') in state.value and (g.width,g.height,xy.x,xy.y)==(640,360,0,0) and win.get_attributes().map_state==X.IsViewable)
 # Same bounded 1.5s startup window as previous run; explicit ID, no PID guess.
 deadline=time.monotonic()+1.5
 while time.monotonic()<deadline and not owned():time.sleep(.03)
 pid=prop(win,'_NET_WM_PID',Xatom.CARDINAL);pid_ok=pid is not None and list(pid.value)==[os.getpid()]
 require(pid_ok and owned() and clients()==[win.id],'window_identity');own_id=win.id

 phase='player_preroll'
 player=Gst.ElementFactory.make('playbin','ec05-owned-controls');video=Gst.ElementFactory.make('ximagesink','ec05-overlay');audio=Gst.ElementFactory.make('pulsesink','ec05-null-sink-only')
 require(player is not None and video is not None and audio is not None,'plugins')
 audio.set_property('device','ec05_owned_sink');audio.set_property('volume',1.0);audio.set_property('mute',False)
 player.set_property('uri',fixture.as_uri());player.set_property('video-sink',video);player.set_property('audio-sink',audio)
 player.set_property('volume',1.0);player.set_property('mute',False)
 player.use_clock(clock)
 GstVideo.VideoOverlay.set_window_handle(video,own_id)
 require(player.set_state(Gst.State.PAUSED)!=Gst.StateChangeReturn.FAILURE,'preroll')
 _,st,pending=player.get_state(3*Gst.SECOND)
 require(st==Gst.State.PAUSED and pending==Gst.State.VOID_PENDING and player.get_property('n-video')>=1 and player.get_property('n-audio')>=1 and owned_fullscreen()==own_id,'preroll')
 phase='capture_start'
 require(p.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE,'capture')
 _,st,_=p.get_state(3*Gst.SECOND)
 require(st==Gst.State.PLAYING and p.get_clock()==clock,'capture')
 time.sleep(.7)
 phase='play'
 require(not errors and player.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE,'play')
 _,st,_=player.get_state(3*Gst.SECOND)
 played=st==Gst.State.PLAYING and player.get_clock()==clock and p.get_clock()==clock
 require(played,'play')
 phase='pulse_scope'
 pulse_owned=pulse_ownership();require(pulse_owned,'pulse_scope')
 phase='play'
 deadline=time.monotonic()+11
 bus=p.get_bus();pb=player.get_bus()
 while time.monotonic()<deadline and not errors:
    msg=bus.timed_pop_filtered(40_000_000,Gst.MessageType.ERROR|Gst.MessageType.EOS|Gst.MessageType.CLOCK_LOST)
    if msg:raise RuntimeError('capture_interrupted')
    pm=pb.pop_filtered(Gst.MessageType.ERROR|Gst.MessageType.EOS|Gst.MessageType.CLOCK_LOST)
    if pm is not None:
        if pm.type!=Gst.MessageType.EOS:raise RuntimeError('player_interrupted')
        eos=True;break
 require(eos and not errors,'eos_or_capture')
 time.sleep(.7)
 require(not errors,'capture_tail')
 phase='observed'
except Exception:
 errors.append(phase)
finally:
 try:
    p.set_state(Gst.State.NULL);_,cs,_=p.get_state(2*Gst.SECOND)
    if player is not None:
        player.set_state(Gst.State.NULL);_,ps,_=player.get_state(2*Gst.SECOND)
    else:ps=Gst.State.NULL
    if win is not None:
        wid=win.id;win.destroy();D.sync();deadline=time.monotonic()+.5
        while time.monotonic()<deadline and wid in clients():time.sleep(.02)
        clean=cs==Gst.State.NULL and ps==Gst.State.NULL and wid not in clients()
 except Exception:errors.append('cleanup')
 if D is not None:D.close()
uncertainty=relative_bound(acq['audio'],acq['video'])
valid=not errors and owned_seen and pulse_owned and assess(pcm,buffers,frames,acq['audio'],acq['video'],[(x['pts'],x['owner']) for x in window_history],own_id,int(mode),played,eos,clean)
# New purpose: exact closed reasons after observation; no raw trace/audio
# or frame pixels are exported. The original valid calculation remains.
trace={'audio':buffers,'video':frames,'acquisition':acq,'windows':window_history}
d=diagnose(pcm,buffers,frames,acq['audio'],acq['video'],0)
sampleErrors=sorted(set(x for x in errors if x in {'source latency unavailable','unbounded negotiated source latency','capture discontinuity','pipeline clock/base changed','PCM bound','frame bound/geometry','ownership_or_pixels','sample_rejected'}))
runtimeObserved=phase=='observed' and not errors and played and eos and clean and pulse_owned and owned_seen
print(json.dumps({'scope':'calibration_reason_only','delayMs':0,'stage':phase,'runtimeObserved':runtimeObserved,'calibrationPassed':bool(valid),'actualReader':False,'played':played,'eos':eos,'clean':clean,'pulseOwned':pulse_owned,'sampleErrors':sampleErrors,'traceSha256':hashlib.sha256(json.dumps(trace,sort_keys=True).encode()).hexdigest(),'pcmSha256':hashlib.sha256(pcm.tobytes()).hexdigest(),'diagnostic':d},sort_keys=True))
sys.exit(0 if valid else 1)
