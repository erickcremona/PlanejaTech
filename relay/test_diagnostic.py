import unittest,json
from apt_config_diagnostic import *
class Diagnostic(unittest.TestCase):
 def r(self,s,err=b'',rc=0):return analyse(s.encode(),err,rc)
 def test_stderr_only(self):
  r=self.r('APT "";\n',b'private stderr secret')
  self.assertTrue(r['stderr_nonempty']);self.assertFalse(r['original_regex_match']);self.assertTrue(r['original_predicate_would_deny'])
  self.assertNotIn('private',json.dumps(r))
 def test_direct_and_host_secret(self):
  r=self.r('Acquire::http::Proxy "DIRECT";\nAcquire::https::Proxy::private.example "http://user:secret@private.example";\n')
  self.assertTrue(r['original_regex_match']);self.assertEqual(r['categories']['direct_acquire__http_global']['literal_DIRECT'],1)
  self.assertEqual(r['categories']['direct_acquire__https_host']['other_nonempty'],1)
  self.assertNotIn('private.example',json.dumps(r));self.assertNotIn('secret',json.dumps(r));self.assertFalse(r['historical_cause_proven'])
 def test_empty_and_autodetect_are_separate(self):
  r=self.r('Acquire::Proxy "";\nAcquire::http::Proxy-Auto-Detect "/private/command";\n')
  self.assertEqual(r['categories']['direct_acquire__generic_proxy']['empty'],1);self.assertEqual(r['categories']['direct_acquire__http_auto_detect']['other_nonempty'],1)
  self.assertFalse(r['proxy_or_auto_detect_invoked'])
 def test_nonproxy_regex_only_match(self):
  s='Other::Key "text proxy \\"token\\"more";\n';r=self.r(s)
  self.assertTrue(ORIGINAL.search(s));self.assertTrue(r['original_regex_match'])
  self.assertEqual(r['strict_parser'],'complete')
  self.assertEqual(r['categories']['other_namespace__nonproxy_regex_matching']['other_nonempty'],1)
  self.assertNotIn('token',json.dumps(r))
 def test_malformed_duplicate_nonzero_or_utf8(self):
  for r in (self.r('invalid line\n'),self.r('A "x";\nA "y";\n'),self.r('A "x";\n',rc=2),analyse(b'\xff',b'',0),analyse(b'x'*(CAP+1),b'',0)):
   self.assertEqual(r['status'],'inconclusive');self.assertIsNone(r['categories'])
 def test_list_dup_and_standard_empty(self):
  r=self.r('APT::Architectures:: "amd64";\nAPT::Architectures:: "i386";\nAcquire::http::Proxy "";\n')
  self.assertEqual(r['status'],'observed_refined_categories_only');self.assertFalse(r['original_regex_match'])
  self.assertEqual(r['categories']['direct_acquire__http_global']['empty'],1)
if __name__=='__main__':unittest.main()
