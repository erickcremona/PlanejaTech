"""Only deterministic, nonmusical QA markers from exact historical template.
No playback, product, network, or external data. Runtime fixture output must
be disposable and pinned by independent reviewer before any reader launch.
"""
from pathlib import Path
import hashlib, io, struct, zipfile, re, json, wave, xml.etree.ElementTree as ET
BASE=Path(__file__).resolve().parent
sha=lambda b:hashlib.sha256(b).hexdigest()
TEMPLATE='5c80b6e5040d9789d33449eb6c43d1dce0c36f2953fd8faadec6c6afb5293e6b'
JS='37abb340ddcf7b2ee2dd055a8ef91c347497de259a44356858bdaf4f2de746bb'
S1='ppt/slides/slide1.xml'; S2='ppt/slides/slide2.xml'; W='ppt/media/asset2.wav'
OLD=b'<p:transition advClick="1" advTm="2000">'
NEW=b'<p:transition advClick="1" advTm="6000"><p:cut/>'
SND=rb'<p:sndAc><p:stSnd loop="0"><p:snd r:embed="rId3" name="Faixa local"/></p:stSnd></p:sndAc>'
def require(ok,msg):
 if not ok:raise ValueError(msg)
def source_pcm():
 """Transliteration verified independently against exact original JS."""
 require(sha((BASE/'historical-noise-line.js').read_bytes())==JS,'historical generator changed')
 n=0x12345678; out=bytearray(576000*2); mask=0xffffffff
 for i in range(576000):
  n=(n^(n<<13))&mask;n=(n^(n>>17))&mask;n=(n^(n<<5))&mask
  struct.pack_into('<h',out,2*i,n%12001-6000)
 return bytes(out)
def wav(raw):
 require(len(raw)==1152000,'raw length')
 return struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',len(raw)+36,b'WAVE',b'fmt ',16,1,1,48000,96000,2,16,b'data',len(raw))+raw
def members(deck):
 require(len(deck)<2_000_000,'deck size')
 with zipfile.ZipFile(io.BytesIO(deck)) as z:
  names=z.namelist();require(len(names)==len(set(names)) and len(names)<100,'duplicate/bounded ZIP')
  require(all(not n.startswith('/') and '..' not in n.split('/') for n in names),'unsafe ZIP member')
  require(sum(x.file_size for x in z.infolist())<4_000_000 and z.testzip() is None,'members bounded and CRC')
  d={n:z.read(n) for n in names}
 return d
def transform(template,raw,silent=False):
 require(sha(template)==TEMPLATE,'template digest mismatch')
 original=members(template);d=dict(original)
 require(d[S1].count(OLD)==1 and d[S2].count(OLD+b'<p:fade/>')==1,'exact transition mismatch')
 require(len(re.findall(SND,d[S1]))==1 and b'<p:sndAc>' not in d[S2],'one global audio action required')
 d[S1]=d[S1].replace(OLD,NEW,1);d[S2]=d[S2].replace(OLD+b'<p:fade/>',NEW,1);d[W]=wav(raw)
 if silent:d[S1]=re.sub(SND,b'',d[S1],count=1)
 for n,b in d.items():
  if n.endswith(('.xml','.rels')):
   root=ET.fromstring(b)
   if n.endswith('.rels'):require(all(x.get('TargetMode')!='External' and not re.match(r'^[a-zA-Z]+:',x.get('Target','')) for x in root),'external relationship')
 dst=io.BytesIO()
 with zipfile.ZipFile(io.BytesIO(template)) as a,zipfile.ZipFile(dst,'w') as z:
  for inf in a.infolist():z.writestr(inf,d[inf.filename])
 actual=members(dst.getvalue())
 require(actual==d and {n for n in d if d[n]!=original[n]}=={S1,S2,W},'unexpected transformed members')
 return dst.getvalue()
def build():
 template=(BASE/'global-template.pptx').read_bytes();raw=source_pcm()
 files={'source.wav':wav(raw),'restart.wav':wav(raw[:576000]*2)}
 files['reader-global.pptx']=transform(template,raw);files['reader-silent.pptx']=transform(template,raw,True)
 a,b=members(files['reader-global.pptx']),members(files['reader-silent.pptx'])
 require({n for n in a if a[n]!=b[n]}=={S1} and re.sub(SND,b'',a[S1],count=1)==b[S1],'silent delta')
 manifest={k:{'sha256':sha(v),'bytes':len(v)} for k,v in files.items()}
 manifest['source_pcm_sha256']=sha(raw);manifest['restart_pcm_sha256']=sha(raw[:576000]*2)
 manifest['global_members']={k:sha(v) for k,v in a.items()};manifest['silent_members']={k:sha(v) for k,v in b.items()}
 return files,manifest
def prepare(out):
 files,manifest=build()
 out.mkdir(mode=0o700,exist_ok=False)
 for n,data in files.items():(out/n).write_bytes(data)
 (out/'manifest.json').write_text(json.dumps(manifest,sort_keys=True,indent=2)+'\n')
 return manifest
if __name__=='__main__':
 import sys
 if len(sys.argv)!=2:raise SystemExit('usage: fixture.py NEW_DISPOSABLE_DIR')
 prepare(Path(sys.argv[1]))
