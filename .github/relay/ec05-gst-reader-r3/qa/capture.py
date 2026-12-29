"""Strict actual monitor + owned X11 surface via one forced system clock."""
import gi
gi.require_version('Gst','1.0');gi.require_version('GstVideo','1.0')
from gi.repository import Gst,GstVideo
import time,sys,json,os,array,pathlib,subprocess,signal
from Xlib import X,Xatom,display
from threading import Lock
from oracle import check_calibration,check_reader,measure,classify,relative_bound
from owned_groups import terminate
Gst.init(None)
mode=sys.argv[1];out=pathlib.Path(sys.argv[2]).resolve();fixture=pathlib.Path(sys.argv[3]).resolve();out.mkdir(exist_ok=True)
assert os.environ['DISPLAY']==':93' and os.environ['PULSE_SINK']=='ec05_owned_sink' and mode in ('0','120','global','perSlide')
p=Gst.parse_launch('pulsesrc device=ec05_owned_sink.monitor provide-clock=false do-timestamp=false buffer-time=10000 latency-time=5000 ! audio/x-raw,format=S16LE,rate=48000,channels=1 ! appsink name=aud emit-signals=true sync=false max-buffers=16 drop=false ximagesrc display-name=:93 xid=0 use-damage=false show-pointer=false ! video/x-raw,framerate=100/1 ! videoconvert ! video/x-raw,format=RGB ! appsink name=vid emit-signals=true sync=false max-buffers=6 drop=false')
clock=Gst.SystemClock.obtain();p.use_clock(clock);pcm=array.array('h');buffers=[];frames=[];errors=[];pictures=set();lock=Lock();acq={'audio':[],'video':[]};negotiated={};child=None;owned_seen=False;window_history=[];reader_exit=None;reader_identity=None;D=display.Display(':93');root=D.screen().root
owner_lock=Lock()
def owned_fullscreen():
 with owner_lock:return _owned_fullscreen()
def _owned_fullscreen():
 active=root.get_full_property(D.intern_atom('_NET_ACTIVE_WINDOW'),Xatom.WINDOW)
 if active is None or not len(active.value) or not int(active.value[0]):return None
 w=D.create_resource_object('window',int(active.value[0]));pid=w.get_full_property(D.intern_atom('_NET_WM_PID'),Xatom.CARDINAL);states=w.get_full_property(D.intern_atom('_NET_WM_STATE'),Xatom.ATOM)
 if child is None or pid is None or not len(pid.value) or os.getpgid(int(pid.value[0]))!=child.pid:return False
 g=w.get_geometry();xy=w.translate_coords(root,0,0);full=states is not None and D.intern_atom('_NET_WM_STATE_FULLSCREEN') in states.value
 return w.id if full and (g.width,g.height,xy.x,xy.y)==(640,360,0,0) else -1
def source_latency(kind,s):
 peer=s.get_static_pad('sink').get_peer();q=Gst.Query.new_latency()
 if peer is None or not peer.query(q):raise RuntimeError('source latency unavailable')
 live,lo,hi=q.parse_latency()
 if not live or hi==Gst.CLOCK_TIME_NONE or not 0<=lo<=hi<=20_000_000:raise RuntimeError('unbounded negotiated source latency')
 return lo,hi
def terminate_group(proc):
 if proc is not None:terminate(proc.pid,proc)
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
                if label=='unknown' or owner is False or label!='black' and (not owner or owner==-1) or owned_seen and owner==-1:raise RuntimeError('unknown pixels or unowned/nonfullscreen surface')
                if label!='black':owned_seen=True
                if owned_seen and not owner and label=='black' and not any(x[1]=='blue' for x in frames):raise RuntimeError('owned surface lost before second marker')
                frames.append((pts,label))
                if label!='black' and label not in pictures:
                    with (out/(label+'.ppm')).open('wb') as f:
                        f.write(f'P6\n{w} {h}\n255\n'.encode())
                        for y in range(h):f.write(data[info.offset[0]+y*info.stride[0]:info.offset[0]+y*info.stride[0]+w*3])
                    pictures.add(label)
        return Gst.FlowReturn.OK
    except Exception as e:errors.append(type(e).__name__+':'+str(e)[:100]);return Gst.FlowReturn.ERROR
p.get_by_name('aud').connect('new-sample',sink,'audio');p.get_by_name('vid').connect('new-sample',sink,'video')
wm=None
def stop(*args):raise SystemExit(125)
signal.signal(signal.SIGTERM,stop);signal.signal(signal.SIGINT,stop)
try:
    p.set_state(Gst.State.PLAYING);_,state,_=p.get_state(3*Gst.SECOND);assert state==Gst.State.PLAYING
    time.sleep(.7)
    if mode in ('0','120'):
        child=subprocess.Popen(['gst-launch-1.0','-q','playbin','uri='+fixture.as_uri(),'audio-sink=pulsesink device=ec05_owned_sink','video-sink=ximagesink'],stdout=subprocess.DEVNULL,stderr=(out/'player.stderr').open('wb'),start_new_session=True);(out/'owned-child-pgid').write_text(str(child.pid))
        # Owned disposable root window only: fullscreen its single player
        # window before red starts, never touch another X display.
        deadline=time.monotonic()+1.5
        while time.monotonic()<deadline:
            lines=subprocess.check_output(['wmctrl','-lp'],text=True,timeout=1).splitlines()
            own=[l.split()[0] for l in lines if len(l.split())>2 and l.split()[2]==str(child.pid)]
            if len(own)==1:
                subprocess.run(['wmctrl','-ir',own[0],'-b','add,fullscreen'],check=True,timeout=1);break
            time.sleep(.03)
        else:raise RuntimeError('owned calibration window absent')
    else:
        reader_identity={'program':'libreoffice','fixture_sha256':__import__('hashlib').sha256(fixture.read_bytes()).hexdigest()};child=subprocess.Popen(['libreoffice','-env:UserInstallation='+((out/'lo-profile').as_uri()),'--norestore','--nologo','--show',str(fixture)],stdout=subprocess.DEVNULL,stderr=(out/'player.stderr').open('wb'),start_new_session=True);(out/'owned-child-pgid').write_text(str(child.pid))
    deadline=time.monotonic()+11
    bus=p.get_bus()
    while time.monotonic()<deadline and not errors:
        msg=bus.timed_pop_filtered(100_000_000,Gst.MessageType.ERROR|Gst.MessageType.EOS|Gst.MessageType.CLOCK_LOST)
        if msg:raise RuntimeError('capture pipeline interrupted')
    if mode in ('global','perSlide') and child is not None:
        wid=owned_fullscreen()
        if wid and wid!=-1:subprocess.run(['wmctrl','-ic',hex(wid)],check=True,timeout=2)
        try:reader_exit=child.wait(timeout=4)
        except subprocess.TimeoutExpired:reader_exit=None
finally:
    p.set_state(Gst.State.NULL)
    try:terminate_group(child)
    except RuntimeError as e:errors.append(str(e))
    D.close()
    (out/'monitor.pcm').write_bytes(pcm.tobytes());(out/'timestamps.json').write_text(json.dumps({'audio':buffers,'video':frames,'errors':errors,'clock':'forced GstSystemClock','acquisition':acq,'negotiatedLatency':negotiated,'windows':window_history,'readerInvocation':reader_identity,'readerExit':reader_exit}))
valid=False
uncertainty=relative_bound(acq['audio'],acq['video'])
if not errors and uncertainty is not None and owned_seen and (mode in ('0','120') or reader_identity is not None and reader_exit==0):
    valid=check_calibration(pcm,buffers,frames,int(mode)*1_000_000,uncertainty_ns=uncertainty) if mode in ('0','120') else check_reader(pcm,buffers,frames,mode,20_000_000)
try:runs,red,blue=measure(pcm,buffers,frames)
except Exception:runs=red=blue=None
(out/'result.json').write_text(json.dumps({'pass':valid,'mode':mode,'runs':runs,'red':red,'blue':blue,'actualReader':reader_identity is not None and reader_exit==0,'readerExit':reader_exit,'uncertaintyNs':uncertainty,'qualificationOnly':True}))
if not valid:sys.exit(1)
