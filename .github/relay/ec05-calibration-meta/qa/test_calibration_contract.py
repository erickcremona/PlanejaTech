import unittest
from calibration_contract import assess
from test_oracle import evidence,RelativeClock
from oracle import relative_bound
def traces(b,f):
    def row(t):return RelativeClock.row(p=t,lo=t+1,hi=t+1,maxlat=0)
    return [row(t) for t,_ in b],[row(t) for t,_ in f]
class ActualBoundary(unittest.TestCase):
    def test_control_with_exact_ownership(self):
        pcm,b,f=evidence()
        a,v=traces(b,f)
        self.assertTrue(assess(pcm,b,f,a,v,[(t,42) for t,_ in f],42,0,True,True,True))
    def test_wrong_or_missing_owner_any_frame(self):
        pcm,b,f=evidence();a,v=traces(b,f)
        own=[(t,42) for t,_ in f]
        for bad in [own[:-1],[(t,41 if i==0 else 42) for i,(t,_) in enumerate(own)],[(t+1,x) for t,x in own]]:
            self.assertFalse(assess(pcm,b,f,a,v,bad,42,0,True,True,True))
    def test_shifted_control_and_runtime_metadata(self):
        pcm,b,f=evidence(delay=.12);a,v=traces(b,f)
        own=[(t,42) for t,_ in f]
        self.assertTrue(assess(pcm,b,f,a,v,own,42,120,True,True,True))
        for delay,played,eos,clean in [(0,True,True,True),(120,False,True,True),(120,True,False,True),(120,True,True,False)]:
            self.assertFalse(assess(pcm,b,f,a,v,own,42,delay,played,eos,clean))
    def test_missing_or_mismatched_acquisition(self):
        pcm,b,f=evidence();a,v=traces(b,f);own=[(t,42) for t,_ in f]
        self.assertFalse(assess(pcm,b,f,a[:-1],v,own,42,0,True,True,True))
        v[5]['pts']+=1
        self.assertFalse(assess(pcm,b,f,a,v,own,42,0,True,True,True))
