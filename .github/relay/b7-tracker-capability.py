"""Standalone read-only tracker capability. Only dedicated CI emulator, no APK."""
import hashlib,json,os,re,socket,subprocess,sys,time
from pathlib import Path
from datetime import datetime,timezone
MAX=65535
row=re.compile(rb'^emulator-5554[\t ]+(device|offline|unauthorized|bootloader|recovery|sideload|connecting)(?:[\t ].*)?$')
def summarize_rows(payload):
    rows=[]; unknown=0; headers=0
    for line in payload.splitlines():
        if not line.strip(): continue
        if line.strip()==b'List of devices attached': headers+=1;continue
        m=row.fullmatch(line.strip())
        if not m: unknown+=1;continue
        t=re.search(rb'(?:^|\s)transport_id:(\d+)(?:\s|$)',line)
        rows.append({'serial':'emulator-5554','state':m.group(1).decode(),'transportId':int(t.group(1)) if t else None})
    return {'rows':rows,'unknownLines':unknown,'headers':headers}

def decode_frames(b):
    # ADB host track sends four ASCII hex bytes followed by that many bytes.
    off=0;out=[]
    while off<len(b):
        h=b[off:off+4]
        if len(h)<4 or not re.fullmatch(rb'[0-9a-fA-F]{4}',h):
            return {'complete':False,'frames':out,'remainingBytes':len(b)-off,'reason':'invalid-or-partial-header'}
        n=int(h,16)
        if n>len(b)-off-4:
            return {'complete':False,'frames':out,'remainingBytes':len(b)-off,'reason':'partial-frame'}
        payload=b[off+4:off+4+n]
        out.append({'declaredBytes':n,**summarize_rows(payload)})
        off+=4+n
    return {'complete':True,'frames':out,'remainingBytes':0,'reason':None}

def describe_stdout(raw):
    d=decode_frames(raw)
    direct=summarize_rows(raw)
    if raw and d['complete'] and d['frames']: form='hex-length-framed'
    elif raw and d['frames']: form='hex-frames-with-partial-tail'
    elif raw and direct['rows'] and not direct['unknownLines']: form='plain-device-list'
    elif not raw: form='empty'
    else: form='unrecognized'
    return {'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'format':form,'framing':d,'plain':direct}

def run(*argv):
    start=time.monotonic()
    try:
        p=subprocess.run(argv,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=8)
        rc,stdout,stderr=p.returncode,p.stdout,p.stderr
    except subprocess.TimeoutExpired as e:
        # Distinguish outer Python watchdog (not GNU timeout child exit 124).
        rc,stdout,stderr=-999,e.stdout or b'',e.stderr or b''
    except OSError:
        rc,stdout,stderr=-998,b'',b''
    if len(stdout)>MAX or len(stderr)>MAX:raise ValueError('command output too large')
    return rc,stdout,stderr,round((time.monotonic()-start)*1000)
def err_summary(b):
    t=b.lower()
    return {'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest(),'indicators':[k for k in ('offline','not found','unknown command','usage:','error:','failed','unauthorized') if k.encode() in t]}
def sample_poll():
    rc,b,err,ms=run('adb','devices','-l')
    sr,s,se,sm=run('adb','-s','emulator-5554','get-state')
    br,boot,be,bm=run('adb','-s','emulator-5554','shell','cat','/proc/sys/kernel/random/boot_id')
    return {'devices':{'exit':rc,'elapsedMs':ms,'stdout':describe_stdout(b),'stderr':err_summary(err)},'state':{'exit':sr,'elapsedMs':sm,'value':s.strip().decode() if s.strip() in (b'device',b'offline',b'unauthorized') else 'unknown','stderr':err_summary(se)},'boot':{'exit':br,'elapsedMs':bm,'value':boot.strip().decode() if re.fullmatch(rb'[0-9a-f-]{36}',boot.strip()) else None,'stderr':err_summary(be)}}

def read_exact(sock,n):
    chunks=[];left=n
    while left:
        data=sock.recv(left)
        if not data: raise EOFError('short host response')
        chunks.append(data);left-=len(data)
    return b''.join(chunks)
def host_probe():
    """Official client service, loopback only, no device or server mutations."""
    request=b'host:track-devices-l';start=time.monotonic()
    result={'service':request.decode(),'endpoint':'127.0.0.1:5037','status':'unobserved','firstFrame':None}
    try:
        with socket.create_connection(('127.0.0.1',5037),timeout=3) as sock:
            sock.settimeout(3);sock.sendall(f'{len(request):04x}'.encode()+request)
            status=read_exact(sock,4)
            if status==b'FAIL':
                h=read_exact(sock,4);assert re.fullmatch(rb'[0-9a-fA-F]{4}',h)
                result['status']='FAIL';result['error']=err_summary(read_exact(sock,int(h,16)));return result
            if status!=b'OKAY':
                result['status']='unexpected';return result
            result['status']='OKAY'
            h=read_exact(sock,4);assert re.fullmatch(rb'[0-9a-fA-F]{4}',h)
            n=int(h,16);assert n<=MAX
            payload=read_exact(sock,n)
            result['firstFrame']={'declaredBytes':n,'sha256':hashlib.sha256(payload).hexdigest(),**summarize_rows(payload)}
            # One initial snapshot is sufficient to discriminate framing, not notification behaviour.
            # Close local observer without sending further commands.
    except Exception as e:
        result['errorType']=type(e).__name__
    finally: result['elapsedMs']=round((time.monotonic()-start)*1000)
    return result

def main():
    assert os.getenv('GITHUB_ACTIONS')=='true'
    out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
    ev={'product_e2e':'NOT_RUN','candidate_gate':'unchanged','utc':datetime.now(timezone.utc).isoformat(),'scope':'standalone-tracker-capability'}
    try:
        rc,raw,err,ms=run('adb','version')
        version=re.findall(rb'(?m)^(?:Android Debug Bridge version|Version) ([0-9.]+)',raw)
        ev['version']={'exit':rc,'elapsedMs':ms,'values':[x.decode() for x in version],'stderr':err_summary(err)}
        ev['pollBefore']=sample_poll()
        rc,b,err,ms=run('timeout','3','adb','track-devices','-l')
        ev['cli']={'exit':rc,'elapsedMs':ms,'stdout':describe_stdout(b),'stderr':err_summary(err)}
        ev['host']=host_probe()
        ev['pollAfter']=sample_poll()
        # No assert until all observations saved; classify exact agreement without fallback.
        before=ev['pollBefore'];after=ev['pollAfter'];cli=ev['cli'];host=ev['host']
        expected=before['devices']['stdout']['plain']['rows']
        stable=(len(expected)==1 and expected[0]['state']=='device' and expected[0]['transportId'] is not None and before['state']['value']==after['state']['value']=='device' and before['boot']['value'] and before['boot']['value']==after['boot']['value'] and after['devices']['stdout']['plain']['rows']==expected and all(p['devices']['exit']==p['state']['exit']==p['boot']['exit']==0 and p['devices']['stdout']['plain']['unknownLines']==0 for p in (before,after)))
        cli_frames=cli['stdout']['framing']['frames']
        cli_match=(cli['exit']==124 and cli['stdout']['format']=='hex-length-framed' and len(cli_frames)==1 and cli_frames[0]['rows']==expected and cli_frames[0]['unknownLines']==0)
        host_match=(host['status']=='OKAY' and host['firstFrame'] is not None and host['firstFrame']['rows']==expected and host['firstFrame']['unknownLines']==0)
        ev['comparison']={'stablePolling':bool(stable),'cliFramedMatchesPolling':bool(cli_match),'officialHostFrameMatchesPolling':bool(host_match)}
        ev['classification']='tracker-frame-capability-observed' if stable and cli_match and host_match else 'inconclusive-or-mismatched'
    except Exception as e:
        ev['classification']='probe-error';ev['errorType']=type(e).__name__
    finally:
        (out/'tracker-capability.json').write_text(json.dumps(ev,indent=2)+'\n')
    print(ev['classification'])
    return 0 if ev['classification']=='tracker-frame-capability-observed' else 1

if __name__=='__main__':sys.exit(main())
