"""Strict sample/classification oracle. No padding, trimming, threshold learning."""
from itertools import groupby
RATE=48000; NS=1_000_000_000; FRAME=10_000_000
def measure(pcm,buffers,frames):
    if not buffers or not frames or sum(n for _,n in buffers)!=len(pcm):raise ValueError('incomplete')
    if len(pcm)<6*RATE or any(n<=0 for _,n in buffers):raise ValueError('duration')
    # Never repair PTS. Actual capture must produce monotonic contiguous PCM
    # (integer rounding <= one sample); visual intervals bounded independently.
    if any(abs(t2-t1-round(n*NS/RATE))>round(NS/RATE) for (t1,n),(t2,_) in zip(buffers,buffers[1:])):raise ValueError('audio gap')
    if any(not 0<t2-t1<=20_000_000 for (t1,_),(t2,_) in zip(frames,frames[1:])):raise ValueError('video gap')
    # Prior endpoint tolerance no wider than 50 ms, with measured interval
    # uncertainty included, not adjusted by inferred best-fit offset.
    runs=[];at=0;bi=0;before=0
    def stamp(i):
        nonlocal bi,before
        while bi+1<len(buffers) and i>=before+buffers[bi][1]:before+=buffers[bi][1];bi+=1
        return buffers[bi][0]+round((i-before)*NS/RATE)
    for absval,g in groupby(map(abs,pcm)):
        n=sum(1 for _ in g)
        if absval:runs.append((absval,stamp(at),stamp(at+n),n))
        at+=n
    if len(runs)<1 or len(runs)>2:raise ValueError('unexpected samples')
    def boundary(label):
        i=next(i for i,(_,v) in enumerate(frames) if v==label)
        if i==0 or any(v not in ['black','red','blue'] for _,v in frames[max(0,i-2):i+2]):raise ValueError('unknown visual')
        return frames[i-1][0],frames[i][0]
    r,b=boundary('red'),boundary('blue')
    order=[v for v,_ in groupby(v for _,v in frames)]
    if order!=['black','red','blue','black']:raise ValueError('visual order')
    return runs,r,b

def distance(t,interval):return max(abs(t-interval[0]),abs(t-interval[1]))
def check_calibration(pcm,buffers,frames,expected_delay_ns,uncertainty_ns=0):
    try:
        if type(uncertainty_ns)is not int or not 0<=uncertainty_ns<=20_000_000:return False
        runs,r,b=measure(pcm,buffers,frames)
        if [x[0] for x in runs]!=[3000,9000]:return False
        # Two independent audiovisual edges, aligned or known deliberate delay.
        return all(distance(t-expected_delay_ns,v)+uncertainty_ns<=20_000_000 for t,v in ((runs[0][1],r),(runs[1][1],b))) and all(abs(n-RATE*2)<=1 for _,_,_,n in runs) and runs[1][1]-runs[0][2] in range(-round(NS/RATE),round(NS/RATE)+1)
    except (ValueError,StopIteration):return False

def check_reader(pcm,buffers,frames,mode,uncertainty_ns):
    try:
        if not 0<=uncertainty_ns<=20_000_000:return False
        runs,r,b=measure(pcm,buffers,frames)
        # All admissible timing intervals must satisfy the existing strict 50ms
        # sync bounds; gap<=200ms and 2s duration +/-100ms also retained.
        dlo=b[0]-r[1];dhi=b[1]-r[0]
        if not dlo<=2_000_000_000<=dhi or dhi-dlo>40_000_000:return False
        if mode=='global':
            if [x[0] for x in runs]!=[1500]:return False
            _,start,end,n=runs[0]
            return distance(start,r)+uncertainty_ns<=50_000_000 and abs(n-4*RATE)<=RATE//10 and start<b[0] and end>b[1]+350_000_000
        if mode!='perSlide' or [x[0] for x in runs]!=[3000,9000]:return False
        _,start,e1,n1=runs[0];_,s2,e2,n2=runs[1]
        return distance(start,r)+uncertainty_ns<=50_000_000 and distance(e1,b)+uncertainty_ns<=50_000_000 and distance(s2,b)+uncertainty_ns<=50_000_000 and 0<=s2-e1<=200_000_000 and abs(n1-2*RATE)<=RATE//10 and abs(n2-2*RATE)<=RATE//10
    except (ValueError,StopIteration):return False

def classify(pixels,frame):
    if len(pixels)!=25 or not frame:raise ValueError('frame shape')
    if sum(r>220 and g<40 and b<40 for r,g,b in pixels)>=23:return 'red'
    if sum(b>220 and r<40 and g<40 for r,g,b in pixels)>=23:return 'blue'
    if max(frame)<=16:return 'black'
    return 'unknown'

def acquisition_bound(rows,limit_ns=20_000_000):
    # No dynamic offset fit. Assume a supported source declares a *finite*
    # acquisition-to-observer maximum, then conservatively enclose PTS against
    # the entire actual callback bracket and declared source latency. This is
    # an instrument precondition, not physical-output accuracy proof.
    if not rows:return None
    worst=0
    for r in rows:
        p,lo,hi,m=(r.get(k) for k in ('pts','lo','hi','latencyMax'))
        if not all(type(x)is int for x in (p,lo,hi,m)) or not (0<=m<=limit_ns and p<=lo<=hi):return None
        low=lo-m;high=hi
        d=max(abs(p-low),abs(p-high))
        if d>limit_ns:return None
        worst=max(worst,d)
    return worst

def relative_bound(audio,video,limit_ns=20_000_000):
    """Use summed per-source worst-case bounds (opposing errors possible)."""
    if not audio or not video:return None
    invariant=('base','segmentStart','segmentTime','segmentBase','segmentOffset','segmentStop','segmentRate','segmentAppliedRate','segmentFormat')
    timeline=tuple(audio[0].get(k) for k in invariant)
    if type(timeline[0]) is not int or timeline[0]<=0 or timeline[1:]!=(0,0,0,0,18446744073709551615,1.0,1.0,'time'):return None
    for group in (audio,video):
        source=tuple(group[0].get(k) for k in ('latencyMin','latencyMax','caps'))
        lo,hi,caps=source
        if type(lo)is not int or type(hi)is not int or not 0<=lo<=hi<=limit_ns or not isinstance(caps,str) or not caps:return None
        for r in group:
            if tuple(r.get(k) for k in invariant)!=timeline or tuple(r.get(k) for k in ('latencyMin','latencyMax','caps'))!=source or r.get('clockStable') is not True or type(r.get('duration')) is not int or not 0<r['duration']<18446744073709551615:return None
    ab=acquisition_bound(audio,limit_ns);vb=acquisition_bound(video,limit_ns)
    if ab is None or vb is None or ab+vb>limit_ns:return None
    return ab+vb
