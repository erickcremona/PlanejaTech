"""Only own run-tagged live session/group members; pidfd protects against PID reuse."""
import os,signal,time,sys,pathlib
def scan(g):
    if type(g)is not int or g<2:raise RuntimeError('invalid group')
    mark=os.environ.get('EC05_QUAL_SESSION','')
    if not mark or len(mark)>80:raise RuntimeError('missing run marker')
    expected=('EC05_QUAL_SESSION='+mark).encode()
    found={}
    for item in os.scandir('/proc'):
        if not item.name.isdigit():continue
        pid=int(item.name);base=pathlib.Path(item.path)
        try:
            if os.getpgid(pid)!=g:continue
            # Parse after final ')' to avoid process names with spaces.
            fields=(base/'stat').read_text().rsplit(')',1)[1].split()
            state,pgid,sid,start=fields[0],int(fields[2]),int(fields[3]),fields[19]
            if pgid!=g or sid!=g or base.stat().st_uid!=os.getuid():raise RuntimeError('foreign group')
            if state in ('Z','X'):continue
            with (base/'environ').open('rb') as f:env=f.read(262145)
            if len(env)>262144 or expected not in env.split(b'\0'):raise RuntimeError('foreign group')
            found[pid]=(start,sid)
        except (FileNotFoundError,ProcessLookupError):continue
    return found
def signal_checked(g,sig,scanner=scan,opener=os.pidfd_open,sender=signal.pidfd_send_signal,closer=os.close):
    members=scanner(g)
    for pid,identity in members.items():
        try:fd=opener(pid)
        except ProcessLookupError:continue
        try:
            current=scanner(g)
            if pid not in current:continue
            if current[pid]!=identity:raise RuntimeError('group identity changed')
            try:sender(fd,sig)
            except ProcessLookupError:pass
        finally:closer(fd)
    return len(members)
def terminate(g,child=None):
    for sig,seconds in ((signal.SIGTERM,3.0),(signal.SIGKILL,2.0)):
        deadline=time.monotonic()+seconds
        while time.monotonic()<deadline:
            if child is not None:child.poll()
            if not scan(g):
                if child is not None:child.wait(timeout=.5)
                return
            signal_checked(g,sig);time.sleep(.1)
    if child is not None:child.poll()
    if scan(g):raise RuntimeError('owned live group remained')
    if child is not None:child.wait(timeout=.5)
if __name__=='__main__':
    try:
        action,g=sys.argv[1:];g=int(g)
        if action=='terminate':terminate(g)
        elif action=='present':raise SystemExit(0 if scan(g) else 1)
        else:raise RuntimeError('invalid action')
    except (ValueError,RuntimeError,OSError,IndexError):raise SystemExit(2)
