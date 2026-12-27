import re,xml.etree.ElementTree as ET
from probe_contract import PACKAGE,FixtureError
CONTROLS=('QA_NATIVE','QA_HTML_SIMPLE','QA_HTML_EQUIV','QA_ARIA_CUSTOM','QA_HTML_DISABLED','QA_ARIA_DISABLED','QA_HTML_BUTTON')
CB='android.widget.CheckBox';BTN='android.widget.Button'
MARKERS=set(CONTROLS)|{p+s for p in CONTROLS for s in ('_GO','_RESULT_ON','_RESULT_OFF','_EVENTS')}
def rect(v):
 m=re.fullmatch(r'\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]',v or '')
 return list(map(int,m.groups())) if m else None
def overlaps(b,v):
 return bool(b and v and max(b[0],v[0])<min(b[2],v[2]) and max(b[1],v[1])<min(b[3],v[3]))
def matched(n):
 return sorted(m for m in MARKERS if any(t==m or (t.startswith(m) and len(t)>len(m) and t[len(m)].isspace()) for t in (n.get('text',''),n.get('content-desc',''))))
def inventory(xml):
 try: root=ET.fromstring(xml).find('node')
 except ET.ParseError: return {'status':'INVALID_XML','rows':[],'targetStatus':{}}
 if root is None or root.get('package')!=PACKAGE:return {'status':'FIXTURE_NOT_FOREGROUND','rows':[],'targetStatus':{}}
 v=rect(root.get('bounds'));rows=[]
 for n in list(root.iter('node'))[:1000]:
  if n.get('package')!=PACKAGE:continue
  marks=matched(n);cls=n.get('class','')
  if not (marks or n is root or cls=='android.webkit.WebView' or n.get('scrollable')=='true'):continue
  cls=cls if re.fullmatch(r'android\.[A-Za-z0-9_.]+',cls) else 'OTHER'
  b=rect(n.get('bounds'));rows.append({'markers':marks,'class':cls,'bounds':b,'inViewport':overlaps(b,v),**{k:(n.get(k)=='true' if n.get(k) in ('true','false') else None) for k in ('checkable','checked','enabled','clickable','focused','focusable','scrollable')}})
 statuses={}
 for p in CONTROLS:
  found=[r for r in rows if p in r['markers']];exact=[r for r in found if r['class']==(BTN if p=='QA_HTML_BUTTON' else CB)]
  statuses[p]='MISSING_MARKER' if not found else 'CLASS_MISMATCH' if not exact else 'AMBIGUOUS_EXPECTED_CLASS' if len(exact)!=1 else 'EXPECTED_CLASS_VISIBLE' if exact[0]['inViewport'] else 'EXPECTED_CLASS_OFFSCREEN'
 return {'status':'OBSERVED','viewport':v,'nodeCount':sum(1 for _ in root.iter('node')),'rows':rows,'targetStatus':statuses}
