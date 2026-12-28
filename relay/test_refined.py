"""Fixed classifier tests; synthetic bytes only."""
import unittest,json
from apt_config_diagnostic import *
class Refined(unittest.TestCase):
 def diagnose(self,s):return analyse(s.encode(),b'',0)
 def test_binary_wrapped_transport_and_host_suffix_hidden(self):
  r=self.diagnose('Binary::apt-get::Acquire::http::Proxy "DIRECT";\nBinary::apt::Acquire::https::Proxy::private.internal "http://a:secret@private.internal";\n')
  self.assertEqual(r['categories']['binary_apt_get__http_global']['literal_DIRECT'],1)
  self.assertEqual(r['categories']['binary_apt__https_host']['other_nonempty'],1)
  self.assertNotIn('private.internal',json.dumps(r));self.assertNotIn('secret',json.dumps(r))
  self.assertFalse(r['local_policy_correction_eligible'])
 def test_unknown_namespace_and_protocol_stay_unqualified(self):
  r=self.diagnose('Acquire::Proxy::private "x";\nBinary::apt-config::Other::ProxyThing "y";\nBinary::private-bin::Acquire::http::Proxy "z";\nOther::ProxyThing "q";\nAcquire::weird::Proxy "r";\n')
  self.assertEqual(r['categories']['direct_acquire__generic_proxy_subkey_unqualified']['other_nonempty'],1)
  self.assertEqual(r['categories']['binary_apt_config__unknown_binary_proxy_key']['other_nonempty'],1)
  self.assertEqual(r['categories']['binary_other__http_global']['other_nonempty'],1)
  self.assertEqual(r['categories']['other_namespace__unknown_other_proxy_key']['other_nonempty'],1)
  self.assertEqual(r['categories']['direct_acquire__transport_other_unqualified']['other_nonempty'],1)
  self.assertNotIn('private-bin',json.dumps(r))
  self.assertEqual(r['known_harmless_option_ids'],[])
 def test_binary_nested_or_unknown_auto_detect_suffix(self):
  r=self.diagnose('Binary::apt-helper::Binary::apt::Acquire::http::Proxy "x";\nAcquire::http::Proxy-Auto-Detect::hiddenhost "secret";\nAcquire::https::ProxyAutoDetect "legacycmd";\n')
  self.assertEqual(r['categories']['binary_apt_helper__unknown_binary_proxy_key']['other_nonempty'],1)
  self.assertEqual(r['categories']['direct_acquire__unknown_acquire_proxy_key']['other_nonempty'],1)
  self.assertEqual(r['categories']['direct_acquire__legacy_autodetect_unqualified']['other_nonempty'],1)
 def test_known_http_https_ftp_direct_categories(self):
  r=self.diagnose('Acquire::http::Proxy-Auto-Detect "x";\nAcquire::https::Proxy-Auto-Detect "y";\nAcquire::ftp::Proxy::hidden "DIRECT";\nAcquire::Proxy "";\n')
  for k,v in [('http_auto_detect','other_nonempty'),('https_auto_detect','other_nonempty'),('ftp_host','literal_DIRECT'),('generic_proxy','empty')]:
   self.assertEqual(r['categories']['direct_acquire__'+k][v],1)
  self.assertFalse(r['local_policy_correction_eligible'])
 def test_nonproxy_regex_match_and_original_predicate_retained(self):
  r=self.diagnose('Other::Key "text proxy \\"secret\\"more";\n')
  self.assertTrue(r['original_regex_match']);self.assertTrue(r['original_predicate_would_deny'])
  self.assertEqual(r['categories']['other_namespace__nonproxy_regex_matching']['other_nonempty'],1)
  self.assertFalse(r['historical_cause_proven'])
 def test_exact_version_metadata_required(self):
  expected=b'apt\t2.8.4ubuntu0.1\nlibapt-pkg6.0t64\t2.8.4ubuntu0.1\n'
  self.assertTrue(exact_version_result({'stdout':expected,'stderr':b'','exit':0}))
  self.assertFalse(exact_version_result({'stdout':expected.replace(b'2.8.4ubuntu0.1',b'2.8.3'),'stderr':b'','exit':0}))
  self.assertFalse(exact_version_result({'stdout':expected,'stderr':b'private','exit':0}))
 def test_single_known_literal_DIRECT_review_only(self):
  r=self.diagnose('Acquire::http::Proxy "DIRECT";\n')
  self.assertTrue(r['conditional_local_review_candidate']);self.assertFalse(r['local_policy_correction_eligible']);self.assertTrue(r['original_predicate_would_deny'])
  for s in ('Acquire::Proxy "DIRECT";\n','Binary::unknown::Acquire::http::Proxy "DIRECT";\n','Acquire::http::Proxy "DIRECT";\nAcquire::https::Proxy "";\n','Acquire::http::Proxy "http://private";\n','Acquire::http::Proxy-Auto-Detect "DIRECT";\n'):
   self.assertFalse(self.diagnose(s)['conditional_local_review_candidate'])
if __name__=='__main__':unittest.main()
