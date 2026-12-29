import unittest,subprocess,json,tempfile,pathlib,sys,os
HERE=pathlib.Path(__file__).parent
class Report(unittest.TestCase):
    def run_record(self,r,rc=0):
        # Avoid /tmp writes: parent provides path or own checkout-local temp.
        with tempfile.TemporaryDirectory(dir=HERE.parent/'evidence' if (HERE.parent/'evidence').exists() else os.environ['RUNNER_TEMP']) as d:
            f=pathlib.Path(d)/'r.json';f.write_text(json.dumps(r))
            p=subprocess.run([sys.executable,str(HERE/'report.py'),str(f),'0',str(rc)],capture_output=True,text=True,timeout=3)
            return p.returncode,json.loads(p.stdout)
    def good(self):
        return {'scope':'calibration_only','delayMs':0,'stage':'observed','sampleErrors':[],'passed':True,'played':True,'eos':True,'clean':True,'actualReader':False,'pulseOwned':True,'uncertaintyNs':4000000,'runs':[[3000,100,200,96000],[9000,200,300,96000]],'red':[90,100],'blue':[190,200],'audioBuffers':100,'videoFrames':100,'traceSha256':'1'*64,'pcmSha256':'2'*64}
    def test_closed_positive(self):
        self.assertEqual(self.run_record(self.good())[0],0)
    def test_reject_unknown_or_false_runtime(self):
        for delta in ({'raw':'forbidden'}, {'pulseOwned':False},{'actualReader':True},{'scope':'reader'},{'runs':[['raw']]},{'uncertaintyNs':20000001},{'sampleErrors':['raw']}):
            rc,r=self.run_record(dict(self.good(),**delta));self.assertNotEqual(rc,0);self.assertNotIn('raw',str(r))
        self.assertNotEqual(self.run_record(self.good(),rc=1)[0],0)
