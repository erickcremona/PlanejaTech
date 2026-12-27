#!/usr/bin/env python3
"""Reader-only diagnostic, no product mutation; manual playback results remain separate."""
import hashlib,json,os,pathlib,re,shutil,subprocess,sys,time,zipfile
OUT=pathlib.Path(os.environ['RUNNER_TEMP'])/'ec05-animation-reader-observed'
OUT.mkdir(exist_ok=True)
TMP=OUT.parent/'ec05-animation-reader-inputs'; TMP.mkdir(exist_ok=False)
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
animation=TMP/'animation-perSlide.pptx';gen=R/'ec05-animation-variant.py';assert sha(gen)=='0d4a99abbdf715810976fd7767c57b6274429ae402498cd314cec1189939b624'
run(['python3',str(gen),str(cut_paths['perSlide']),str(animation),str(OUT/'animation-variant-manifest.json')]);assert sha(OUT/'animation-variant-manifest.json')=='f227cdd6ea96198e8e103e82d78806805dbf1d7ddb694f8a5d410056c3383d68'
fixtures={'cut-no-audio':no_audio,'cut-perSlide':cut_paths['perSlide'],'animation-perSlide':animation}
results=[]; manifest={n:sha(p) for n,p in fixtures.items()}; assert manifest=={'cut-no-audio':'33550ca6d277d4071fa819af33b2c0ae434022618e97eba827df863188ebb433','animation-perSlide':'b1937d56d1b16c13c89363ef1ce499cb814362521ac76744db64563cca03c920','cut-perSlide':'b6bfacfb518bef4fc660f46f43854d03d64f8aa4f2b43612821c35594cc8b7ff'}; (OUT/'fixture-sha.json').write_text(json.dumps(manifest,indent=2)+'\n')
# Diagnostic view of imported timing properties (not playback proof).
import xml.etree.ElementTree as ET
NS={'draw':'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0','style':'urn:oasis:names:tc:opendocument:xmlns:style:1.0','presentation':'urn:oasis:names:tc:opendocument:xmlns:presentation:1.0','anim':'urn:oasis:names:tc:opendocument:xmlns:animation:1.0','xlink':'http://www.w3.org/1999/xlink'}
def inspect_import(name,p):
 d=TMP/('import-'+name);d.mkdir(); profile=(TMP/('prof-import-'+name)).as_uri()
 run(['libreoffice','-env:UserInstallation='+profile,'--headless','--convert-to','odp','--outdir',str(d),str(p)],timeout=45)
 odp=d/(p.stem+'.odp'); assert odp.is_file(); records=[]
 with zipfile.ZipFile(odp) as z:
  root=ET.fromstring(z.read('content.xml')); styles={s.get('{'+NS['style']+'}name'):s for s in root.findall('.//style:style',NS)}
  for page in root.findall('.//draw:page',NS):
   sty=styles.get(page.get('{'+NS['draw']+'}style-name')); prop=sty.find('style:drawing-page-properties',NS) if sty is not None else None
   media=[]
   for node in page.findall('.//anim:audio',NS):
    href=node.get('{'+NS['xlink']+'}href',''); target=href.removeprefix('vnd.sun.star.Package:')
    import urllib.parse
    target=urllib.parse.unquote(target); internal=not (':' in target or target.startswith('/') or '..' in target.split('/')) and target in z.namelist()
    media.append({'href':href,'internal':internal,'sha256':hashlib.sha256(z.read(target)).hexdigest() if internal else None})
   records.append({'page':page.get('{'+NS['draw']+'}name'),'properties':{k:v for k,v in (prop.attrib.items() if prop is not None else []) if k.startswith('{'+NS['presentation']+'}')},'animated_audio':media,'transition_sound_count':len(sty.findall('.//presentation:sound',NS)) if sty is not None else 0})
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
import wave,struct,math,itertools,collections,threading
from PIL import Image
import gi
gi.require_version('Gst','1.0');from gi.repository import Gst
Gst.init(None); N=Gst.SECOND; NONE=Gst.CLOCK_TIME_NONE
# Same actual runner calibration, not an earlier unrelated host or fitted offset.
caldir=pathlib.Path(os.environ['RUNNER_TEMP'])/'ec05-clock-observed';cal=json.loads((caldir/'result.json').read_text())
assert cal['all_pass'] and cal['no_offset_applied'] and cal['product_not_tested'];assert [x['name'] for x in cal['results']]==['aligned','delayed-visual']
for x in cal['results']:
 st=json.loads((caldir/x['name']/'capture-state.json').read_text());assert st['capture_clock_name']==st['source_clock_name']=='GstPulseSrcClock' and not st['error']
cal_unc=max(abs(x) for x in cal['results'][0]['measured_delta_interval_s']);assert 0<cal_unc<=.05
(OUT/'calibration-binding.json').write_text(json.dumps({'source_result_sha256':sha(caldir/'result.json'),'guard_s':.05,'conservative_alignment_uncertainty_s':cal_unc,'no_offset_applied':True},indent=2)+'\n')

def capture_reader(name,p):
 d=OUT/name;d.mkdir();lock=threading.Lock();errors=[];audio_bytes=bytearray();ab=[];vb=[];images={};MAX=1400
 # Exact calibrated R2 source properties; audio source clock is capture master.
 desc=('pulsesrc name=pa device=ec05_fixture_sink.monitor provide-clock=true slave-method=none buffer-time=100000 latency-time=10000 ! audio/x-raw,format=S16LE,rate=48000,channels=1 ! appsink name=audio emit-signals=true sync=false drop=false max-buffers=100 '
       'ximagesrc name=xcap startx=0 starty=35 endx=819 endy=164 use-damage=false show-pointer=false ! video/x-raw,framerate=100/1 ! videoconvert ! video/x-raw,format=RGB ! appsink name=video emit-signals=true sync=false drop=false max-buffers=100')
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
     digest=hashlib.sha256(raw).hexdigest();rec['raw_sha256']=digest;images.setdefault(digest,raw);vb.append(rec);assert len(vb)<=MAX and len(images)<=MAX
   return Gst.FlowReturn.OK
  except Exception as e:errors.append(repr(e));return Gst.FlowReturn.ERROR
 capture.get_by_name('audio').connect('new-sample',cb,'audio');capture.get_by_name('video').connect('new-sample',cb,'video')
 dest=TMP/('relocated-'+name);dest.mkdir();deck=dest/(name+'.pptx');shutil.copyfile(p,deck)
 profile=(TMP/('prof-show-'+name)).as_uri();(d/'imported-timing.json').write_text(json.dumps(inspect_import(name,p),indent=2)+'\n')
 with (d/'reader.log').open('wb') as log:
  proc=subprocess.Popen(['libreoffice','-env:UserInstallation='+profile,'--norestore','--nodefault','--nofirststartwizard',str(deck)],stdout=log,stderr=log)
  error=None;start=None;capture_base=None;capture_clock_name=None;source_clock_name=None
  try:
   editor=setup_editor(name);assert capture.set_state(Gst.State.PLAYING)!=Gst.StateChangeReturn.FAILURE
   deadline=time.monotonic_ns()+6_000_000_000
   while time.monotonic_ns()<deadline:
    if errors:raise RuntimeError('capture error: '+str(errors))
    if len(ab)>=15 and len(vb)>=20:break
    time.sleep(.05)
   assert len(ab)>=15 and len(vb)>=20;capture_base=capture.get_base_time();actual_clock=capture.get_clock();source_clock=capture.get_by_name('pa').provide_clock()
   assert actual_clock and source_clock and actual_clock==source_clock
   capture_clock_name=actual_clock.get_name();source_clock_name=source_clock.get_name();assert capture_clock_name==source_clock_name=='GstPulseSrcClock'
   time.sleep(.65)
   assert 'Tip of the Day:' not in list_windows() and run(['xdotool','getactivewindow']).strip()==str(int(editor,16))
   start=time.monotonic_ns();run(['xdotool','key','F5'])
   # No input after F5. Passive source timestamps and actual PCM only.
   deadline=start+7_000_000_000
   while time.monotonic_ns()<deadline:
    if errors:raise RuntimeError('capture error: '+str(errors))
    time.sleep(.05)
   msg=capture.get_bus().pop_filtered(Gst.MessageType.ERROR)
   if msg:raise RuntimeError(str(msg.parse_error()))
  except Exception as e:error=repr(e)
  finally:
   capture.set_state(Gst.State.NULL)
   if proc.poll() is None:
    proc.terminate()
    try:proc.wait(timeout=5)
    except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
 (d/'capture.pcm').write_bytes(audio_bytes);(d/'audio-buffers.json').write_text(json.dumps(ab,indent=2)+'\n');(d/'video-buffers.json').write_text(json.dumps(vb,indent=2)+'\n')
 (d/'capture-state.json').write_text(json.dumps({'errors':errors,'error':error,'F5_mono_ns':start,'capture_base_ns':capture_base,'capture_clock_name':capture_clock_name,'source_clock_name':source_clock_name,'audio_buffer_count':len(ab),'video_buffer_count':len(vb)},indent=2)+'\n')
 for digest,raw in images.items():Image.frombytes('RGB',(820,130),raw).save(d/(digest+'.png'))
 if error:raise RuntimeError(error)
 return d,ab,vb,images,audio_bytes,start

def analyze(name,d,ab,vb,images,audio_bytes,start):
 assert len(ab)>500 and len(vb)>400
 # Entire native captured sample sequence; no timestamps or samples repaired.
 samples=[abs(x[0]) for x in struct.iter_unpack('<h',audio_bytes)];runs=[];idx=0
 for level,group in itertools.groupby(samples):
  count=sum(1 for _ in group)
  if level:runs.append([level,idx,idx+count,count])
  idx+=count
 residual=[(b['running_ns']-a['running_ns']-a['samples']*N/48000)/N for a,b in zip(ab,ab[1:])];max_res=max(map(abs,residual));assert max_res<=.002
 assert all(b['first_sample']==a['first_sample']+a['samples'] for a,b in zip(ab,ab[1:]))
 def event_time(sample):
  b=next((b for b in ab if b['first_sample']<=sample<b['first_sample']+b['samples']),None);assert b
  return b['running_ns']+(sample-b['first_sample'])*N/48000
 classes={};ocr={}
 for digest in images:
  t=' '.join(run(['tesseract',str(d/(digest+'.png')),'stdout','-l','eng','--psm','11'],timeout=10).lower().split());ocr[digest]=t
  classes[digest]='first' if 'primeiro quadro' in t and 'segundo quadro' not in t else 'second' if 'segundo quadro' in t and 'primeiro quadro' not in t else 'other'
 first=next(i for i,b in enumerate(vb) if b['arrival_after_ns']>=start and classes[b['raw_sha256']]=='first');assert first>0 and classes[vb[first-1]['raw_sha256']]!='first'
 second=next(i for i in range(first+1,len(vb)) if classes[vb[i]['raw_sha256']]=='second');last=max(i for i in range(first,second) if classes[vb[i]['raw_sha256']]=='first')
 lo=vb[last]['running_ns'];hi=vb[second]['running_ns'];width=(hi-lo)/N;first_lo=vb[first-1]['running_ns'];first_hi=vb[first]['running_ns'];dwell=[(lo-first_hi)/N,(hi-first_lo)/N]
 # Calibration was passed with same clock and source; apply no offset. Use
 # conservative measured uncertainty as extra bound, never relax 50ms guard.
 def entire_endpoint_in_guard(t):return max(abs(t-lo),abs(t-hi))/N+cal_unc<=.05
 baseline=[b for b in ab if b['arrival_after_ns']<start-100_000_000];assert sum(b['samples'] for b in baseline)>=2400
 baseline_peak=max(abs(x) for b in baseline for x in struct.unpack_from('<'+'h'*b['samples'],audio_bytes,b['first_sample']*2))/32768
 audio_ok=False;gap=None;first_end=None;second_begin=None;levelset=set(samples)
 # Verify no source discontinuity surrounding actual slide change.
 near_flags=[b['flags'] for b in ab if lo-200_000_000<=b['running_ns']<=hi+200_000_000];assert near_flags and not any(x&int(Gst.BufferFlags.DISCONT) for x in near_flags)
 if name=='cut-no-audio':audio_ok=not runs and levelset<={0}
 elif name=='cut-global' and [r[0] for r in runs]==[1500] and levelset<={0,1500}:
  r=runs[0];on=event_time(r[1]);end=event_time(r[2]-1)+N/48000
  audio_ok=abs(r[3]/48000-4)<=.1 and on<lo-50_000_000 and end>hi+350_000_000;gap=0.0
 elif name in ('cut-perSlide','animation-perSlide') and [r[0] for r in runs]==[3000,9000] and levelset<={0,3000,9000}:
  a,b=runs;first_end=event_time(a[2]-1)+N/48000;second_begin=event_time(b[1]);gap=(b[1]-a[2])/48000
  audio_ok=all(abs(r[3]/48000-2)<=.1 for r in runs) and 0<=gap<=.2 and entire_endpoint_in_guard(first_end) and entire_endpoint_in_guard(second_begin)
 result={'mode':name,'visual_boundary_running_ns':[lo,hi],'visual_width_s':width,'dwell_interval_s':dwell,'interval_contains_2s':dwell[0]<=2<=dwell[1],'last_first_sha':vb[last]['raw_sha256'],'first_second_sha':vb[second]['raw_sha256'],'ocr_by_sha':ocr,'pcm_sha256':hashlib.sha256(audio_bytes).hexdigest(),'pcm_sample_count':len(samples),'pcm_runs':runs[:20],'nonzero_run_count':len(runs),'gap_s':gap,'audio_max_pts_residual_s':max_res,'calibration_uncertainty_s':cal_unc,'fixed_guard_s':.05,'first_end_running_ns':first_end,'second_begin_running_ns':second_begin,'baseline_peak':baseline_peak,'audio_pass':audio_ok,'visual_pass':0<width<=.05 and dwell[0]<=2<=dwell[1]}
 result['pass']=result['audio_pass'] and result['visual_pass'] and baseline_peak<.001
 (d/'analysis.json').write_text(json.dumps(result,indent=2)+'\n');return result
for name,p in fixtures.items():
 values=capture_reader(name,p);r=analyze(name,*values);assert sha(p)==manifest[name]
 if name=='animation-perSlide':
  imp=json.loads((OUT/name/'imported-timing.json').read_text()); audio=[q['animated_audio'] for q in imp]; exp=['67c37607213190aff085652616cac965a3a9256e29884e356f01284c3e47e3da','e467738325682e3c1a5db7fa03e321156b8153a9a6e3909d39c9063447debccc']
  r['import_pass']=len(imp)==2 and all(len(a)==1 and a[0]['internal'] and a[0]['sha256']==e and q['transition_sound_count']==0 and q['properties'].get('{'+NS['presentation']+'}transition-type')=='automatic' and q['properties'].get('{'+NS['presentation']+'}duration')=='PT2S' for q,a,e in zip(imp,audio,exp));r['pass']=r['pass'] and r['import_pass']
  (OUT/name/'analysis.json').write_text(json.dumps(r,indent=2)+'\n')
 results.append(r)
 candidate_pass=len(results)==3 and results[0]['pass'] and results[2]['pass']
 (OUT/'result.json').write_text(json.dumps({'diagnostic_only':True,'reader':version,'gstreamer':Gst.version_string(),'calibration_pass':True,'results':results,'candidate_pass':candidate_pass,'baseline_result_not_waived':True,'no_offset_applied':True,'not_executed':['product UI','physical devices','delivery readiness']},indent=2)+'\n')
if not candidate_pass:raise SystemExit('Animation alternate diagnostic not approved; retain baseline and candidate evidence')
