#!/usr/bin/env python3
"""R5 observer only. Preserve R4 code and verdicts; never touch ARIA custom."""
import importlib.util,json,sys,time
from pathlib import Path
from diagnostic_inventory import inventory
from probe_contract import FixtureError,PACKAGE
spec=importlib.util.spec_from_file_location('frozen_r4',Path(__file__).with_name('run-shell-probe.py'))
r4=importlib.util.module_from_spec(spec);spec.loader.exec_module(r4)
def main(path):
 if Path(path).exists():raise SystemExit('refuse overwrite')
 report={'scope':'fixture-only','productGate':'NOT_RUN','diagnosticOnly':True,'status':'NOT_RUN','cases':{},'snapshots':[]}
 stage='guard'
 def snapshot(label):
  try: data=inventory(r4.read_tree())
  except Exception as exc:data={'status':'OBSERVATION_ERROR','errorType':type(exc).__name__}
  report['snapshots'].append({'stage':label,'inventory':data})
 try:
  report['image']=r4.guard()
  report['image']['webviewupdate']=r4.adb('shell','dumpsys','webviewupdate')
  r4.adb('shell','am','force-stop',PACKAGE);r4.adb('shell','am','start','-W','-n',PACKAGE+'/.MainActivity')
  stage='preflight';snapshot('preflight-before')
  deadline=time.monotonic()+20
  while True:
   try:
    for prefix in ('QA_NATIVE','QA_HTML_SIMPLE','QA_HTML_EQUIV','QA_ARIA_CUSTOM'):r4.get_state(prefix)
    break
   except FixtureError:
    if time.monotonic()>deadline:raise
    time.sleep(1)
  snapshot('preflight-after')
  for prefix in ('QA_NATIVE','QA_HTML_SIMPLE','QA_HTML_EQUIV'):
   stage=prefix;snapshot(prefix+'-before')
   report['cases'][prefix]=r4.run_control(prefix)
   snapshot(prefix+'-after')
  stage='custom-observe-only';snapshot(stage)
  report['status']='OBSERVED';return 0
 except Exception as exc:
  snapshot(stage+'-error');report['status']='HARNESS_ERROR';report['stage']=stage;report['errorType']=type(exc).__name__;return 2
 finally:Path(path).write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':
 if len(sys.argv)!=2:raise SystemExit('one new report path required')
 sys.exit(main(sys.argv[1]))
