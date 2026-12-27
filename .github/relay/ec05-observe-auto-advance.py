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
fixtures={'positive-control':control,**fixtures}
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
        windows=run(['wmctrl','-lG'],timeout=5)
        tips=[l for l in windows.splitlines() if 'Tip of the Day:' in l]
        if tips:
            stable=0; tip=tips[0].split()[0]
            run(['wmctrl','-ia',tip]); assert run(['xdotool','getactivewindow']).strip()==str(int(tip,16))
            image=OUT/f'{name}-tip-{len(actions)+1:02d}.png'
            run(['ffmpeg','-nostdin','-loglevel','error','-y','-f','x11grab','-video_size','1280x720','-i',os.environ['DISPLAY'],'-frames:v','1',str(image)],timeout=10)
            actions.append({'action':'observed-tip-before-presentation','image':image.name,'sha256':sha(image)})
            run(['xdotool','key','Escape'])
            for _ in range(10):
                if 'Tip of the Day:' not in run(['wmctrl','-lG']):break
                time.sleep(.2)
            else:
                assert run(['xdotool','getactivewindow']).strip()==str(int(tip,16))
                run(['xdotool','key','Return'])
                for _ in range(20):
                    if 'Tip of the Day:' not in run(['wmctrl','-lG']):break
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
 dest=TMP/('relocated-'+name);dest.mkdir(); deck=dest/(name+'.pptx');shutil.copyfile(p,deck)
 profile=(TMP/('prof-show-'+name)).as_uri()
 with (OUT/(name+'-reader.log')).open('wb') as log:
  proc=subprocess.Popen(['libreoffice','-env:UserInstallation='+profile,'--norestore','--nodefault','--nofirststartwizard',str(deck)],stdout=log,stderr=log)
  try:
   editor=setup_editor(name)
   assert 'Tip of the Day:' not in run(['wmctrl','-lG'])
   assert run(['xdotool','getactivewindow']).strip()==str(int(editor,16))
   start=time.monotonic_ns(); run(['xdotool','key','F5'])
   first=None; second=None; last_first=None; serial=0; window=None
   deadline=start+14_000_000_000
   while time.monotonic_ns()<deadline:
    windows=run(['wmctrl','-lG'],timeout=5); matches=[line for line in windows.splitlines() if 'Presenting:' in line and name in line]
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
(OUT/'result.json').write_text(json.dumps({'diagnostic_only':True,'reader':version,'control_pass':control_ok,'observation_complete':complete,'results':results,'not_executed':['audio continuity and gap','product UI','physical devices','delivery readiness']},indent=2)+'\n')
if not complete: raise SystemExit('Diagnostic inconclusive: see observations; no product verdict')
