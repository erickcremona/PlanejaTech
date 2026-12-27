#!/usr/bin/env python3
"""Reader-only diagnostic, no product mutation; manual playback results remain separate."""
import hashlib,json,os,pathlib,re,shutil,subprocess,sys,time,zipfile
OUT=pathlib.Path(os.environ['RUNNER_TEMP'])/'ec05-auto-advance-observed'
OUT.mkdir(exist_ok=True)
TMP=OUT.parent/'ec05-auto-advance-inputs'; TMP.mkdir(exist_ok=False)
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
fixtures={'cut-no-audio':no_audio,'fade-reference':control,'cut-global':cut_paths['global'],'cut-perSlide':cut_paths['perSlide']}
results=[]; manifest={n:sha(p) for n,p in fixtures.items()}; (OUT/'fixture-sha.json').write_text(json.dumps(manifest,indent=2)+'\n')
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
for name,p in fixtures.items():
 result={'mode':name,'input_sha256':sha(p),'imported_timing':inspect_import(name,p),'observations':[],'status':'INCONCLUSIVE'}
 (OUT/(name+'-imported-timing.json')).write_text(json.dumps(result['imported_timing'],indent=2)+'\n')
 dest=TMP/('relocated-'+name);dest.mkdir(); deck=dest/(name+'.pptx');shutil.copyfile(p,deck)
 profile=(TMP/('prof-show-'+name)).as_uri()
 with (OUT/(name+'-reader.log')).open('wb') as log:
  proc=subprocess.Popen(['libreoffice','-env:UserInstallation='+profile,'--norestore','--nodefault','--nofirststartwizard',str(deck)],stdout=log,stderr=log)
  try:
   editor=setup_editor(name)
   assert 'Tip of the Day:' not in list_windows()
   assert run(['xdotool','getactivewindow']).strip()==str(int(editor,16))
   start=time.monotonic_ns(); run(['xdotool','key','F5'])
   first=None; second=None; last_first=None; serial=0; window=None
   deadline=start+14_000_000_000
   while time.monotonic_ns()<deadline:
    windows=list_windows(); matches=[line for line in windows.splitlines() if 'Presenting:' in line and name in line]
    if 'Tip of the Day:' in windows:
     result['setup_error']='late-tip-after-F5'; (OUT/(name+'-late-dialog-windows.txt')).write_text(windows); break
    if not matches:
     if first is not None: break
     time.sleep(.15);continue
    window=matches[0].split()[0]; active=run(['xdotool','getactivewindow'],timeout=5).strip()
    if active!=str(int(window,16)): time.sleep(.15);continue
    serial+=1; image=OUT/f'{name}-{serial:02d}.png'
    if serial>30:break
    run(['ffmpeg','-nostdin','-loglevel','error','-y','-f','x11grab','-video_size','1280x720','-i',os.environ['DISPLAY'],'-frames:v','1',str(image)],timeout=10)
    observed=time.monotonic_ns(); ocr=run(['tesseract',str(image),'stdout','-l','eng','--psm','11'],timeout=10).lower(); title='first' if 'primeiro quadro' in ocr and 'segundo quadro' not in ocr else 'second' if 'segundo quadro' in ocr and 'primeiro quadro' not in ocr else 'other'
    result['observations'].append({'image':image.name,'elapsed_s':(observed-start)/1e9,'title':title,'sha256':sha(image)})
    if title=='first':
     if first is None:first=observed
     last_first=observed
    if title=='second' and first is not None: second=observed;break
    if first is not None and (observed-first)/1e9>=4.5 and title=='first':break
    time.sleep(.15)
   if first is not None and second is not None:
    result['elapsed_first_to_second_s']=(second-first)/1e9
    # First visible slide began between F5 and first observation. Slide 2
    # appeared between last confirmed first and first confirmed second.
    result['advance_time_observation_interval_s']=[(last_first-first)/1e9,(second-start)/1e9]
    result['configured_seconds']=2.0
    result['interval_contains_configured_2s']=result['advance_time_observation_interval_s'][0]<=2.0<=result['advance_time_observation_interval_s'][1]
    result['status']='AUTO_ADVANCE_OBSERVED' if 0.3<=result['elapsed_first_to_second_s']<=4.5 else 'INCONCLUSIVE'
   elif first is not None and last_first is not None and (last_first-first)/1e9>=4.5:
    result['status']='STILL_FIRST_AFTER_4_5S';result['elapsed_first_visible_s']=(last_first-first)/1e9
  finally:
   proc.terminate()
   try:proc.wait(timeout=5)
   except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
 results.append(result);(OUT/'observations.json').write_text(json.dumps(results,indent=2)+'\n')
assert all(sha(p)==manifest[n] for n,p in fixtures.items())
control_ok=results[0]['status']=='AUTO_ADVANCE_OBSERVED'; complete=control_ok and all(x['status']!='INCONCLUSIVE' for x in results[1:])
(OUT/'result.json').write_text(json.dumps({'diagnostic_only':True,'reader':version,'control_pass':control_ok,'observation_complete':complete,'results':results,'not_executed':['audio continuity and gap and precise synchronization','product UI','physical devices','delivery readiness']},indent=2)+'\n')
if not complete: raise SystemExit('Diagnostic inconclusive: see observations; no product verdict')
