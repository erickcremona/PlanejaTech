#!/usr/bin/env python3
"""One isolated reader alternative: same PCM bytes, automatic media node."""
import hashlib,json,pathlib,re,sys,zipfile
src=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);manifest=pathlib.Path(sys.argv[3]);sha=lambda b:hashlib.sha256(b).hexdigest()
assert sha(src.read_bytes())=='b6bfacfb518bef4fc660f46f43854d03d64f8aa4f2b43612821c35594cc8b7ff'
# Explicit automatic media at root, no shape, no external link, no duration, no repeat/trim.
TIMING=(b'<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
 b'<p:audio><p:cMediaNode vol="100000" showWhenStopped="0"><p:cTn id="2" fill="hold" display="0"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>'
 b'<p:tgtEl><p:sndTgt r:embed="rId3" name="Faixa local"/></p:tgtEl></p:cMediaNode></p:audio></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>')
TRANS=b'<p:transition advClick="1" advTm="2000"><p:cut/>'
SOUND=b'<p:sndAc><p:stSnd loop="0"><p:snd r:embed="rId3" name="Faixa local"/></p:stSnd></p:sndAc>'
with zipfile.ZipFile(src) as a, zipfile.ZipFile(out,'w') as b:
 for info in a.infolist():
  raw=a.read(info.filename)
  if info.filename in ('ppt/slides/slide1.xml','ppt/slides/slide2.xml'):
   assert raw.count(TRANS+SOUND+b'</p:transition>')==1 and b'<p:timing' not in raw
   raw=raw.replace(TRANS+SOUND+b'</p:transition>',TRANS+b'</p:transition>'+TIMING,1)
  b.writestr(info,raw)
records=[]
with zipfile.ZipFile(src) as a,zipfile.ZipFile(out) as b:
 assert a.namelist()==b.namelist()
 for n in a.namelist():
  old=a.read(n);new=b.read(n)
  if old==new:continue
  assert n in ('ppt/slides/slide1.xml','ppt/slides/slide2.xml')
  assert new.replace(TRANS+b'</p:transition>'+TIMING,TRANS+SOUND+b'</p:transition>',1)==old
  records.append({'path':n,'source_sha256':sha(old),'variant_sha256':sha(new)})
 assert len(records)==2
 assert sha(b.read('ppt/media/asset2.wav'))=='67c37607213190aff085652616cac965a3a9256e29884e356f01284c3e47e3da'
 assert sha(b.read('ppt/media/asset3.wav'))=='e467738325682e3c1a5db7fa03e321156b8153a9a6e3909d39c9063447debccc'
manifest.write_text(json.dumps({'source_sha256':sha(src.read_bytes()),'variant_sha256':sha(out.read_bytes()),'exact_changes':records,'advTm_ms':2000,'diagnostic_only':True,'media_and_relationships_unchanged':True},indent=2)+'\n')
