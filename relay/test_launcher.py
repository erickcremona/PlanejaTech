import unittest
from guard import *
from pulse_contract import verify,SINK,SOURCE
class Guard(unittest.TestCase):
 def make(self):
  a='1'*40;b='2'*40;h='a'*64
  e={'before':'0'*40,'after':b,'ref':BRANCH,'created':True,'deleted':False,'forced':False,'repository':{'full_name':REPO,'private':False}}
  env={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','RUNNER_ARCH':'X64','ImageOS':'ubuntu24','ImageVersion':'20261129.29.1','GITHUB_RUN_ATTEMPT':'1','GITHUB_REPOSITORY':REPO,'GITHUB_REF':BRANCH,'GITHUB_EVENT_NAME':'push','GITHUB_JOB':'ec05_global12','GITHUB_SHA':b,'GITHUB_RUN_ID':'123'}
  t={'reservation':RESERVATION,'parent':a,'relay_manifest_sha256':h,'runtime_manifest_sha256':RUNTIME,'wrapper_manifest_sha256':WRAPPER,'attempt':1}
  return [e,env,t,['A\t'+TRIGGER],a,h]
 def test_exact(self):
  r=event_contract(*self.make());self.assertEqual(r['authority'],'none');self.assertIsNone(r['provisioner_observed']);self.assertEqual(r['provisioner_gate'],'pending_official_same_numeric_job_log_after_run')
 def test_closed(self):
  for field,val in [('GITHUB_RUN_ATTEMPT','2'),('https_proxy','http://x'),('ImageVersion','latest'),('GITHUB_REF','main')]:
   x=self.make();x[1][field]=val
   with self.assertRaises(ValueError):event_contract(*x)
  x=self.make();x[0]['repository']['private']=True
  with self.assertRaises(ValueError):event_contract(*x)
  x=self.make();x[3].append('M\tother')
  with self.assertRaises(ValueError):event_contract(*x)
class Pulse(unittest.TestCase):
 def make(self):
  u={'mute':False,'sample_specification':'s16le 1ch 48000Hz','channel_map':'mono','volume':{'mono':{'value':65536}}}
  return [[dict(u,name=SINK,index=1)],[dict(u,name=SOURCE,index=2)],[dict(u,index=3,sink=1,properties={'application.process.id':'40','application.name':'EC05ClockSilence'})],40,SINK,SOURCE]
 def test_exact(self):self.assertEqual(verify(*self.make())['unity_int'],65536)
 def test_other_stream_or_gain_or_owner(self):
  x=self.make();x[2].append(x[2][0])
  with self.assertRaises(ValueError):verify(*x)
  x=self.make();x[0][0]['volume']={'mono':{'value':60000}}
  with self.assertRaises(ValueError):verify(*x)
  x=self.make();x[2][0]['properties']['application.process.id']='41'
  with self.assertRaises(ValueError):verify(*x)
class Export(unittest.TestCase):
 def test_allowlist(self):
  from export_evidence import allowed
  self.assertEqual(allowed('observed/reader-global/capture.pcm'),2500000)
  self.assertEqual(allowed('observed/reader-global/profile/key'),0)
  self.assertEqual(allowed('observed/frames/'+'a'*64+'.rgb'),319800)
  self.assertEqual(allowed('source.wav'),0)
  self.assertEqual(allowed('secret.env'),0)
 def test_receipt_binding(self):
  from runtime_receipt import verify
  lock=json.dumps({'schema':'ec05-verified-archives-v1','authority':'none','reader_executed':False,'packages':[{}]*263}).encode()
  receipt={'status':'runtime_dependency_stage_passed','delta':{'installed_targets':263,'unexpected_delta':0},'authority':'none','reader_executed':False,'run_id':'1','attempt':1,'source_commit':'a'*40,'runtime_manifest_sha256':RUNTIME,'package_lock_sha256':hashlib.sha256(lock).hexdigest()}
  self.assertTrue(verify(json.dumps(receipt).encode(),lock,'1','a'*40))
  with self.assertRaises(ValueError):verify(json.dumps(receipt).encode(),lock,'2','a'*40)
if __name__=='__main__':unittest.main()
