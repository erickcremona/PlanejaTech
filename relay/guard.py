"""Materialize exact public-only Git blobs, no product code or network."""
import hashlib,json,os,subprocess,datetime,sys,re
from pathlib import Path
REPO='erickcremona/PlanejaTech';REF='refs/heads/dot/ec05-windows-startup-metadata-once';WORKFLOW='.github/workflows/ec05-windows-startup-metadata-once.yml'
FILES={WORKFLOW,'relay/guard.py','relay/startup_metadata.cpp','relay/run_startup.py','relay/contract.py'};MAN='relay/manifest.json';TRIGGER='relay/trigger.json'
class Block(Exception):pass
def need(b):
 if not b:raise Block()
def readjson(b):
 def strict(pairs):
  v={}
  for k,x in pairs:
   need(k not in v);v[k]=x
  return v
 need(len(b)<=65536);return json.loads(b,object_pairs_hook=strict)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):
 q=subprocess.run(['git',*args],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15,check=True)
 need(len(q.stdout)<=131072 and len(q.stderr)<=65536);return q.stdout
def exact(v,keys):need(type(v) is dict and set(v)==set(keys))
def utc(z):
 need(type(z) is str and z.endswith('Z'))
 return datetime.datetime.fromisoformat(z[:-1]+'+00:00')
def run():
 e=os.environ;head=e.get('GITHUB_SHA');need(re.fullmatch(r'[0-9a-f]{40}',head or '') is not None)
 need(e.get('GITHUB_REPOSITORY')==REPO and e.get('GITHUB_REPOSITORY_ID')=='1507899748' and e.get('GITHUB_REPOSITORY_OWNER_ID')=='59920435')
 need(e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('GITHUB_EVENT_NAME')=='push' and e.get('GITHUB_REF')==REF and e.get('GITHUB_RUN_ATTEMPT')=='1' and e.get('GITHUB_WORKFLOW_SHA')==head and e.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WORKFLOW+'@'+REF)
 need(e.get('GITHUB_JOB')=='startup_only' and re.fullmatch('[1-9][0-9]{0,19}',e.get('GITHUB_RUN_ID','')) is not None)
 event=readjson(Path(e['GITHUB_EVENT_PATH']).read_bytes());r=event['repository'];need(r['id']==1507899748 and r['owner']['id']==59920435 and r['full_name']==REPO and r['private'] is False and event['created'] is True and event['deleted'] is False and event['before']=='0'*40 and event['after']==head and event['ref']==REF)
 need(git('rev-parse','HEAD').strip().decode()==head)
 tree={}
 for raw in git('ls-tree','-r','-z','--full-tree','HEAD').split(b'\0'):
  if not raw:continue
  meta,name=raw.split(b'\t',1);mode,kind,oid=meta.decode().split();path=name.decode();need(mode=='100644' and kind=='blob' and path not in tree);tree[path]=oid
 need(set(tree)==FILES|{MAN,TRIGGER})
 data={}
 for p,h in tree.items():
  b=git('cat-file','blob',h);need(hashlib.sha1(b'blob '+str(len(b)).encode()+b'\x00'+b).hexdigest()==h);data[p]=b
 tr=readjson(data[TRIGGER]);exact(tr,{'schema','scope','parent','manifest_sha256','nonce','issued_at','expires_at'})
 need(tr['schema']=='windows-startup-metadata-trigger-v1' and tr['scope']=='synthetic_startup_metadata_only' and re.fullmatch('[a-f0-9]{64}',tr['nonce']) is not None and sha(data[MAN])==tr['manifest_sha256'])
 now=datetime.datetime.now(datetime.timezone.utc);a=utc(tr['issued_at']);b=utc(tr['expires_at']);need(a<=now<=b and 0<(b-a).total_seconds()<=1800)
 need(git('rev-list','--parents','-n','1','HEAD').decode().strip().split()==[head,tr['parent']])
 need(git('diff-tree','--no-commit-id','--name-status','--no-renames','-r',tr['parent'],'HEAD')==b'A\trelay/trigger.json\n')
 man=readjson(data[MAN]);exact(man,FILES);need(all(sha(data[p])==v for p,v in man.items()))
 tmp=Path(e['RUNNER_TEMP']).resolve(strict=True)/'ec05-windows-startup-metadata-once';tmp.mkdir(exist_ok=False)
 for p in ['relay/startup_metadata.cpp','relay/run_startup.py','relay/contract.py']:
  with (tmp/Path(p).name).open('xb') as f:f.write(data[p])
 proof={'schema':'windows-startup-metadata-guard-v1','head':head,'run_id':int(e['GITHUB_RUN_ID']),'attempt':1,'nonce':tr['nonce'],'issued_at':tr['issued_at'],'expires_at':tr['expires_at'],'trigger_sha256':sha(data[TRIGGER]),'manifest_sha256':sha(data[MAN]),'source_sha256':sha(data['relay/startup_metadata.cpp']),'runner_sha256':sha(data['relay/run_startup.py']),'contract_sha256':sha(data['relay/contract.py']),'scope':'synthetic_startup_metadata_only','gate_effect':'none'}
 (tmp/'guard.json').write_text(json.dumps(proof,sort_keys=True,separators=(',',':'))+'\n',encoding='utf-8')
if __name__=='__main__':
 try:run()
 except BaseException:print('observer_guard_blocked',file=sys.stderr);sys.exit(2)
