"""Independent actual output oracle. No renderer mocks or PDF repair."""
import argparse,hashlib,json,pathlib
from pypdf import PdfReader
from PIL import Image
p=argparse.ArgumentParser();p.add_argument('pdf',type=pathlib.Path);p.add_argument('--manifest',type=pathlib.Path,required=True);p.add_argument('--photo',type=pathlib.Path,required=True);a=p.parse_args()
m=json.loads(a.manifest.read_text());data=a.pdf.read_bytes();assert hashlib.sha256(data).hexdigest()==m['sha256'] and len(data)==m['bytes'] and m['static'] is True
r=PdfReader(a.pdf);assert len(r.pages)==len(m['titles'])==2,('page-count',len(r.pages))
expected=Image.open(a.photo).convert('RGB');proof=[]
for i,(page,title) in enumerate(zip(r.pages,m['titles'])):
 width=float(page.mediabox.width);height=float(page.mediabox.height)
 assert abs(width-12.8*72)<=2 and abs(height-7.2*72)<=2,('page-size',width,height)
 text=page.extract_text() or '';assert title in text and m['titles'][1-i] not in text,('page-text',i,text)
 assert not any(label in text for label in ('Guardar rascunho','Estúdio Criativo','Exportar PDF','Exportar PPTX','Menu principal','PDF estático, sem áudio ou animações')),('editor-ui',i,text)
 assert not page.get('/Annots'),('annotations',i)
 images=[obj.image.convert('RGB') for obj in page.images]
 assert any(im.size==expected.size and im.tobytes()==expected.tobytes() for im in images),('image',i,[im.size for im in images])
 proof.append({'page':i+1,'widthPt':width,'heightPt':height,'title':title,'imagePixelsExact':True})
print(json.dumps({'pdfSha256':m['sha256'],'pages':proof,'static':True},ensure_ascii=False,indent=2))
