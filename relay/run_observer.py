"""Synthetic owned-window and own-tone runtime capability only; no product or media."""
from pathlib import Path
import hashlib,json,os,sys,re,struct,subprocess,threading,time,datetime
class Block(Exception):pass
def require(ok):
 if not ok:raise Block()
def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for b in iter(lambda:f.read(65536),b''):h.update(b)
 return h.hexdigest()
def msvc_version(raw):
 try:s=raw.decode('ascii').strip()
 except UnicodeError:raise Block() from None
 require(len(raw)<=80 and re.fullmatch(r'14\.44\.[0-9]{5}',s) is not None);return s
def x64_pe(p):
 try:
  with p.open('rb') as f:
   b=f.read(64)
   if len(b)!=64 or b[:2]!=b'MZ':return False
   off=struct.unpack_from('<I',b,60)[0]
   if not 64<=off<=1024*1024:return False
   f.seek(off);head=f.read(6)
   return head==b'PE\0\0\x64\x86'
 except (OSError,ValueError,struct.error):return False
def diagnostics(raw):
 return sorted(set(m.decode('ascii') for m in re.findall(rb'\b(?:LNK[0-9]{4}|[CD][0-9]{4})\b',raw)))[:24]
def bounded(args,cwd,env,seconds,limit=65536):
 p=subprocess.Popen(args,cwd=cwd,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,shell=False)
 fail=threading.Event();data=[bytearray(),bytearray()]
 def read(pipe,target):
  try:
   while True:
    b=pipe.read1(min(8192,limit+1-len(target)))
    if not b:return
    target.extend(b)
    if len(target)>limit:fail.set();return
  except (OSError,ValueError):fail.set()
 threads=[threading.Thread(target=read,args=(pipe,buf),daemon=True) for pipe,buf in zip((p.stdout,p.stderr),data)]
 for t in threads:t.start()
 end=time.monotonic()+seconds
 try:
  while p.poll() is None or any(t.is_alive() for t in threads):
   if fail.is_set() or time.monotonic()>end:raise Block()
   time.sleep(.02)
  require(not fail.is_set() and all(len(x)<=limit for x in data))
  return p.returncode,bytes(data[0]),bytes(data[1])
 finally:
  if p.poll() is None or any(t.is_alive() for t in threads):
   if os.name=='nt':
    try:subprocess.run([r'C:\Windows\System32\taskkill.exe','/PID',str(p.pid),'/T','/F'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=5,check=False)
    except (OSError,subprocess.TimeoutExpired):pass
   if p.poll() is None:p.kill()
   try:p.wait(timeout=5)
   except subprocess.TimeoutExpired:raise Block()
  for t in threads:t.join(.25)
  if not any(t.is_alive() for t in threads):
   p.stdout.close();p.stderr.close()
  else:raise Block()
def check_path(p,root,kind):
 r=p.resolve(strict=True);require(r.is_relative_to(root.resolve(strict=True)) and (r.is_dir() if kind=='dir' else r.is_file()));return r
def required_headers():
 return (('um','audioclientactivationparams.h'),('um','d3d11.h'),('shared','dxgi1_2.h'))
def read_small(p,limit=65536):
 with p.open('rb') as f:b=f.read(limit+1)
 require(len(b)<=limit);return b
KEYS=frozenset(('interactive','qpc','foreground_owned','dxgi_two_colors','present_qpc','process_loopback_activated','audio_qpc','own_tone','dpi_physical','child_clean_exit','capability_only','ready'))
def closed_observation(code,stdout,stderr):
 require(not stderr and len(stdout)<=4096 and len(stdout)>0 and code in (0,1))
 def strict(pairs):
  v={}
  for k,x in pairs:require(k not in v);v[k]=x
  return v
 try:v=json.loads(stdout,object_pairs_hook=strict,parse_constant=lambda _:(_ for _ in ()).throw(Block()))
 except (TypeError,ValueError,UnicodeError):raise Block() from None
 require(type(v) is dict and set(v)==KEYS and all(type(b) is bool for b in v.values()) and v['capability_only'] and v['dpi_physical'])
 ready=all(v[k] for k in KEYS-{'ready'})
 require(v['ready']==ready and code==(0 if ready else 1))
 return v
def check_reservation(g,t,budget):
 def utc(z):
  require(type(z) is str and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z',z) is not None)
  return datetime.datetime.fromisoformat(z[:-1]+'+00:00')
 a,b=utc(g['issued_at']),utc(g['expires_at']);require(a<=t<=b and 0<(b-a).total_seconds()<=1800 and t+datetime.timedelta(seconds=budget)<=b)
def now():return datetime.datetime.now(datetime.timezone.utc)
def main():
 base=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)/'ec05-windows-runtime-observer-once';stage='guard';out=None
 try:
  require(Path(__file__).resolve().parent==base and os.name=='nt')
  g=json.loads(read_small(base/'guard.json'))
  require(g['schema']=='windows-runtime-observer-guard-v1' and g['scope']=='synthetic_runtime_only' and g['gate_effect']=='none' and g['head']==os.environ['GITHUB_SHA'] and str(g['run_id'])==os.environ['GITHUB_RUN_ID'] and g['attempt']==1 and os.environ['GITHUB_RUN_ATTEMPT']=='1')
  require(sha(base/'capability.cpp')==g['source_sha256'] and sha(Path(__file__))==g['runner_sha256'])
  out={"schema":"windows-runtime-observer-result-v1","head":g['head'],"run_id":g['run_id'],"attempt":1,"nonce":g['nonce'],"manifest_sha256":g['manifest_sha256'],"trigger_sha256":g['trigger_sha256'],"source_sha256":g['source_sha256'],"runner_sha256":g['runner_sha256'],"scope":"synthetic_runtime_only","gate_effect":"none","observer_invoked":False,"observer_executed":False,"observations":None,"ready":False,"compiler":None,"sdk":None,"diagnostics":[]}
  stage='host_preflight'
  import winreg
  with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,r'SYSTEM\CurrentControlSet\Control\ProductOptions',0,winreg.KEY_READ) as k:product=winreg.QueryValueEx(k,'ProductType')[0]
  require(sys.getwindowsversion().build==20348 and product=='ServerNT' and os.environ.get('PROCESSOR_ARCHITECTURE')=='AMD64' and struct.calcsize('P')==8)
  stage='sdk_preflight'
  vs=Path(r'C:\Program Files\Microsoft Visual Studio\2022\Enterprise');sdk=Path(r'C:\Program Files (x86)\Windows Kits\10');verpath=check_path(vs/'VC/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt',vs,'file');version=msvc_version(read_small(verpath,80));require(version=='14.44.35207')
  tool=check_path(vs/'VC/Tools/MSVC'/version,vs,'dir');sdkversion='10.0.22621.0'
  binpath=check_path(tool/'bin/Hostx64/x64',tool,'dir');cl=check_path(binpath/'cl.exe',tool,'file');link=check_path(binpath/'link.exe',tool,'file')
  require(x64_pe(cl) and x64_pe(link))
  inc=[check_path(tool/'include',tool,'dir')]+[check_path(sdk/'Include'/sdkversion/name,sdk,'dir') for name in ['ucrt','shared','um','winrt']]
  lib=[check_path(tool/'lib/x64',tool,'dir')]+[check_path(sdk/'Lib'/sdkversion/name/'x64',sdk,'dir') for name in ['ucrt','um']]
  for folder,name in required_headers():check_path(sdk/'Include'/sdkversion/folder/name,sdk,'file')
  for name in ['mmdevapi.lib','d3d11.lib','dxgi.lib','ole32.lib','uuid.lib','winmm.lib','user32.lib','gdi32.lib']:check_path(lib[2]/name,sdk,'file')
  out['compiler']={'family':version,'cl_sha256':sha(cl),'link_sha256':sha(link)}
  out['sdk']=sdkversion
  require(out['compiler']['cl_sha256']=='e87e78b3ef6580b75aebda843f8a22e874612d9f766344046551399f898eb226' and out['compiler']['link_sha256']=='49a5df25c3182a22684375b1d62a025016deffccea247894fe5ca2c85610c6a6')
  stage='compile_and_link'
  check_reservation(g,now(),160)
  system=r'C:\Windows';env={'SystemRoot':system,'WINDIR':system,'PATH':str(binpath)+';'+system+r'\System32','INCLUDE':';'.join(map(str,inc)),'LIB':';'.join(map(str,lib)),'TEMP':str(base),'TMP':str(base),'PROCESSOR_ARCHITECTURE':'AMD64'}
  binary=base/'capability.exe';require(not binary.exists())
  argv=[str(cl),'/nologo','/std:c++17','/EHsc','/W4','/MT','/DUNICODE','/D_UNICODE','/D_WIN32_WINNT=0x0A00','/Fe:capability.exe','capability.cpp','/link','/INCREMENTAL:NO','ole32.lib','uuid.lib','mmdevapi.lib','d3d11.lib','dxgi.lib','winmm.lib','user32.lib','gdi32.lib']
  code,stdout,stderr=bounded(argv,base,env,120);out['diagnostics']=diagnostics(stdout+stderr)
  require(code==0 and binary.is_file() and 0<binary.stat().st_size<20*1024*1024 and x64_pe(binary))
  out['binary_sha256']=sha(binary);out['binary_size']=binary.stat().st_size
  stage='native_observation'
  check_reservation(g,now(),40)
  out['observer_invoked']=True
  runtime_env={'SystemRoot':system,'WINDIR':system,'PATH':system+r'\System32','TEMP':str(base),'TMP':str(base),'PROCESSOR_ARCHITECTURE':'AMD64'}
  rc,stdout,stderr=bounded([str(binary)],base,runtime_env,40,4096)
  check_reservation(g,now(),0)
  require(sha(binary)==out['binary_sha256'])
  obs=closed_observation(rc,stdout,stderr);out['observations']=obs;out['observer_executed']=True
  stage='completed';out['ready']=obs['ready']
 except BaseException:
  if out is None:print('windows_runtime_guard_blocked');return 2
 finally:
  if out is not None:
   out['stage']=stage
   print('WINDOWS_RUNTIME_RESULT '+json.dumps(out,sort_keys=True,separators=(',',':')))
 return 0 if out['ready'] else 2
if __name__=='__main__':sys.exit(main())
