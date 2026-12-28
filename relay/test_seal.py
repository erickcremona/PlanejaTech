import unittest,json
from seal import *
class Seal(unittest.TestCase):
 def test_unknown_fields_never_exported(self):
  cat={k:{v:0 for v in VALUES} for k in CATEGORY_IDS};cat['other_namespace__unknown_other_proxy_key']['other_nonempty']=1
  source={'authority':'none','gate_effect':'none','retry_allowed':False,'raw_output_exported':False,'status':'observed_refined_categories_only','scope':'refined_read_only_configuration_diagnostic','reason':'read_only_result_not_historical_proof','command_exit':0,'apt_expected_version':APT_EXPECTED,'apt_version_match':True,'stderr_nonempty':False,'original_regex_match':True,'original_regex_matching_lines':1,'original_predicate_would_deny':True,'strict_parser':'complete','categories':cat,'direct_ip_namespace_observed':True,'proxy_or_auto_detect_invoked':False,'raw':'secret@private','unexpected':'secret'}
  r=sanitize_diag(source);self.assertEqual(r['status'],'observed_refined_categories_only');self.assertNotIn('secret',json.dumps(r))
  source['categories']['private-host']={'secret':1};r=sanitize_diag(source);self.assertIsNone(r['categories']);self.assertNotIn('private',json.dumps(r))
 def test_unknown_reason_never_exported(self):
  r=sanitize_diag({'authority':'none','gate_effect':'none','retry_allowed':False,'raw_output_exported':False,'reason':'secret error message'})
  self.assertNotIn('secret',json.dumps(r));self.assertEqual(r['status'],'inconclusive')
 def test_never_qualifies_historical_cause(self):
  r=qualification({},None,sanitize_diag(None),None,'failure','a'*64)
  self.assertFalse(r['historical_cause_proven']);self.assertFalse(r['package_or_reader_authorized']);self.assertFalse(r['retry_allowed'])
if __name__=='__main__':unittest.main()
