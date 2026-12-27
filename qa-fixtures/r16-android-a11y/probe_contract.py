"""Only semantic fields of known, fictitious controls. No raw XML persisted."""
import re
import xml.etree.ElementTree as ET
PACKAGE='org.example.planeja.a11yfixture'
class FixtureError(Exception): pass

def find_node(xml,label,cls):
    try: tree=ET.fromstring(xml)
    except ET.ParseError as e: raise FixtureError('invalid XML') from e
    top=tree.find('node')
    if top is None or top.get('package')!=PACKAGE:
        raise FixtureError('fixture not foreground')
    matches=[]
    for n in top.iter('node'):
        if n.get('package')!=PACKAGE or n.get('class') not in ((cls,) if isinstance(cls,str) else cls): continue
        if not any(t==label or (t.startswith(label) and len(t)>len(label) and t[len(label)].isspace()) for t in (n.get('text',''),n.get('content-desc',''))): continue
        matches.append(n)
    if not matches: raise FixtureError('missing known control: '+label)
    if len(matches)!=1: raise FixtureError('ambiguous known control: '+label)
    n=matches[0]
    m=re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]',n.get('bounds',''))
    if not m: raise FixtureError('invalid bounds: '+label)
    b=list(map(int,m.groups()))
    if b[2]<=b[0] or b[3]<=b[1]: raise FixtureError('invisible control: '+label)
    state={'label':label,'class':n.get('class'),'bounds':b}
    for k in ('checkable','checked','enabled','clickable'):
        if n.get(k) not in ('true','false'): raise FixtureError('missing '+k)
        state[k]=n.get(k)=='true'
    return state

def classify(samples):
    if len(samples)!=3: raise FixtureError('expected OFF, ON, OFF observations')
    expected=[False,True,False]
    for s in samples:
        if not isinstance(s.get('result'),str) or any(type(s.get(k)) is not bool for k in ('enabled','checked','checkable','buttonEnabled')):
            raise FixtureError('incomplete observation')
    behavior=all(s['result']==('ON' if v else 'OFF') and s['buttonEnabled']==v for s,v in zip(samples,expected))
    semantic=all(s['checkable'] and s['enabled'] and s['checked']==v for s,v in zip(samples,expected))
    return {'behavior':'PASS' if behavior else 'FAIL','semantic':'PASS' if semantic else 'FAIL'}
