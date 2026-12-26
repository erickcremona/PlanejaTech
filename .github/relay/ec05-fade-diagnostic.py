"""A/B diagnostic only; modify only the second slide's visual fade token.
No actual media, timings, relationships, original product bytes or promotion.
"""
import pathlib,zipfile,hashlib,json,xml.etree.ElementTree as ET
import sys
assert len(sys.argv)==3
source=pathlib.Path(sys.argv[1]).resolve();root=pathlib.Path(sys.argv[2]).resolve();out=root/'.github/relay/ec05-fixtures';out.mkdir(parents=True,exist_ok=True)
assert source!=out
sha=lambda b:hashlib.sha256(b).hexdigest()
expected={'global':'5c80b6e5040d9789d33449eb6c43d1dce0c36f2953fd8faadec6c6afb5293e6b','perSlide':'38e0803482fd47b4c5bfbaabee322cbb78c16e8381432ced58913217c239e19d'}
report={}
slide='ppt/slides/slide2.xml';P='{http://schemas.openxmlformats.org/presentationml/2006/main}'
for m in ['global','perSlide']:
 a=source/(m+'.pptx');b=out/(m+'.pptx');assert sha(a.read_bytes())==expected[m]
 with zipfile.ZipFile(a) as z,zipfile.ZipFile(b,'w') as d:
  for info in z.infolist():
   raw=z.read(info.filename)
   if info.filename==slide:
    assert raw.count(b'<p:fade/>')==1
    new=raw.replace(b'<p:fade/>',b'',1)
    x=ET.fromstring(raw).find(P+'transition');y=ET.fromstring(new).find(P+'transition')
    assert x.attrib==y.attrib=={'advClick':'1','advTm':'2000'}
    assert x.find(P+'fade') is not None and y.find(P+'fade') is None
    assert [ET.tostring(c) for c in x if c.tag!=P+'fade']==[ET.tostring(c) for c in y]
    raw=new
   d.writestr(info,raw)
 with zipfile.ZipFile(a) as z,zipfile.ZipFile(b) as d:
  assert z.namelist()==d.namelist()
  changed=[n for n in z.namelist() if z.read(n)!=d.read(n)];assert changed==[slide]
  media={n:sha(z.read(n)) for n in z.namelist() if n.startswith('ppt/media/')}
  assert media=={n:sha(d.read(n)) for n in d.namelist() if n.startswith('ppt/media/')}
  members=[{'path':n,'sourceSha256':sha(z.read(n)),'variantSha256':sha(d.read(n)),'byteCountSource':len(z.read(n)),'byteCountVariant':len(d.read(n))} for n in z.namelist()]
 manifest=json.loads((source/(m+'.json')).read_text());manifest.update(sha256=sha(b.read_bytes()),bytes=b.stat().st_size)
 (out/(m+'.json')).write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
 report[m]={'apiSourceSha256':expected[m],'diagnosticVariantSha256':manifest['sha256'],'changedOnly':changed,'removed':'literal <p:fade/> on slide 2','unchangedAdvanceAttributes':{'advClick':'1','advTm':'2000'},'mediaHashes':media,'status':'NOT_RUN','allMembers':members}
(root/'variant-manifest.json').write_text(json.dumps(report,indent=2)+'\n')
