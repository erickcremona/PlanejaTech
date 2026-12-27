#!/usr/bin/env python3
"""Separate UIAutomator session; executes only on a disposable, offline user emulator."""
import json,os,re,subprocess,sys,time,uuid
from pathlib import Path
from probe_contract import PACKAGE, FixtureError, find_node, classify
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
    return dict(check,result=results[0][0],buttonEnabled=button['enabled'],button=button)
def tap(state):
    x1,y1,x2,y2=state['bounds']
    adb('shell','input','tap',str((x1+x2)//2),str((y1+y2)//2))
    time.sleep(.8)
def run(output):
    report={'scope':'fixture-only','productGate':'NOT_RUN','status':'NOT_RUN','cases':{}}
    try:
        report['image']=guard()
        report['image']['webviewupdate']=adb('shell','dumpsys','webviewupdate')
        adb('shell','am','force-stop',PACKAGE)
        adb('shell','am','start','-W','-n',PACKAGE+'/.MainActivity')
        deadline=time.monotonic()+20
        while True:
            try: get_state('QA_NATIVE');get_state('QA_HTML_SIMPLE');get_state('QA_HTML_EQUIV');break
            except FixtureError:
                if time.monotonic()>deadline: raise
                time.sleep(1)
        for prefix in ('QA_NATIVE','QA_HTML_SIMPLE','QA_HTML_EQUIV'):
            # Never select based on unknown coordinates or weaker product oracle.
            # This is fixture-only fault localization: preserve false flags while observing independent result.
            samples=[get_state(prefix)]
            if not samples[0]['enabled']: raise FixtureError('enabled positive control absent')
            for _ in range(2): tap(samples[-1]);samples.append(get_state(prefix))
            report['cases'][prefix]={'samples':samples,**classify(samples)}
        xml=read_tree();disabled=find_node(xml,'QA_HTML_DISABLED',CB);plain=find_node(xml,'QA_HTML_BUTTON',BTN)
        # A disabled negative control must stay unchecked after touch.
        if disabled['enabled']: raise FixtureError('disabled control unexpectedly enabled before touch')
        tap(disabled);after=find_node(read_tree(),'QA_HTML_DISABLED',CB)
        report['negative']={'disabledBefore':disabled,'disabledAfter':after,'plain':plain,'behavior':'PASS' if not after['enabled'] and not after['checked'] else 'FAIL','semantic':'PASS' if disabled['checkable'] and after['checkable'] and not plain['checkable'] and not plain['checked'] and plain['enabled'] else 'FAIL'}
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
