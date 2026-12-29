"""Post-observation metadata only. Original oracle remains the only authority.
No raw sample, trace, caps, PID, path, media or arbitrary exception leaves process.
"""
from itertools import groupby
from oracle import RATE,NS,measure,relative_bound,check_calibration,distance
LIM=20_000_000;MAX=32_000_000_000
INVARIANT=('base','segmentStart','segmentTime','segmentBase','segmentOffset','segmentStop','segmentRate','segmentAppliedRate','segmentFormat')
SEGMENT=(0,0,0,0,18446744073709551615,1.0,1.0,'time')
MEASURE={'incomplete':'incomplete','duration':'duration','audio gap':'audio_pts_gap','video gap':'video_pts_gap','unexpected samples':'unexpected_pcm_runs','unknown visual':'unknown_visual','visual order':'visual_order'}
def bounded(v):
    return v if type(v)is int and 0<=v<=MAX else None
def acquisition(rows):
    if not rows:return 'missing',None
    worst=0
    for r in rows:
        p,lo,hi,m=(r.get(k) for k in ('pts','lo','hi','latencyMax'))
        if not all(type(x)is int for x in (p,lo,hi,m)) or not 0<=m<=LIM:return 'shape',None
        if not p<=lo<=hi:return 'ordering',None
        worst=max(worst,abs(p-(lo-m)),abs(p-hi))
    return ('bound' if worst>LIM else 'ok'),bounded(worst)
def explain_relative(a,v):
    if not a or not v:return 'missing_acquisition'
    timeline=tuple(a[0].get(k) for k in INVARIANT)
    if type(timeline[0]) is not int or timeline[0]<=0 or timeline[1:]!=SEGMENT:return 'invalid_initial_timeline'
    for group in (a,v):
        src=tuple(group[0].get(k) for k in ('latencyMin','latencyMax','caps'));lo,hi,caps=src
        if type(lo)is not int or type(hi)is not int or not 0<=lo<=hi<=LIM or not isinstance(caps,str) or not caps:return 'invalid_source_contract'
        for r in group:
            if tuple(r.get(k) for k in INVARIANT)!=timeline:return 'timeline_changed'
            if tuple(r.get(k) for k in ('latencyMin','latencyMax','caps'))!=src:return 'source_contract_changed'
            if r.get('clockStable') is not True:return 'clock_changed'
            if type(r.get('duration')) is not int or not 0<r['duration']<18446744073709551615:return 'invalid_duration'
    aa,ab=acquisition(a);va,vb=acquisition(v)
    if aa!='ok':return 'audio_acquisition_'+aa
    if va!='ok':return 'video_acquisition_'+va
    return 'combined_relative_bound' if ab+vb>LIM else 'ok'
def diagnose(pcm,buffers,frames,audio,video,delay):
    # Capture runtime has existing hard bounds; this post-check never outputs raw samples.
    d={'scope':'calibration_reason_only','measureReason':'unknown_measure_failure','relativeReason':'diagnostic_unavailable','calibrationReason':'not_evaluable','calibrationPass':False,'relativeNs':None,'audioAcquisitionWorstNs':None,'videoAcquisitionWorstNs':None,'relativeWorstSumNs':None,'audioGapDeviationNs':None,'videoMaxGapNs':None,'videoNonMonotonic':None,'nonzeroRunCount':None,'audioSamples':bounded(len(pcm)),'audioBuffers':bounded(len(buffers)),'videoFrames':bounded(len(frames)),'blackFrames':None,'redFrames':None,'blueFrames':None,'unknownFrames':None,'audioTraceComplete':False,'videoTraceComplete':False,'edgeWorstNs':None,'durationDeviationSamples':None,'interRunGapAbsNs':None}
    if len(pcm)>16*RATE or len(frames)>1600 or len(buffers)>16*RATE or len(audio)>16*RATE or len(video)>1600:return d
    try:
        d['audioTraceComplete']=[r.get('pts') for r in audio]==[t for t,_ in buffers]
        d['videoTraceComplete']=[r.get('pts') for r in video]==[t for t,_ in frames]
        d['relativeNs']=relative_bound(audio,video)
        d['relativeReason']=explain_relative(audio,video)
        if (d['relativeReason']=='ok')!=(d['relativeNs'] is not None):d['relativeReason']='diagnostic_disagreement'
        _,ab=acquisition(audio);_,vb=acquisition(video)
        d['audioAcquisitionWorstNs']=ab;d['videoAcquisitionWorstNs']=vb
        d['relativeWorstSumNs']=bounded(ab+vb) if ab is not None and vb is not None else None
    except Exception:d['relativeReason']='diagnostic_unavailable'
    try:
        d['audioGapDeviationNs']=bounded(max((abs(t2-t1-round(n*NS/RATE)) for (t1,n),(t2,_) in zip(buffers,buffers[1:])),default=0))
        gaps=[t2-t1 for (t1,_),(t2,_) in zip(frames,frames[1:])]
        d['videoMaxGapNs']=bounded(max(gaps,default=0));d['videoNonMonotonic']=sum(x<=0 for x in gaps)
        d['nonzeroRunCount']=sum(1 for val,_ in groupby(map(abs,pcm)) if val)
        for lbl in ('black','red','blue'):d[lbl+'Frames']=sum(v==lbl for _,v in frames)
        d['unknownFrames']=len(frames)-sum(d[k] for k in ('blackFrames','redFrames','blueFrames'))
    except Exception:pass
    try:
        runs,r,b=measure(pcm,buffers,frames)
        d['measureReason']='ok'
    except ValueError as e:
        d['measureReason']=MEASURE.get(str(e),'unknown_measure_failure');return d
    except StopIteration:
        d['measureReason']='missing_visual_marker';return d
    except Exception:return d
    if type(delay)is not int or delay not in (0,120) or d['relativeNs'] is None:return d
    if not d['audioTraceComplete'] or not d['videoTraceComplete']:
        d['calibrationReason']='incomplete_acquisition_trace';return d
    # Separate reasons preserve same thresholds, authority still original check.
    if [x[0] for x in runs]!=[3000,9000]:d['calibrationReason']='wrong_levels';return d
    d['edgeWorstNs']=bounded(max(distance(t-delay*1_000_000,v) for t,v in ((runs[0][1],r),(runs[1][1],b)))+d['relativeNs'])
    d['durationDeviationSamples']=bounded(max(abs(n-RATE*2) for _,_,_,n in runs))
    d['interRunGapAbsNs']=bounded(abs(runs[1][1]-runs[0][2]))
    reason='edge_delay' if d['edgeWorstNs'] is None or d['edgeWorstNs']>LIM else 'duration' if d['durationDeviationSamples'] is None or d['durationDeviationSamples']>1 else 'inter_run_gap' if d['interRunGapAbsNs'] is None or d['interRunGapAbsNs']>round(NS/RATE) else 'ok'
    actual=check_calibration(pcm,buffers,frames,delay*1_000_000,d['relativeNs'])
    d['calibrationReason']=reason if (reason=='ok')==actual else 'diagnostic_disagreement'
    d['calibrationPass']=actual and d['relativeReason']=='ok' and d['calibrationReason']=='ok'
    return d
