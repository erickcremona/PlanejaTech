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
    for k in ('checkable','checked','enabled','clickable','focused'):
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

EVENT_KEYS=('pd','pu','click','change','kd','ku')
def find_events(xml,prefix):
    # Extract only bounded synthetic counter values, never arbitrary UI text.
    try: tree=ET.fromstring(xml)
    except ET.ParseError as e: raise FixtureError('invalid XML') from e
    top=tree.find('node')
    if top is None or top.get('package')!=PACKAGE: raise FixtureError('fixture not foreground')
    label=prefix+'_EVENTS'
    find_node(xml,label,('android.widget.TextView','android.view.View'))
    pattern=label+''.join(' '+key+r'=(0|[1-9][0-9]{0,3})' for key in EVENT_KEYS)
    values=[]
    for n in top.iter('node'):
        if n.get('package')!=PACKAGE or n.get('class') not in ('android.widget.TextView','android.view.View'): continue
        for t in {n.get('text',''),n.get('content-desc','')}:
            m=re.fullmatch(pattern,t)
            if m: values.append(tuple(map(int,m.groups())))
    if len(values)!=1: raise FixtureError('counter missing or ambiguous')
    return dict(zip(EVENT_KEYS,values[0]))
def transition_ok(before,after,expected):
    return after['result']==('ON' if expected else 'OFF') and after['buttonEnabled']==expected and after['events']['change']==before['events']['change']+1
def classify_keyboard(samples):
    verdict=classify(samples)
    if not all(s.get('focused') is True for s in samples):
        return {'behavior':'FAIL','semantic':'FAIL'}
    for i in (1,2):
        if not transition_ok(samples[i-1],samples[i],i==1) or any(samples[i]['events'][k]!=samples[i-1]['events'][k]+1 for k in ('kd','ku')):
            verdict['behavior']='FAIL'
    return verdict
