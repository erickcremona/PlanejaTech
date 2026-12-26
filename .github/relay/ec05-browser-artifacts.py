"""Check only new real browser downloads, separately from frozen API decks."""
import hashlib,json,pathlib,re,subprocess,sys
results=pathlib.Path('frontend/test-results')
out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
profiles=['global','perSlide','none','video-static']
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def one(pattern):
 files=list(results.rglob(pattern));assert len(files)==1,(pattern,files)
 return files[0]
for profile in profiles:
 mf=one(profile+('-reader-manifest.json' if profile in ['global','perSlide'] else '-manifest.json'))
 m=json.loads(mf.read_text());assert m['profile']==profile
 artifact=mf.parent/m['name'];assert artifact.parent==mf.parent
 assert re.fullmatch(r'[\w-]+-[a-f0-9]{64}\.pptx',artifact.name)
 assert m['sha256']==sha(artifact) and artifact.stat().st_size==m['bytes']
 cmd=[sys.executable,'.github/relay/ec05-verify-presentation.py',str(artifact),'--manifest',str(mf)]
 if profile=='none':
  pm=one('none-pdf-manifest.json');pdfm=json.loads(pm.read_text());pdf=pm.parent/pdfm['name']
  assert pdf.parent==pm.parent and pdfm['static'] is True and sha(pdf)==pdfm['sha256'] and pdf.stat().st_size==pdfm['bytes']
  cmd.extend(['--pdf',str(pdf)])
 result=subprocess.check_output(cmd,text=True)
 (out/(profile+'.json')).write_text(result)
 print(result)
print('Independent structural checks of real web product outputs passed. External reader playback is a separate exact API deck job.')
