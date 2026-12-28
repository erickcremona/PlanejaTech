import json,sys,hashlib
from pathlib import Path
from guard import require,RUNTIME
def verify(receipt,lock,run,commit):
 r=json.loads(receipt);d=json.loads(lock)
 require(r.get('status')=='runtime_dependency_stage_passed' and r.get('delta')=={'installed_targets':263,'unexpected_delta':0} and r.get('authority')=='none' and r.get('reader_executed') is False,'runtime_stage_not_passed')
 require(r.get('run_id')==run and r.get('attempt')==1 and r.get('source_commit')==commit and r.get('runtime_manifest_sha256')==RUNTIME and r.get('package_lock_sha256')==hashlib.sha256(lock).hexdigest(),'runtime_receipt_binding')
 require(d.get('schema')=='ec05-verified-archives-v1' and d.get('authority')=='none' and d.get('reader_executed') is False and len(d.get('packages',[]))==263,'archive_lock_binding')
 return True
if __name__=='__main__':
 a,b=Path(sys.argv[1]),Path(sys.argv[2]);require(a.stat().st_size<=65536 and b.stat().st_size<=2*1024*1024,'runtime_receipt_bound')
 verify(a.read_bytes(),b.read_bytes(),sys.argv[3],sys.argv[4])
