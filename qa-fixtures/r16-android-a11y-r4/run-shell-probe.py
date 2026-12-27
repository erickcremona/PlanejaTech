#!/usr/bin/env python3
"""Separate UIAutomator session; executes only on a disposable, offline user emulator."""
import json,os,re,subprocess,sys,time,uuid
from pathlib import Path
from probe_contract import PACKAGE, FixtureError, find_node, find_events, classify, transition_ok, classify_keyboard
CB='android.widget.CheckBox'; BTN='android.widget.Button'; TXT=('android.widget.TextView','android.view.View')
SERIAL=os.environ.get('ANDROID_SERIAL','')
def adb(*args):
    return subprocess.run(['adb','-s',SERIAL,*args],check=True,capture_output=True,text=True,timeout=45).stdout.strip()
def guard():
    lines=subprocess.run(['adb','devices'],check=True,capture_output=True,text=True,timeout=10).stdout.splitlines()[1:]
    devices=[l.split() for l in lines if l.strip()]
    if not re.fullmatch(r'emulator-\d+',SERIAL) or devices!=[[SERIAL,'device']]: raise FixtureError('exactly one disposable emulator required')
    if adb('shell','getprop','ro.kernel.qemu')!='1' or adb('shell','getprop','ro.build.type')!='user' or adb('shell','getprop','ro.debuggable')!='0' or adb('shell','getprop','ro.build.version.sdk')!='35': raise FixtureError('unexpected emulator profile')
    if not adb('shell','pm','path',PACKAGE).startswith('package:'): raise FixtureError('fixture not installed')
    # No permissions change; operator is responsible for establishing offline fixture environment.
    return {key:adb('shell','getprop',key) for key in ('ro.build.type','ro.debuggable','ro.build.version.sdk','ro.build.fingerprint','ro.kernel.qemu')}
def read_tree():
    path='/sdcard/qa-a11y-'+uuid.uuid4().hex+'.xml'
    try:
        adb('shell','uiautomator','dump',path)
        return adb('shell','cat',path)
    finally:
        adb('shell','rm','-f',path)
def get_state(prefix):
    xml=read_tree(); check=find_node(xml,prefix,CB)
    button=find_node(xml,prefix+'_GO',BTN)
    results=[]
    for v in ('ON','OFF'):
        try: results.append((v,find_node(xml,prefix+'_RESULT_'+v,TXT)))
        except FixtureError as exc:
            if not str(exc).startswith('missing known control'): raise
    if len(results)!=1: raise FixtureError('result marker absent/ambiguous')
    # Return only known synthetic semantic fields.
    return dict(check,result=results[0][0],buttonEnabled=button['enabled'],button=button,events=find_events(xml,prefix))
def tap(state):
    x1,y1,x2,y2=state['bounds']
    if not(0<=x1<x2<=900 and 0<=y1<y2<=2400):raise FixtureError('touch outside expected viewport')
    fresh=read_tree();current=find_node(fresh,state['label'],CB)
    if current['bounds']!=state['bounds']:raise FixtureError('target moved before touch')
    adb('shell','input','tap',str((x1+x2)//2),str((y1+y2)//2))
    # Real touch only. Never issue a second touch to recover a missing transition.
def wait_transition(prefix,before,expected):
    started=time.monotonic();last=before
    while True:
        last=get_state(prefix)
        if transition_ok(before,last,expected):
            return dict(last,transitionObserved=True,waitMs=int((time.monotonic()-started)*1000))
        if last['events']['change']>before['events']['change']+1 or time.monotonic()-started>=10:
            return dict(last,transitionObserved=False,waitMs=int((time.monotonic()-started)*1000))
        time.sleep(.25)
def run_control(prefix,keyboard=False):
    samples=[get_state(prefix)]
    if not samples[0]['enabled'] or samples[0]['result']!='OFF' or samples[0]['buttonEnabled']:
        raise FixtureError('expected enabled OFF fixture control')
    for expected in (True,False):
        if keyboard:
            if not get_state(prefix)['focused']:raise FixtureError('keyboard target lost focus')
            adb('shell','input','keyevent','62')
        else: tap(samples[-1])
        samples.append(wait_transition(prefix,samples[-1],expected))
        if not samples[-1]['transitionObserved']:
            return {'samples':samples,'behavior':'FAIL','semantic':'FAIL' if any(not s['checkable'] for s in samples) else 'NOT_VERIFIED'}
    return {'samples':samples,**(classify_keyboard(samples) if keyboard else classify(samples))}
def focus_custom_with_tab():
    marker='QA_ARIA_CUSTOM'
    first=get_state(marker)
    moved=not first['focused'];states=[first['focused']]
    for _ in range(16):
        adb('shell','input','keyevent','61')
        time.sleep(.3)
        cur=get_state(marker)
        states.append(cur['focused'])
        if not cur['focused']: moved=True
        if moved and cur['focused']: return {'status':'OBSERVED','focusSequence':states}
    return {'status':'NOT_OBSERVED','focusSequence':states}
def negative_probe(prefix):
    xml=read_tree();before=find_node(xml,prefix,CB);event_before=find_events(xml,prefix)
    # A distinct fake negative can be touched to discriminate misleading AX state from
    # actual state logic, even if aria-disabled wasn't mapped correctly. Never terms.
    if prefix=='QA_HTML_DISABLED' and before['enabled']:
        raise FixtureError('HTML disabled positive guard unexpectedly enabled')
    tap(before);started=time.monotonic();seen=[]
    while True:
        xml=read_tree();after=find_node(xml,prefix,CB);event_after=find_events(xml,prefix)
        seen.append({'node':after,'events':event_after})
        if event_after['change']!=event_before['change'] or time.monotonic()-started>=3:break
    keyboard={'status':'NOT_RUN','reason':'disabled control did not receive focus after real tap'}
    if prefix=='QA_ARIA_DISABLED' and seen[-1]['node']['focused']:
        base=seen[-1]['events']
        adb('shell','input','keyevent','62')
        started=time.monotonic();key_samples=[]
        while True:
            xml=read_tree();n=find_node(xml,prefix,CB);e=find_events(xml,prefix);key_samples.append({'node':n,'events':e})
            if e['change']!=base['change'] or time.monotonic()-started>=3:break
        received=key_samples[-1]['events']['kd']==base['kd']+1 and key_samples[-1]['events']['ku']==base['ku']+1
        stable=all(v['events']['change']==base['change'] and not v['node']['checked'] for v in key_samples)
        keyboard={'status':'OBSERVED' if received else 'NOT_VERIFIED','behavior':'PASS' if received and stable else ('FAIL' if not stable else 'NOT_VERIFIED'),'observations':key_samples}
    touch_reached=seen[-1]['events']['click']>event_before['click']
    stable=all(v['events']['change']==event_before['change'] and not v['node']['checked'] for v in seen)
    return {'before':before,'eventsBefore':event_before,'observations':seen,'keyboard':keyboard,'touchReached':touch_reached,
       'behavior':'FAIL' if not stable else ('NOT_VERIFIED' if prefix=='QA_ARIA_DISABLED' and not touch_reached else 'PASS'),
       'semantic':'PASS' if before['checkable'] and not before['enabled'] and not before['checked'] and all(v['node']['checkable'] and not v['node']['enabled'] and not v['node']['checked'] for v in seen) else 'FAIL'}
def run(output):
    report={'scope':'fixture-only','productGate':'NOT_RUN','status':'NOT_RUN','cases':{}}
    try:
        report['image']=guard()
        report['image']['webviewupdate']=adb('shell','dumpsys','webviewupdate')
        adb('shell','am','force-stop',PACKAGE)
        adb('shell','am','start','-W','-n',PACKAGE+'/.MainActivity')
        deadline=time.monotonic()+20
        while True:
            try: get_state('QA_NATIVE');get_state('QA_HTML_SIMPLE');get_state('QA_HTML_EQUIV');get_state('QA_ARIA_CUSTOM');break
            except FixtureError:
                if time.monotonic()>deadline: raise
                time.sleep(1)
        for prefix in ('QA_NATIVE','QA_HTML_SIMPLE','QA_HTML_EQUIV','QA_ARIA_CUSTOM'):
            report['cases'][prefix]=run_control(prefix)
        # Keyboard navigation is confirmed by actual Android focused state, not by DOM injection.
        focus=focus_custom_with_tab()
        report['keyboard']={'focus':focus}
        if focus['status']=='OBSERVED' and get_state('QA_ARIA_CUSTOM')['result']=='OFF':
            report['keyboard']['custom']=run_control('QA_ARIA_CUSTOM',keyboard=True)
        else: report['keyboard']['custom']={'behavior':'NOT_VERIFIED','semantic':'NOT_VERIFIED'}
        plain=find_node(read_tree(),'QA_HTML_BUTTON',BTN)
        report['negative']={'nativeHtmlDisabled':negative_probe('QA_HTML_DISABLED'),'ariaDisabled':negative_probe('QA_ARIA_DISABLED'),'plain':plain,'plainSemantic':'PASS' if not plain['checkable'] and not plain['checked'] and plain['enabled'] else 'FAIL'}
        report['status']='OBSERVED'
        return 0
    except (FixtureError,subprocess.SubprocessError,OSError,IndexError) as exc:
        report['status']='HARNESS_ERROR';report['errorType']=type(exc).__name__;report['error']=str(exc)[:180] if isinstance(exc,FixtureError) else 'executor command failed'
        return 2
    finally:
        Path(output).write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':
    if len(sys.argv)!=2: raise SystemExit('Usage: ANDROID_SERIAL=emulator-... python3 run-shell-probe.py <unique-report.json>')
    if Path(sys.argv[1]).exists(): raise SystemExit('Refusing to overwrite evidence')
    sys.exit(run(sys.argv[1]))
