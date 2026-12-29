import unittest
from diagnostic import diagnose
from oracle import relative_bound,check_calibration
from test_oracle import evidence
import test_oracle
def rows(b,f):
    def row(t):return test_oracle.RelativeClock.row(p=t,lo=t+1_000_000,hi=t+2_000_000,maxlat=2_000_000,base=1_000_000_000)
    return [row(t) for t,_ in b],[row(t) for t,_ in f]
class Diagnostic(unittest.TestCase):
    def test_equivalent_aligned_and_delayed(self):
        for delay in (0,120):
            pcm,b,f=evidence(delay=delay/1000);a,v=rows(b,f)
            d=diagnose(pcm,b,f,a,v,delay)
            self.assertEqual(d['measureReason'],'ok');self.assertEqual(d['relativeReason'],'ok')
            self.assertTrue(d['calibrationPass']);self.assertEqual(d['relativeNs'],relative_bound(a,v))
            self.assertEqual(d['calibrationPass'],check_calibration(pcm,b,f,delay*1_000_000,relative_bound(a,v)))
    def test_separate_original_audio_gap_and_video_gap(self):
        pcm,b,f=evidence();a,v=rows(b,f)
        b[123]=(b[123][0]+1_000_000,b[123][1]);a,v=rows(b,f)
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['measureReason'],'audio_pts_gap');self.assertEqual(d['audioGapDeviationNs'],1_000_000);self.assertFalse(d['calibrationPass'])
        pcm,b,f=evidence();f.pop(120);f[120]=(f[120][0]+1_000_000,f[120][1]);a,v=rows(b,f)
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['measureReason'],'video_pts_gap');self.assertEqual(d['videoMaxGapNs'],21_000_000);self.assertFalse(d['calibrationPass'])
    def test_sample_shape_and_marker_absence_are_distinct(self):
        pcm,b,f=evidence();a,v=rows(b,f);pcm[100]=2
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['measureReason'],'unexpected_pcm_runs');self.assertEqual(d['nonzeroRunCount'],3);self.assertFalse(d['calibrationPass'])
        pcm,b,f=evidence();f=[(t,'black' if l=='red' else l) for t,l in f];a,v=rows(b,f)
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['measureReason'],'missing_visual_marker');self.assertEqual(d['redFrames'],0)
    def test_exact_relative_reason_priority_and_no_offset_fit(self):
        pcm,b,f=evidence();a,v=rows(b,f);v[0]['segmentStart']=1
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['relativeReason'],'timeline_changed');self.assertIsNone(d['relativeNs'])
        a,v=rows(b,f);v[0]['latencyMax']=3_000_000
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['relativeReason'],'source_contract_changed')
        a,v=rows(b,f);a[1]['hi']=a[1]['pts']+21_000_000
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['relativeReason'],'audio_acquisition_bound');self.assertEqual(d['audioAcquisitionWorstNs'],21_000_000)
        a,v=rows(b,f)
        for group in (a,v):
            for r in group:r['lo']=r['pts']+12_000_000;r['hi']=r['lo']
        d=diagnose(pcm,b,f,a,v,0);self.assertEqual(d['relativeReason'],'combined_relative_bound');self.assertEqual(d['relativeWorstSumNs'],24_000_000)
    def test_pending_and_raw_payload_not_echoed(self):
        pcm,b,f=evidence();a,v=rows(b,f);a[1]['caps']='private-sentinel'
        d=diagnose(pcm,b,f,a,v,0);self.assertNotIn('private-sentinel',str(d));self.assertFalse(d['calibrationPass'])
        d=diagnose([],[],[],[],[],0);self.assertEqual(d['measureReason'],'incomplete');self.assertEqual(d['relativeReason'],'missing_acquisition');self.assertFalse(d['calibrationPass'])
    def test_fixed_threshold_negative(self):
        pcm,b,f=evidence(delay=.12);a,v=rows(b,f);d=diagnose(pcm,b,f,a,v,0)
        self.assertEqual(d['measureReason'],'ok');self.assertEqual(d['relativeReason'],'ok');self.assertEqual(d['calibrationReason'],'edge_delay');self.assertFalse(d['calibrationPass'])
