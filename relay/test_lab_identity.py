import unittest
from lab_identity import *
P='root:x:0:0:root:/root:/bin/bash\npulse:x:120:121:Pulse:/run/pulse:/usr/sbin/nologin\nrunner:x:1001:1001:runner:/home/runner:/bin/bash\n'
G='root:x:0:\npulse:x:121:runner,pulse\nrunner:x:1001:\nsudo:x:27:runner\n'
STATUS='Uid:\t59001\t59001\t59001\t59001\nGid:\t59001\t59001\t59001\t59001\nGroups:\t\nCapInh:\t0000\nCapPrm:\t0000\nCapEff:\t0000\nCapBnd:\t0000\nCapAmb:\t0000\nNoNewPrivs:\t1\n'
class Identity(unittest.TestCase):
 def test_new_private_account_no_runner_membership(self):
  p,g=build_databases(P,G,1001,1001)
  self.assertIn('ec05-lab:x:59001:59001:',p);self.assertIn('/tmp/ec05-lab/home:',p)
  self.assertNotIn('runner',p);self.assertNotIn('runner',g)
  self.assertIn('pulse:x:121:pulse',g)
 def test_collisions_fail_closed(self):
  for p,g,uid,gid in [(P+'x:x:59001:1000::/x:/bin/false\n',G,1001,1001),(P,G+'x:x:59001:\n',1001,1001),(P,G,59001,1001),(P+'x:x:1002:59001::/x:/bin/false\n',G,1001,1001)]:
   with self.assertRaises(ValueError):build_databases(p,g,uid,gid)
 def test_active_identity_or_group_rejected(self):
  with self.assertRaises(ValueError):unused_process_identity([STATUS])
  other=STATUS.replace('59001','1234');self.assertTrue(unused_process_identity([other]))
  with self.assertRaises(ValueError):unused_process_identity([other.replace('Groups:\t','Groups:\t59001 ')])
 def test_capabilities_and_extra_groups_fail(self):
  self.assertTrue(validate_privilege(STATUS,UID,GID,[])['capability_sets_zero'])
  for s,groups in [(STATUS.replace('CapBnd:\t0000','CapBnd:\t0001'),[]),(STATUS.replace('NoNewPrivs:\t1','NoNewPrivs:\t0'),[]),(STATUS,[1001])]:
   with self.assertRaises(ValueError):validate_privilege(s,UID,GID,groups)
 def test_payload_mode_contract_rejects_root_only_read(self):
  entries=synthetic_payload_entries()
  self.assertEqual(validate_payload_mode(entries)['payload_files'],19)
  for changed in [{'mode':0o400,'readable':False},{'mode':0o644},{'writable':True},{'uid':UID},{'regular':False},{'links':2}]:
   bad={k:dict(v) for k,v in entries.items()};bad['lab-user.sh'].update(changed)
   with self.assertRaises(ValueError):validate_payload_mode(bad)
  bad={k:dict(v) for k,v in entries.items()};bad['wrapper'].update(mode=0o500,traversable=False)
  with self.assertRaises(ValueError):validate_payload_mode(bad)
 def test_artifact_identity_proof_cannot_be_runner_uid(self):
  from export_evidence import verify_lab_proof
  v=validate_privilege(STATUS,UID,GID,[]) | validate_payload_mode(synthetic_payload_entries())
  self.assertTrue(verify_lab_proof(v))
  for bad in (dict(v,uid=1001),dict(v,supplementary_groups=[27]),dict(v,capability_sets_zero=False)):
   with self.assertRaises(ValueError):verify_lab_proof(bad)
def synthetic_payload_entries():
 return {n:{'uid':0,'gid':0,'mode':0o444,'regular':True,'directory':False,'links':1,'readable':True,'writable':False,'traversable':False} for n in PAYLOAD_FILES} | {n:{'uid':0,'gid':0,'mode':0o755 if n=='.' else 0o555,'regular':False,'directory':True,'links':2,'readable':True,'writable':False,'traversable':True} for n in ('.','wrapper')}
if __name__=='__main__':unittest.main()
