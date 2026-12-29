"""Prospective closed metadata validators, NOT a native capture proof.
No hardware/reader access, no raw user data or external communication.
"""
from oracle import check_calibration,check_reader,RATE,NS
LIM=20_000_000
PREFLIGHT={'schema','scope','major','minor','build','compiledMachine','nativeMachine','processNativeX64','consoleSession','notRemote','qpcMonotonic','qpcFrequency','wgcSupported','windowInteropFactory','activeRenderEndpoint','processLoopbackApiExport','processLoopbackHeader','captureStarted','audioOpened','readerOpened'}
AUDIO={'source','clock','timestamp100ns','beforeQpc','afterQpc','frames','devicePosition','scopeProcessTree','flags','sampleRate','channels','bits','actualBytes'}
VIDEO={'source','clock','timestamp100ns','beforeQpc','afterQpc','ownedWindow','frameSequenceComplete','captureSessionCurrent'}
def n(v,lo=0,hi=2**63-1):return type(v)is int and lo<=v<=hi
def preflight(r):
    return type(r)is dict and set(r)==PREFLIGHT and r['schema']=='ec05-windows-scoped-preflight-v1' and r['scope']=='metadata_only' and type(r['major'])is int and r['major']==10 and type(r['minor'])is int and r['minor']==0 and n(r['build'],22000,10**7) and r['compiledMachine']=='x64' and r['nativeMachine']=='x64' and r['processNativeX64'] is True and n(r['qpcFrequency'],1,10**10) and all(r[k] is True for k in ('consoleSession','notRemote','qpcMonotonic','wgcSupported','windowInteropFactory','activeRenderEndpoint','processLoopbackApiExport','processLoopbackHeader')) and all(r[k] is False for k in ('captureStarted','audioOpened','readerOpened'))
def strict_relative_rows(rows,frequency,kind):
    if type(rows)is not list or not 2<=len(rows)<=768000:return None
    if kind=='video' and len(rows)>1600:return None
    # The documented source position uses 100ns QPC units. Cross-thread QPC
    # ±1 tick and 100ns quantization are conservatively charged separately.
    quant=100+(NS+frequency-1)//frequency
    worst=0;prior=None
    for r in rows:
        if type(r)is not dict or set(r)!=(AUDIO if kind=='audio' else VIDEO) or r['clock']!='qpc100ns':return None
        if not all(n(r[k]) for k in ('timestamp100ns','beforeQpc','afterQpc')) or r['beforeQpc']>r['afterQpc']:return None
        event=r['timestamp100ns']*100
        lo=r['beforeQpc']*NS//frequency
        hi=(r['afterQpc']*NS+frequency-1)//frequency
        # Never fit offsets between clocks, clamp time or backfill samples.
        if event>hi or prior and (event<=prior[0] or lo<prior[1] or hi<prior[2]):return None
        deviation=max(abs(event-lo),abs(event-hi))+quant
        if deviation>LIM:return None
        worst=max(worst,deviation)
        if kind=='audio':
            if r['source']!='wasapi_process_loopback' or r['scopeProcessTree'] is not True or type(r['flags'])is not int or r['flags']!=0 or not n(r['frames'],1,48000) or not n(r['devicePosition']) or r['sampleRate']!=48000 or type(r['sampleRate'])is not int or r['channels']!=1 or type(r['channels'])is not int or r['bits']!=16 or type(r['bits'])is not int or type(r['actualBytes'])is not int or r['actualBytes']!=r['frames']*2:return None
            # Device position is stream-relative; no missing, duplicated or
            # synthesized samples. Timestamp continuity same original oracle.
            if prior and (r['devicePosition']!=prior[3]+prior[4] or abs(event-prior[0]-round(prior[4]*NS/RATE))>round(NS/RATE)):return None
            prior=(event,lo,hi,r['devicePosition'],r['frames'])
        else:
            if r['source']!='wgc' or not all(r[k] is True for k in ('ownedWindow','frameSequenceComplete','captureSessionCurrent')) or prior and event-prior[0]>LIM:return None
            prior=(event,lo,hi)
    return worst
def relative_bound_windows(audio,video,frequency):
    if not n(frequency,1,10**10):return None
    a=strict_relative_rows(audio,frequency,'audio');v=strict_relative_rows(video,frequency,'video')
    if a is None or v is None or a+v>LIM:return None
    return a+v
def actual_math(pcm,buffers,frames,audio,video,frequency,mode,delay_ms=None):
    # Real native observer must provide independently validated actual bytes
    # and raw metadata; these functions accept no claimed pass booleans.
    bound=relative_bound_windows(audio,video,frequency)
    if bound is None or not audio or not video:return False
    origin=min(audio[0]['timestamp100ns'],video[0]['timestamp100ns'])*100
    if [(r['timestamp100ns']*100-origin,r['frames']) for r in audio]!=buffers or [r['timestamp100ns']*100-origin for r in video]!=[t for t,_ in frames]:return False
    if mode=='calibration' and type(delay_ms)is int and delay_ms in (0,120):return check_calibration(pcm,buffers,frames,delay_ms*1_000_000,bound)
    if mode in ('global','perSlide') and delay_ms is None:return check_reader(pcm,buffers,frames,mode,bound)
    return False
def calibration_sequence(records):
    # Structural completeness only; actual_math must be evaluated against
    # observed native bytes for each phase independently.
    expected=[('before',0),('before',120),('after',0),('after',120)]
    return type(records)is list and len(records)==len(expected) and all(type(r)is dict and set(r)=={'phase','delayMs','passed','relativeNs'} and (r['phase'],r['delayMs'])==x and type(r['delayMs'])is int and r['passed'] is True and n(r['relativeNs'],0,LIM) for r,x in zip(records,expected))
