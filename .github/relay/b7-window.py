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
def single_focus(raw, allowed):
    # Explicitly parse the entire focus field, not arbitrary nearby activity text.
    lines=re.findall(r'(?m)^\s*mCurrentFocus=(.*)$',raw)
    if not lines:
        return 'absent', None
    if len(lines)!=1:
        return 'ambiguous', None
    match=re.fullmatch(r'Window\{([0-9a-fA-F]+) u(\d+) ([\w.]+)/([\w.$]+)\}', lines[0].strip())
    if not match or match.group(3) not in allowed:
        return 'unqualified', None
    return 'observed', match.groups()

def qualify_full(raw, before, narrow, after, pkg):
    # C-only explicit source profile: full WindowManager dump bracketing
    # UI XML, with window-list consistency check. Never fallback at runtime.
    # Exact same window token, user, package and component must remain stable.
    allowed={pkg,'android','com.google.android.documentsui','com.android.documentsui','com.google.android.apps.nexuslauncher','com.android.launcher3'}
    b,bi=single_focus(before,allowed); n,ni=single_focus(narrow,allowed); a,ai=single_focus(after,allowed)
    # A successful command without recognizable window-list section is not a valid absent field.
    if not re.search(r'(?m)^WINDOW MANAGER WINDOWS \(dumpsys window windows\)\s*$',narrow):
        n,ni='invalid-source',None
    result=classify(raw, before, pkg)
    qualified=(b==a=='observed' and bi==ai and (n=='absent' or (n=='observed' and ni==bi)) and bi[2] in result['packages'])
    result['focusSource']='full-bracketed-current-focus'
    result['sourceWitness']={'before':b,'narrow':n,'after':a,'stableWindow':b==a=='observed' and bi==ai,'narrowConsistent':n=='absent' or (n=='observed' and ni==bi),'uiPackageMatches':bi is not None and bi[2] in result['packages']}
    result['qualification']='qualified' if qualified else 'unqualified'
    result['foreground']=bi[2] if qualified else 'unknown'
    result['saveForeground']=qualified and result['foreground'] in ('com.google.android.documentsui','com.android.documentsui') and not result['osAnr'] and result['saveControls']==1
    return result
if __name__=='__main__':
    # stdin JSON only; raw window never stored.
    a=json.load(sys.stdin)
    if a.get('sourceProfile')=='full-bracketed-current-focus':
        print(json.dumps(qualify_full(a['xml'],a['before'],a['narrow'],a['after'],a['pkg'])))
    else:
        print(json.dumps(classify(a['xml'],a['focus'],a['pkg'])))
