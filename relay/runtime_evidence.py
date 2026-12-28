"""Bounded package-stage evidence export. Never installs/fetches/executes reader.
GPG re-verification and dpkg-query only in already scoped disposable root
launcher, not invoked by local tests. Public Ubuntu metadata only.
"""
import datetime as dt,hashlib,json,os,re,sys,tempfile
from pathlib import Path
from guard import require,RUNTIME
sys.path.insert(0,str(Path(__file__).resolve().parent/'runtime'))
import package_preflight as pp
import signed_index_lock as si
import acquisition_receipt as ar
import ec05_runtime_controller as c
from runtime_receipt import verify as verify_runtime
BASE=Path(__file__).resolve().parent
CAP=24*1024**2
MAX=2*1024**2
EVIDENCE_NAMES={'acquisition-receipt.json','controller-expected.json','observed-release.json','ubuntu-archive-keyring.gpg','public-ca-sha256.txt',
 'predownload-pins.json','verified-archives.json','runtime-receipt.json','before-inventory.tsv','post-inventory.tsv','post-inventory-sha256.txt',
 'online-solver-actions.txt','offline-solver-actions.txt','uri-plan-validated.txt','log-selection.json','index-map.tsv'} | {
  'inrelease/'+s+ext for s in ar.SUITES for ext in ('.InRelease','.cleartext','.gpg-status.txt')}
sha=lambda b:hashlib.sha256(b).hexdigest()
def raw(path,cap=MAX):
 path=Path(path);h,n=si.hash_regular(path,cap);b=path.read_bytes()
 require((sha(b),len(b))==(h,n),'export_file_changed')
 return b
def inventory():
 # Same exact argv/environment as controller's inventory reader; no package mutation.
 env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','LC_ALL':'C','HOME':'/root'}
 b,rows=c.read_inventory(env)
 require(len(b)<=MAX,'inventory_bound')
 return b,rows
def public_text(name,b,cap):
 require(isinstance(b,bytes) and 0<len(b)<=cap,'package_evidence_size:'+name)
 require(b'\x00' not in b,'package_evidence_nul')
 return b.decode('utf-8','strict')
def select_solver(b,expected,before):
 t=public_text('solver',b,MAX)
 # Do not export arbitrary log lines or terminal secrets. Preserve only
 # exact action rows and summary, subsequently parse again; original hash retained.
 pp.check_simulation(t,expected,before)
 keep=[l for l in t.splitlines() if re.match(r'^(?:Inst|Conf)\b',l) or pp.SUM.fullmatch(l)]
 filtered='\n'.join(keep)+'\n';pp.check_simulation(filtered,expected,before)
 return filtered.encode()
def select_uri(b,pins):
 t=public_text('uri-plan',b,MAX)
 c.validate_print_uris(t,pins)
 rows=[l for l in t.splitlines() if l.startswith("'")]
 c.validate_print_uris('\n'.join(rows)+'\n',pins)
 require(len(rows)==263,'uri_plan_count')
 return ('\n'.join(rows)+'\n').encode()
def match_index_pins(pins,lock,releases,history,expected_keyring,receipt):
 # No Packages bodies in artifact: verify signed release index references
 # and closed archive/pin associations, but cannot independently reconstruct
 # actual Package stanzas without their index contents.
 require(pins.get('schema')=='ec05-runtime-pins-v1' and pins.get('snapshot')==ar.SNAPSHOT and
         pins.get('keyring_sha256')==expected_keyring and pins.get('acquisition_binding')=='structural_only' and pins.get('authority')=='none' and
         pins.get('acquisition_receipt_sha256')==sha(json.dumps(receipt,sort_keys=True,separators=(',',':')).encode()) and
         pins.get('historical_download_observations_sha256')==pp.PIN,'pin_receipt_binding')
 indexes=pins.get('indexes',[]);require(type(indexes) is list and len(indexes)==12,'index_lock_count')
 expected={(suite,meta):(h,sz) for suite,idx in releases.items() for meta,(h,sz) in idx.items()}
 seen={}
 for r in indexes:
  require(set(r)=={'suite','meta','compressed_sha256','uncompressed_sha256','uncompressed_bytes'},'index_lock_shape')
  key=(r['suite'],r['meta'])
  require(key not in seen and expected.get(key)==(r['uncompressed_sha256'],r['uncompressed_bytes']) and re.fullmatch('[a-f0-9]{64}',r['compressed_sha256']),'index_signed_reference')
  seen[key]=expected[key]
 require(seen==expected,'index_signed_reference_complete')
 require(lock.get('snapshot')==ar.SNAPSHOT,'archive_lock_snapshot')
 packages=pins.get('packages',[]);archives=lock.get('packages',[])
 require(type(packages) is list and type(archives) is list and len(packages)==len(archives)==263,'package_lock_count')
 # Reuse pure strict historical pin derivation from records, independently
 # verify all signed-index references against reverified Release cleartext.
 records={};pmap={}
 for row in packages:
  key=(row['package'],row['version'],row['architecture'])
  require(key not in records,'duplicate_package_pin');records[key]=row['signed_indexes'];pmap[key]=row
  require(type(row['signed_indexes']) is list and all(expected.get((i['suite'],i['meta']),(None,None))[0]==i['index_sha256'] for i in row['signed_indexes']),'package_index_reference')
 derived=si.derive_pins(records,history)
 require(derived['packages']==packages and derived['archives_bytes']==pins['archives_bytes'] and derived['gross_installed_kib']==pins['gross_installed_kib'],'pin_rederivation_mismatch')
 amap={};names=set()
 for r in archives:
  require(set(r)=={'name','package','version','architecture','sha256','bytes'},'archive_lock_shape')
  key=(r['package'],r['version'],r['architecture']);require(key not in amap and key in pmap and re.fullmatch(r'[A-Za-z0-9_+.%~-]+\.deb',r['name']) and r['name'] not in names,'archive_lock_reference');names.add(r['name'])
  p=pmap[key];require((r['sha256'],r['bytes'])==(p['sha256'],p['bytes']),'archive_pin_mismatch');amap[key]=r
 require(set(amap)==set(pmap) and lock['total_bytes']==pins['archives_bytes'],'archive_lock_total')
def write_evidence(dest,files):
 require(not dest.exists() and dest.parent.is_dir(),'package_evidence_destination')
 require(set(files)==EVIDENCE_NAMES and sum(len(b) for b in files.values())<=CAP-65536,'package_evidence_aggregate_bound_or_allowlist')
 require(all(isinstance(b,bytes) and 0<len(b)<=MAX for b in files.values()),'package_evidence_per_file_bound')
 dest.mkdir(mode=0o700)
 for n,b in sorted(files.items()):
  require(re.fullmatch(r'[a-z0-9A-Z_.-]+(?:/[a-z0-9A-Z_.-]+)?',n) and '/..' not in n and not n.startswith('.'),'package_evidence_path')
  p=dest/n;p.parent.mkdir(exist_ok=True);p.write_bytes(b)
 manifest={'status':'package_evidence_structural_match_only','authority':'none','network_attestation':False,'packages_index_bodies_exported':False,'package_stanza_independent_reconstruction':False,'provisioner_expected_only':'20261111.635','provisioner_observed':None,'provisioner_qualified':False,'provisioner_qualification_required':'official_same_numeric_job_setup_log_after_run','files':{n:{'sha256':sha(b),'bytes':len(b)} for n,b in sorted(files.items())},'bytes':sum(len(b) for b in files.values()),'limit_bytes':CAP}
 encoded=(json.dumps(manifest,sort_keys=True)+'\n').encode();require(len(encoded)<=65536,'package_evidence_manifest_cap')
 (dest/'manifest.json').write_bytes(encoded)
def collect(root,dest,before_path,receipt_path,run,commit):
 root=Path(root);dest=Path(dest)
 files={};now=dt.datetime.now(dt.timezone.utc)
 def take(name,source,cap=MAX):
  b=raw(source,cap);files[name]=b;return b
 receiptbytes=take('acquisition-receipt.json',root/'acquisition-receipt.json',65536);receipt=json.loads(receiptbytes)
 expected=json.loads(take('controller-expected.json',root/'controller-expected.json',65536))
 require(expected['run_id']==run and expected['job_id']=='ec05_global12' and expected['attempt']==1 and expected['controller_runtime_manifest_sha256']==RUNTIME and expected['controller_entry_sha256']==sha(raw(BASE/'runtime/controller_entry.py')) and expected['expected_signer_fingerprints']==list(si.UBUNTU_SIGNERS),'evidence_run_binding')
 observed_original=json.loads(take('observed-release.json',root/'observed-release.json',65536))
 key=c.KEYRING;st=si.safe_regular(key,MAX);require(st.st_uid==0 and not st.st_mode&0o022,'evidence_keyring_ownership')
 keybytes=take('ubuntu-archive-keyring.gpg',key);require(sha(keybytes)==expected['keyring_sha256'],'evidence_keyring_mismatch')
 ca=take('public-ca-sha256.txt',root/'public-ca-sha256.txt',1024)
 require(ca.decode().strip()==si.hash_regular(c.CA,MAX)[0],'evidence_ca_changed')
 obs={};releases={};relrows=[]
 for suite in ar.SUITES:
  n=f'snapshot.ubuntu.com_ubuntu_{ar.SNAPSHOT}_dists_{suite}_InRelease';p=root/'inrelease'/n
  b=take('inrelease/'+suite+'.InRelease',p);si.cleartext_envelope(b)
  with tempfile.TemporaryDirectory(dir=root) as temp:
   plain=Path(temp)/'cleartext'
   status=si.command(['/usr/bin/gpgv','--status-fd','1','--homedir',temp,'--keyring',str(key),'--output',str(plain),str(p)],limit=65536)
   signer=si.validsig_fingerprint(status);textbytes=raw(plain);text=public_text('release-cleartext',textbytes,MAX)
  # Bind independently rederived authenticated cleartext to actual observed HTTPS receipt.
  actual,indexes=si.authenticated_release(text,now);require(actual==suite,'evidence_release_suite')
  fields=si.stanzas(text)[0]
  relrows.append({'name':n,'suite':suite,'sha256':sha(b),'authenticated_cleartext_sha256':sha(textbytes)})
  obs[suite]={'raw_sha256':sha(b),'raw_bytes':len(b),'cleartext_sha256':sha(textbytes),'signer_fingerprint':signer,'release_date':c.utc_date(fields['Date']),'valid_until':c.utc_date(fields['Valid-Until']) if 'Valid-Until' in fields else None}
  releases[suite]=indexes
  files['inrelease/'+suite+'.cleartext']=textbytes;files['inrelease/'+suite+'.gpg-status.txt']=status.encode()
 require(obs==observed_original and ar.validate_receipt(receipt,expected,obs,now)['status']=='structural_match_only','evidence_acquisition_mismatch')
 pins=json.loads(take('predownload-pins.json',root/'predownload-pins.json'))
 require(sorted(pins['release'],key=lambda r:r['suite'])==sorted(relrows,key=lambda r:r['suite']),'evidence_release_lock_mismatch')
 lockbytes=take('verified-archives.json',root/'verified-archives.json');lock=json.loads(lockbytes)
 runtimebytes=take('runtime-receipt.json',receipt_path,65536);verify_runtime(runtimebytes,lockbytes,run,commit)
 history=raw(BASE/'runtime/package-download-observations.json')
 match_index_pins(pins,lock,releases,history,expected['keyring_sha256'],receipt)
 # Independent full public package inventory before/after, check exact
 # expected delta and controller's observed post hash.
 beforebytes=take('before-inventory.tsv',before_path);before=pp.parse_inventory(beforebytes.decode());pp.check_already(before)
 postbytes,post=inventory();files['post-inventory.tsv']=postbytes
 posthash=take('post-inventory-sha256.txt',root/'post-inventory-sha256.txt',1024)
 require(posthash==sha(postbytes).encode()+b'\n','evidence_post_inventory_hash')
 historical=pp.load_historical(history);pp.check_post(before,post,historical);pp.check_already(post)
 filterhash={}
 for source,n,selector in [('simulation.log','online-solver-actions.txt',lambda b:select_solver(b,historical,before)),('offline-simulation.log','offline-solver-actions.txt',lambda b:select_solver(b,historical,before)),('uri-plan.log','uri-plan-validated.txt',lambda b:select_uri(b,pins))]:
  b=raw(root/source);selected=selector(b);files[n]=selected;filterhash[source]={'original_sha256':sha(b),'original_bytes':len(b),'selected_sha256':sha(selected),'selected_bytes':len(selected),'selected_file':n}
 files['log-selection.json']=json.dumps(filterhash,sort_keys=True).encode()+b'\n'
 files['index-map.tsv']=take('index-map.tsv',root/'indexes.tsv',32768);si.parse_index_map(files['index-map.tsv'].decode(),releases)
 require(si.hash_regular(key,MAX)[0]==sha(keybytes),'evidence_keyring_changed')
 write_evidence(dest,files)
if __name__=='__main__':
 mode=sys.argv[1]
 require(os.geteuid()==0,'runtime_evidence_root')
 if mode=='before':
  p=Path(sys.argv[2]);require(not p.exists() and p.parent.is_dir(),'before_inventory_output')
  b,r=inventory();pp.check_already(r);p.write_bytes(b)
 elif mode=='collect':
  require(len(sys.argv)==8,'collect_args');collect(*sys.argv[2:])
 else:raise ValueError('unknown_evidence_action')
