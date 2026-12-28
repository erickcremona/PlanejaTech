"""EC05 dependency-stage entrypoint, only for independently reviewed one-use
GitHub-hosted disposable workflow. This file is not invoked by unit tests."""
import hashlib,json,os,re,sys,traceback
from pathlib import Path
import ec05_runtime_controller as c
import package_preflight as p
import acquire_snapshot as a
from signed_index_lock import hash_regular
def pin_manifest(root,manifest_path,expected_sha):
    m=Path(manifest_path);p.need(m.parent==root and m.name=='RUNTIME-SHA256SUMS','manifest_location')
    raw=m.read_bytes();p.need(0<len(raw)<=65536 and hashlib.sha256(raw).hexdigest()==expected_sha,'manifest_pin')
    seen=set()
    for line in raw.decode('utf-8','strict').splitlines():
        match=re.fullmatch(r'([a-f0-9]{64})  ([A-Za-z0-9_.-]+)',line);p.need(match is not None,'manifest_line')
        h,n=match.groups();p.need(n not in seen and n not in ('.','..'),'manifest_duplicate');seen.add(n)
        p.need(hash_regular(root/n,4*1024*1024)[0]==h,'manifest_file')
    required={'package-download-observations.json','package_preflight.py','signed_index_lock.py','acquisition_receipt.py','acquire_snapshot.py','ec05_runtime_controller.py','offline_driver.py','controller_entry.py'}
    p.need(seen==required,'manifest_files')
    return raw
def main():
    p.need(len(sys.argv)==4,'usage')
    runtime=Path(sys.argv[1]).resolve();root=Path(sys.argv[2]).resolve();handoff=Path(sys.argv[3]).resolve()
    p.need(root.name.startswith('ec05-runtime-') and root.parent==Path('/tmp') and root.is_dir() and not list(root.iterdir()),'runtime_mount_scope')
    p.need(handoff.name=='runtime-receipt.json' and handoff.parent.is_dir() and not handoff.exists(),'handoff_scope')
    c.verify_runtime_metadata()
    p.need(os.environ.get('GITHUB_REF')=='refs/heads/dot/ec05-global12-proof-once' and os.environ.get('GITHUB_EVENT_NAME')=='push' and os.environ.get('GITHUB_JOB')=='ec05_global12','one_use_ref')
    sha=os.environ.get('EC05_RUNTIME_MANIFEST_SHA256','');p.need(re.fullmatch('[a-f0-9]{64}',sha) is not None,'manifest_sha')
    pin_manifest(runtime,runtime/'RUNTIME-SHA256SUMS',sha)
    keyhash=hash_regular(c.KEYRING,2*1024**2)[0]
    expected={'run_id':os.environ['GITHUB_RUN_ID'],'job_id':os.environ['GITHUB_JOB'],'attempt':int(os.environ['GITHUB_RUN_ATTEMPT']),
              'controller_runtime_manifest_sha256':sha,'controller_entry_sha256':hash_regular(runtime/'controller_entry.py',4*1024*1024)[0],
              'reservation':'ec05-global12-proof-once-20261228','runner_image':'ubuntu-24.04/20261129.29.1','provisioner':'20261111.635',
              'keyring_sha256':keyhash,'expected_signer_fingerprints':list(a.UBUNTU_SIGNERS)}
    # This expected record is a declared reservation + runtime observation,
    # not external attestation; independent auditor must bind numeric job/provisioner.
    c.write_exclusive(root/'controller-expected.json',c.json_bytes(expected))
    historical=(runtime/'package-download-observations.json').read_bytes()
    env=c.sanitized_env(root)
    try:
        prepared=c.prepare_packages(root,expected,historical,env)
        pin_manifest(runtime,runtime/'RUNTIME-SHA256SUMS',sha)
        result=c.install_prepared(root,expected,historical,env,prepared,runtime/'offline_driver.py')
        result.update({'run_id':expected['run_id'],'attempt':expected['attempt'],'source_commit':os.environ['GITHUB_SHA'],'runtime_manifest_sha256':sha,'package_lock_sha256':hash_regular(root/'verified-archives.json',2*1024*1024)[0]})
        c.write_exclusive(handoff,c.json_bytes(result))
    except Exception as e:
        # Logs stay in owned bounded mount. Public result only closed code.
        msg=str(e);reason=msg if isinstance(e,p.Blocked) and re.fullmatch(r'[a-z0-9_]+',msg) else type(e).__name__
        c.write_exclusive(handoff,c.json_bytes({'status':'blocked_or_inconclusive','reason':reason,'reader_executed':False,'authority':'none'}))
        raise SystemExit(2)
if __name__=='__main__':main()
