"""Structural validation of acquisition observations. It does not authenticate
the observer, the network, or confer authority. A trusted external controller,
actual HTTPS/TLS/GPG evidence and independently checked runtime remain required.
"""
import datetime as dt,re
from package_preflight import need as require
SUITES=('noble','noble-updates','noble-security')
SNAPSHOT='20261227T225405Z'
SNAPSHOT_TIME=dt.datetime(2026,12,27,22,54,5,tzinfo=dt.timezone.utc)
CONTROLLER=('run_id','job_id','attempt','controller_runtime_manifest_sha256','controller_entry_sha256','reservation','runner_image','provisioner')
ENTRY=('suite','requested_https_uri','effective_https_uri','http_status','redirect_count','tls_cert_verified','acquired_at','inrelease_bytes','inrelease_sha256','gpg_verified_cleartext_sha256','signer_fingerprint','release_date','valid_until')
OBSERVED=('raw_sha256','raw_bytes','cleartext_sha256','signer_fingerprint','release_date','valid_until')
def keys(v,k):return type(v) is dict and set(v)==set(k)
def hexn(v,n):return type(v) is str and len(v)==n and re.fullmatch('[0-9a-f]+',v) is not None
def safe_id(v):return type(v) is str and re.fullmatch(r'[A-Za-z0-9_.:/-]{1,128}',v) is not None
def timestamp(v):
 require(type(v) is str and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z',v),'timestamp_shape')
 try:return dt.datetime.strptime(v,'%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=dt.timezone.utc)
 except ValueError:require(False,'timestamp_value')
def uri(suite):
 require(suite in SUITES,'suite')
 return f'https://snapshot.ubuntu.com/ubuntu/{SNAPSHOT}/dists/{suite}/InRelease'
def validate_receipt(receipt,expected,observed,now):
 require(keys(expected,(*CONTROLLER,'keyring_sha256','expected_signer_fingerprints')) and keys(observed,SUITES),'missing_independent_observation')
 require(all(safe_id(expected[k]) for k in ('run_id','job_id','reservation','runner_image','provisioner')) and expected['attempt']==1 and type(expected['attempt']) is int,'expected_controller')
 require(expected['runner_image']=='ubuntu-24.04/20261129.29.1' and expected['provisioner']=='20261111.635' and all(hexn(expected[k],64) for k in ('controller_runtime_manifest_sha256','controller_entry_sha256','keyring_sha256')),'expected_runtime')
 fps=expected['expected_signer_fingerprints'];require(type(fps) is list and 0<len(fps)<=16 and len(set(fps))==len(fps) and all(hexn(x,40) or hexn(x,64) for x in fps),'expected_signers')
 require(keys(receipt,('schema','scope','snapshot_id','controller','started_at','finished_at','keyring','entries','authority')) and receipt['schema']=='ec05-snapshot-acquisition-v1' and receipt['scope']=='ec05-runtime-snapshot-acquisition' and receipt['snapshot_id']==SNAPSHOT and receipt['authority']=='none','receipt_shape')
 require(keys(receipt['controller'],CONTROLLER) and receipt['controller']=={k:expected[k] for k in CONTROLLER},'controller_mismatch')
 k=receipt['keyring'];require(keys(k,('canonical_path','bytes','sha256','root_owned','no_group_world_write')) and k['canonical_path']=='/usr/share/keyrings/ubuntu-archive-keyring.gpg' and type(k['bytes']) is int and 0<k['bytes']<=2*1024**2 and k['sha256']==expected['keyring_sha256'] and k['root_owned'] is True and k['no_group_world_write'] is True,'keyring_mismatch')
 start=timestamp(receipt['started_at']);end=timestamp(receipt['finished_at'])
 require(type(now) is dt.datetime and now.tzinfo is not None and SNAPSHOT_TIME<=start<=end<=now and (end-start).total_seconds()<=900 and (now-end).total_seconds()<=3600,'receipt_time_window')
 require(type(receipt['entries']) is list and len(receipt['entries'])==3,'suite_count')
 seen=set()
 for e in receipt['entries']:
  require(keys(e,ENTRY) and type(e['suite']) is str and e['suite'] in SUITES and e['suite'] not in seen,'suite_mismatch');suite=e['suite'];seen.add(suite)
  require(e['requested_https_uri']==uri(suite) and e['effective_https_uri']==uri(suite) and type(e['http_status']) is int and e['http_status']==200 and type(e['redirect_count']) is int and e['redirect_count']==0 and e['tls_cert_verified'] is True,'acquisition_transport_mismatch')
  o=observed[suite];require(keys(o,OBSERVED),'observed_fields')
  require(type(e['inrelease_bytes']) is int and 0<e['inrelease_bytes']<=2*1024**2 and e['inrelease_bytes']==o['raw_bytes'] and hexn(e['inrelease_sha256'],64) and e['inrelease_sha256']==o['raw_sha256'] and hexn(e['gpg_verified_cleartext_sha256'],64) and e['gpg_verified_cleartext_sha256']==o['cleartext_sha256'],'observed_bytes_mismatch')
  require(e['signer_fingerprint'] in fps and e['signer_fingerprint']==o['signer_fingerprint'],'signer_mismatch')
  acq=timestamp(e['acquired_at']);date=timestamp(e['release_date']);require(date<=SNAPSHOT_TIME<=start<=acq<=end,'release_time_mismatch')
  require(e['release_date']==o['release_date'] and e['valid_until']==o['valid_until'],'observed_release_time_mismatch')
  if e['valid_until'] is None:require(suite=='noble','missing_expiry')
  else:require(timestamp(e['valid_until'])>=max(now,acq,date),'release_expired')
 require(seen==set(SUITES),'suite_missing')
 return {'status':'structural_match_only','authenticated_acquisition':False,'approval':False,'authority':'none'}
