#!/usr/bin/env python3
"""Reader-only diagnostic, no product mutation; manual playback results remain separate."""
import hashlib,json,os,pathlib,re,shutil,subprocess,sys,time,zipfile
OUT=pathlib.Path(os.environ['RUNNER_TEMP'])/'ec05-joint-observed'
OUT.mkdir(exist_ok=True)
TMP=OUT.parent/'ec05-joint-inputs'; TMP.mkdir(exist_ok=False)
ROOT=pathlib.Path.cwd(); R=ROOT/'.github/relay'
sha=lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
EXPECTED={'global':'603edade21abb930b90a595ed3fa3b8d436eb3daba5b207fe6539442a740f30d','perSlide':'83a210d6040e835298ebb66c0516ea8bd958b57ec57e5b3f9ce87be8fc58bb00'}
def run(args, **kwargs): return subprocess.run(args, check=True, text=True, capture_output=True, timeout=kwargs.pop('timeout',20), **kwargs).stdout
# R3 failed on a transient read-only window-listing call after closing the
# observed modal. Retry only that read, never a key, click, or state action;
# retain errors and do not interpret failed listing as proof of no dialog.
def list_windows():
    for attempt in range(5):
        try:return run(['wmctrl','-lG'],timeout=5)
        except subprocess.CalledProcessError as e:
            with (OUT/'window-list-errors.jsonl').open('a') as f:
                f.write(json.dumps({'attempt':attempt+1,'monotonic_ns':time.monotonic_ns(),'exit':e.returncode,'stderr':(e.stderr or '')[:500]})+'\n')
            if attempt==4:raise
            time.sleep(.2)
version=run(['libreoffice','--version']).strip(); (OUT/'reader-version.txt').write_text(version+'\n')
if not re.search(r'\b24\.2\.7\.2\b',version): raise RuntimeError('Expected exact historic reader 24.2.7.2; no substitute')
original=TMP/'original'; original.mkdir(); variant=TMP/'variant'; variant.mkdir()
for n in EXPECTED:
 for ext in ('pptx','json'): shutil.copyfile(R/'ec05-fixtures'/f'{n}.{ext}',original/f'{n}.{ext}')
run(['python3',str(R/'ec05-fade-diagnostic.py'),str(original),str(variant)])
assert sha(variant/'variant-manifest.json')=='f04afe092c517b6393ff78b8c1e49aa0f313bf9cbaace5b7106276da5aca8ba6'
shutil.copyfile(variant/'variant-manifest.json',OUT/'variant-manifest.json')
fixtures={n:variant/'.github/relay/ec05-fixtures'/f'{n}.pptx' for n in EXPECTED}
assert all(sha(p)==EXPECTED[n] for n,p in fixtures.items())
# Isolated control with the same media and timing attributes: add only fade
# on FIRST slide, where the compatible deck has none. Never a product patch.
control=TMP/'control.pptx'
with zipfile.ZipFile(fixtures['global']) as src, zipfile.ZipFile(control,'w') as dst:
 for info in src.infolist():
  b=src.read(info.filename)
  if info.filename=='ppt/slides/slide1.xml':
   marker=b'<p:transition advClick="1" advTm="2000">'; assert b.count(marker)==1 and b'<p:fade' not in b
   b=b.replace(marker,marker+b'<p:fade/>',1)
  dst.writestr(info,b)
with zipfile.ZipFile(fixtures['global']) as a, zipfile.ZipFile(control) as b:
 assert a.namelist()==b.namelist(); diffs=[n for n in a.namelist() if a.read(n)!=b.read(n)]
 assert diffs==['ppt/slides/slide1.xml']; assert b.read(diffs[0]).replace(b'<p:fade/>',b'',1)==a.read(diffs[0])
# R2 confirmed automatic timing is absent when p:transition has no visual
# child. R3 changes only the transition element: explicit instantaneous cut,
# never through black. Source media/relationships and every other member stay
# identical. No-audio control differs from cut-global only in sound action.
base_fixtures=fixtures
cut_marker=b'<p:transition advClick="1" advTm="2000">'
def make_cut(src,dst,remove_sound=False):
    with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst,'w') as b:
        for info in a.infolist():
            data=a.read(info.filename)
            if info.filename in ('ppt/slides/slide1.xml','ppt/slides/slide2.xml'):
                assert data.count(cut_marker)==1 and b'<p:cut' not in data and b'<p:fade' not in data
                data=data.replace(cut_marker,cut_marker+b'<p:cut/>',1)
                if remove_sound:
                    sounds=re.findall(rb'<p:sndAc>.*?</p:sndAc>',data,flags=re.DOTALL)
                    assert len(sounds)==(1 if info.filename.endswith('slide1.xml') else 0)
                    for sound in sounds:data=data.replace(sound,b'',1)
            b.writestr(info,data)
    changes=[]
    with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst) as b:
        assert a.namelist()==b.namelist()
        for n in a.namelist():
            source=a.read(n); actual=b.read(n)
            if source==actual:continue
            assert n in ('ppt/slides/slide1.xml','ppt/slides/slide2.xml')
            expected=source.replace(cut_marker,cut_marker+b'<p:cut/>',1)
            if remove_sound:expected=re.sub(rb'<p:sndAc>.*?</p:sndAc>',b'',expected,flags=re.DOTALL)
            assert actual==expected
            changes.append({'path':n,'source_sha256':hashlib.sha256(source).hexdigest(),'result_sha256':hashlib.sha256(actual).hexdigest()})
    assert len(changes)==2
    return changes
cut_paths={n:TMP/('cut-'+n+'.pptx') for n in base_fixtures}
cut_changes={n:make_cut(base_fixtures[n],dest) for n,dest in cut_paths.items()}
no_audio=TMP/'cut-no-audio.pptx'; cut_changes['no_audio']=make_cut(base_fixtures['global'],no_audio,True)
with zipfile.ZipFile(cut_paths['global']) as a, zipfile.ZipFile(no_audio) as b:
    assert a.namelist()==b.namelist(); changes=[n for n in a.namelist() if a.read(n)!=b.read(n)]
    assert changes==['ppt/slides/slide1.xml']; assert b.read(changes[0])==re.sub(rb'<p:sndAc>.*?</p:sndAc>',b'',a.read(changes[0]),flags=re.DOTALL)
(OUT/'cut-differential.json').write_text(json.dumps({'changes':cut_changes,'negative_controls_preserved_in_r2':EXPECTED,'no_audio_control_changed_only':changes},indent=2)+'\n')
fixtures={'cut-no-audio':no_audio,'cut-global':cut_paths['global'],'cut-perSlide':cut_paths['perSlide']}
results=[]; manifest={n:sha(p) for n,p in fixtures.items()}; assert manifest=={'cut-no-audio':'33550ca6d277d4071fa819af33b2c0ae434022618e97eba827df863188ebb433','cut-global':'ec9fc078c9a9349f91c147104d6e0fe02c5294f6cf3e632b5516048054d74e89','cut-perSlide':'b6bfacfb518bef4fc660f46f43854d03d64f8aa4f2b43612821c35594cc8b7ff'}; (OUT/'fixture-sha.json').write_text(json.dumps(manifest,indent=2)+'\n')
# Diagnostic view of imported timing properties (not playback proof).
import xml.etree.ElementTree as ET
NS={'draw':'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0','style':'urn:oasis:names:tc:opendocument:xmlns:style:1.0','presentation':'urn:oasis:names:tc:opendocument:xmlns:presentation:1.0'}
def inspect_import(name,p):
 d=TMP/('import-'+name);d.mkdir(); profile=(TMP/('prof-import-'+name)).as_uri()
 run(['libreoffice','-env:UserInstallation='+profile,'--headless','--convert-to','odp','--outdir',str(d),str(p)],timeout=45)
 odp=d/(p.stem+'.odp'); assert odp.is_file(); records=[]
 with zipfile.ZipFile(odp) as z:
  root=ET.fromstring(z.read('content.xml')); styles={s.get('{'+NS['style']+'}name'):s for s in root.findall('.//style:style',NS)}
  for page in root.findall('.//draw:page',NS):
   sty=styles.get(page.get('{'+NS['draw']+'}style-name')); prop=sty.find('style:drawing-page-properties',NS) if sty is not None else None
   records.append({'page':page.get('{'+NS['draw']+'}name'),'properties':{k:v for k,v in (prop.attrib.items() if prop is not None else []) if k.startswith('{'+NS['presentation']+'}')}})
 assert len(records)==2
 return records
# R1 showed a first-start Tip of the Day obscuring ALL three slide views.
# Reuse the proven editor-first setup: dismiss only the observed tip before
# F5; require ten stable observations over five seconds. No input once F5
# is issued. Preserve the failure if a late dialog interrupts presentation.
def setup_editor(name):
    actions=[]; stable=0; editor=None
    for _ in range(120):
        windows=list_windows()
        tips=[l for l in windows.splitlines() if 'Tip of the Day:' in l]
        if tips:
            stable=0; tip=tips[0].split()[0]
            run(['wmctrl','-ia',tip]); assert run(['xdotool','getactivewindow']).strip()==str(int(tip,16))
            image=OUT/f'{name}-tip-{len(actions)+1:02d}.png'
            run(['ffmpeg','-nostdin','-loglevel','error','-y','-f','x11grab','-video_size','1280x720','-i',os.environ['DISPLAY'],'-frames:v','1',str(image)],timeout=10)
            actions.append({'action':'observed-tip-before-presentation','image':image.name,'sha256':sha(image)})
            run(['xdotool','key','Escape'])
            for _ in range(10):
                if 'Tip of the Day:' not in list_windows():break
                time.sleep(.2)
            else:
                assert run(['xdotool','getactivewindow']).strip()==str(int(tip,16))
                run(['xdotool','key','Return'])
                for _ in range(20):
                    if 'Tip of the Day:' not in list_windows():break
                    time.sleep(.2)
                else:raise RuntimeError('Observed tip could not be dismissed')
            actions.append({'action':'tip-closed'})
        else:
            editors=[l for l in windows.splitlines() if name.lower()+'.pptx' in l.lower() and 'LibreOffice Impress' in l and 'Presenting:' not in l]
            if editors:
                editor=editors[0].split()[0];run(['wmctrl','-ia',editor])
                stable=stable+1 if run(['xdotool','getactivewindow']).strip()==str(int(editor,16)) else 0
                if stable>=10:
                    actions.append({'action':'editor-stable','consecutive':stable,'window':editor})
                    (OUT/(name+'-setup.json')).write_text(json.dumps(actions,indent=2)+'\n')
                    return editor
            else:stable=0
        time.sleep(.5)
    raise RuntimeError('Editor did not stabilize before F5')
# Capture the title each 0.25s; actual OCR observations + wall time retained.
import wave,struct,math,itertools,collections
PCM_SCRIPT=R/'ec05-pulse-capture.py'; VIDEO_SCRIPT=R/'ec05-x11-title-capture.py'
assert sha(PCM_SCRIPT)=='fa515e5285bc2b2b77b3b5f54c968df36d917f2b7a3f30a7a8affed6d44e10ef'
assert sha(VIDEO_SCRIPT)=='5fc31ce6a1a267412592c48107d25be584174a49021487b7636a9dad1092db98'
def await_ready(proc,p):
 for _ in range(100):
  if p.exists() and p.stat().st_size: return
  if proc.poll() is not None:raise RuntimeError('Observer exited before ready: '+str(p))
  time.sleep(.05)
 raise RuntimeError('Observer readiness timeout: '+str(p))
def start_pcm(name,seconds):
 wav=OUT/(name+'-monitor.wav'); trace=OUT/(name+'-monitor-native.json'); ready=OUT/(name+'-monitor-native-ready.json')
 p=subprocess.Popen(['/usr/bin/python3',str(PCM_SCRIPT),str(wav),str(trace),str(ready),str(seconds)])
 await_ready(p,ready);return p

def audio_data(name,seconds):
 with wave.open(str(OUT/(name+'-monitor.wav'))) as w:
  assert (w.getnchannels(),w.getsampwidth(),w.getframerate())==(1,2,48000)
  a=[v[0] for v in struct.iter_unpack('<h',w.readframes(w.getnframes()))]
 c=json.loads((OUT/(name+'-monitor-native.json')).read_text());assert c['continuous'] and c['pcmFrames']==len(a) and len(a)>=int(seconds*48000*.98)
 origin=c['firstReadMonoNs']-round(c['chunks'][0]['bytes']/96000*1e9)
 basis=c['maxReadGapSec']+c['maxCumulativeDriftSec'];guard=math.ceil(basis/.05)*.05
 assert basis>0 and guard>=basis and guard<=.1,'native PCM transition guard not bounded'
 rms=[(i/48000,math.sqrt(sum(v*v for v in a[i:i+2400])/2400)/32768) for i in range(0,len(a)-2400,2400)]
 levels=collections.Counter(map(abs,a));runs=[];cursor=0
 for level,g in itertools.groupby(map(abs,a)):
  n=sum(1 for _ in g)
  if level:runs.append([level,cursor/48000,(cursor+n)/48000,n])
  cursor+=n
 return a,c,origin,basis,guard,rms,levels,runs
# Independent real GStreamer/Pulse positive control using exact immutable technical WAV.
cal=TMP/'control-calibration.wav'
with zipfile.ZipFile(fixtures['cut-global']) as z: cal.write_bytes(z.read('ppt/media/asset2.wav'))
assert sha(cal)=='7ba468cdd9caeed94a33df79cab15d5a11ccc058ca9bc78b3045e1935d89d09d'
p=start_pcm('control',8);time.sleep(.5)
run(['timeout','10','gst-launch-1.0','-q','filesrc','location='+str(cal),'!','wavparse','!','audioconvert','!','audioresample','!','pulsesink','device=ec05_fixture_sink'],timeout=14)
assert p.wait(timeout=14)==0
_,_,_,_,_,r,levels,runs=audio_data('control',8)
assert max(x[1] for x in r[:5])<.001 and max(x[1] for x in r)>.015 and sum(x[1]>.015 for x in r)>40
assert [x[0] for x in runs]==[1500] and set(levels)<={0,1500} and abs(runs[0][2]-runs[0][1]-4)<=.1
(OUT/'pcm-control.json').write_text(json.dumps({'positive':True,'levels':dict(levels),'runs':runs},indent=2)+'\n')

def analyze_visual(name,start):
 d=OUT/(name+'-visual');v=json.loads((d/'frames.json').read_text());frames=v['frames'];assert v['capture_duration_s']>=7.8
 classes={};ocr={}
 for digest in set(f['raw_sha256'] for f in frames):
  pic=d/(digest+'.png');t=' '.join(run(['tesseract',str(pic),'stdout','-l','eng','--psm','11'],timeout=10).lower().split());ocr[digest]=t
  classes[digest]='first' if 'primeiro quadro' in t and 'segundo quadro' not in t else 'second' if 'segundo quadro' in t and 'primeiro quadro' not in t else 'other'
 for f in frames:f['title']=classes[f['raw_sha256']]
 first=next((i for i,f in enumerate(frames) if f['after_ns']>=start and f['title']=='first'),None);assert first is not None and first>0
 second=next((i for i,f in enumerate(frames[first+1:],first+1) if f['title']=='second'),None);assert second is not None
 last_first=max(i for i in range(first,second) if frames[i]['title']=='first')
 # Bracket contains physical display boundary: previous acquisition started to subsequent acquisition finished.
 before=frames[last_first]['before_ns'];after=frames[second]['after_ns'];width=(after-before)/1e9
 assert frames[first-1]['title']!='first' and frames[first-1]['before_ns']>=start-200_000_000
 first_lo=max(start,frames[first-1]['before_ns']);first_hi=frames[first]['after_ns'];dwell=[(before-first_hi)/1e9,(after-first_lo)/1e9]
 result={'first_frame_sha':frames[first]['raw_sha256'],'last_first_sha':frames[last_first]['raw_sha256'],'first_second_sha':frames[second]['raw_sha256'],'boundary_before_ns':before,'boundary_after_ns':after,'visual_width_s':width,'dwell_observation_interval_s':dwell,'interval_contains_2s':dwell[0]<=2.0<=dwell[1],'first_slide_onset_interval_ns':[first_lo,first_hi],'first_index':first,'last_first_index':last_first,'second_index':second,'ocr_by_frame_sha':ocr}
 (OUT/(name+'-visual-analysis.json')).write_text(json.dumps(result,indent=2)+'\n')
 return result

def analyze_joint(name,start):
 v=analyze_visual(name,start);_,clock,origin,basis,guard,rms,levels,runs=audio_data(name,12)
 lo=(v['boundary_before_ns']-origin)/1e9;hi=(v['boundary_after_ns']-origin)/1e9;t0=(start-origin)/1e9
 # Conservative: both extreme plausible visual boundaries must meet the
 # SAME historical PCM guard, not a midpoint or expanded tolerance.
 baseline=max((r for t,r in rms if t+.05<t0-.1),default=1)
 pre=[r for t,r in rms if t>=t0+guard and t+.05<=lo-guard];post=[r for t,r in rms if t>=hi+.2 and t+.05<=lo+1.3]
 result={'name':name,'visual':v,'audio_origin_mono_ns':origin,'audio_guard_basis_s':basis,'audio_guard_s':guard,'visual_boundary_pcm_s':[lo,hi],'baseline_peak':baseline,'pre_peak':max(pre,default=0),'post_peak':max(post,default=0),'nonzero_runs':runs[:20],'nonzero_run_count':len(runs),'amplitude_counts':dict(levels),'pcm_frames':clock['pcmFrames'],'audio_gap_s':None,'audio_pass':False,'visual_boundary_pass':v['visual_width_s']<=.05,'interval_contains_2s':v['interval_contains_2s']}
 if name=='cut-no-audio':result['audio_pass']=not runs and max(r for _,r in rms)<.001
 elif name=='cut-global':
  audible=[t for t,r in rms if r>.012];gap=max((b-a for a,b in zip(audible,audible[1:])),default=99);result['audio_gap_s']=gap
  result['audio_pass']=bool([r[0] for r in runs]==[1500] and set(levels)<={0,1500} and runs[0][1]<lo-guard and runs[0][2]>hi+.35 and abs(runs[0][2]-runs[0][1]-4)<=.1 and gap<=.2 and .03<=result['pre_peak']<=.07 and .03<=result['post_peak']<=.07 and len(pre)>=3 and len(post)>=3)
 else:
  if len(runs)==2:
   gap=runs[1][1]-runs[0][2];result['audio_gap_s']=gap
   result['audio_pass']=bool([r[0] for r in runs]==[3000,9000] and set(levels)<={0,3000,9000} and all(abs(r[2]-r[1]-2)<=.1 for r in runs) and 0<=gap<=.2 and gap<=2*guard and max(abs(runs[0][2]-lo),abs(runs[0][2]-hi),abs(runs[1][1]-lo),abs(runs[1][1]-hi))<=guard and .065<=result['pre_peak']<=.12 and .20<=result['post_peak']<=.33 and len(pre)>=3 and len(post)>=3)
 result['pass']=result['audio_pass'] and result['visual_boundary_pass'] and baseline<.001 and result['interval_contains_2s']
 (OUT/(name+'-joint.json')).write_text(json.dumps(result,indent=2)+'\n');return result
for name,p in fixtures.items():
 dest=TMP/('relocated-'+name);dest.mkdir();deck=dest/(name+'.pptx');shutil.copyfile(p,deck)
 profile=(TMP/('prof-show-'+name)).as_uri();(OUT/(name+'-imported-timing.json')).write_text(json.dumps(inspect_import(name,p),indent=2)+'\n')
 with (OUT/(name+'-reader.log')).open('wb') as log:
  proc=subprocess.Popen(['libreoffice','-env:UserInstallation='+profile,'--norestore','--nodefault','--nofirststartwizard',str(deck)],stdout=log,stderr=log)
  pcm=vis=None
  try:
   editor=setup_editor(name);pcm=start_pcm(name,12)
   vready=OUT/(name+'-visual-ready.json');vis=subprocess.Popen(['/usr/bin/python3',str(VIDEO_SCRIPT),str(OUT/(name+'-visual')),str(vready)])
   await_ready(vis,vready);time.sleep(.35)
   assert 'Tip of the Day:' not in list_windows() and run(['xdotool','getactivewindow']).strip()==str(int(editor,16))
   start=time.monotonic_ns();(OUT/(name+'-F5-mono-ns')).write_text(str(start));run(['xdotool','key','F5'])
   # No keyboard/mouse input after F5. The passive capture owns the evidence.
   assert vis.wait(timeout=14)==0;assert pcm.wait(timeout=16)==0
   result=analyze_joint(name,start);results.append(result)
   (OUT/'result.json').write_text(json.dumps({'diagnostic_only':True,'reader':version,'positive_pcm_control':True,'results':results,'all_joint_pass':len(results)==3 and all(x['pass'] for x in results),'not_executed':['product UI','physical devices','delivery readiness']},indent=2)+'\n')
  finally:
   for child in (vis,pcm,proc):
    if child is not None and child.poll() is None:
     child.terminate()
     try:child.wait(timeout=5)
     except subprocess.TimeoutExpired:child.kill();child.wait(timeout=5)
 assert sha(p)==manifest[name]
if not all(x['pass'] for x in results):raise SystemExit('Joint timing/audio gate not confirmed; retain evidence')
