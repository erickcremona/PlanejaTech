"""Fixed path read-only prerequisites; no compiler, SDK acquisition, executable, or capture."""
import hashlib,json,os,re,sys,struct
from pathlib import Path
class Block(Exception):pass
def require(v):
 if not v:raise Block()
def small(p,n):
 with p.open('rb') as f:return f.read(n+1)
def version(b):
 if len(b)>80:return None
 try:s=b.decode('ascii').strip()
 except UnicodeError:return None
 return s if re.fullmatch(r'14\.[0-9]{2}\.[0-9]{5}',s) else None
def check(root,relative,kind):
 try:
  r=root.resolve(strict=True);p=(root/relative).resolve(strict=True)
  if not p.is_relative_to(r):return 'outside'
  if kind=='file' and not p.is_file() or kind=='dir' and not p.is_dir():return 'type'
  return 'present'
 except FileNotFoundError:return 'missing'
 except (OSError,RuntimeError,ValueError):return 'unreadable'
def pe(p):
 try:
  with p.open('rb') as f:
   b=f.read(64)
   if len(b)!=64 or b[:2]!=b'MZ':return False
   off=struct.unpack_from('<I',b,60)[0]
   if not 64<=off<=1024*1024:return False
   f.seek(off);return f.read(6)==b'PE\0\0\x64\x86'
 except (OSError,ValueError,struct.error):return False
def inventory(vs,sdk):
 vp='VC/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt'
 out={'vs_version_file':check(vs,vp,'file'),'version':None,'expected_family':False,'tool':'not_checked','cl':'not_checked','link':'not_checked','cl_pe_x64':False,'link_pe_x64':False}
 if out['vs_version_file']=='present':
  try:out['version']=version(small(vs/vp,80))
  except OSError:pass
  if out['version']:
   out['expected_family']=out['version'].startswith('14.44.')
   base='VC/Tools/MSVC/'+out['version'];out['tool']=check(vs,base,'dir')
   if out['tool']=='present':
    tool=vs/base
    for key in ('cl','link'):
     p='bin/Hostx64/x64/'+key+'.exe';out[key]=check(tool,p,'file')
     if out[key]=='present':out[key+'_pe_x64']=pe(tool/p)
    out['msvc_include']=check(tool,'include','dir');out['msvc_lib']=check(tool,'lib/x64','dir')
 sdkver='10.0.22621.0'
 for name in ('ucrt','shared','um','winrt'):out['include_'+name]=check(sdk,'Include/'+sdkver+'/'+name,'dir')
 for name in ('ucrt','um'):out['lib_'+name]=check(sdk,'Lib/'+sdkver+'/'+name+'/x64','dir')
 for key,name in [('audio','audioclientactivationparams.h'),('d3d','d3d11.h'),('dxgi_um','dxgi1_2.h')]:out['sdk_header_'+key]=check(sdk,'Include/'+sdkver+'/um/'+name,'file')
 out['sdk_header_dxgi_shared']=check(sdk,'Include/'+sdkver+'/shared/dxgi1_2.h','file')
 for name in ('mmdevapi','d3d11','dxgi','ole32','uuid','winmm','user32','gdi32'):out['sdk_lib_'+name]=check(sdk,'Lib/'+sdkver+'/um/x64/'+name+'.lib','file')
 return out
def main():
 try:
  base=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)/'ec05-windows-sdk-inventory-once'
  require(os.name=='nt' and Path(__file__).resolve().parent==base)
  g=json.loads(small(base/'guard.json',65536))
  require(g['schema']=='windows-sdk-inventory-guard-v1' and g['scope']=='sdk_metadata_only' and g['gate_effect']=='none' and g['head']==os.environ['GITHUB_SHA'] and str(g['run_id'])==os.environ['GITHUB_RUN_ID'] and g['attempt']==1 and os.environ['GITHUB_RUN_ATTEMPT']=='1')
  require(hashlib.sha256(small(Path(__file__),65536)).hexdigest()==g['runner_sha256'])
  require(sys.getwindowsversion().build==20348 and os.environ.get('PROCESSOR_ARCHITECTURE')=='AMD64' and struct.calcsize('P')==8)
  data=inventory(Path(r'C:\Program Files\Microsoft Visual Studio\2022\Enterprise'),Path(r'C:\Program Files (x86)\Windows Kits\10'))
  d={'schema':'windows-sdk-inventory-result-v1','head':g['head'],'run_id':g['run_id'],'attempt':1,'nonce':g['nonce'],'manifest_sha256':g['manifest_sha256'],'trigger_sha256':g['trigger_sha256'],'runner_sha256':g['runner_sha256'],'scope':'sdk_metadata_only','gate_effect':'none','compiler_invoked':False,'observer_executed':False,'inventory':data}
  print('WINDOWS_SDK_INVENTORY '+json.dumps(d,sort_keys=True,separators=(',',':')));return 0
 except BaseException:print('windows_sdk_inventory_blocked');return 2
if __name__=='__main__':sys.exit(main())
