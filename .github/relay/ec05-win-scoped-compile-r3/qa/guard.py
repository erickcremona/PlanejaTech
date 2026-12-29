"""Closed one-use push-B guard, local synthetic tests; actual runner identity must match."""
import hashlib,json,os,re,sys,time,pathlib,stat
REPO='erickcremona/PlanejaTech'; REF='refs/heads/dot/ec05-win-scoped-compile-r3-20261229'; ACTOR='erickcremona'
WORKFLOW=REPO+'/.github/workflows/ec05-win-scoped-compile-r3.yml@'+REF
FILES={'native/Build-Preflight.cmd.proposed','native/Run-Preflight.cmd.proposed','native/preflight.cpp','native/preflight.manifest','qa/compile_contract.py','qa/compile_only.py','qa/guard.py','qa/oracle.py','qa/owned_win_job.py','qa/test_compile_only.py','qa/test_guard.py','qa/test_oracle.py','qa/test_windows_contract.py','qa/windows_contract.py'}
def require(x):
    if not x:raise ValueError('qualification_guard_blocked')
def H(b):return hashlib.sha256(b).hexdigest()
def check(env,event,m,now,os_release):
    require(set(m)=={'repo','ref','actor','workflow','nonce','issued','expires','imageVersion','files','scope'})
    require(m['scope']=='compile_only' and type(m['issued']) is int and type(m['expires']) is int and type(now) is int and m['repo']==REPO and m['ref']==REF and m['actor']==ACTOR and m['workflow']==WORKFLOW and re.fullmatch('[0-9a-f]{32}',m['nonce']) and m['issued']<=now<m['expires'] and 0<m['expires']-m['issued']<=1200 and m['imageVersion']=='20261213.340.1')
    require(type(m['files']) is dict and set(m['files'])==FILES and all(re.fullmatch('[0-9a-f]{64}',v) for v in m['files'].values()))
    exact={'GITHUB_ACTIONS':'true','GITHUB_REPOSITORY':REPO,'GITHUB_REPOSITORY_OWNER':ACTOR,'GITHUB_ACTOR':ACTOR,'GITHUB_TRIGGERING_ACTOR':ACTOR,'GITHUB_REF':REF,'GITHUB_EVENT_NAME':'push','GITHUB_RUN_ATTEMPT':'1','GITHUB_WORKFLOW_REF':WORKFLOW,'RUNNER_OS':'Windows','RUNNER_ARCH':'X64','RUNNER_ENVIRONMENT':'github-hosted','ImageOS':'win25-vs2026','ImageVersion':m['imageVersion']}
    require(all(env.get(k)==v for k,v in exact.items()))
    require(os_release=={'platform':'win32','machine':'AMD64','build':26100,'is64':True})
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
    import platform
    osr={'platform':sys.platform,'machine':platform.machine(),'build':sys.getwindowsversion().build if sys.platform=='win32' else 0,'is64':sys.maxsize>2**32}
    check(os.environ,json.loads(event.read_text()),m,int(time.time()),osr)
    # Closed relay inventory; no extra executable/fixture in these paths.
    require({p.relative_to(base).as_posix() for sub in ('qa','native') for p in (base/sub).rglob('*') if not p.is_dir()}==FILES)
    for n,h in m['files'].items():require(H(private_file(base,n,2*1024*1024))==h)
    print(json.dumps({'guard':'passed','nonce':m['nonce'],'manifestSha256':H(raw),'imageVersion':m['imageVersion'],'scope':'compile_only'}))
if __name__=='__main__':
    try:main()
    except Exception:raise SystemExit('qualification_guard_blocked')
