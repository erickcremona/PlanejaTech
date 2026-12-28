import unittest
from analyzer import Invalid
from capture_contract import *
class Contract(unittest.TestCase):
 def seg(self):return dict(format='time',rate=1.,applied_rate=1.,flags=0,start=100,stop=NONE,time=100,base=20,offset=0)
 def test_segment_exact(self):
  self.assertEqual(segment_running(self.seg(),150),70)
  for key,bad in [('format','bytes'),('rate',.5),('flags',1),('offset',9),('stop',140)]:
   with self.assertRaises(Invalid):segment_running(dict(self.seg(),**{key:bad}),150)
 def test_caps(self):
  c=dict(media='audio/x-raw',format='S16LE',rate=48000,channels=1,layout='interleaved')
  validate_caps('audio',c,960,10_000_000)
  with self.assertRaises(Invalid):validate_caps('audio',dict(c,rate=44100),960,10_000_000)
  with self.assertRaises(Invalid):validate_caps('audio',c,960,10_001_000)
 def test_exact_visual_identity(self):
  h=next(iter(SLIDES));self.assertEqual(classify('reader',h,'primeiro quadro'),'first')
  with self.assertRaises(Invalid):classify('reader',h,'segundo quadro')
  with self.assertRaises(Invalid):classify('reader','a'*64,'primeiro quadro')
  self.assertEqual(classify('reader','a'*64,'editor sem marcador'),'other')
 def test_unknown_posttrigger_never_hidden_other(self):
  with self.assertRaises(Invalid):classify('reader','a'*64,'unknown',posttrigger=True)
  with self.assertRaises(Invalid):classify('cal','a'*64,posttrigger=True)
  for k,known in KNOWN_OTHER.items():
   self.assertEqual(classify(k,next(iter(known)),'',posttrigger=True),'other')
 def test_bound(self):
  bounded(4,6,10)
  with self.assertRaises(Invalid):bounded(4,7,10)
if __name__=='__main__':unittest.main()
