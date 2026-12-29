import unittest
from oracle import measure,check_calibration,check_reader
# Fixture traces are synthetic mathematical tests, NOT playback.
def evidence(delay=0, gap=0, mixed=False, missing=False, dwell=2):
    # uniform 10ms visual clock and 10ms audio buffers; exact technical PCM
    from array import array
    frames=[(i*10_000_000,'black' if i<100 else 'red' if i<100+round(dwell*100) else 'blue' if i<500 else 'black') for i in range(700)]
    a=array('h',[0])*(7*48000)
    first=48000+round(delay*48000);end=first+96000
    for i in range(first,end):a[i]=3000 if i%2==0 else -3000
    second=end+round(gap*48000)
    for i in range(second,second+96000):a[i]=(12000 if mixed else 9000) if i%2==0 else -(12000 if mixed else 9000)
    trace=[(i*10_000_000,480) for i in range(700) if not missing or i!=250]
    return a,trace,frames
class Oracle(unittest.TestCase):
    def test_aligned(self): self.assertTrue(check_calibration(*evidence(),expected_delay_ns=0))
    def test_delayed_control(self): self.assertTrue(check_calibration(*evidence(delay=.12),expected_delay_ns=120_000_000))
    def test_delayed_is_not_aligned(self): self.assertFalse(check_calibration(*evidence(delay=.12),expected_delay_ns=0))
    def test_reader_gap_limit(self): self.assertFalse(check_reader(*evidence(gap=.279),mode='perSlide',uncertainty_ns=5_000_000))
    def test_reader_mixed_level(self): self.assertFalse(check_reader(*evidence(mixed=True),mode='perSlide',uncertainty_ns=5_000_000))
    def test_missing_capture(self): self.assertFalse(check_reader(*evidence(missing=True),mode='perSlide',uncertainty_ns=5_000_000))
    def test_reader_pass(self): self.assertTrue(check_reader(*evidence(),mode='perSlide',uncertainty_ns=5_000_000))
    def test_reader_dwell_mismatch(self): self.assertFalse(check_reader(*evidence(dwell=2.075),mode='perSlide',uncertainty_ns=5_000_000))
if __name__=='__main__':unittest.main()

class Acquisition(unittest.TestCase):
    def test_unknown_pixels_fail(self):
        from oracle import classify,check_reader
        self.assertEqual(classify([bytes([180,180,180])]*25,bytes([180,180,180])*640*360),'unknown')
        a,b,f=evidence()
        f[110]=(f[110][0],'unknown')
        self.assertFalse(check_reader(a,b,f,mode='perSlide',uncertainty_ns=5_000_000))
    def test_explicit_black_and_marker(self):
        from oracle import classify
        self.assertEqual(classify([b'\x00\x00\x00']*25,b'\x00'*100),'black')
        self.assertEqual(classify([b'\xff\x00\x00']*25,b'\xff'*100),'red')
        self.assertEqual(classify([b'\x00\x00\xff']*25,b'\xff'*100),'blue')
        self.assertEqual(classify([b'\x00\x00\x00']*25,b'\x00'*90+b'\xff'*10),'unknown')
    def test_clock_brackets(self):
        from oracle import acquisition_bound
        self.assertEqual(acquisition_bound([{'pts':100,'lo':105,'hi':110,'latencyMax':15}],limit_ns=20),10)
        self.assertIsNone(acquisition_bound([{'pts':100,'lo':105,'hi':130,'latencyMax':15}],limit_ns=20))
        self.assertIsNone(acquisition_bound([{'pts':100,'lo':105,'hi':110,'latencyMax':None}],limit_ns=20))
        self.assertIsNone(acquisition_bound([{'pts':100,'lo':90,'hi':95,'latencyMax':15}],limit_ns=20))

class RelativeClock(unittest.TestCase):
    @staticmethod
    def row(p=100,lo=105,hi=110,maxlat=12,base=500,**overrides):
        row={'pts':p,'lo':lo,'hi':hi,'latencyMin':0,'latencyMax':maxlat,'base':base,'segmentStart':0,'segmentTime':0,'segmentBase':0,'segmentOffset':0,'segmentStop':18446744073709551615,'segmentRate':1.0,'segmentAppliedRate':1.0,'segmentFormat':'time','duration':10,'clockStable':True,'caps':'fixture'}
        row.update(overrides);return row
    def test_opposed_source_extremes_sum_not_max(self):
        from oracle import relative_bound
        audio=[self.row(p=100,lo=100,hi=110,maxlat=20)]
        video=[self.row(p=100,lo=120,hi=120,maxlat=0)]
        # Both source bounds <=20, relative worst-case40: blocked.
        self.assertIsNone(relative_bound(audio,video,limit_ns=20))
    def test_relative_total_and_exact_timeline(self):
        from oracle import relative_bound
        self.assertEqual(relative_bound([self.row()],[self.row()],limit_ns=20),20)
        self.assertIsNone(relative_bound([self.row()],[self.row(base=501)],limit_ns=20))
        for mutation in [{'segmentStart':1},{'segmentRate':1.01},{'segmentOffset':1},{'segmentStop':1},{'clockStable':False},{'latencyMin':13},{'caps':''}]:
            self.assertIsNone(relative_bound([self.row()],[self.row(**mutation)],limit_ns=20))
        self.assertIsNone(relative_bound([self.row(),self.row(maxlat=11)],[self.row()],limit_ns=20))
        self.assertIsNone(relative_bound([self.row(),self.row(caps='different')],[self.row()],limit_ns=20))
    def test_relative_uncertainty_counts_against_calibration(self):
        from oracle import check_calibration
        self.assertFalse(check_calibration(*evidence(),expected_delay_ns=0,uncertainty_ns=20_000_000))
        self.assertTrue(check_calibration(*evidence(),expected_delay_ns=0,uncertainty_ns=5_000_000))
