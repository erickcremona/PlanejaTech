"""Standalone read-only diagnostic relay guard; no authority/new test claim."""
import os,json,re,sys,hashlib,subprocess
from pathlib import Path
BRANCH='refs/heads/dot/ec05-apt-config-refined-once'
REPO='erickcremona/PlanejaTech'
TRIGGER='relay/one-use-trigger.json'
RESERVATION='ec05-apt-config-refined-once-20261228'
ORIGINAL_RUN='52399076503'
PRIOR_DIAG_RUN='52400933432'
def require(ok,msg):
 if not ok:raise ValueError(msg)
def policy(env):
 return {'inherited_proxy_present':any(k.lower().endswith('_proxy') and bool(v) for k,v in env.items()),'custom_runtime_policy_present':any(bool(env.get(k)) for k in ('APT_CONFIG','SSL_CERT_FILE','SSL_CERT_DIR','CURL_CA_BUNDLE','REQUESTS_CA_BUNDLE','LD_PRELOAD'))}
def sha40(s):return isinstance(s,str) and bool(re.fullmatch('[a-f0-9]{40}',s)) and s!='0'*40
def contract(e,env,trigger,diff,parent,manifest):
 expected={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','ImageOS':'ubuntu24','ImageVersion':'20261129.29.1','GITHUB_RUN_ATTEMPT':'1','GITHUB_REPOSITORY':REPO,'GITHUB_REF':BRANCH,'GITHUB_EVENT_NAME':'push','GITHUB_JOB':'ec05_apt_config_refined'}
 require(all(env.get(k)==v for k,v in expected.items()),'runner_identity')
 before=e.get('before');after=e.get('after');repo=e.get('repository',{})
 require(before=='0'*40 and sha40(parent) and sha40(after) and parent!=after==env.get('GITHUB_SHA') and e.get('ref')==BRANCH and e.get('created') is True and e.get('deleted') is False and e.get('forced') is False,'not_unique_branch_create')
 require(repo.get('full_name')==REPO and repo.get('private') is False,'public_repo_identity')
 require(diff==['A\t'+TRIGGER],'not_unique_trigger_delta')
 require(trigger=={'reservation':RESERVATION,'parent':parent,'relay_manifest_sha256':manifest,'attempt':1,'scope':'apt-config-dump-refined-read-only','historical_r5_run_id':ORIGINAL_RUN,'prior_readonly_run_id':PRIOR_DIAG_RUN},'trigger_binding')
 require(re.fullmatch('[0-9]+',env.get('GITHUB_RUN_ID','')) is not None,'run_id')
 p=policy(env)
 return {'schema':'ec05-read-only-guard-v1','status':'blocked_inherited_policy' if any(p.values()) else 'trigger_and_runner_metadata_match','scope':'apt-config-dump-refined-read-only','reservation':RESERVATION,'parent':parent,'head_sha':after,'relay_manifest_sha256':manifest,'run_id':env['GITHUB_RUN_ID'],'attempt':1,'job_key':env['GITHUB_JOB'],'repository':REPO,'ref':BRANCH,'image_os_observed':env['ImageOS'],'image_version_observed':env['ImageVersion'],'provisioner_expected':'20261111.635','provisioner_observed':None,'numeric_job_id':None,'official_setup_log_verification_required':True,'historical_r5_run_id':ORIGINAL_RUN,'prior_readonly_run_id':PRIOR_DIAG_RUN,'historical_cause_proven':False,'authority':'none','gate_effect':'none','retry_allowed':False,**p}
def main():
 require(len(sys.argv)==3 and re.fullmatch('[a-f0-9]{64}',sys.argv[1]),'guard_args')
 digest=sys.argv[1];out=Path(sys.argv[2]);require(not out.exists(),'guard_existing')
 root=Path.cwd();require(hashlib.sha256((root/'relay/RELAY-SHA256SUMS').read_bytes()).hexdigest()==digest,'manifest')
 def git(*args):return subprocess.check_output(['/usr/bin/git',*args],timeout=10,text=True,stderr=subprocess.DEVNULL).strip()
 require(git('rev-parse','HEAD')==os.environ.get('GITHUB_SHA') and len(git('rev-list','--parents','-n','1','HEAD').split())==2,'checkout_identity')
 parent=git('rev-parse','HEAD^');diff=git('diff','--name-status','--no-renames',parent,'HEAD').splitlines()
 require(git('ls-tree','-r','--name-only','HEAD','.github/workflows').splitlines()==['.github/workflows/ec05-apt-config-refined-once.yml'],'other_workflows')
 ep=Path(os.environ['GITHUB_EVENT_PATH']);tp=root/TRIGGER
 require(ep.stat().st_size<=4*1024**2 and tp.stat().st_size<=4096 and not tp.is_symlink(),'input_bound')
 r=contract(json.loads(ep.read_bytes()),os.environ,json.loads(tp.read_bytes()),diff,parent,digest)
 out.write_text(json.dumps(r,sort_keys=True)+'\n')
 if r['status']!='trigger_and_runner_metadata_match':raise SystemExit(2)
if __name__=='__main__':
 try:main()
 except Exception:raise SystemExit(2)
