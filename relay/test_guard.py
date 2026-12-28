import unittest,json
from guard import *
class Guard(unittest.TestCase):
 def make(self):
  a='1'*40;b='2'*40;h='a'*64
  e={'before':'0'*40,'after':b,'ref':BRANCH,'created':True,'deleted':False,'forced':False,'repository':{'full_name':REPO,'private':False}}
  env={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','ImageOS':'ubuntu24','ImageVersion':'20261129.29.1','GITHUB_RUN_ATTEMPT':'1','GITHUB_REPOSITORY':REPO,'GITHUB_REF':BRANCH,'GITHUB_EVENT_NAME':'push','GITHUB_JOB':'ec05_apt_config_refined','GITHUB_SHA':b,'GITHUB_RUN_ID':'123'}
  t={'reservation':RESERVATION,'parent':a,'relay_manifest_sha256':h,'attempt':1,'scope':'apt-config-dump-refined-read-only','historical_r5_run_id':ORIGINAL_RUN,'prior_readonly_run_id':PRIOR_DIAG_RUN}
  return [e,env,t,['A\t'+TRIGGER],a,h]
 def test_exact_expected_only(self):
  r=contract(*self.make());self.assertEqual(r['status'],'trigger_and_runner_metadata_match');self.assertIsNone(r['provisioner_observed']);self.assertFalse(r['historical_cause_proven']);self.assertFalse(r['retry_allowed'])
 def test_inherited_policy_does_not_print_value(self):
  a=self.make();a[1]['HTTPS_PROXY']='http://secret@private';r=contract(*a);self.assertEqual(r['status'],'blocked_inherited_policy');self.assertTrue(r['inherited_proxy_present']);self.assertNotIn('private',json.dumps(r))
 def test_new_branch_only(self):
  for k,v in [('GITHUB_RUN_ATTEMPT','2'),('GITHUB_REF','main'),('ImageVersion','latest')]:
   a=self.make();a[1][k]=v
   with self.assertRaises(ValueError):contract(*a)
  a=self.make();a[3].append('M\tother')
  with self.assertRaises(ValueError):contract(*a)
  a=self.make();a[0]['created']=False
  with self.assertRaises(ValueError):contract(*a)
if __name__=='__main__':unittest.main()
