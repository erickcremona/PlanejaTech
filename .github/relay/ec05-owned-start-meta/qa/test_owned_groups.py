import unittest,subprocess,sys,os,signal,time
from owned_groups import signal_checked,terminate,scan
class Groups(unittest.TestCase):
    def test_identity_changed_after_pidfd_open_denies_signal(self):
        calls=[];snapshots=iter([{123:('first',123)},{123:('reused',123)}])
        with self.assertRaises(RuntimeError):
            signal_checked(123,signal.SIGTERM,lambda g:next(snapshots),lambda p:42,lambda fd,s:calls.append((fd,s)),lambda fd:None)
        self.assertEqual(calls,[])
    def test_foreign_group_denies_before_signal(self):
        calls=[]
        def blocked(g):raise RuntimeError('foreign')
        with self.assertRaises(RuntimeError):signal_checked(123,signal.SIGKILL,blocked,lambda p:42,lambda fd,s:calls.append((fd,s)),lambda fd:None)
        self.assertEqual(calls,[])
    def test_owned_real_process_group_pidfd(self):
        previous=os.environ.get('EC05_QUAL_SESSION');os.environ['EC05_QUAL_SESSION']='qa-owned-test-'+str(os.getpid())
        p=subprocess.Popen([sys.executable,'-c','import time;time.sleep(20)'],start_new_session=True)
        try:
            deadline=time.monotonic()+1
            while time.monotonic()<deadline:
                try:
                    if scan(p.pid):break
                except RuntimeError:pass
                time.sleep(.02)
            terminate(p.pid,p)
            self.assertIsNotNone(p.returncode);self.assertEqual(scan(p.pid),{})
        finally:
            if p.poll() is None:p.terminate();p.wait(timeout=3)
            if previous is None:os.environ.pop('EC05_QUAL_SESSION',None)
            else:os.environ['EC05_QUAL_SESSION']=previous
if __name__=='__main__':unittest.main()
