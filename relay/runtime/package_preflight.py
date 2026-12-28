"""Offline parser only. No package manager execution, network, or authority."""
import hashlib,json,re
class Blocked(ValueError):pass
PIN='8529389838f5a7dacc5226f2f2259ca3d35e4d18782717b3d0fd13b441b4c0cf'
ALREADY={'xvfb':('2:21.1.12-1ubuntu1.9','amd64'),'fonts-dejavu':('2.37-8','all'),'python3-gi':('3.48.2-1','amd64')}
NAME=r'[a-z0-9][a-z0-9+.-]{0,127}'
VER=r'[0-9][A-Za-z0-9.+:~_-]{0,127}'
ARCH=r'[a-z0-9][a-z0-9-]{0,31}'
def need(ok,reason):
 if not ok:raise Blocked(reason)
def matches(text,pattern):return type(text) is str and re.fullmatch(pattern,text) is not None
def load_historical(raw):
 need(type(raw) is bytes and len(raw)==68834 and hashlib.sha256(raw).hexdigest()==PIN,'historical_pin')
 d=json.loads(raw)
 need(set(d)=={'schema_version','source','scope','count','packages'} and d['schema_version']==1 and d['count']==263 and type(d['packages']) is list and len(d['packages'])==263,'historical_shape')
 out={}
 for r in d['packages']:
  need(set(r)=={'origin','suite','index_arch','package','arch','version','reported_size'} and r['origin']=='http://azure.archive.ubuntu.com/ubuntu' and r['suite'] in {'noble/main','noble/universe','noble-updates/main','noble-updates/universe'} and r['index_arch']=='amd64','historical_origin')
  n,v,a=r['package'],r['version'],r['arch'];need(matches(n,NAME) and matches(v,VER) and a in {'all','amd64'} and n not in out,'historical_package')
  out[n]=(v,a)
 need(len(out)==263,'historical_count');return out
def parse_inventory(text):
 # Preserve residual rc entries too, reject any partial/pending state.
 need(type(text) is str and 0<len(text.encode())<=2*1024*1024 and text.endswith('\n'),'inventory_bound')
 rows={}
 for line in text.splitlines():
  parts=line.split('\t');need(len(parts)==4,'inventory_fields');n,a,v,s=parts
  need(matches(n,NAME) and matches(a,ARCH) and matches(v,VER) and s in {'ii ','rc '} and (n,a) not in rows,'inventory_entry');rows[n,a]=(v,s)
 return rows
def check_already(before):
 for n,(v,a) in ALREADY.items():need(before.get((n,a))==(v,'ii '),'historical_already_installed')
SUM=re.compile(r'([0-9]+) upgraded, ([0-9]+) newly installed, ([0-9]+) to remove and ([0-9]+) not upgraded\.')
ACT=re.compile(rf'(Inst|Conf) ({NAME})(?::({ARCH}))?(?: \[({VER})\])? \(({VER}) [^()\r\n]+? \[({ARCH})\]\)')
def check_simulation(text,expected,before,*,upgrades=6,new=257):
 need(type(text) is str and 0<len(text.encode())<=512*1024 and text.endswith('\n'),'simulation_bound')
 inst={};conf={};summary=None;upgrade_count=0;new_count=0
 for line in text.splitlines():
  m=SUM.fullmatch(line)
  if m:
   need(summary is None,'simulation_duplicate_summary');summary=tuple(map(int,m.groups()));continue
  if re.match(r'^\s*(?:W:|E:|Err:|Remv\b|Purg\b)',line):raise Blocked('simulation_warning_or_removal')
  if not re.match(r'^\s*(?:Inst|Conf)\b',line):continue
  m=ACT.fullmatch(line);need(m is not None,'simulation_malformed_action');action,n,qualified,old,v,a=m.groups()
  need(expected.get(n)==(v,a) and (qualified is None or qualified==a),'simulation_wrong_package_version_arch')
  if action=='Inst':
   need(n not in inst,'simulation_duplicate_inst')
   previous=before.get((n,a));installed=previous is not None and previous[1]=='ii '
   if installed:
    need(old==previous[0] and old!=v,'simulation_old_version');upgrade_count+=1
   else:
    need(old is None,'simulation_unexpected_upgrade');new_count+=1
   inst[n]=(v,a)
  else:
   need(old is None and n in inst and n not in conf,'simulation_invalid_conf');conf[n]=(v,a)
 need(summary is not None and summary[:3]==(upgrades,new,0) and upgrade_count==upgrades and new_count==new and inst==expected and conf==expected,'simulation_closure')
 return dict(upgrades=upgrades,new=new,removed=0,packages=len(expected))
def check_post(before,after,expected):
 predicted=dict(before)
 for n,(v,a) in expected.items():predicted[n,a]=(v,'ii ')
 need(after==predicted,'post_inventory_delta');return dict(installed_targets=len(expected),unexpected_delta=0)
