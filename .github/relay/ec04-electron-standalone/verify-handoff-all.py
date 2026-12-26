# Independent Linux QA only: bind raw Electron receipts to exact source and derived QA files.
import json,sys,hashlib,pathlib,subprocess
raw=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir()
p=pathlib.Path(__file__).parent
h=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
host=json.loads((raw/'host-receipt.json').read_text(encoding='utf-8-sig'))
assert host['stage']=='encode' and host['classification']=='standalone-synthetic-electron-capability-only' and host['productE2E']=='NOT_RUN'
files=[]
for sec in (1,2,10,60):
 r=json.loads((raw/f'encode-{sec}.receipt.json').read_text(encoding='utf-8-sig'))
 ivf=raw/f'raw-{sec}.ivf';manifest=raw/f'raw-{sec}.json';target=out/f'verified-{sec}.webm'
 assert r['seconds']==sec and r['productE2E']=='NOT_RUN' and r['frames']==sec*24 and r['sha256']==h(ivf) and r['bytes']==ivf.stat().st_size<=16*1024*1024
 v=json.loads(subprocess.run(['python3',str(p/'verify-browser-handoff.py'),str(ivf),str(manifest),str(target)],check=True,text=True,capture_output=True,timeout=180).stdout)
 assert v['frames']==sec*24 and v['audioTracks']==0 and v['allBinaryIndexMarkersDecoded'] and v['maxPtsErrorUs']<=500
 (out/f'independent-{sec}.json').write_text(json.dumps(v,indent=2))
 files.append({'seconds':sec,'file':target.name,'sha256':h(target),'bytes':target.stat().st_size,'frames':v['frames'],'audioTracks':v['audioTracks'],'sourceSha256':h(ivf),'sourceManifestSha256':h(manifest),'maxPtsErrorUs':v['maxPtsErrorUs'],'exactMicrosecondOracle':v['exactMicrosecondOracle']})
(out/'verified-manifest.json').write_text(json.dumps({'classification':'linux-independent-fixture-verification','productE2E':'NOT_RUN','files':files},indent=2)+'\n')
