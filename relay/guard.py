"""Read-only declaration checks: external approval reservation remains required."""
import os,json,re,subprocess,sys,hashlib
from pathlib import Path
BRANCH='refs/heads/dot/ec05-global12-proof-once'
REPO='erickcremona/PlanejaTech'
TRIGGER='relay/one-use-trigger.json'
RESERVATION='ec05-global12-proof-once-20261228'
RUNTIME='6a089e046b2a8a1e4c00e641446663966926cf07b10af145bae033f470fc3ce7'
WRAPPER='2bdaed41b1d380c3fe24921d7d37df97136c27074e4ed4844d316cbd66d9a502'
def require(ok,msg):
 if not ok:raise ValueError(msg)
def no_proxy(env):
 require(not any(k.lower().endswith('_proxy') and v for k,v in env.items()),'proxy_policy_unqualified')
 require(not any(env.get(k) for k in ('APT_CONFIG','SSL_CERT_FILE','SSL_CERT_DIR','CURL_CA_BUNDLE','REQUESTS_CA_BUNDLE','LD_PRELOAD')),'custom_runtime_policy_unqualified')
def sha40(s):return isinstance(s,str) and bool(re.fullmatch('[a-f0-9]{40}',s)) and s!='0'*40
def event_contract(e,env,trigger,diff,parent,relay_sha):
 no_proxy(env)
 required={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','ImageOS':'ubuntu24','ImageVersion':'20261129.29.1','GITHUB_RUN_ATTEMPT':'1','GITHUB_REPOSITORY':REPO,'GITHUB_REF':BRANCH,'GITHUB_EVENT_NAME':'push','GITHUB_JOB':'ec05_global12'}
 require(all(env.get(k)==v for k,v in required.items()),'runner_or_event_identity')
 before=e.get('before');after=e.get('after');repo=e.get('repository',{})
 require(before=='0'*40 and sha40(parent) and sha40(after) and parent!=after==env.get('GITHUB_SHA') and e.get('ref')==BRANCH and e.get('created') is True and e.get('deleted') is False and e.get('forced') is False,'non_single_push')
 require(repo.get('full_name')==REPO and repo.get('private') is False,'public_repo_identity')
 require(diff==['A\t'+TRIGGER],'non_unique_trigger_delta')
 require(trigger=={'reservation':RESERVATION,'parent':parent,'relay_manifest_sha256':relay_sha,'runtime_manifest_sha256':RUNTIME,'wrapper_manifest_sha256':WRAPPER,'attempt':1},'trigger_binding')
 require(re.fullmatch('[0-9]+',env.get('GITHUB_RUN_ID','')) is not None,'run_id')
 return {'reservation':RESERVATION,'event_before':before,'parent':parent,'after':after,'run_id':env['GITHUB_RUN_ID'],'attempt':1,'job':env['GITHUB_JOB'],'relay_manifest_sha256':relay_sha,'authority':'none','external_reservation_required':True,'provisioner_expected':'20261111.635','provisioner_observed':None,'provisioner_gate':'pending_official_same_numeric_job_log_after_run','provisioner_qualified':False,'image_os_observed':env['ImageOS'],'image_version_observed':env['ImageVersion'],'retry_allowed':False}
def main():
 require(len(sys.argv)==3 and re.fullmatch('[a-f0-9]{64}',sys.argv[1]),'guard_args')
 relay_sha=sys.argv[1];proof_path=Path(sys.argv[2]);require(not proof_path.exists(),'guard_output_existing')
 root=Path.cwd();require(hashlib.sha256((root/'relay/RELAY-SHA256SUMS').read_bytes()).hexdigest()==relay_sha,'relay_manifest')
 def git(*args):return subprocess.check_output(['/usr/bin/git',*args],timeout=10,text=True).strip()
 require(git('rev-parse','HEAD')==os.environ.get('GITHUB_SHA'),'checkout_head')
 require(len(git('rev-list','--parents','-n','1','HEAD').split())==2,'single_parent')
 parent=git('rev-parse','HEAD^');diff=git('diff','--name-status','--no-renames',parent,'HEAD').splitlines()
 require(git('ls-tree','-r','--name-only','HEAD','.github/workflows').splitlines()==['.github/workflows/ec05-global12-once.yml'],'other_workflows')
 p=Path(os.environ['GITHUB_EVENT_PATH']);require(p.stat().st_size<=4*1024*1024,'event_bound')
 t=root/TRIGGER;require(t.stat().st_size<=4096 and not t.is_symlink(),'trigger_bound')
 result=event_contract(json.loads(p.read_bytes()),os.environ,json.loads(t.read_bytes()),diff,parent,relay_sha)
 proof_path.write_text(json.dumps(result,sort_keys=True)+'\n')
if __name__=='__main__':main()
