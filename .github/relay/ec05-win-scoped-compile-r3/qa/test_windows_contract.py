import unittest
from windows_contract import preflight,relative_bound_windows,calibration_sequence
class Contract(unittest.TestCase):
    def good(self):
        return {'schema':'ec05-windows-scoped-preflight-v1','scope':'metadata_only','major':10,'minor':0,'build':22631,'compiledMachine':'x64','nativeMachine':'x64','processNativeX64':True,'consoleSession':True,'notRemote':True,'qpcMonotonic':True,'qpcFrequency':10_000_000,'wgcSupported':True,'windowInteropFactory':True,'activeRenderEndpoint':True,'processLoopbackApiExport':True,'processLoopbackHeader':True,'captureStarted':False,'audioOpened':False,'readerOpened':False}
    def test_exact_preflight_no_capture(self):
        self.assertTrue(preflight(self.good()))
        for k,v in [('build',19045),('consoleSession',False),('notRemote',False),('wgcSupported',False),('activeRenderEndpoint',False),('captureStarted',True),('audioOpened',True),('qpcFrequency',True),('deviceName','private')]:
            self.assertFalse(preflight(dict(self.good(),**{k:v})))
    def frame(self,t):
        return {'source':'wgc','clock':'qpc100ns','timestamp100ns':t,'beforeQpc':t+1000,'afterQpc':t+2000,'ownedWindow':True,'frameSequenceComplete':True,'captureSessionCurrent':True}
    def audio(self,t,pos=0):
        return {'source':'wasapi_process_loopback','clock':'qpc100ns','timestamp100ns':t,'beforeQpc':t+1000,'afterQpc':t+2000,'frames':240,'devicePosition':pos,'scopeProcessTree':True,'flags':0,'sampleRate':48000,'channels':1,'bits':16,'actualBytes':480}
    def test_relative_bound_from_actual_units_and_raw_brackets(self):
        a=[self.audio(10_000_000,0),self.audio(10_050_000,240)];v=[self.frame(10_000_000),self.frame(10_100_000)]
        self.assertEqual(relative_bound_windows(a,v,10_000_000),400400)
    def test_clock_future_bad_gap_and_combined_limit(self):
        a=[self.audio(10_000_000,0),self.audio(10_050_000,240)];v=[self.frame(10_000_000),self.frame(10_100_000)]
        for bad in [dict(v[0],afterQpc=9_000_000),dict(v[0],ownedWindow=False),dict(v[0],frameSequenceComplete=False),dict(v[0],clock='wallclock')]:
            self.assertIsNone(relative_bound_windows(a,[bad,v[1]],10_000_000))
        for bad in [dict(a[1],devicePosition=241),dict(a[1],flags=1),dict(a[1],actualBytes=478),dict(a[1],scopeProcessTree=False)]:
            self.assertIsNone(relative_bound_windows([a[0],bad],v,10_000_000))
        for row in a+v:row['beforeQpc']=row['timestamp100ns']+110000;row['afterQpc']=row['beforeQpc']
        self.assertIsNone(relative_bound_windows(a,v,10_000_000))
    def test_before_after_and_reader_is_distinct(self):
        expected=[{'phase':'before','delayMs':0,'passed':True,'relativeNs':10_000_000},{'phase':'before','delayMs':120,'passed':True,'relativeNs':10_000_000},{'phase':'after','delayMs':0,'passed':True,'relativeNs':10_000_000},{'phase':'after','delayMs':120,'passed':True,'relativeNs':10_000_000}]
        self.assertTrue(calibration_sequence(expected))
        self.assertFalse(calibration_sequence(expected[:-1]))
        self.assertFalse(calibration_sequence([dict(expected[0],passed=False),*expected[1:]]))
        self.assertFalse(calibration_sequence([dict(expected[0],relativeNs=20_000_001),*expected[1:]]))
        self.assertFalse(calibration_sequence([dict(expected[0],mode='reader'),*expected[1:]]))
    def test_actual_math_frozen_oracle_never_accepts_self_report_or_timestamp_retime(self):
        from windows_contract import actual_math
        from test_oracle import evidence
        pcm,b,f=evidence()
        # Synthetic arithmetic only, not capture; absolute source times share
        # exact QPC origin and preserve unchanged original fixture timestamps.
        base=10_000_000
        a=[dict(self.audio(base+t//100,i*480),frames=480,actualBytes=960) for i,(t,_) in enumerate(b)]
        v=[self.frame(base+t//100) for t,_ in f]
        self.assertTrue(actual_math(pcm,b,f,a,v,10_000_000,'calibration',0))
        self.assertFalse(actual_math(pcm,b,f,a,v,10_000_000,'calibration',120))
        bb=list(b);bb[10]=(bb[10][0]+100,bb[10][1])
        self.assertFalse(actual_math(pcm,bb,f,a,v,10_000_000,'calibration',0))
        self.assertTrue(actual_math(pcm,b,f,a,v,10_000_000,'perSlide'))
