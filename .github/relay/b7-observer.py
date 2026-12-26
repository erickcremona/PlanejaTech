"""Continuous ADB generation/ANR + periodic boot/host process witnesses. No raw logs."""
import json,os,re,subprocess,sys,threading,time
from datetime import datetime,timezone
from pathlib import Path
out=None
lock=threading.Lock()
def emit(kind,**fields):
    with lock:
        with (out/'observer.jsonl').open('a') as f:
            f.write(json.dumps({'utc':datetime.now(timezone.utc).isoformat(),'monotonic':time.monotonic(),'kind':kind,**fields})+'\n')
def cmd(*args):
    try:
        p=subprocess.run(args,capture_output=True,text=True,timeout=3)
        return p.returncode,p.stdout.strip()
    except Exception: return 124,''
def devices(text):
    return [[m.group(1), (re.search(r'transport_id:(\d+)',m.group(0)) or [None,None])[1]] for m in re.finditer(r'^emulator-5554\s+(\w+)[^\n]*$',text,re.M)]
def stream(args,mode):
    try: p=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
    except OSError: emit(mode+'-exit',code='unavailable');return
    emit(mode+'-start',pid=p.pid);procs.append(p)
    for line in p.stdout:
        if mode=='track':
            row=devices(line)
            if row: emit('transport',rows=row)
            elif not line.strip(): emit('transport-boundary')
        else:
            tag=re.search(r'\b(am_anr|am_proc_died|am_proc_start)\b',line)
            package=re.search(r'\b(com\.google\.android\.apps\.nexuslauncher|com\.android\.launcher3|br\.com\.planejatech\.homologacao\.atualizavel\.qa|com\.google\.android\.documentsui|com\.android\.documentsui)\b',line)
            if tag and package: emit('guest-event',tag=tag.group(1),package=package.group(1))
    emit(mode+'-exit',code=p.wait())
def main():
    global out, procs
    out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
    procs=[]
    threads=[threading.Thread(target=stream,args=(['adb','track-devices','-l'],'track'),daemon=True),threading.Thread(target=stream,args=(['adb','-s','emulator-5554','logcat','-b','events','-v','threadtime','am_anr:I','am_proc_died:I','am_proc_start:I','*:S'],'events'),daemon=True)]
    for t in threads:t.start()
    # Parent may signal intentional stop; preserve observer process exit and child exit separately.
    try:
        while not (out/'observer.stop').exists():
            if (out/'restart-observed').exists() and not (out/'events-reader-reopened').exists():
                (out/'events-reader-reopened').touch()
                if not threads[1].is_alive():
                    emit('reopen-read-only-events-after-planned-restart')
                    threads.append(threading.Thread(target=stream,args=(['adb','-s','emulator-5554','logcat','-b','events','-v','threadtime','am_anr:I','am_proc_died:I','am_proc_start:I','*:S'],'events'),daemon=True));threads[-1].start()
            p=Path(os.environ['RUNNER_TEMP'])/'planeja-emulator.pid'
            pid=p.read_text().strip() if p.exists() else ''
            exe=Path('/proc')/pid/'comm' if pid.isdigit() else None
            try: comm=exe.read_text().strip() if exe else ''
            except OSError: comm=''
            dcode,rows=cmd('adb','devices','-l')
            bcode,boot=cmd('adb','-s','emulator-5554','shell','cat','/proc/sys/kernel/random/boot_id')
            emit('sample',deviceExit=dcode,rows=devices(rows),bootExit=bcode,boot=boot if re.fullmatch(r'[a-f0-9-]{36}',boot) else None,qemuPid=int(pid) if pid.isdigit() else None,qemuAlive=comm.startswith('qemu-system'),adbPids=[int(x) for x in cmd('pgrep','-x','adb')[1].split() if x.isdigit()])
            time.sleep(1)
    finally:
        emit('observer-stop')
        for p in procs:
            if p.poll() is None:p.terminate()
        for t in threads:t.join(timeout=3)

if __name__=='__main__':main()
