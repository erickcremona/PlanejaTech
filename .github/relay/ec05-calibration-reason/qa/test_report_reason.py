import unittest,json,subprocess,tempfile,pathlib,sys,os
from diagnostic import diagnose
from test_oracle import evidence
from test_diagnostic import rows
ROOT=pathlib.Path(__file__).parent
class Closed(unittest.TestCase):
    def make(self,failed=True):
        pcm,b,f=evidence();a,v=rows(b,f)
        if failed:a[1]['hi']=a[1]['pts']+21_000_000
        d=diagnose(pcm,b,f,a,v,0)
        return {'scope':'calibration_reason_only','delayMs':0,'stage':'observed','runtimeObserved':True,'calibrationPassed':not failed,'actualReader':False,'played':True,'eos':True,'clean':True,'pulseOwned':True,'sampleErrors':[],'traceSha256':'1'*64,'pcmSha256':'2'*64,'diagnostic':d}
    def run_record(self,r,rc):
        with tempfile.TemporaryDirectory(dir=ROOT.parent/'evidence' if (ROOT.parent/'evidence').exists() else os.environ['RUNNER_TEMP']) as t:
            p=pathlib.Path(t)/'r.json';p.write_text(json.dumps(r));c=subprocess.run([sys.executable,str(ROOT/'report_reason.py'),str(p),str(rc)],capture_output=True,text=True,timeout=3)
            return c.returncode,json.loads(c.stdout)
    def test_failure_is_diagnostic_not_calibration(self):
        rc,r=self.run_record(self.make(),1);self.assertEqual(rc,0);self.assertTrue(r['diagnosticObserved']);self.assertFalse(r['calibrationPassed']);self.assertEqual(r['diagnostic']['relativeReason'],'audio_acquisition_bound')
    def test_positive_is_still_no_reader(self):
        rc,r=self.run_record(self.make(False),0);self.assertEqual(rc,0);self.assertFalse(r['actualReader']);self.assertTrue(r['calibrationPassed']);self.assertEqual(r['scope'],'calibration_reason_only')
    def test_reject_runtime_or_raw_data(self):
        for change in ({'pulseOwned':False},{'runtimeObserved':False},{'actualReader':True},{'delayMs':120},{'sampleErrors':['private-sentinel']}):
            rc,r=self.run_record(dict(self.make(),**change),1);self.assertNotEqual(rc,0);self.assertNotIn('private-sentinel',str(r))
        g=self.make();g['diagnostic']['relativeReason']='private-sentinel';rc,r=self.run_record(g,1);self.assertNotEqual(rc,0);self.assertNotIn('private-sentinel',str(r))
        self.assertNotEqual(self.run_record(self.make(),0)[0],0)
        g=self.make();g['diagnostic']['relativeNs']=True;self.assertNotEqual(self.run_record(g,1)[0],0)
