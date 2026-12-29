"""Distinct explicit own X11 window; GStreamer PAUSED preroll only.
No capture, reader, sound output, actual playback, external data or model."""
import os,sys,time,json,pathlib,hashlib
from startup_contract import STAGES,validate
r={'schema':'ec05-owned-window-startup-v1','scope':'startup_only',**{k:False for k in STAGES},'reason':'startup_failed'}
D=None;win=None;pipe=None
def require(x,reason):
 if not x:raise RuntimeError(reason)
try:
 require(os.environ.get('DISPLAY')==':93' and bool(os.environ.get('EC05_QUAL_SESSION')),'guard')
 import gi
 gi.require_version('Gst','1.0');gi.require_version('GstVideo','1.0')
 from gi.repository import Gst,GstVideo
 from Xlib import display,X,Xatom,protocol
 Gst.init(None)
 fixture=pathlib.Path(sys.argv[1]).resolve()
 require(fixture.is_file() and hashlib.sha256(fixture.read_bytes()).hexdigest()==sys.argv[2],'fixture')
 D=display.Display(':93');root=D.screen().root
 geom=root.get_geometry();require((geom.width,geom.height)==(640,360),'root_geometry')
 atom=D.intern_atom
 def prop(w,n,t):return w.get_full_property(atom(n),t)
 def clients():
  x=prop(root,'_NET_CLIENT_LIST',Xatom.WINDOW)
  return [] if x is None else [int(i) for i in x.value]
 require(clients()==[],'foreign_clients')
 win=root.create_window(0,0,640,360,0,D.screen().root_depth,X.InputOutput,X.CopyFromParent,background_pixel=D.screen().black_pixel,event_mask=X.StructureNotifyMask)
 r['window_created']=True
 win.set_wm_name('EC05 QA owned startup only');win.set_wm_class('ec05-owned-startup','ec05-owned-startup')
 win.change_property(atom('_NET_WM_PID'),Xatom.CARDINAL,32,[os.getpid()])
 win.change_property(atom('_NET_WM_STATE'),Xatom.ATOM,32,[atom('_NET_WM_STATE_FULLSCREEN')])
 win.map();D.sync()
 root.send_event(protocol.event.ClientMessage(window=win,client_type=atom('_NET_WM_STATE'),data=(32,[1,atom('_NET_WM_STATE_FULLSCREEN'),0,1,0])),event_mask=X.SubstructureRedirectMask|X.SubstructureNotifyMask)
 root.send_event(protocol.event.ClientMessage(window=win,client_type=atom('_NET_ACTIVE_WINDOW'),data=(32,[1,X.CurrentTime,0,0,0])),event_mask=X.SubstructureRedirectMask|X.SubstructureNotifyMask);D.sync()
 def owned():
  pid=prop(win,'_NET_WM_PID',Xatom.CARDINAL);active=prop(root,'_NET_ACTIVE_WINDOW',Xatom.WINDOW);state=prop(win,'_NET_WM_STATE',Xatom.ATOM);g=win.get_geometry();xy=win.translate_coords(root,0,0)
  return bool(pid is not None and list(pid.value)==[os.getpid()] and active is not None and list(active.value)==[win.id] and state is not None and atom('_NET_WM_STATE_FULLSCREEN') in state.value and (g.width,g.height,xy.x,xy.y)==(640,360,0,0) and win.get_attributes().map_state==X.IsViewable)
 # Same bounded 1.5s startup window as previous run; explicit ID, no PID guess.
 deadline=time.monotonic()+1.5
 while time.monotonic()<deadline and not owned():time.sleep(.03)
 pid=prop(win,'_NET_WM_PID',Xatom.CARDINAL);r['pid_property']=pid is not None and list(pid.value)==[os.getpid()]
 r['fullscreen_active_geometry']=owned();r['sole_client']=clients()==[win.id];require(r['pid_property'] and r['fullscreen_active_geometry'] and r['sole_client'],'window_identity')
 pipe=Gst.ElementFactory.make('playbin','ec05-playing-disabled');video=Gst.ElementFactory.make('ximagesink','ec05-owned-overlay');audio=Gst.ElementFactory.make('fakesink','ec05-no-audio-output')
 require(pipe is not None and video is not None and audio is not None,'plugins');r['playbin_created']=True
 pipe.set_property('uri',fixture.as_uri());pipe.set_property('video-sink',video);pipe.set_property('audio-sink',audio)
 GstVideo.VideoOverlay.set_window_handle(video,win.id);r['overlay_handle_requested']=True
 # No PLAYING transition. At most one fictional decoded preroll on owned window.
 result=pipe.set_state(Gst.State.PAUSED);require(result!=Gst.StateChangeReturn.FAILURE,'paused_transition')
 _,state,pending=pipe.get_state(3*Gst.SECOND)
 r['paused_state_observed']=state==Gst.State.PAUSED and pending==Gst.State.VOID_PENDING and pipe.get_property('n-video')>=1
 r['no_playback']=state==Gst.State.PAUSED and pipe.get_property('audio-sink')==audio
 require(r['paused_state_observed'] and r['no_playback'],'preroll')
 r['owned_after_preroll']=owned() and clients()==[win.id];require(r['owned_after_preroll'],'overlay_identity')
 msg=pipe.get_bus().pop_filtered(Gst.MessageType.ERROR);require(msg is None,'pipeline_error')
 r['reason']='observed'
except RuntimeError as e:
 # Closed reason enum, no raw path, stderr, content or environment output.
 allowed={'guard','fixture','root_geometry','foreign_clients','window_identity','plugins','paused_transition','preroll','overlay_identity','pipeline_error'}
 r['reason']=str(e) if str(e) in allowed else 'runtime_error'
except Exception:r['reason']='runtime_error'
finally:
 if pipe is not None:
  try:pipe.set_state(Gst.State.NULL);_,st,_=pipe.get_state(2*Gst.SECOND);r['pipeline_null']=st==Gst.State.NULL
  except Exception:pass
 if win is not None and D is not None:
  try:
   wid=win.id;win.destroy();D.sync();deadline=time.monotonic()+.5
   while time.monotonic()<deadline and wid in clients():time.sleep(.02)
   r['window_destroyed']=wid not in clients()
  except Exception:pass
 if D is not None:D.close()
 if r['reason']=='observed' and not all(r[k] for k in STAGES):r['reason']='cleanup_blocked'
 print(json.dumps(r,sort_keys=True))
 sys.exit(0 if validate(r,0) else 1)
