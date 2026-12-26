#!/usr/bin/env python3
"""Independent fictional artifact QA only. No network or audio generation.
Takes PPTX and manifest with titles/photoSha/globalSha/slideAudioShas.
Optional PDF verifies static pages/text; optional --reader-output runs actual
headless LibreOffice Impress on a relocated copy. This never proves audio
playback in an external slide-show viewer.
"""
import argparse, io, json, posixpath, re, hashlib, pathlib, tempfile, shutil, subprocess, sys, wave, math, struct, zipfile
import xml.etree.ElementTree as ET
P='http://schemas.openxmlformats.org/presentationml/2006/main'
A='http://schemas.openxmlformats.org/drawingml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
PKG='http://schemas.openxmlformats.org/package/2006/relationships'
CT='http://schemas.openxmlformats.org/package/2006/content-types'
q=lambda ns,n:f'{{{ns}}}{n}'
def require(ok,msg):
 if not ok:raise AssertionError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def shafile(p):return sha(p.read_bytes())
def xml(z,n):
 b=z.read(n);require(len(b)<=2*1024*1024,'XML bound')
 require(not re.search(br'<!DOCTYPE|<!ENTITY',b,re.I),'DTD/entity prohibited')
 return ET.fromstring(b)
def relation_path(s):
 return '_rels/.rels' if not s else posixpath.join(posixpath.dirname(s),'_rels',posixpath.basename(s)+'.rels')
def rels(z,s):
 result={}
 for r in xml(z,relation_path(s)).findall(q(PKG,'Relationship')):
  k,t,typ=[r.get(x) for x in ('Id','Target','Type')]
  require(k and t and typ and k not in result,'relationship fields')
  require(r.get('TargetMode','Internal')=='Internal','external relationship')
  require(not re.search(r'[\\%?#:]',t),'unsafe OPC URI')
  require(not re.search(r'/(oleObject|package|control|activeXControl|vbaProject)$',typ,re.I),'active relationship')
  n=posixpath.normpath(t.lstrip('/') if t.startswith('/') else posixpath.join(posixpath.dirname(s),t));require(not n.startswith('../') and n!='..' and n in z.namelist(),'unresolved relationship')
  result[k]=(n,typ)
 return result
def waveform(b):
 require(b[:4]==b'RIFF' and b[8:16]==b'WAVEfmt ' and b[36:40]==b'data','canonical PCM fixture expected')
 with wave.open(io.BytesIO(b)) as w:
  n,c,r=w.getnframes(),w.getnchannels(),w.getframerate()
  require(w.getsampwidth()==2 and c in (1,2) and 8000<=r<=48000 and n>0,'PCM format')
  raw=w.readframes(n);require(len(raw)==n*c*2,'PCM truncated')
  rms=math.sqrt(sum((s[0]/32768)**2 for s in struct.iter_unpack('<h',raw))/(n*c));require(rms>.005,'silent PCM')
  return {'frames':n,'channels':c,'sampleRate':r,'duration':n/r,'rms':rms}
def inspect(path,m):
 require(path.suffix.lower()=='.pptx' and 0<path.stat().st_size<16*1024**2,'bound fictional PPTX')
 if m.get('sha256'):require(shafile(path)==m['sha256'],'PPTX SHA mismatch')
 with zipfile.ZipFile(path) as z:
  names=z.namelist();require(len(names)==len(set(names)) and len(names)<=512,'ZIP names')
  require(sum(f.file_size for f in z.infolist())<=32*1024**2,'ZIP expanded bound')
  require(all(not n.startswith('/') and not any(s in ('','.','..') for s in n.split('/')) and '\\' not in n for n in names),'ZIP traversal')
  require(not any(re.search(r'vbaProject|activeX|embeddings/|\.exe$',n,re.I) for n in names),'active parts')
  require(z.testzip() is None,'ZIP CRC')
  for n in names:
   if n.endswith('.rels'):
    source='' if n=='_rels/.rels' else re.sub(r'(^|/)_rels/([^/]+)\.rels$',r'\1\2',n)
    require(not source or source in names,'relationship parent');rels(z,source)
  require(any(x.get('ContentType')=='application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml' for x in xml(z,'[Content_Types].xml').findall(q(CT,'Override'))),'editable PPTX')
  source=next(n for n,t in rels(z,'').values() if t.endswith('/officeDocument'));pr=rels(z,source);doc=xml(z,source)
  sz=doc.find(q(P,'sldSz'));require(abs(int(sz.get('cx'))/int(sz.get('cy'))-16/9)<.02,'aspect ratio')
  slide_ids=doc.findall('.//'+q(P,'sldId'));require(len(slide_ids)==len(m['titles']),'slide count');proof=[]
  for i,(slideid,title) in enumerate(zip(slide_ids,m['titles'])):
   sp,typ=pr[slideid.get(q(R,'id'))];require(typ.endswith('/slide'),'slide relation')
   s=xml(z,sp);sr=rels(z,sp);text=' '.join(x.text or '' for x in s.findall('.//'+q(A,'t')))
   require(title in text and bool(s.findall('.//'+q(P,'sp'))),'editable title')
   require(not any(t in text for j,t in enumerate(m['titles']) if j!=i),'distinct slide')
   if m.get('photoSha'):
    require(any(sha(z.read(sr[x.get(q(R,'embed'))][0]))==m['photoSha'] for x in s.findall('.//'+q(A,'blip')) if x.get(q(R,'embed')) in sr),'character original retained')
   sound=[]
   transitions=s.findall(q(P,'transition'));require(len(transitions)<=1,'one transition')
   require(not s.findall('.//'+q(P,'audio')) and not s.findall('.//'+q(A,'audioFile')),'duplicate timing audio/shape')
   actions=[n for t in transitions for n in t.findall(q(P,'sndAc'))]
   starts=[n for action in actions for n in action.findall(q(P,'stSnd'))]
   require(len(starts)<=1 and len(actions)==len(starts),'one sound action/start')
   require(not s.findall('.//'+q(P,'endSnd')),'no premature end sound')
   for start in starts:
    require(start.get('loop') in ('0','false'),'explicit non-looping audio')
    targets=start.findall(q(P,'snd'));require(len(targets)==1,'sound start target')
    snd=targets[0];embed=snd.get(q(R,'embed'));require(embed and not snd.get(q(R,'link')),'embedded sound only');require(embed in sr,'audio relationship')
    n,typ=sr[embed];require(typ==R+'/audio','internal audio relationship type')
    b=z.read(n);sound.append({'sha256':sha(b),**waveform(b)})
   require(len(s.findall('.//'+q(P,'snd')))==len(sound) and len(s.findall('.//'+q(P,'stSnd')))==len(starts) and len(s.findall('.//'+q(P,'sndAc')))==len(actions),'no extra sound nodes')
   require(sum(typ==R+'/audio' or typ.endswith('/media') for _,typ in sr.values())==len(sound),'duplicate audio relationship')
   proof.append({'title':title,'audio':sound})
  global_sha=m.get('globalSha');local=m.get('slideAudioShas',[])
  require(not global_sha or not any(local),'combined external profile not verified')
  for i,slide in enumerate(proof):
   expected=(global_sha if i==0 else None) if global_sha else (local[i] if i<len(local) else None)
   require(len(slide['audio'])==(1 if expected else 0),'exact transition audio cardinality')
   if expected:require(slide['audio'][0]['sha256']==expected,'exact embedded WAV hash')
 # Independent package reader must see editable shapes, not only XML strings.
 from pptx import Presentation
 pres=Presentation(path);require(len(pres.slides)==len(m['titles']),'independent reader slide count')
 for slide,title in zip(pres.slides,m['titles']):
  require(any(getattr(x,'has_text_frame',False) and title in x.text for x in slide.shapes),'reader editable text')
 return {'pptxSha256':shafile(path),'bytes':path.stat().st_size,'slides':proof,'externalViewerAudioPlayback':'NOT_RUN'}
def pdf(path,titles):
 from pypdf import PdfReader
 r=PdfReader(path);require(not r.is_encrypted and len(r.pages)==len(titles),'static PDF pages')
 banned={'/RichMedia','/Sound','/Movie','/EmbeddedFiles','/EmbeddedFile','/JavaScript','/JS','/Launch','/OpenAction','/AA','/FileAttachment','/3D'}
 seen=set();todo=[r.trailer]
 while todo:
  x=todo.pop()
  if hasattr(x,'get_object'):
   try:x=x.get_object()
   except Exception as er:raise AssertionError('PDF object failed') from er
  if id(x) in seen:continue
  seen.add(id(x));require(len(seen)<100000,'PDF object bound')
  if isinstance(x,dict):
   require(not banned.intersection(map(str,x.keys())),'PDF active dictionary');require(not any(str(v) in banned for v in x.values() if isinstance(v,str)),'PDF active value')
   todo.extend(x.values())
  elif isinstance(x,list):todo.extend(x)
 for i,(pg,title) in enumerate(zip(r.pages,titles)):
  text=pg.extract_text() or '';require(title in text,'static PDF title missing')
  require(not any(t in text for j,t in enumerate(titles) if j!=i),'distinct PDF page')
 return {'pdfSha256':shafile(path),'bytes':path.stat().st_size,'pages':len(titles),'static':True}
p=argparse.ArgumentParser();p.add_argument('pptx',type=pathlib.Path);p.add_argument('--manifest',type=pathlib.Path,required=True);p.add_argument('--pdf',type=pathlib.Path);p.add_argument('--reader-output',type=pathlib.Path)
args=p.parse_args();manifest=json.loads(args.manifest.read_text());proof=inspect(args.pptx,manifest)
if args.pdf:proof['pdf']=pdf(args.pdf,manifest['titles'])
if args.reader_output:
 # Actual reader on isolated pathname; no external relationships already proven.
 # Headless conversion confirms open/render, not speaker or slide-show behavior.
 args.reader_output.mkdir(parents=True,exist_ok=True)
 with tempfile.TemporaryDirectory(prefix='ec05-reader-') as tmp:
  t=pathlib.Path(tmp);source=t/'relocated.pptx';shutil.copyfile(args.pptx,source);require(shafile(source)==proof['pptxSha256'],'relocation hash')
  prof=(t/'profile').as_uri()
  call=subprocess.run(['soffice','-env:UserInstallation='+prof,'--headless','--convert-to','pdf','--outdir',str(args.reader_output.resolve()),str(source)],timeout=90,check=False,capture_output=True,text=True)
  require(call.returncode==0 and (args.reader_output/'relocated.pdf').is_file(),'actual headless Impress open/render failed')
  proof['reader']={'mode':'headless Impress PDF render of relocated copy','pdf':pdf(args.reader_output/'relocated.pdf',manifest['titles']),'audioPlayback':'NOT_RUN'}
print(json.dumps(proof,ensure_ascii=False,indent=2))
