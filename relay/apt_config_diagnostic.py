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
# Ubuntu Noble apt.conf(5), apt-transport-http(1), apt-transport-https(1).
# Fixed metadata labels, not host keys; no nontransport harmless ID is
# established from the exact source version. Unknown always remains deny.
SCOPES=('direct_acquire','binary_apt','binary_apt_get','binary_apt_helper','binary_apt_config','binary_other','other_namespace')
KINDS=('generic_proxy','generic_proxy_subkey_unqualified','http_global','http_host','https_global','https_host','ftp_global','ftp_host','http_auto_detect','https_auto_detect','legacy_autodetect_unqualified','transport_other_unqualified','unknown_acquire_proxy_key','unknown_binary_proxy_key','unknown_other_proxy_key','nonproxy_regex_matching')
CATEGORY_IDS=tuple(scope+'__'+kind for scope in SCOPES for kind in KINDS)
VALUES=('empty','literal_DIRECT','other_nonempty')
SAFE_HARMLESS_IDS=()
APT_EXPECTED='2.8.4ubuntu0.1'
BINARY_SCOPES={'apt':'binary_apt','apt-get':'binary_apt_get','apt-helper':'binary_apt_helper','apt-config':'binary_apt_config'}
def scope_key(key):
 k=key.lower();parts=k.split('::')
 if parts[0]=='binary':
  return BINARY_SCOPES.get(parts[1] if len(parts)>1 else '', 'binary_other'),'::'.join(parts[2:])
 return ('direct_acquire' if parts[0]=='acquire' else 'other_namespace'),k
def classify_key(key,regex_match=False):
 scope,k=scope_key(key)
 if 'proxy' not in key.lower():
  return scope+'__nonproxy_regex_matching' if regex_match else None
 if k=='acquire::proxy':kind='generic_proxy'
 elif k.startswith('acquire::proxy::'):kind='generic_proxy_subkey_unqualified'
 elif k.startswith('acquire::'):
  parts=k.split('::')
  protocol=parts[1] if len(parts)>=2 else ''
  base=parts[2] if len(parts)>=3 else ''
  if base=='proxy' and protocol in ('http','https','ftp') and len(parts)==3:kind=protocol+'_global'
  elif base=='proxy' and protocol in ('http','https','ftp') and len(parts)==4 and re.fullmatch(r'[a-z0-9][a-z0-9.-]{0,252}',parts[3]):kind=protocol+'_host'
  elif base=='proxy-auto-detect' and protocol in ('http','https') and len(parts)==3:kind=protocol+'_auto_detect'
  elif base=='proxyautodetect':kind='legacy_autodetect_unqualified'
  elif protocol not in ('http','https','ftp') and base in ('proxy','proxy-auto-detect','proxyautodetect'):kind='transport_other_unqualified'
  else:kind='unknown_acquire_proxy_key'
 elif scope.startswith('binary_'):kind='unknown_binary_proxy_key'
 else:kind='unknown_other_proxy_key'
 return scope+'__'+kind
def direct_review_candidate(counts,stderr,matched,regex_matches):
 # Only a single literal DIRECT on a documented exact global or host option
 # in a known scope can be surfaced for independent LOCAL review. It does
 # not establish permission to change configuration or execute a reader.
 known={s+'__'+p+'_'+k for s in SCOPES[:5] for p in ('http','https','ftp') for k in ('global','host')}
 nonzero=[(category,value,n) for category,r in counts.items() for value,n in r.items() if n]
 return bool(not stderr and matched and regex_matches==1 and len(nonzero)==1 and nonzero[0][0] in known and nonzero[0][1]=='literal_DIRECT' and nonzero[0][2]==1)
def analyse(stdout,stderr,exit_code):
 result={'schema':'ec05-apt-config-refined-categories-v1','scope':'refined_read_only_configuration_diagnostic','status':'inconclusive','reason':'metadata_invalid','command_exit':exit_code if type(exit_code) is int and -128<=exit_code<=255 else None,'stderr_nonempty':None,'stderr_nonempty_bytes':None,'original_regex_match':None,'original_predicate_would_deny':None,'strict_parser':'not_evaluated','categories':None,'known_harmless_option_ids':[],'conditional_local_review_candidate':False,'local_policy_correction_eligible':False,'policy_status':'deny_preserved',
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
 counts={k:{v:0 for v in VALUES} for k in CATEGORY_IDS};seen=set();lines=0;regex_matches=0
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
  category=classify_key(key,regex)
  if category is not None:counts[category]['empty' if value=='' else 'literal_DIRECT' if value=='DIRECT' else 'other_nonempty']+=1
 result.update(status='observed_refined_categories_only',reason='read_only_result_not_historical_proof',strict_parser='complete',categories=counts,original_regex_matching_lines=regex_matches,conditional_local_review_candidate=direct_review_candidate(counts,result['stderr_nonempty'],matched,regex_matches))
 return result
def capture_bounded(argv,env,timeout=15,cap=CAP):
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
    if sum(map(len,data))+len(b)>cap:return {'failure':'output_bound'}
    data[key.data].extend(b)
  try:rc=p.wait(timeout=max(.1,stop-time.monotonic()))
  except subprocess.TimeoutExpired:return {'failure':'timeout'}
  return {'stdout':bytes(data[0]),'stderr':bytes(data[1]),'exit':rc}
 except OSError as e:return {'failure':'command_os_error','errno':e.errno if isinstance(e.errno,int) and 0<=e.errno<=4096 else None}
 except Exception:return {'failure':'command_inconclusive'}
 finally:
  if sel is not None:sel.close()
  if p is not None:
   p.stdout.close();p.stderr.close()
   if p.poll() is None:
    os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=5)
def exact_version_result(data):
 if not isinstance(data,dict) or data.get('exit')!=0 or data.get('stderr')!=b'':return False
 raw=data.get('stdout')
 if not isinstance(raw,bytes) or len(raw)>4096:return False
 return sorted(raw.splitlines())==sorted([b'apt\t'+APT_EXPECTED.encode(),b'libapt-pkg6.0t64\t'+APT_EXPECTED.encode()])
def verify_versions(env):
 # Read-only fixed installed package metadata; no package manager mutation.
 data=capture_bounded(['/usr/bin/dpkg-query','-W','-f=${Package}\t${Version}\n','apt','libapt-pkg6.0t64'],env,5,4096)
 return exact_version_result(data)
def run_bounded(argv,env):
 d=capture_bounded(argv,env)
 if 'failure' in d:return d
 return {'result':analyse(d['stdout'],d['stderr'],d['exit'])}
def check_namespace(host):
 if os.readlink('/proc/self/ns/net')==host:raise ValueError('namespace_not_distinct')
 interfaces=[l.split(':',1)[0].strip() for l in Path('/proc/self/net/dev').read_text().splitlines()[2:]]
 if interfaces!=['lo']:raise ValueError('namespace_not_loopback_only')
 if any(l.strip() and l.split()[0]!='lo' for l in Path('/proc/self/net/route').read_text().splitlines()[1:]):raise ValueError('namespace_nonloopback_route')
 if any(l.strip() and l.split()[-1]!='lo' for l in Path('/proc/self/net/ipv6_route').read_text().splitlines()):raise ValueError('namespace_nonloopback_route')
def main():
 if len(sys.argv)!=3 or os.geteuid()!=0:raise SystemExit(2)
 out=Path(sys.argv[1]);host=sys.argv[2]
 if out.exists() or not out.parent.is_dir() or out.parent.parent!=Path('/var/tmp') or not out.parent.name.startswith('ec05-apt-refined-read-'):raise SystemExit(2)
 try:
  check_namespace(host)
  with tempfile.TemporaryDirectory(prefix='ec05-apt-config-observer-',dir=out.parent) as temp:
   home=Path(temp)/'private-home';scratch=Path(temp)/'private-tmp';home.mkdir(mode=0o700);scratch.mkdir(mode=0o700)
   env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','HOME':str(home),'TMPDIR':str(scratch),'LC_ALL':'C','DEBIAN_FRONTEND':'noninteractive'}
   version_match=verify_versions(env)
   r=run_bounded(['/usr/bin/apt-config','dump'],env) if version_match else {'failure':'apt_version_unqualified'}
  if 'result' in r:payload=r['result']
  else:payload={'schema':'ec05-apt-config-refined-categories-v1','scope':'refined_read_only_configuration_diagnostic','status':'inconclusive','reason':r['failure'],'command_errno':r.get('errno'),'raw_output_exported':False,'raw_output_hashed':False,'authority':'none','gate_effect':'none','retry_allowed':False}
  payload['apt_expected_version']=APT_EXPECTED;payload['apt_version_match']=version_match
  payload['direct_ip_namespace_observed']=True;payload['absolute_ipc_isolation_claim']=False
 except Exception:payload={'schema':'ec05-apt-config-refined-categories-v1','status':'inconclusive','reason':'namespace_or_controller_unqualified','raw_output_exported':False,'raw_output_hashed':False,'authority':'none','gate_effect':'none','retry_allowed':False}
 # Exclusive create; no raw data persisted.
 with out.open('x') as f:json.dump(payload,f,sort_keys=True);f.write('\n')
 if payload['status']!='observed_refined_categories_only':raise SystemExit(2)
if __name__=='__main__':
 try:main()
 except Exception:raise SystemExit(2)
