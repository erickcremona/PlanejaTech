"""Publish only bounded sanitized categories and pending metadata.
No raw config output or raw exception; no historical cause/qualification.
"""
import json,os,re,sys
from pathlib import Path
from guard import REPO,BRANCH,RESERVATION,ORIGINAL_RUN,PRIOR_DIAG_RUN,sha40
from apt_config_diagnostic import CATEGORY_IDS,VALUES,APT_EXPECTED,direct_review_candidate
REASONS={'read_only_result_not_historical_proof','strict_parse_inconclusive','metadata_invalid','output_bound','stdout_not_utf8','command_nonzero','timeout','command_os_error','command_inconclusive','namespace_or_controller_unqualified','inherited_policy_unqualified','root_policy_or_privilege_unqualified','diagnostic_not_completed','apt_version_unqualified'}
def load(p):
 if not p.is_file() or p.is_symlink() or not 0<p.stat().st_size<=65536:return None
 try:return json.loads(p.read_bytes())
 except (ValueError,OSError):return None
def limited_num(v,low,hi):return type(v) is int and low<=v<=hi
def flag(v):return v if type(v) is bool else None
def categories(v):
 if not isinstance(v,dict) or not set(v)==set(CATEGORY_IDS):return None
 if any(not isinstance(r,dict) or set(r)!=set(VALUES) or not all(limited_num(n,0,20000) for n in r.values()) for r in v.values()):return None
 if sum(sum(r.values()) for r in v.values())>20000:return None
 return v
def sanitize_diag(v):
 base={'schema':'ec05-apt-config-refined-categories-v1','scope':'refined_read_only_configuration_diagnostic','status':'inconclusive','reason':'diagnostic_missing_or_unrecognized','raw_output_exported':False,'raw_output_hashed':False,'package_operation_performed':False,'reader_executed':False,'historical_cause_proven':False,'known_harmless_option_ids':[],'local_policy_correction_eligible':False,'conditional_local_review_candidate':False,'policy_status':'deny_preserved','apt_expected_version':APT_EXPECTED,'apt_version_match':None,'authority':'none','gate_effect':'none','retry_allowed':False}
 if not isinstance(v,dict) or v.get('authority')!='none' or v.get('gate_effect')!='none' or v.get('retry_allowed') is not False or v.get('raw_output_exported') is not False:return base
 base['apt_version_match']=flag(v.get('apt_version_match'))
 reason=v.get('reason')
 if isinstance(reason,str) and reason in REASONS:base['reason']=reason
 for k in ('stderr_nonempty','stderr_nonempty_bytes','original_regex_match','original_predicate_would_deny','direct_ip_namespace_observed','absolute_ipc_isolation_claim'):
  if k in v:base[k]=flag(v[k])
 for k,lo,hi in [('command_exit',-128,255),('command_errno',0,4096),('original_regex_matching_lines',0,20000)]:
  if k in v:base[k]=v[k] if limited_num(v[k],lo,hi) else None
 base['strict_parser']=v.get('strict_parser') if v.get('strict_parser') in ('complete','malformed','not_evaluated') else 'not_evaluated'
 cat=categories(v.get('categories'))
 if (v.get('status')=='observed_refined_categories_only' and v.get('apt_expected_version')==APT_EXPECTED and v.get('apt_version_match') is True and v.get('scope')=='refined_read_only_configuration_diagnostic' and base.get('command_exit')==0 and base['strict_parser']=='complete' and cat is not None and
     type(base.get('stderr_nonempty')) is bool and type(base.get('original_regex_match')) is bool and type(base.get('original_predicate_would_deny')) is bool and base['original_predicate_would_deny']==(base['stderr_nonempty'] or base['original_regex_match']) and limited_num(base.get('original_regex_matching_lines'),0,20000) and bool(base['original_regex_matching_lines'])==base['original_regex_match'] and sum(sum(r.values()) for r in cat.values())>=base['original_regex_matching_lines'] and base.get('direct_ip_namespace_observed') is True and v.get('proxy_or_auto_detect_invoked') is False):
  base.update(status='observed_refined_categories_only',reason='read_only_result_not_historical_proof',categories=cat,proxy_or_auto_detect_invoked=False,conditional_local_review_candidate=direct_review_candidate(cat,base['stderr_nonempty'],base['original_regex_match'],base['original_regex_matching_lines']))
 else:base['categories']=None
 return base
def qualification(env,g,diag,cleanup,outcome,digest):
 env_ok=env.get('GITHUB_RUN_ID','').isdecimal() and sha40(env.get('GITHUB_SHA')) and env.get('GITHUB_RUN_ATTEMPT')=='1' and env.get('GITHUB_JOB')=='ec05_apt_config_refined' and env.get('GITHUB_REPOSITORY')==REPO and env.get('GITHUB_REF')==BRANCH
 run=env.get('GITHUB_RUN_ID') if env_ok else None;head=env.get('GITHUB_SHA') if env_ok else None
 q={'schema':'ec05-read-only-postrun-v1','status':'blocked_or_inconclusive','scope':'apt-config-dump-refined-read-only','historical_r5_run_id':ORIGINAL_RUN,'prior_readonly_run_id':PRIOR_DIAG_RUN,'historical_cause_proven':False,'reservation':RESERVATION,'relay_manifest_sha256':digest,'run_id':run,'head_sha':head,'attempt':1 if env_ok else None,'job_key':'ec05_apt_config_refined','numeric_job_id':None,'official_setup_log_sha256':None,'provisioner_expected':'20261111.635','provisioner_observed':None,'official_same_job_metadata_verification_required':True,'authority':'none','gate_effect':'none','publication_allowed':False,'retry_allowed':False,'package_or_reader_authorized':False}
 if isinstance(g,dict):
  q['inherited_proxy_present']=flag(g.get('inherited_proxy_present'));q['custom_runtime_policy_present']=flag(g.get('custom_runtime_policy_present'))
 if env_ok and isinstance(g,dict) and g.get('status')=='trigger_and_runner_metadata_match' and g.get('run_id')==run and g.get('head_sha')==head and g.get('attempt')==1 and g.get('reservation')==RESERVATION and g.get('relay_manifest_sha256')==digest and g.get('image_os_observed')=='ubuntu24' and g.get('image_version_observed')=='20261129.29.1' and g.get('provisioner_observed') is None and g.get('authority')=='none':
  q.update(guard_matched=True,image_os_observed='ubuntu24',image_version_observed='20261129.29.1')
  if outcome=='success' and diag['status']=='observed_refined_categories_only' and isinstance(cleanup,dict) and cleanup.get('exit_code')==0 and cleanup.get('owned_stage_absent') is True:
   q['status']='observed_categories_pending_official_same_job_review'
 return q
def main():
 root=Path(sys.argv[1]);out=Path(sys.argv[2]);digest=sys.argv[3]
 out.mkdir(mode=0o700)
 g=load(root/'ec05-apt-config-refined-guard.json');d=sanitize_diag(load(root/'ec05-apt-config-refined-categories.json'));c=load(root/'ec05-apt-config-refined-cleanup.json')
 # Never copy arbitrary raw stage output. Build exact allowlisted files.
 cleanup={'owned_stage_absent':c.get('owned_stage_absent') is True if isinstance(c,dict) else None,'exit_code':c.get('exit_code') if isinstance(c,dict) and limited_num(c.get('exit_code'),0,255) else None,'authority':'none'}
 q=qualification(os.environ,g,d,cleanup,os.environ.get('EC05_DIAG_OUTCOME'),digest)
 for name,data in [('categories.json',d),('cleanup.json',cleanup),('qualification.json',q)]:
  (out/name).write_text(json.dumps(data,sort_keys=True,indent=2)+'\n')
if __name__=='__main__':
 try:main()
 except Exception:raise SystemExit(2)
