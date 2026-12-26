"""Read-only ADB framed tracker, ANR events, boot/host witnesses, sanitized output."""
import hashlib,io,json,os,re,subprocess,sys,threading,time
from datetime import datetime,timezone
from pathlib import Path

# Conservative diagnostic bounds for one disposable emulator. ADB framing is
# four hex bytes; any larger message is outside this single-emulator contract.
MAX_FRAME=4096
MAX_CAPTURE=65535
ROW=re.compile(rb'^emulator-5554[\t ]+(device|offline|unauthorized|authorizing|bootloader|recovery|sideload|connecting)(?:[\t ].*)?$')
EVENT_TAG=re.compile(r'\b(am_anr|am_proc_died|am_proc_start)\b')
EVENT_PACKAGE=re.compile(r'\b(com\.google\.android\.apps\.nexuslauncher|com\.android\.launcher3|br\.com\.planejatech\.homologacao\.atualizavel\.qa|com\.google\.android\.documentsui|com\.android\.documentsui)\b')
out=None
lock=threading.Lock()
procs=[]
bad=threading.Event()
stopping=threading.Event()

class FrameError(Exception):
    def __init__(self,reason,received=0):
        super().__init__(reason);self.reason=reason;self.received=received

def emit(kind,**fields):
    with lock:
        with (out/'observer.jsonl').open('a') as f:
            f.write(json.dumps({'utc':datetime.now(timezone.utc).isoformat(),'monotonic':time.monotonic(),'kind':kind,**fields})+'\n')

def rows_summary(payload,*,poll=False):
    rows=[];unknown=0;headers=0
    for line in payload.splitlines():
        if not line.strip():continue
        if poll and line.strip()==b'List of devices attached':headers+=1;continue
        m=ROW.fullmatch(line.strip())
        if not m:unknown+=1;continue
        ids=re.findall(rb'(?:^|\s)transport_id:(\d+)(?:\s|$)',line)
        if len(ids)>1 or (m.group(1)==b'device' and len(ids)!=1):
            unknown+=1;continue
        rows.append([m.group(1).decode(),int(ids[0]) if ids else None])
    if len(rows)>1:unknown+=len(rows)-1
    if payload and not poll and not rows and not unknown:unknown=1
    return {'rows':rows,'unknownLines':unknown,'headers':headers}

def exact_read(stream,n,*,allow_clean_eof=False,kind='payload'):
    chunks=[];left=n
    while left:
        data=stream.read(left)
        if not data:
            if allow_clean_eof and left==n:return None
            raise FrameError('truncated-'+kind,n-left)
        chunks.append(data);left-=len(data)
    return b''.join(chunks)

def read_frame(stream):
    header=exact_read(stream,4,allow_clean_eof=True,kind='header')
    if header is None:return None
    if not re.fullmatch(rb'[0-9a-fA-F]{4}',header):raise FrameError('invalid-hex-header',4)
    length=int(header,16)
    if length>MAX_FRAME:raise FrameError('oversize-frame',length)
    payload=exact_read(stream,length,kind='payload') if length else b''
    return {'declaredBytes':length,'sha256':hashlib.sha256(payload).hexdigest(),'snapshotEmpty':length==0,**rows_summary(payload)}

def decode_capture(raw):
    stream=io.BytesIO(raw);frames=[]
    try:
        while True:
            f=read_frame(stream)
            if f is None:break
            frames.append(f)
    except FrameError as e:
        return {'complete':False,'frames':frames,'error':e.reason,'errorBytes':e.received}
    return {'complete':True,'frames':frames,'error':None}

def safe_stderr(raw):
    return {'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'indicators':[k for k in ('offline','not found','unknown command','usage:','error:','failed','unauthorized') if k.encode() in raw.lower()]}

def capture(*args):
    t=time.monotonic()
    try:
        p=subprocess.run(args,capture_output=True,timeout=8)
        rc,stdout,stderr=p.returncode,p.stdout,p.stderr
    except subprocess.TimeoutExpired as e:
        rc,stdout,stderr=-999,e.stdout or b'',e.stderr or b''
    except OSError:
        rc,stdout,stderr=-998,b'',b''
    if len(stdout)>MAX_CAPTURE or len(stderr)>MAX_CAPTURE:
        return {'exit':rc,'elapsedMs':round((time.monotonic()-t)*1000),'oversize':True,'stdoutBytes':len(stdout),'stderrBytes':len(stderr)},b''
    return {'exit':rc,'elapsedMs':round((time.monotonic()-t)*1000),'oversize':False,'stdoutBytes':len(stdout),'stdoutSha256':hashlib.sha256(stdout).hexdigest(),'stderr':safe_stderr(stderr)},stdout

def cmd(*args):
    try:
        p=subprocess.run(args,capture_output=True,text=True,timeout=3)
        return p.returncode,p.stdout.strip()
    except Exception:return 124,''

def poll_identity():
    d,raw=capture('adb','devices','-l');s,state=capture('adb','-s','emulator-5554','get-state');b,boot=capture('adb','-s','emulator-5554','shell','cat','/proc/sys/kernel/random/boot_id')
    return {'devices':d,'rows':rows_summary(raw,poll=True),'state':s,'stateValue':state.strip().decode() if state.strip() in (b'device',b'offline',b'unauthorized') else None,'boot':b,'bootValue':boot.strip().decode() if re.fullmatch(rb'[a-f0-9-]{36}',boot.strip()) else None}

def valid_poll(p):
    r=p['rows']
    return (all(p[k]['exit']==0 and not p[k]['oversize'] for k in ('devices','state','boot')) and p['stateValue']=='device' and p['bootValue'] is not None and r['unknownLines']==0 and len(r['rows'])==1 and r['rows'][0][0]=='device' and r['rows'][0][1] is not None)

def probe(directory):
    """Capture receipt before any assertion; one actual CLI stream, no APK."""
    directory.mkdir(parents=True,exist_ok=True)
    receipt={'product_e2e':'NOT_RUN','scope':'diagnostic-tracker-preflight','sdd_approval':False,'release':False}
    passed=False
    try:
        before=poll_identity();receipt['pollBefore']=before
        cli,raw=capture('timeout','3','adb','track-devices','-l');receipt['cli']=cli
        parsed=decode_capture(raw);receipt['framing']=parsed
        after=poll_identity();receipt['pollAfter']=after
        frames=parsed['frames']
        passed=bool(valid_poll(before) and valid_poll(after) and before['rows']['rows']==after['rows']['rows'] and before['bootValue']==after['bootValue'] and cli['exit']==124 and not cli['oversize'] and parsed['complete'] and len(frames)==1 and frames[0]['declaredBytes']>0 and frames[0]['unknownLines']==0 and frames[0]['rows']==before['rows']['rows'])
    except Exception as e:
        receipt['errorType']=type(e).__name__
    finally:
        receipt['classification']='framed-cli-agrees-with-polling' if passed else 'inconclusive-or-mismatched'
        (directory/'tracker-probe.json').write_text(json.dumps(receipt,indent=2)+'\n')
    return 0 if passed else 1

def track_stream(expected):
    try:p=subprocess.Popen(['adb','track-devices','-l'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,bufsize=0)
    except OSError:emit('track-error',reason='spawn-unavailable');bad.set();return
    procs.append(p);emit('track-start',pid=p.pid)
    first=True
    try:
        while True:
            f=read_frame(p.stdout)
            if f is None:
                if not stopping.is_set():
                    emit('track-error',reason='unexpected-eof');bad.set()
                break
            emit('transport-frame',**f)
            if f['unknownLines']:
                raise FrameError('unknown-device-or-ambiguous-row',f['declaredBytes'])
            if first:
                current=poll_identity()
                match=bool(valid_poll(current) and current['rows']['rows']==expected['rows']['rows']==f['rows'] and current['bootValue']==expected['bootValue'])
                emit('tracker-initial-comparison',matches=match,poll=current)
                if not match:raise FrameError('initial-frame-poll-mismatch')
                first=False
                (out/'observer.ready').write_text('framed-tracker-ready\n')
    except FrameError as e:
        # Even a partial frame at intentional stop is recorded as incomplete,
        # never treated as a verified snapshot. Only clean EOF is expected.
        emit('track-error',reason=e.reason,received=e.received);bad.set()
    except Exception as e:
        emit('track-error',reason='observer-exception',errorType=type(e).__name__);bad.set()
    finally:
        if p.poll() is None:p.terminate()
        try:rc=p.wait(timeout=3)
        except subprocess.TimeoutExpired:p.kill();rc=p.wait()
        emit('track-exit',code=rc)

def event_stream():
    try:p=subprocess.Popen(['adb','-s','emulator-5554','logcat','-b','events','-v','threadtime','am_anr:I','am_proc_died:I','am_proc_start:I','*:S'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
    except OSError:emit('events-exit',code='unavailable');return
    procs.append(p);emit('events-start',pid=p.pid)
    for line in p.stdout:
        tag=EVENT_TAG.search(line);package=EVENT_PACKAGE.search(line)
        if tag and package:emit('guest-event',tag=tag.group(1),package=package.group(1))
    emit('events-exit',code=p.wait())

def main():
    global out
    if len(sys.argv)==3 and sys.argv[1]=='--probe':return probe(Path(sys.argv[2]))
    out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
    try:
        receipt=json.loads((out/'tracker-probe.json').read_text())
        if receipt['classification']!='framed-cli-agrees-with-polling':raise ValueError('preflight not qualified')
        expected=receipt['pollAfter']
        if not valid_poll(expected):raise ValueError('invalid preflight identity')
    except Exception as e:
        emit('observer-error',errorType=type(e).__name__);return 1
    t_track=threading.Thread(target=track_stream,args=(expected,),daemon=True)
    t_events=threading.Thread(target=event_stream,daemon=True)
    threads=[t_track,t_events]
    for t in threads:t.start()
    try:
        while not (out/'observer.stop').exists() and not bad.is_set():
            if (out/'restart-observed').exists() and not (out/'events-reader-reopened').exists():
                (out/'events-reader-reopened').touch()
                if not t_events.is_alive():
                    emit('reopen-read-only-events-after-planned-restart')
                    threads.append(threading.Thread(target=event_stream,daemon=True));threads[-1].start()
            p=Path(os.environ['RUNNER_TEMP'])/'planeja-emulator.pid'
            pid=p.read_text().strip() if p.exists() else ''
            exe=Path('/proc')/pid/'comm' if pid.isdigit() else None
            try:comm=exe.read_text().strip() if exe else ''
            except OSError:comm=''
            dcode,raw=cmd('adb','devices','-l')
            bcode,boot=cmd('adb','-s','emulator-5554','shell','cat','/proc/sys/kernel/random/boot_id')
            summary=rows_summary(raw.encode(),poll=True)
            emit('sample',deviceExit=dcode,rows=summary['rows'],unknownLines=summary['unknownLines'],bootExit=bcode,boot=boot if re.fullmatch(r'[a-f0-9-]{36}',boot) else None,qemuPid=int(pid) if pid.isdigit() else None,qemuAlive=comm.startswith('qemu-system'),adbPids=[int(x) for x in cmd('pgrep','-x','adb')[1].split() if x.isdigit()])
            time.sleep(1)
    finally:
        stopping.set();emit('observer-stop',reason='stream-error' if bad.is_set() else 'requested')
        for p in procs:
            if p.poll() is None:p.terminate()
        for t in threads:t.join(timeout=5)
        if any(t.is_alive() for t in threads):emit('observer-error',reason='thread-not-joined');bad.set()
    return 1 if bad.is_set() else 0

if __name__=='__main__':sys.exit(main())
