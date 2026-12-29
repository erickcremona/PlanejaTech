"""Closed diagnostic output; no raw values, names or capture data."""
import json
KEYS=set('schema interactive com_initialized audio_metadata_attempted waveout_any endpoint_enumerator_created default_endpoint_query_attempted default_render_endpoint child_created job_assigned child_resumed owned_window_visible foreground_owned close_sent child_exited child_exit_code child_clean_exit ready'.split())
CODES={0,2,3,4,5,10,-1}
def need(ok):
 if not ok:raise ValueError('invalid_observation')
def validate(rc,stdout,stderr):
 need(rc in (0,1) and not stderr and 0<len(stdout)<=4096)
 def strict(p):
  v={}
  for k,x in p:need(k not in v);v[k]=x
  return v
 try:v=json.loads(stdout,object_pairs_hook=strict,parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
 except (ValueError,UnicodeError,TypeError):raise ValueError('invalid_observation') from None
 need(type(v) is dict and set(v)==KEYS and v['schema']=='synthetic-startup-metadata-v1')
 need(all(type(v[k]) is bool for k in KEYS-{'schema','child_exit_code'}))
 c=v['child_exit_code'];need(c is None or type(c) is int and c in CODES)
 need(v['child_exited']==(c is not None))
 need(not v['job_assigned'] or v['child_created']);need(not v['child_resumed'] or v['job_assigned'])
 need(not v['owned_window_visible'] or v['child_resumed']);need(not v['foreground_owned'] or v['owned_window_visible'])
 need(not v['close_sent'] or v['owned_window_visible']);need(not v['child_exited'] or v['child_created'])
 need(not v['endpoint_enumerator_created'] or v['com_initialized']);need(v['default_endpoint_query_attempted']==v['endpoint_enumerator_created']);need(not v['default_render_endpoint'] or v['default_endpoint_query_attempted'] and v['audio_metadata_attempted'])
 need(not v['waveout_any'] or v['audio_metadata_attempted'])
 need(v['child_clean_exit']==(v['child_exited'] and c==0 and v['close_sent']))
 ready=all(v[k] for k in ['interactive','audio_metadata_attempted','child_created','job_assigned','child_resumed','owned_window_visible','close_sent','child_exited','child_clean_exit'])
 need(v['ready']==ready and rc==(0 if ready else 1))
 return v
