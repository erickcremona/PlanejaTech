"""Pure contracts; no GI, X11, actual media or runtime imported."""
import unittest
from analyzer import Invalid
from observation_contract import shutdown_capture,PresentationTrace,owned_members,cleanup_contract,validate_event_timing,validate_capture_end
class Shutdown(unittest.TestCase):
 def test_late_callback_error_not_pass(self):
  errors=[]
  def stop():errors.append('late callback');return True
  rec=shutdown_capture(stop,lambda:('success','null','void'),lambda:list(errors),None)
  self.assertFalse(rec['clean']);self.assertIn('late callback',rec['errors'])
 def test_null_failure_or_timeout_or_exception(self):
  for stop,wait in [(lambda:False,lambda:('success','null','void')),
                    (lambda:True,lambda:('async','playing','null')),
                    (lambda:True,lambda:('success','null','playing')),
                    (lambda:True,lambda:('failure','null','void')),
                    (lambda:True,lambda:(_ for _ in ()).throw(RuntimeError('unexpected')))]:
   with self.subTest(wait=wait):
    self.assertFalse(shutdown_capture(stop,wait,lambda:[],None)['clean'])
 def test_clean_and_preexisting_failure_distinguished(self):
  self.assertTrue(shutdown_capture(lambda:True,lambda:('success','null','void'),lambda:[],None)['clean'])
  self.assertFalse(shutdown_capture(lambda:True,lambda:('success','null','void'),lambda:[],'original failure')['clean'])
class Focus(unittest.TestCase):
 def row(self,t,window=10,pid=20,role='editor',geometry=[100,100,1000,600],group=2,starttime=123):
  return dict(before_ns=t,after_ns=t+1,window=window,pid=pid,role=role,geometry=geometry,group=group,pid_starttime=starttime,viewable=True,active_confirmed=True)
 def show(self,t,**kw):
  return self.row(t,**(dict(window=11,role='presentation',geometry=[0,0,1280,720])|kw))
 def trace(self):return PresentationTrace(10,2,1000,2000,300)
 def test_valid_transition_and_continuity(self):
  q=self.trace()
  for a in [self.row(950),self.row(1050),self.show(1100),self.show(1350),self.show(1600),self.show(1850),self.show(2000)]:q.observe(a)
  q.finalize([10,11]);self.assertEqual(q.presentation_window,11)
 def test_wrong_process_window_geometry_or_focus_loss(self):
  for bad in [self.show(1100,group=3),self.show(1100,geometry=[0,0,800,600]),self.show(1100,window=10),self.show(1100,role='unknown')]:
   q=self.trace();q.observe(self.row(950))
   with self.assertRaises(Invalid):q.observe(bad)
 def test_late_focus_change_or_gap_or_pid_reuse(self):
  for bad in [self.row(1350),self.show(1350,window=12),self.show(1350,starttime=124),self.show(1500)]:
   q=self.trace();q.observe(self.row(950));q.observe(self.show(1100))
   with self.assertRaises(Invalid):q.observe(bad)
 def test_invalid_event_sequence_or_no_end_coverage(self):
  q=self.trace();q.observe(self.row(950));q.observe(self.show(1100))
  with self.assertRaises(Invalid):q.finalize([10,11])
  q=self.trace()
  for a in [self.row(950),self.show(1100),self.show(1350),self.show(1600),self.show(1850),self.show(2000)]:q.observe(a)
  for ev in ([10,99,11],[10,11,10,11],[10],[11]):
   with self.assertRaises(Invalid):q.finalize(ev)
 def test_event_timestamp_pretrigger_or_late_must_stop(self):
  event=lambda t,w:dict(observed_ns=t,window=w,raw='native line')
  self.assertEqual(validate_event_timing([event(950,10),event(1100,11)],10,11,1000,2000),[10,11])
  for seq in ([event(1050,10),event(1100,11)],[event(950,10),event(990,11)],[event(950,10),event(2001,11)],[event(950,10),event(1100,11),event(1099,11)]):
   with self.assertRaises(Invalid):validate_event_timing(seq,10,11,1000,2000)
 def test_capture_end_bound_clean_and_tail_rejected(self):
  q=self.trace()
  for row in [self.row(950),self.show(1100),self.show(1350),self.show(1600),self.show(1850),self.show(2050)]:q.observe(row)
  shutdown=dict(clean=True,null_confirmed_ns=2030)
  teardown=dict(start_ns=2052,end_ns=2060,clean=True)
  def sample(t):return dict(values=dict(arrival_before_ns=t-1,arrival_after_ns=t))
  rows={'audio':[sample(2000),sample(2030)],'video':[sample(2030)]}
  proof=validate_capture_end(q,shutdown,teardown,rows)
  self.assertEqual(proof['capture_null_confirmed_ns'],2030)
  for lane in rows:
   bad={k:list(v) for k,v in rows.items()};bad[lane].append(sample(2052))
   with self.assertRaisesRegex(Invalid,'retained_arrival_after_capture_end'):validate_capture_end(q,shutdown,teardown,bad)
  with self.assertRaises(Invalid):validate_capture_end(q,dict(shutdown,null_confirmed_ns=2060),teardown,rows)
  with self.assertRaises(Invalid):validate_capture_end(q,shutdown,dict(teardown,end_ns=2400),rows)
  with self.assertRaises(Invalid):validate_capture_end(q,shutdown,dict(teardown,clean=False),rows)
 def test_focus_lost_during_shutdown_cannot_finalize(self):
  q=self.trace()
  for row in [self.row(950),self.show(1100),self.show(1350),self.show(1600),self.show(1850),self.show(2000)]:q.observe(row)
  with self.assertRaises(Invalid):q.observe(self.row(2050))
  with self.assertRaises(Invalid):validate_capture_end(q,dict(clean=True,null_confirmed_ns=2030),dict(start_ns=2052,end_ns=2060,clean=True),{'audio':[],'video':[]})
class Cleanup(unittest.TestCase):
 def row(self,pid=40,group=30,session=30,uid=1000,start=100,state='S'):
  return dict(pid=pid,group=group,session=session,uid=uid,starttime=start,state=state)
 def scope(self):return dict(group=30,session=30,uid=1000,starttime=90)
 def test_parent_exited_child_still_cleanup_target(self):
  self.assertEqual(owned_members(self.scope(),[self.row()]),[self.row()])
  self.assertEqual(owned_members(self.scope(),[self.row(state='Z')]),[])
 def test_unknown_group_member_never_signal(self):
  for row in [self.row(session=31),self.row(uid=1001),self.row(start=89)]:
   with self.assertRaises(Invalid):owned_members(self.scope(),[row])
 def test_cleanup_failure_blocks_next_case(self):
  before=dict(inputs=['silence'],windows=[9])
  self.assertTrue(cleanup_contract([],before,before))
  for residual,after in [([self.row()],before),([],dict(inputs=['silence','leaked'],windows=[9])),([],dict(inputs=['silence'],windows=[9,10]))]:
   with self.assertRaises(Invalid):cleanup_contract(residual,before,after)
if __name__=='__main__':unittest.main()
