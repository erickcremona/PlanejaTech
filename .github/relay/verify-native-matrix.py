#!/usr/bin/env python3
"""Independent host-only QA. Missing required evidence cannot become a pass."""
import hashlib, json, os, pathlib, subprocess, sys, tempfile
root, report = map(pathlib.Path, sys.argv[1:3]); here = pathlib.Path(__file__).parent
SOURCE = '0bbadcb428197223cfd7b7b0fd723a307a100848e734f6ca112e8d96e7482d27'
results = {'source': os.getenv('GITHUB_SHA'), 'status': 'failed', 'jobs': {}, 'checks': [], 'clientWindows10_11': 'not_run', 'physicalAndroid': 'not_run', 'release': 'blocked'}
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
def require(ok, msg):
    if not ok: raise AssertionError(msg)
class MissingEvidence(Exception): pass
def unique(folder, pattern):
    found = list(folder.glob(pattern))
    if not found: raise MissingEvidence(f'{folder.name}/{pattern}: missing required evidence')
    require(len(found) == 1, f'{folder.name}/{pattern}: expected one file, got {len(found)}'); return found[0]
def js(p): return json.loads(p.read_text(encoding='utf-8-sig'))
def record(name, fn):
    try: results['checks'].append({'name': name, 'status': 'passed', 'evidence': fn()})
    except MissingEvidence as e: results['checks'].append({'name': name, 'status': 'not_run', 'reason': str(e)[-500:]})
    except Exception as e: results['checks'].append({'name': name, 'status': 'failed', 'reason': str(e)[-500:]})
def run(script, args):
    r = subprocess.run([sys.executable, str(here/script), *map(str,args)], capture_output=True, text=True, timeout=900)
    require(r.returncode == 0, f'{script}: exit {r.returncode} {r.stderr[-300:]}'); return json.loads(r.stdout)
def normal(platform):
    folder = root/('planeja-android-homologacao' if platform=='android' else 'planeja-desktop-windows-homologacao')
    test = js(unique(folder, 'result.json')); require(test.get('status') == 'passed' if platform=='android' else test.get('installed_e2e') == 'passed', 'normal actual installed suite not passed')
    upgrade = js(unique(folder, 'upgrade-result.json')); require(upgrade.get('status')=='passed','upgrade not passed')
    if platform=='desktop': require(js(unique(folder,'manifest.json')).get('source')==results['source'],'desktop package commit mismatch')
    return {'normalSuite': test.get('status',test.get('installed_e2e')),'upgrade': upgrade.get('status')}
def ordinary(folder, platform, key, seconds, width, height):
    receipt = js(unique(folder,f'media-ec04-{platform}-{key}.json'))
    path = unique(folder,f'media-ec04-{platform}-{key}.mp4') if receipt['format']=='mp4-avc-aac' else unique(folder,f'media-ec04-{platform}-{key}.webm')
    require(receipt['artifact']==path.name and receipt['sha256']==sha(path) and receipt['bytes']==path.stat().st_size,'saved bytes/receipt mismatch')
    require(receipt.get('reopened') is True and receipt.get('originalsPreserved') is True,'reopen/original proof missing')
    require(isinstance(receipt.get('snapshotHash'),str) and len(receipt['snapshotHash'])==64 and bool(receipt.get('jobId')), 'snapshot link missing')
    if platform=='desktop': require(receipt.get('nativeSaveAs') is True,'actual native copy not observed')
    args=[path,'--format',receipt['format'],'--duration',seconds,'--width',width,'--height',height,'--exact-frames']
    if seconds==4: args+=['--marker',2]
    p=run('verify-media.py',args); require(p['sha256']==receipt['sha256'],'independent decoder hash mismatch')
    return {'jobId':receipt['jobId'],'snapshotHash':receipt['snapshotHash'],'decoder':p}
def clip(folder,platform,mode):
    prefix='media-ec04-clip-' if platform=='android' else 'media-ec04-desktop-clip-'
    receipt=js(unique(folder,prefix+mode+'.json')); source=unique(folder,'qa-clip-*.mp4' if platform=='android' else 'qa-source-clip.mp4')
    path=unique(folder,prefix+mode+'.mp4') if platform=='android' or receipt['format']=='mp4-avc-aac' else unique(folder,prefix+mode+'.webm')
    expected=receipt.get('hash',receipt.get('sha256')); require(sha(source)==SOURCE and receipt.get('original')==SOURCE and sha(path)==expected,'clip source/output SHA mismatch')
    require(receipt.get('frames',receipt.get('frameCount'))==(48 if mode=='mix' else 24),'native clip frame receipt mismatch')
    require(isinstance(receipt.get('snapshotHash'),str) and len(receipt['snapshotHash'])==64 and bool(receipt.get('jobId')) and isinstance(receipt.get('revision'),int),'clip accepted snapshot/revision link missing')
    if platform=='desktop': require(receipt.get('nativeSaveAs') is True,'actual native clip copy not observed')
    expected_format=receipt.get('format'); require(expected_format in ('mp4-avc-aac','webm-vp8-opus'),'clip native format missing')
    if platform=='android':
        require(expected_format=='mp4-avc-aac' and receipt.get('artifact')==path.name and receipt.get('originalBytes')==source.stat().st_size and receipt.get('outputBytes')==path.stat().st_size,'native clip byte/format receipt mismatch')
    streams=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(path)],text=True,timeout=60))['streams']
    require(len(streams)==2,'clip output must have exactly two tracks')
    video=next(x for x in streams if x['codec_type']=='video'); audio=next(x for x in streams if x['codec_type']=='audio')
    codecs=('h264','aac') if expected_format=='mp4-avc-aac' else ('vp8','opus')
    require((video['codec_name'],audio['codec_name'])==codecs and (video['width'],video['height'])==(1280,720) and int(audio['sample_rate'])==48000 and audio['channels'] in (1,2),'independent clip track/dimension mismatch')
    clock_profile='android-deterministic' if platform=='android' else 'windows-realtime'
    p=run('ec04-clip-first-frame-verify.py',[source,path,mode,clock_profile]); require(p['outputSha']==expected and p['sourceSha']==SOURCE,'independent clip SHA mismatch')
    duration=2 if mode=='mix' else 1; require(abs(p['pcmSamples']/48000-duration)<=.085,'independent clip PCM duration mismatch')
    # Run independent oracle with wrong mode, which must fail (negative control).
    neg='silent' if mode=='mix' else 'mix'; r=subprocess.run([sys.executable,str(here/'ec04-clip-first-frame-verify.py'),str(source),str(path),neg,clock_profile],capture_output=True,text=True,timeout=180)
    require(r.returncode!=0,'negative control accepted wrong trim/mix mode')
    return {'jobId':receipt.get('jobId'),'snapshotHash':receipt.get('snapshotHash'),'nativeOriginal':receipt['original'],'decoder':p,'negativeControl':'wrong mode rejected'}
try:
    for name in ['ANDROID_NORMAL','DESKTOP_NORMAL','ANDROID_CAPABILITY','DESKTOP_CAPABILITY']:
        state=os.getenv('EC04_'+name,'missing'); results['jobs'][name]=state
    record('Android normal installed and upgrade',lambda:normal('android'))
    record('Desktop normal installed and upgrade',lambda:normal('desktop'))
    for platform,folder in [('android',root/'planeja-android-homologacao'),('desktop',root/'planeja-desktop-windows-homologacao')]:
        record(platform+' normal 720p four seconds',lambda p=platform,f=folder:ordinary(f,p,'720p-short',4,1280,720))
    for key,seconds,w,h in [('1080p-short',4,1920,1080),('720p-180s',180,1280,720)]:
        record('android '+key,lambda k=key,s=seconds,w=w,h=h:ordinary(root/f'ec04-native-android-{k}-evidence','android',k,s,w,h))
        record('desktop '+key,lambda k=key,s=seconds,w=w,h=h:ordinary(root/'ec04-desktop-long-observed-media','desktop',k,s,w,h))
    for mode in ['mix','silent']:
        record('android clip '+mode,lambda m=mode:clip(root/'ec04-native-android-clip-evidence','android',m))
        record('desktop clip '+mode,lambda m=mode:clip(root/'ec04-desktop-clip-observed-media','desktop',m))
    results['status']='passed' if all(x=='success' for x in results['jobs'].values()) and all(x['status']=='passed' for x in results['checks']) else 'failed'
finally:
    report.parent.mkdir(parents=True,exist_ok=True); report.write_text(json.dumps(results,ensure_ascii=False,indent=2))
print(json.dumps({'status':results['status'],'checks':[{k:x[k] for k in ['name','status']} for x in results['checks']]}))
if results['status']!='passed': sys.exit(1)
