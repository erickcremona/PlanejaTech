#!/usr/bin/env python3
# GitHub-only original artifact transport. Ephemeral GH_TOKEN supplied to this step.
import hashlib,json,os,pathlib,subprocess,sys
def main():
    if len(sys.argv)!=2 or os.environ.get('GITHUB_REPOSITORY')!='erickcremona/PlanejaTech' or not os.environ.get('GH_TOKEN'):raise ValueError()
    work=pathlib.Path(sys.argv[1]);work.mkdir()
    endpoint='repos/erickcremona/PlanejaTech/actions/artifacts/17936898654'
    m=subprocess.run(['gh','api',endpoint],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=30,check=True)
    a=json.loads(m.stdout);r=a['workflow_run']
    if not(a['id']==17936898654 and a['size_in_bytes']==14086 and a['expired'] is False and a['name']=='bussola-r6-windows-evidence' and a['digest']=='sha256:7cf0bb2e7e99edd137bd45d4ccc7ed209d87be77bf2e383729ce8ba99e19a02e' and r['id']==52013245043 and r['head_sha']=='3a1db8197365692de5845cb67af83a491df17f56'):raise ValueError()
    # Binary file output via subprocess (not PowerShell native text pipeline).
    with (work/'original.zip').open('xb') as f:
        subprocess.run(['gh','api',endpoint+'/zip'],stdout=f,stderr=subprocess.DEVNULL,timeout=60,check=True)
    p=work/'original.zip'
    if p.stat().st_size!=14086 or hashlib.sha256(p.read_bytes()).hexdigest()!=a['digest'].removeprefix('sha256:'):raise ValueError()
if __name__=='__main__':
    try:main()
    except Exception:
        print('artifact_download_or_identity_failed',file=sys.stderr);sys.exit(2)

