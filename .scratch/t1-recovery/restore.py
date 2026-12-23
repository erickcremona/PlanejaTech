# Only the authorized transfer archive's exact members are restored, never
# extracted with an untrusted path or allowed to overwrite existing files.
import hashlib,json,zipfile,pathlib,sys,re
root=pathlib.Path(sys.argv[1]).resolve(strict=True)
archive=pathlib.Path(sys.argv[2])
assert str(root)=='/tmp/planeja-t1-recovery-c882b3b92a0e'
assert hashlib.sha256(archive.read_bytes()).hexdigest()=='37c67712d55b826e38ea8dd27cc6edbf485d2032bd98881c552e8a7462f2bb96'
with zipfile.ZipFile(archive) as z:
 m=json.loads(z.read('MANIFEST.json'))
 assert m['source_commit']=='ed601596f097286bd59b865acd2f1dae3d536883' and m['controller_commit']=='a58ccc95cc9c6ebf333e68c3eddb1cd81ca5844f'
 assert m['target_root']==str(root) and m['revision']==5
 names=[x['path'] for x in m['files']]
 assert len(names)==9 and len(set(names))==9 and sorted(z.namelist())==sorted(names+['MANIFEST.json'])
 prepared=[]
 for row in m['files']:
  name=row['path']; assert name=='.planejatech/sdd-writer.json' or re.fullmatch(r'qa-artifacts/loops/sdd-c882b3b92a0e-84a13c19fcffb008e720/[a-zA-Z0-9./_-]+',name)
  assert '..' not in pathlib.PurePosixPath(name).parts and not name.endswith('.lock') and 'pending' not in name
  info=z.getinfo(name); assert info.file_size==row['size'] and info.file_size<=2*1024*1024
  b=z.read(name); assert hashlib.sha256(b).hexdigest()==row['sha256']
  p=root/name; assert not p.exists(); prepared.append((p,b))
 for p,b in prepared:
  p.parent.mkdir(parents=True,exist_ok=True)
  with p.open('xb') as f:f.write(b)
print('Verified authorized transfer archive and restored exact 9 files')
