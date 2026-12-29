"""Closed, bounded result; diagnostic success does NOT qualify calibration."""
import json,pathlib,re,sys
MAX=32_000_000_000
MEASURE={'ok','incomplete','duration','audio_pts_gap','video_pts_gap','unexpected_pcm_runs','unknown_visual','visual_order','missing_visual_marker','unknown_measure_failure'}
REL={'ok','diagnostic_unavailable','diagnostic_disagreement','missing_acquisition','invalid_initial_timeline','timeline_changed','invalid_source_contract','source_contract_changed','clock_changed','invalid_duration','combined_relative_bound'}|{k+'_acquisition_'+j for k in ('audio','video') for j in ('missing','shape','ordering','bound')}
CAL={'ok','not_evaluable','incomplete_acquisition_trace','wrong_levels','edge_delay','duration','inter_run_gap','diagnostic_disagreement'}
NUMS={'relativeNs','audioAcquisitionWorstNs','videoAcquisitionWorstNs','relativeWorstSumNs','audioGapDeviationNs','videoMaxGapNs','videoNonMonotonic','nonzeroRunCount','audioSamples','audioBuffers','videoFrames','blackFrames','redFrames','blueFrames','unknownFrames','edgeWorstNs','durationDeviationSamples','interRunGapAbsNs'}
BOOLEAN={'calibrationPass','audioTraceComplete','videoTraceComplete'}
STAGES={'setup','fixture','window','player_preroll','capture_start','play','pulse_scope','observed'}
SAMPLE_ERRORS={'source latency unavailable','unbounded negotiated source latency','capture discontinuity','pipeline clock/base changed','PCM bound','frame bound/geometry','ownership_or_pixels','sample_rejected'}
def require(x):
    if not x:raise ValueError('closed_result')
def validate(r,rc):
    require(type(r)is dict and set(r)=={'scope','delayMs','stage','runtimeObserved','calibrationPassed','actualReader','played','eos','clean','pulseOwned','sampleErrors','traceSha256','pcmSha256','diagnostic'})
    require(r['scope']=='calibration_reason_only' and type(r['delayMs'])is int and r['delayMs']==0 and r['stage'] in STAGES)
    require(all(type(r[k])is bool for k in ('runtimeObserved','calibrationPassed','actualReader','played','eos','clean','pulseOwned')) and r['actualReader'] is False)
    require(type(r['sampleErrors'])is list and len(r['sampleErrors'])<=8 and all(type(v)is str and v in SAMPLE_ERRORS for v in r['sampleErrors']))
    require(all(type(r[k])is str and re.fullmatch('[0-9a-f]{64}',r[k]) for k in ('traceSha256','pcmSha256')))
    d=r['diagnostic'];require(type(d)is dict and set(d)=={'scope','measureReason','relativeReason','calibrationReason',*NUMS,*BOOLEAN})
    require(d['scope']=='calibration_reason_only' and d['measureReason'] in MEASURE and d['relativeReason'] in REL and d['calibrationReason'] in CAL)
    require(all(type(d[k])is bool for k in BOOLEAN))
    require(all(d[k] is None or type(d[k])is int and 0<=d[k]<=MAX for k in NUMS))
    for k in ('audioSamples','audioBuffers','nonzeroRunCount'):
        require(d[k] is None or d[k]<=768000)
    for k in ('videoFrames','blackFrames','redFrames','blueFrames','unknownFrames','videoNonMonotonic'):
        require(d[k] is None or d[k]<=1600)
    require(d['relativeNs'] is None or d['relativeNs']<=20_000_000)
    observed=r['runtimeObserved'] and r['stage']=='observed' and r['played'] and r['eos'] and r['clean'] and r['pulseOwned'] and not r['sampleErrors']
    if observed:
        require(rc in (0,1) and r['calibrationPassed']==(rc==0) and r['calibrationPassed']==d['calibrationPass'])
        require(d['measureReason']!='unknown_measure_failure' and d['relativeReason'] not in ('diagnostic_unavailable','diagnostic_disagreement') and d['calibrationReason']!='diagnostic_disagreement')
        if r['calibrationPassed']:require(d['measureReason']=='ok' and d['relativeReason']=='ok' and d['calibrationReason']=='ok')
    return {**r,'childExit':rc,'diagnosticObserved':bool(observed)}
def main():
    p=pathlib.Path(sys.argv[1]);rc=int(sys.argv[2])
    try:
        require(p.stat().st_size<=4096);r=validate(json.loads(p.read_text()),rc)
        print(json.dumps(r,sort_keys=True));return 0 if r['diagnosticObserved'] else 1
    except Exception:
        print(json.dumps({'scope':'calibration_reason_only','diagnosticObserved':False,'actualReader':False,'reason':'invalid_or_absent_closed_result','childExit':rc},sort_keys=True));return 1
if __name__=='__main__':sys.exit(main())
