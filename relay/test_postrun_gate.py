"""Pure metadata checks. No real job log/API/reader or package execution."""
import unittest
from postrun_gate import *
class Gate(unittest.TestCase):
 def make(self):
  run='123';head='a'*40
  env={'GITHUB_RUN_ID':run,'GITHUB_SHA':head,'GITHUB_RUN_ATTEMPT':'1','GITHUB_JOB':'ec05_global12','GITHUB_REPOSITORY':REPO,'GITHUB_REF':BRANCH,'ImageOS':'ubuntu24','ImageVersion':'20261129.29.1'}
  guard={'after':head,'run_id':run,'attempt':1,'job':'ec05_global12','reservation':RESERVATION,'external_reservation_required':True,'authority':'none','provisioner_gate':PENDING,'provisioner_expected':EXPECTED,'provisioner_observed':None,'provisioner_qualified':False,'retry_allowed':False,'image_os_observed':'ubuntu24','image_version_observed':'20261129.29.1','relay_manifest_sha256':'b'*64}
  runtime={'status':'runtime_dependency_stage_passed','run_id':run,'source_commit':head,'attempt':1,'runtime_manifest_sha256':RUNTIME,'authority':'none','reader_executed':False}
  package={'status':'package_evidence_structural_match_only','authority':'none','network_attestation':False,'provisioner_expected_only':EXPECTED,'provisioner_observed':None,'provisioner_qualified':False,'provisioner_qualification_required':'official_same_numeric_job_setup_log_after_run'}
  cleanup={'exit':0,'runtime_mount_cleanup_verified':True,'authority':'none'}
  lab={'status':'numeric_candidate_only','reader_exit':0,'authority':'none','evidence_status':'not_verified','gate_effect':'none'}
  result={'review_status':'all_numeric_controls_satisfied','authority':'none','evidence_status':'not_verified','gate_effect':'none','offset_applied':False,'cases':[{'name':n,'status':'numeric_controls_satisfied'} for n in CASES]}
  return [env,guard,'success',runtime,package,cleanup,lab,result]
 def test_success_is_pending_not_qualified(self):
  r=make_contract(*self.make());self.assertEqual(r['status'],PENDING)
  for k in ('release_qualified','product_or_native_gate_qualified','publication_allowed','retry_allowed','provisioner_qualified'):self.assertIs(r[k],False)
  for k in ('official_numeric_job_id','official_job_setup_log_sha256','provisioner_observed'):self.assertIsNone(r[k])
 def test_missing_or_mismatched_actual_receipt_blocks(self):
  for i in (1,3,4,5,6,7):
   x=self.make();x[i]=None;self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
  x=self.make();x[3]['source_commit']='c'*40;self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
 def test_provisioner_pseudo_observation_never_accepted(self):
  x=self.make();x[1]['provisioner_observed']=EXPECTED;x[1]['provisioner_qualified']=True;self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
  x=self.make();x[4]['provisioner_observed']=EXPECTED;self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
 def test_failed_step_cleanup_or_missing_case_blocks(self):
  x=self.make();x[2]='failure';self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
  x=self.make();x[5]['exit']=1;self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
  x=self.make();x[7]['cases'].pop();self.assertEqual(make_contract(*x)['status'],'blocked_or_inconclusive')
if __name__=='__main__':unittest.main()
