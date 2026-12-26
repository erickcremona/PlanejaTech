"""Diagnostic window classifier; emits only allowlisted package identities and booleans."""
import re,sys,json,xml.etree.ElementTree as E
def classify(raw, focus, pkg):
    nodes=list(E.fromstring(raw).iter('node'))
    allowed={pkg,'android','com.google.android.documentsui','com.android.documentsui','com.google.android.apps.nexuslauncher','com.android.launcher3'}
    packages=sorted({n.get('package') for n in nodes if n.get('package') in allowed})
    title=any(n.get('resource-id')=='android:id/alertTitle' and (n.get('text') or '') in ("Pixel Launcher isn't responding","Pixel Launcher não está respondendo") for n in nodes)
    anr=any(n.get('resource-id') in ('android:id/aerr_close','android:id/aerr_wait') for n in nodes)
    saves=[n for n in nodes if n.get('package') in ('com.google.android.documentsui','com.android.documentsui') and n.get('enabled')=='true' and n.get('clickable')=='true' and (n.get('text') in ('Save','Salvar','SAVE') or (n.get('resource-id') or '').endswith(':id/action_menu_save'))]
    # Only mCurrentFocus; no raw focus line persists, never infer focus from tree text.
    matches=re.findall(r'mCurrentFocus=[^\n]*?([\w.]+)/[\w.$]+',focus)
    f=matches[0] if len(matches)==1 and matches[0] in allowed else 'unknown'
    return {'packages':packages,'foreground':f,'focusLineCount':len(re.findall(r'(?m)^.*mCurrentFocus=.*$',focus)),'focusComponentMatches':len(matches),'pixelLauncherAnr':title and anr,'osAnr':anr,'saveControls':len(saves),'saveForeground':f in ('com.google.android.documentsui','com.android.documentsui') and not anr and len(saves)==1}
if __name__=='__main__':
    # stdin JSON only; raw window never stored.
    a=json.load(sys.stdin)
    print(json.dumps(classify(a['xml'],a['focus'],a['pkg'])))
