"""No remote access, no log qualification; binds diagnostic candidate to
required independent official same-numeric-job Setup Runner review.
A successful real process is never a provisioner observation or promotion.
"""
from pathlib import Path
import os,sys,json,re
from guard import RUNTIME,WRAPPER,BRANCH,REPO,RESERVATION,require,sha40
CASES=('aligned','delayed-visual','direct-positive','direct-negative','reader-silent','reader-global')
EXPECTED='20261111.635'
PENDING='pending_official_same_numeric_job_log_after_run'
def load(p,limit=2*1024*1024):
 if not p.is_file() or p.is_symlink():return None
 require(0<p.stat().st_size<=limit,'postrun_metadata_bound')
 return json.loads(p.read_bytes())
def make_contract(env,guard,trial_outcome,runtime,package,cleanup,lab,result):
 # Immutable expected key is declared, not attested or guessed.
 run=env.get('GITHUB_RUN_ID');head=env.get('GITHUB_SHA')
 actual_id_ok=(isinstance(run,str) and run.isdecimal() and sha40(head) and env.get('GITHUB_RUN_ATTEMPT')=='1' and env.get('GITHUB_JOB')=='ec05_global12' and env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_REF')==BRANCH)
 out={'schema':'ec05-postrun-qualification-v1','status':'blocked_or_inconclusive','authority':'none','gate_effect':'none','release_qualified':False,'product_or_native_gate_qualified':False,'publication_allowed':False,'retry_allowed':False,
      'required_official_setup_log_verification':True,'official_numeric_job_id':None,'official_job_setup_log_sha256':None,'provisioner_expected':EXPECTED,'provisioner_observed':None,'provisioner_qualified':False,
      'controller_provisioner_fields_are_expected_declarations':True,'runtime_manifest_sha256':RUNTIME,'wrapper_manifest_sha256':WRAPPER,
      'run_id':run if actual_id_ok else None,'head_sha':head if actual_id_ok else None,'attempt':1 if actual_id_ok else None,'job_key':'ec05_global12','repository':REPO,'ref':BRANCH,
      'image_os_observed':env.get('ImageOS') if actual_id_ok else None,'image_version_observed':env.get('ImageVersion') if actual_id_ok else None,
      'required_external_identity':['repository','run_id','numeric_job_id','run_attempt','head_sha','job_key','official_same_job_setup_log','runner_image_os','runner_image_version','runner_image_provisioner'],
      'external_rule':'Independently verify official Setup Runner log of this exact numeric job in this run/head/attempt; expected provisioner 20261111.635 must match. Missing evidence or mismatch blocks promotion; no retry. No other product or native gate is qualified.'}
 if not actual_id_ok or not isinstance(guard,dict):out['reason']='guard_or_run_identity_missing';return out
 if not (guard.get('after')==head and guard.get('run_id')==run and guard.get('attempt')==1 and guard.get('job')=='ec05_global12' and guard.get('reservation')==RESERVATION and guard.get('external_reservation_required') is True and guard.get('authority')=='none' and guard.get('provisioner_gate')==PENDING and guard.get('provisioner_expected')==EXPECTED and guard.get('provisioner_observed') is None and guard.get('provisioner_qualified') is False and guard.get('retry_allowed') is False and isinstance(guard.get('relay_manifest_sha256'),str) and re.fullmatch('[a-f0-9]{64}',guard['relay_manifest_sha256']) is not None and guard.get('image_os_observed')==env.get('ImageOS')=='ubuntu24' and guard.get('image_version_observed')==env.get('ImageVersion')=='20261129.29.1'):
  out['reason']='guard_or_image_mismatch';return out
 if trial_outcome!='success':out['reason']='diagnostic_step_not_successful';return out
 if not isinstance(runtime,dict) or not (runtime.get('status')=='runtime_dependency_stage_passed' and runtime.get('run_id')==run and runtime.get('source_commit')==head and runtime.get('attempt')==1 and runtime.get('runtime_manifest_sha256')==RUNTIME and runtime.get('authority')=='none' and runtime.get('reader_executed') is False):
  out['reason']='runtime_receipt_missing_or_mismatch';return out
 if not isinstance(package,dict) or not (package.get('status')=='package_evidence_structural_match_only' and package.get('authority')=='none' and package.get('network_attestation') is False and package.get('provisioner_expected_only')==EXPECTED and package.get('provisioner_observed') is None and package.get('provisioner_qualified') is False and package.get('provisioner_qualification_required')=='official_same_numeric_job_setup_log_after_run'):
  out['reason']='package_evidence_missing_or_mismatch';return out
 if not isinstance(cleanup,dict) or cleanup.get('exit')!=0 or cleanup.get('runtime_mount_cleanup_verified') is not True or cleanup.get('authority')!='none':
  out['reason']='cleanup_not_verified';return out
 if not isinstance(lab,dict) or not (lab.get('status')=='numeric_candidate_only' and lab.get('reader_exit')==0 and lab.get('authority')=='none' and lab.get('evidence_status')=='not_verified' and lab.get('gate_effect')=='none'):
  out['reason']='reader_evidence_missing_or_mismatch';return out
 if not isinstance(result,dict) or not (result.get('review_status')=='all_numeric_controls_satisfied' and result.get('authority')=='none' and result.get('evidence_status')=='not_verified' and result.get('gate_effect')=='none' and result.get('offset_applied') is False):
  out['reason']='numeric_candidate_missing_or_mismatch';return out
 cases=result.get('cases')
 if not isinstance(cases,list) or tuple(c.get('name') if isinstance(c,dict) else None for c in cases)!=CASES or not all(c.get('status')=='numeric_controls_satisfied' for c in cases):
  out['reason']='six_numeric_cases_not_complete';return out
 out.update(status=PENDING,reason='all_numeric_controls_candidate_only_official_log_review_pending',relay_manifest_sha256=guard.get('relay_manifest_sha256'))
 return out
def main():
 require(len(sys.argv)==2,'postrun_args')
 root=Path(sys.argv[1]);dest=root/'postrun-qualification.json';require(not dest.exists(),'postrun_output_existing')
 p=root/'ec05-public-evidence'
 try:
  v=make_contract(os.environ,load(root/'ec05-trigger-guard.json'),os.environ.get('EC05_TRIAL_OUTCOME'),load(p/'runtime-receipt.json'),load(p/'package-evidence/manifest.json'),load(p/'controller-cleanup.json'),load(p/'lab/export-manifest.json'),load(p/'lab/observed/result.json'))
 except (OSError,ValueError,TypeError,KeyError):
  v=make_contract(os.environ,None,'failure',None,None,None,None,None)
  v['reason']='postrun_metadata_unreadable_or_malformed'
 dest.write_text(json.dumps(v,sort_keys=True,indent=2)+'\n')
if __name__=='__main__':main()
