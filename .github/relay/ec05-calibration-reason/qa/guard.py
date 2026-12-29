"""Closed one-use push-B guard, local synthetic tests; actual runner identity must match."""
import hashlib,json,os,re,sys,time,pathlib,stat
REPO='erickcremona/PlanejaTech'; REF='refs/heads/dot/ec05-calibration-reason-20261229'; ACTOR='erickcremona'
WORKFLOW=REPO+'/.github/workflows/ec05-calibration-reason.yml@'+REF
FILES={'fixtures/control-0.mkv','qa/calibration_contract.py','qa/capture_controls.py','qa/diagnostic.py','qa/guard.py','qa/oracle.py','qa/owned_groups.py','qa/prepare-apt.sh','qa/report_reason.py','qa/run-calibration.sh','qa/test_calibration_contract.py','qa/test_diagnostic.py','qa/test_guard.py','qa/test_oracle.py','qa/test_owned_groups.py','qa/test_report_reason.py'}
def require(x):
    if not x:raise ValueError('qualification_guard_blocked')
def H(b):return hashlib.sha256(b).hexdigest()
def check(env,event,m,now,os_release):
    require(set(m)=={'repo','ref','actor','workflow','nonce','issued','expires','imageVersion','files','scope'})
    require(m['scope']=='calibration_reason_only' and type(m['issued']) is int and type(m['expires']) is int and type(now) is int and m['repo']==REPO and m['ref']==REF and m['actor']==ACTOR and m['workflow']==WORKFLOW and re.fullmatch('[0-9a-f]{32}',m['nonce']) and m['issued']<=now<m['expires'] and 0<m['expires']-m['issued']<=1800 and m['imageVersion']=='20261129.29.1')
    require(type(m['files']) is dict and set(m['files'])==FILES and all(re.fullmatch('[0-9a-f]{64}',v) for v in m['files'].values()))
    exact={'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':REPO,'GITHUB_REPOSITORY_OWNER':ACTOR,'GITHUB_ACTOR':ACTOR,'GITHUB_TRIGGERING_ACTOR':ACTOR,'GITHUB_REF':REF,'GITHUB_EVENT_NAME':'push','GITHUB_RUN_ATTEMPT':'1','GITHUB_WORKFLOW_REF':WORKFLOW,'RUNNER_OS':'Linux','RUNNER_ARCH':'X64','RUNNER_ENVIRONMENT':'github-hosted','ImageOS':'ubuntu24','ImageVersion':m['imageVersion']}
    require(all(env.get(k)==v for k,v in exact.items()))
    require(os_release.get('ID')=='ubuntu' and os_release.get('VERSION_ID')=='24.04')
    repo=event.get('repository',{});require(repo.get('full_name')==REPO and repo.get('owner',{}).get('login')==ACTOR and repo.get('private') is False and repo.get('visibility')=='public')
    sha=env.get('GITHUB_SHA','');require(re.fullmatch('[0-9a-f]{40}',sha) and event.get('after')==sha and event.get('head_commit',{}).get('id')==sha)
    require(event.get('sender',{}).get('login')==ACTOR and event.get('ref')==REF and event.get('created') is True and event.get('deleted') is False and event.get('forced') is False and event.get('before')=='0'*40)
def private_file(base,name,limit):
    p=base/name
    require(p.is_file() and not p.is_symlink() and p.resolve()==p.absolute() and p.stat().st_nlink==1 and p.stat().st_size<=limit)
    return p.read_bytes()
def main():
    base=pathlib.Path(__file__).resolve().parents[1];raw=private_file(base,'manifest.json',64*1024);require(H(raw)==os.environ.get('QUAL_MANIFEST_SHA'))
    m=json.loads(raw);event=pathlib.Path(os.environ['GITHUB_EVENT_PATH']);require(event.stat().st_size<2*1024*1024)
    osr=dict((k,v.strip('"')) for k,v in (x.split('=',1) for x in pathlib.Path('/etc/os-release').read_text().splitlines() if '=' in x))
    check(os.environ,json.loads(event.read_text()),m,int(time.time()),osr)
    # Closed relay inventory; no extra executable/fixture in these paths.
    require({str(p.relative_to(base)) for sub in ('qa','fixtures') for p in (base/sub).rglob('*') if not p.is_dir()}==FILES)
    for n,h in m['files'].items():require(H(private_file(base,n,2*1024*1024))==h)
    print(json.dumps({'guard':'passed','nonce':m['nonce'],'manifestSha256':H(raw),'imageVersion':m['imageVersion'],'scope':'calibration_reason_only'}))
if __name__=='__main__':
    try:main()
    except Exception:raise SystemExit('qualification_guard_blocked')
