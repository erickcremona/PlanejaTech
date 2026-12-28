import xml.etree.ElementTree as E,sys,re
path,expected=sys.argv[1:3]
r=E.parse(path);pkg='br.com.planejatech.qatermosr2'
ns=list(r.iter('node'))
def get(title):
 xs=[n for n in ns if n.attrib.get('text','').casefold()==title.casefold() and n.attrib.get('package')==pkg]
 assert len(xs)==1
 return xs[0].attrib
c=get('Li e aceito os termos fictícios');b=get('Confirmar')
assert c.get('checkable')=='true' and c.get('enabled')=='true'
assert expected in ['off','on']
assert c.get('checked')==('true' if expected=='on' else 'false')
assert b.get('enabled')==('true' if expected=='on' else 'false')
m=re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]',c['bounds'])
assert m
x1,y1,x2,y2=map(int,m.groups());assert 0<=x1<x2<=10000 and 0<=y1<y2<=10000
if expected=='off':print((x1+x2)//2,(y1+y2)//2)
