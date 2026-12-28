"""Synthetic metadata only. No GPG, dpkg-query, apt, or actual observation."""
import unittest,tempfile,json
from pathlib import Path
import runtime_evidence as e
class Evidence(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.history=(e.BASE/'runtime/package-download-observations.json').read_bytes()
  cls.expected=e.pp.load_historical(cls.history)
  actual=json.loads(cls.history)['packages']
  cls.releases={s:{c+'/binary-amd64/Packages':(e.sha((s+c).encode()),1000) for c in ('main','universe','restricted','multiverse')} for s in e.ar.SUITES}
  records={}
  for row in actual:
   n,v,a=row['package'],row['version'],row['arch'];suite,component=row['suite'].split('/');meta=component+'/binary-amd64/Packages'
   records[n,v,a]=[dict(suite=suite,meta=meta,index_sha256=cls.releases[suite][meta][0],stanza_sha256=e.sha(('stanza'+n).encode()),sha256=e.sha(('deb'+n).encode()),size='100000',filename=f'pool/{component}/a/{n}/{n}_{v}_{a}.deb',installed_size='100')]
  cls.receipt={'synthetic':True};cls.key='a'*64
  cls.pins=e.si.derive_pins(records,cls.history)
  cls.pins.update(keyring_sha256=cls.key,acquisition_binding='structural_only',authority='none',acquisition_receipt_sha256=e.sha(json.dumps(cls.receipt,sort_keys=True,separators=(',',':')).encode()),indexes=[{'suite':s,'meta':m,'compressed_sha256':e.sha(('c'+s+m).encode()),'uncompressed_sha256':h,'uncompressed_bytes':sz} for s,idx in cls.releases.items() for m,(h,sz) in idx.items()])
  cls.lock={'snapshot':e.ar.SNAPSHOT,'total_bytes':cls.pins['archives_bytes'],'packages':[dict(name=p['package']+'.deb',package=p['package'],version=p['version'],architecture=p['architecture'],sha256=p['sha256'],bytes=p['bytes']) for p in cls.pins['packages']]}
 def test_signed_references_and_lock_crosscheck(self):
  e.match_index_pins(self.pins,self.lock,self.releases,self.history,self.key,self.receipt)
  p=json.loads(json.dumps(self.pins));p['indexes'][0]['uncompressed_sha256']='f'*64
  with self.assertRaises(ValueError):e.match_index_pins(p,self.lock,self.releases,self.history,self.key,self.receipt)
  lock=json.loads(json.dumps(self.lock));lock['packages'][0]['sha256']='f'*64
  with self.assertRaises(ValueError):e.match_index_pins(self.pins,lock,self.releases,self.history,self.key,self.receipt)
 def test_uri_filter_no_secret_or_wrong_host(self):
  t="diagnostic not exported: secret synthetic\n"+''.join(f"'https://snapshot.ubuntu.com/ubuntu/{e.ar.SNAPSHOT}/{p['filename']}' {p['package']}.deb {p['bytes']}\n" for p in self.pins['packages'])
  selected=e.select_uri(t.encode(),self.pins);self.assertNotIn(b'secret',selected)
  with self.assertRaises(ValueError):e.select_uri(t.replace('snapshot.ubuntu.com','example.invalid',1).encode(),self.pins)
 def test_solver_filter_no_nonaction_output(self):
  before={};rows=[]
  for i,(n,(v,a)) in enumerate(self.expected.items()):
   if i<6:before[n,a]=('0.0','ii ')
   rows.append(f"Inst {n}"+(' [0.0]' if i<6 else '')+f" ({v} Ubuntu [{a}])")
   rows.append(f"Conf {n} ({v} Ubuntu [{a}])")
  t=('secret synthetic\n'+'\n'.join(rows)+'\n6 upgraded, 257 newly installed, 0 to remove and 0 not upgraded.\n').encode()
  selected=e.select_solver(t,self.expected,before);self.assertNotIn(b'secret',selected)
  with self.assertRaises(ValueError):e.select_solver(t.replace(b'6 upgraded',b'7 upgraded'),self.expected,before)
 def test_exact_allowlist_and_cap(self):
  with tempfile.TemporaryDirectory() as d:
   base=Path(d);files={n:b'x' for n in e.EVIDENCE_NAMES}
   e.write_evidence(base/'ok',files)
   self.assertTrue((base/'ok/manifest.json').exists())
   for bad in (dict(files,**{'raw-index.Packages':b'data'}),{k:v for k,v in files.items() if k!='before-inventory.tsv'},dict(files,**{'before-inventory.tsv':b'x'*e.CAP})):
    with self.assertRaises(ValueError):e.write_evidence(base/'bad',bad)
if __name__=='__main__':unittest.main()
