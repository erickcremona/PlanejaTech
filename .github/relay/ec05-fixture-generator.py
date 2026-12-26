import zipfile, pathlib, re, wave, struct
from pptx import Presentation
from pptx.util import Inches
import argparse
parser=argparse.ArgumentParser();parser.add_argument('directory',type=pathlib.Path);parser.add_argument('fictional_png',type=pathlib.Path);args=parser.parse_args();p=args.directory;p.mkdir(parents=True,exist_ok=True);image=args.fictional_png
def tone(name,seconds,level):
 with wave.open(str(p/name),'wb') as w:
  w.setnchannels(1);w.setsampwidth(2);w.setframerate(48000)
  w.writeframes(struct.pack('<'+'h'*(seconds*48000),*((1 if i%48<24 else -1)*level for i in range(seconds*48000))))
tone('global.wav',4,1500);tone('local1.wav',2,3000);tone('local2.wav',2,9000)
titles=['Primeiro quadro QA & imaginação','Segundo quadro QA < 3']
for mode in ('global','perSlide'):
 r=Presentation();r.slide_width=Inches(13.333333333);r.slide_height=Inches(7.5)
 for i,title in enumerate(titles):
  s=r.slides.add_slide(r.slide_layouts[5]);s.shapes.title.text=title
  s.shapes.add_picture(str(image), Inches(2),Inches(2),width=Inches(2),height=Inches(2))
  if mode=='global' and i==0 or mode=='perSlide':
   w=p/('global.wav' if mode=='global' else f'local{i+1}.wav')
   s.shapes.add_movie(str(w),Inches(1),Inches(5),Inches(1),Inches(1),mime_type='audio/wav')
 raw=p/(mode+'-raw.pptx');r.save(raw)
 with zipfile.ZipFile(raw) as z,zipfile.ZipFile(p/(mode+'.pptx'),'w',zipfile.ZIP_DEFLATED) as out:
  for f in z.infolist():
   b=z.read(f.filename)
   if re.fullmatch(r'ppt/slides/slide\d+.xml',f.filename):
    s=b.decode().replace('<a:videoFile','<a:audioFile').replace('<p:video>','<p:audio>').replace('</p:video>','</p:audio>').replace('delay="indefinite"','delay="0"')
    s=s.replace('<p:cMediaNode vol="80000">','<p:cMediaNode vol="100000" numSld="'+('2' if mode=='global' else '1')+'">')
    b=s.encode()
   if re.fullmatch(r'ppt/slides/_rels/slide\d+.xml.rels',f.filename):b=b.replace(b'/relationships/video"',b'/relationships/audio"')
   out.writestr(f.filename,b)
# Independent adversarial fixture variants, not products:
def bad(name,fn):
 with zipfile.ZipFile(p/'global.pptx') as z,zipfile.ZipFile(p/(name+'.pptx'),'w',zipfile.ZIP_DEFLATED) as out:
  for f in z.infolist():out.writestr(f.filename,fn(f.filename,z.read(f.filename)))
bad('external',lambda n,b:b.replace(b'Target="../media/media1.wav"',b'Target="https://example.invalid/audio.wav" TargetMode="External"') if n.endswith('.rels') else b)
bad('untimed',lambda n,b:b.replace(b'<p:audio>',b'<p:video>').replace(b'</p:audio>',b'</p:video>') if n=='ppt/slides/slide1.xml' else b)
bad('global-restarts',lambda n,b:b.replace(b'numSld="2"',b'numSld="1"') if n=='ppt/slides/slide1.xml' else b)
bad('broken-shape',lambda n,b:re.sub(rb'spid="\d+"',b'spid="999"',b) if n=='ppt/slides/slide1.xml' else b)
bad('wrong-media',lambda n,b:bytes(len(b)) if n.endswith('.wav') else b)

bad('no-start',lambda n,b:b.replace(b'delay="0"',b'delay="indefinite"') if n=='ppt/slides/slide1.xml' else b)
