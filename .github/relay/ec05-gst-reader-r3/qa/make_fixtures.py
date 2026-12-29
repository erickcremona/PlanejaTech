"""Create fictional derived QA decks only; retained originals untouched."""
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED
from hashlib import sha256
from xml.etree import ElementTree as E
import json,sys,struct,wave,subprocess
P='http://schemas.openxmlformats.org/presentationml/2006/main';A='http://schemas.openxmlformats.org/drawingml/2006/main'
def q(uri,name):return '{'+uri+'}'+name
def digest(b):return sha256(b).hexdigest()
root=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(exist_ok=True)
expected={'global':'5c80b6e5040d9789d33449eb6c43d1dce0c36f2953fd8faadec6c6afb5293e6b','perSlide':'38e0803482fd47b4c5bfbaabee322cbb78c16e8381432ced58913217c239e19d'}
report={}
for mode,hash in expected.items():
    path=root/(mode+'.pptx')
    assert digest(path.read_bytes())==hash
    changes={}
    with ZipFile(path) as z,ZipFile(out/(mode+'-markers.pptx'),'w',compression=ZIP_STORED) as w:
        for name in z.namelist():
            raw=z.read(name);b=raw
            if name in ('ppt/slides/slide1.xml','ppt/slides/slide2.xml'):
                d=E.fromstring(raw);tree=d.find('.//'+q(P,'spTree'));tx=d.find(q(P,'transition'));assert tree is not None and tx is not None
                for fade in tx.findall(q(P,'fade')):tx.remove(fade)
                tx.set('advClick','0');tx.set('advTm','2000')
                col='FF0000' if 'slide1' in name else '0000FF'
                shape=E.fromstring('<p:sp xmlns:p="'+P+'" xmlns:a="'+A+'"><p:nvSpPr><p:cNvPr id="99" name="QA owned timing marker"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="8000000" y="2200000"/><a:ext cx="3000000" cy="3000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="'+col+'"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>')
                tree.append(shape);b=E.tostring(d,encoding='utf-8',xml_declaration=True)
            w.writestr(name,b);changes[name]={'original':digest(raw),'derived':digest(b),'changed':raw!=b}
    report[mode]={'original':hash,'derived':digest((out/(mode+'-markers.pptx')).read_bytes()),'members':changes}
# Exact same technical levels as prior fictional fixture, no music. 2s black
# lead, two 2s markers, 3s black tail, known audio lead/delay.
for delay in (0,120):
    raw=out/f'control-{delay}.rgb'; wav=out/f'control-{delay}.wav'; mkv=out/f'control-{delay}.mkv'
    with raw.open('wb') as f:
        for i in range(900):
            rgb=(255,0,0) if 200<=i<400 else (0,0,255) if 400<=i<600 else (0,0,0);f.write(bytes(rgb)*(320*180))
    with wave.open(str(wav),'wb') as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(48000)
        start=96000+delay*48
        f.writeframes(b''.join(struct.pack('<h',(3000 if i<start+96000 else 9000)*(1 if i%2==0 else -1) if start<=i<start+192000 else 0) for i in range(9*48000)))
    subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','320x180','-framerate','100','-i',str(raw),'-i',str(wav),'-c:v','ffv1','-c:a','pcm_s16le',str(mkv)],check=True,timeout=30)
    raw.unlink();report[str(delay)]={'video':digest(mkv.read_bytes()),'audio':digest(wav.read_bytes())}
(out/'fixtures.json').write_text(json.dumps(report,indent=2))
