import hashlib,base64,tarfile,sys,pathlib
phase='file'
try:
 p=pathlib.Path(sys.argv[1]);raw=p.read_bytes()
 sha=lambda b:hashlib.sha256(b).hexdigest()
 assert len(raw)==2457117 and sha(raw)=='250b5175d647f969745d4eab351d39a3a0bd2039eac1c0444ebe87e4d301b2c2'
 assert base64.b64encode(hashlib.sha512(raw).digest()).decode()=='/1FZuI/nWLOxvDSNTyTh5dYaVenQvAzfBm3c+jkVCiaPeuR1rSoEKS5plM8l8cJxp2TLD3BhNNtYVp4lHkh4Og=='
 phase='archive'
 with tarfile.open(p,'r:gz') as t:
  members=t.getmembers()
  assert len(members)==298 and len({m.name for m in members})==298 and all(m.isfile() and m.name.startswith('package/') and '..' not in pathlib.PurePosixPath(m.name).parts for m in members)
  phase='member'
  m=t.getmember('package/dist/bundles/mediabunny.mjs');bundle=t.extractfile(m).read()
  phase='bundle-integrity'
  assert len(bundle)==1662754 and sha(bundle)=='1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf'
 phase='write'
 with pathlib.Path(sys.argv[2]).open('xb') as f: f.write(bundle)
 print('Verified')
except BaseException:
 print('FAIL:'+phase);sys.exit(1)
