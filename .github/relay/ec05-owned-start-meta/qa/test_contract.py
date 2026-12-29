import unittest
from startup_contract import validate
GOOD={'schema':'ec05-owned-window-startup-v1','scope':'startup_only','window_created':True,'pid_property':True,'fullscreen_active_geometry':True,'sole_client':True,'playbin_created':True,'overlay_handle_requested':True,'paused_state_observed':True,'no_playback':True,'owned_after_preroll':True,'pipeline_null':True,'window_destroyed':True,'reason':'observed'}
class Contract(unittest.TestCase):
 def test_good(self):self.assertTrue(validate(GOOD,0))
 def test_false_stage_or_child_exit(self):
  for k in GOOD:
   if type(GOOD[k]) is bool:self.assertFalse(validate(dict(GOOD,**{k:False}),0))
  self.assertFalse(validate(GOOD,1))
 def test_extra_or_wrong_scope(self):
  self.assertFalse(validate(dict(GOOD,raw_stdout='private'),0));self.assertFalse(validate(dict(GOOD,scope='reader_playback'),0))
 def test_nonboolean(self):self.assertFalse(validate(dict(GOOD,paused_state_observed=1),0))
if __name__=='__main__':unittest.main()
