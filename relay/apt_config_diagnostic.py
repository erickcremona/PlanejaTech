"""Exactly one prospective apt-config dump, no package operation or network.
Raw stdout/stderr held only in bounded memory, never logged, hashed or stored.
Local tests exercise only synthetic bytes. Actual invocation in root-owned
reviewed disposable runner, fresh no-direct-IP namespace, once.
"""
import os,re,json,sys,subprocess,selectors,time,tempfile,signal
from pathlib import Path
CAP=2*1024*1024
ORIGINAL=re.compile(r'(?im)^.*proxy[^\n]*"[^"]+";')
LINE=re.compile(r'([^\s"\x00]+) "((?:[^"\\\r\n\x00]|\\[^\r\n\x00])*)";')
KEY=re.compile(r'[A-Za-z0-9][A-Za-z0-9_.+:/@%\[\]~-]{0,1023}')
KINDS=('global_generic','global_http','global_https','global_other','host_specific_http','host_specific_https','host_specific_other','auto_detect_http','auto_detect_https','auto_detect_other','other_proxy_named_key','nonproxy_regex_matching')
VALUES=('empty','literal_DIRECT','other_nonempty')
def classify_key(key):
 k=key.lower()
 if k=='acquire::proxy':return 'global_generic'
 # Never return the raw key or hostname.
 m=re.fullmatch(r'acquire::([^:]+)::(proxy|proxy-auto-detect|proxyautodetect)(?:::.*)?',k)
 if m:
  proto,base=m.groups();proto=proto if proto in ('http','https') else 'other'
  if base!='proxy':return 'auto_detect_'+proto
  remainder=k.split('::',3)
  return ('host_specific_' if len(remainder)==4 else 'global_')+proto
 return 'other_proxy_named_key' if 'proxy' in k else None
def analyse(stdout,stderr,exit_code):
 result={'schema':'ec05-apt-config-categories-v1','scope':'read_only_configuration_diagnostic','status':'inconclusive','reason':'metadata_invalid','command_exit':exit_code if type(exit_code) is int and -128<=exit_code<=255 else None,'stderr_nonempty':None,'stderr_nonempty_bytes':None,'original_regex_match':None,'original_predicate_would_deny':None,'strict_parser':'not_evaluated','categories':None,
         'raw_output_exported':False,'raw_output_hashed':False,'proxy_or_auto_detect_invoked':False,'package_operation_performed':False,'reader_executed':False,'historical_cause_proven':False,'authority':'none','gate_effect':'none','retry_allowed':False}
 if type(stdout) is not bytes or type(stderr) is not bytes or len(stdout)+len(stderr)>CAP:return dict(result,reason='output_bound')
 # Preserve exact original stderr predicate (bytes.strip) and disclose only
 # booleans; no text, byte count, hash or error message from stderr.
 result['stderr_nonempty']=bool(stderr.strip());result['stderr_nonempty_bytes']=bool(stderr)
 try:text=stdout.decode('utf-8','strict')
 except UnicodeDecodeError:return dict(result,reason='stdout_not_utf8')
 matched=bool(ORIGINAL.search(text));result['original_regex_match']=matched
 if exit_code==0:result['original_predicate_would_deny']=result['stderr_nonempty'] or matched
 if exit_code!=0:return dict(result,reason='command_nonzero')
 if not text or not text.endswith('\n') or '\x00' in text:return dict(result,reason='strict_parse_inconclusive',strict_parser='malformed')
 counts={k:{v:0 for v in VALUES} for k in KINDS};seen=set();lines=0;regex_matches=0
 for line in text.splitlines():
  lines+=1
  if lines>20000:return dict(result,reason='strict_parse_inconclusive',strict_parser='malformed')
  m=LINE.fullmatch(line)
  if not m:return dict(result,reason='strict_parse_inconclusive',strict_parser='malformed')
  key,value=m.groups()
  if not KEY.fullmatch(key):return dict(result,reason='strict_parse_inconclusive',strict_parser='malformed')
  # Apt lists may repeat exactly their empty final key component. Other
  # duplicate scalar definitions are ambiguous and never interpreted.
  normalized=key.lower()
  if normalized in seen and not key.endswith('::'):return dict(result,reason='strict_parse_inconclusive',strict_parser='malformed')
  seen.add(normalized)
  regex=bool(ORIGINAL.search(line));regex_matches+=int(regex)
  category=classify_key(key)
  if category is None and regex:category='nonproxy_regex_matching'
  if category is not None:counts[category]['empty' if value=='' else 'literal_DIRECT' if value=='DIRECT' else 'other_nonempty']+=1
 result.update(status='observed_configuration_categories_only',reason='read_only_result_not_historical_proof',strict_parser='complete',categories=counts,original_regex_matching_lines=regex_matches)
 return result
def run_bounded(argv,env,timeout=15):
 data=[bytearray(),bytearray()];p=None;sel=None
 try:
  p=subprocess.Popen(argv,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
  sel=selectors.DefaultSelector();sel.register(p.stdout,selectors.EVENT_READ,0);sel.register(p.stderr,selectors.EVENT_READ,1)
  stop=time.monotonic()+timeout
  while sel.get_map():
   remaining=stop-time.monotonic()
   if remaining<=0:return {'failure':'timeout'}
   for key,_ in sel.select(min(.2,remaining)):
    b=os.read(key.fileobj.fileno(),16384)
    if not b:sel.unregister(key.fileobj);continue
    if sum(map(len,data))+len(b)>CAP:return {'failure':'output_bound'}
    data[key.data].extend(b)
  try:rc=p.wait(timeout=max(.1,stop-time.monotonic()))
  except subprocess.TimeoutExpired:return {'failure':'timeout'}
  return {'result':analyse(bytes(data[0]),bytes(data[1]),rc)}
 except OSError as e:return {'failure':'command_os_error','errno':e.errno if isinstance(e.errno,int) and 0<=e.errno<=4096 else None}
 except Exception:return {'failure':'command_inconclusive'}
 finally:
  if sel is not None:sel.close()
  if p is not None:
   p.stdout.close();p.stderr.close()
   if p.poll() is None:
    os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=5)
def check_namespace(host):
 if os.readlink('/proc/self/ns/net')==host:raise ValueError('namespace_not_distinct')
 interfaces=[l.split(':',1)[0].strip() for l in Path('/proc/self/net/dev').read_text().splitlines()[2:]]
 if interfaces!=['lo']:raise ValueError('namespace_not_loopback_only')
 if any(l.strip() and l.split()[0]!='lo' for l in Path('/proc/self/net/route').read_text().splitlines()[1:]):raise ValueError('namespace_nonloopback_route')
 if any(l.strip() and l.split()[-1]!='lo' for l in Path('/proc/self/net/ipv6_route').read_text().splitlines()):raise ValueError('namespace_nonloopback_route')
def main():
 if len(sys.argv)!=3 or os.geteuid()!=0:raise SystemExit(2)
 out=Path(sys.argv[1]);host=sys.argv[2]
 if out.exists() or not out.parent.is_dir() or out.parent.parent!=Path('/var/tmp') or not out.parent.name.startswith('ec05-apt-read-'):raise SystemExit(2)
 try:
  check_namespace(host)
  with tempfile.TemporaryDirectory(prefix='ec05-apt-config-observer-',dir=out.parent) as temp:
   home=Path(temp)/'private-home';scratch=Path(temp)/'private-tmp';home.mkdir(mode=0o700);scratch.mkdir(mode=0o700)
   env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','HOME':str(home),'TMPDIR':str(scratch),'LC_ALL':'C','DEBIAN_FRONTEND':'noninteractive'}
   r=run_bounded(['/usr/bin/apt-config','dump'],env)
  if 'result' in r:payload=r['result']
  else:payload={'schema':'ec05-apt-config-categories-v1','scope':'read_only_configuration_diagnostic','status':'inconclusive','reason':r['failure'],'command_errno':r.get('errno'),'raw_output_exported':False,'raw_output_hashed':False,'authority':'none','gate_effect':'none','retry_allowed':False}
  payload['direct_ip_namespace_observed']=True;payload['absolute_ipc_isolation_claim']=False
 except Exception:payload={'schema':'ec05-apt-config-categories-v1','status':'inconclusive','reason':'namespace_or_controller_unqualified','raw_output_exported':False,'raw_output_hashed':False,'authority':'none','gate_effect':'none','retry_allowed':False}
 # Exclusive create; no raw data persisted.
 with out.open('x') as f:json.dump(payload,f,sort_keys=True);f.write('\n')
 if payload['status']!='observed_configuration_categories_only':raise SystemExit(2)
if __name__=='__main__':
 try:main()
 except Exception:raise SystemExit(2)
