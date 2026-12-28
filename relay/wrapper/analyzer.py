"""Pure numeric proof-candidate analyzer for EC05 global12; no I/O/execution.

This module evaluates caller-supplied source/telemetry. It authenticates no
collector, artifact, host, workflow, approval, product or gate. All timestamps
stay in their original running-time/arrival domains; the sample-origin index
is only for exact content identity. Do not use a positive as delivery proof.
"""
from array import array
from bisect import bisect_right
from fractions import Fraction
from hashlib import sha256
from itertools import groupby
import re
import sys

N=576000
RATE=48000
NS=1_000_000_000
STEP=Fraction(NS,RATE)
MAX_LOSS=4800
MAX_BYTES=2_500_000
MAX_BUFFERS=2400
DISCONT_MASK=64
ANCHORS=tuple(sorted({RATE*i for i in range(1,12)}|{6*RATE-64,6*RATE+64}))
ANCHOR_LEN=64
CASES=('aligned','delayed-visual','direct-positive','direct-negative','reader-silent','reader-global')
CLOCK='GstPulseSrcClock'

class Invalid(ValueError):
    """Input/measurement insufficient, not observed product failure."""
class Mismatch(ValueError):
    """Valid numeric measurement contradicts the proposed closed oracle."""

def need(ok,code,err=Invalid):
    if not ok:raise err(code)
def integer(v,minv=0,maxv=2**63-1):
    return type(v) is int and minv<=v<=maxv
def digest(v):
    return isinstance(v,str) and re.fullmatch(r'[0-9a-f]{64}',v) is not None
def exact_keys(v,keys):
    need(type(v) is dict and set(v)==set(keys),'invalid_fields')
def pcm(v,source=False):
    need(type(v) is array and v.typecode=='h' and v.itemsize==2,'invalid_pcm_type')
    need(len(v)==N if source else 0<len(v)*2<MAX_BYTES,'invalid_pcm_size')
    return v
def le_bytes(v):
    if sys.byteorder=='little':return v.tobytes()
    c=array('h',v);c.byteswap();return c.tobytes()
def sample_hits(haystack,needle,limit):
    # Byte search never treats an odd byte offset as a sample boundary.
    # Return at most limit+1 so repeated anchors remain bounded/ambiguous.
    start=0;hits=[]
    while True:
        pos=haystack.find(needle,start)
        if pos<0:return hits
        start=pos+1
        if pos%2:continue
        hits.append(pos//2)
        if len(hits)>limit:return hits

def match_segment(s,c,sr,cr,k,lo,hi):
    need(0<=k+lo<k+hi<=len(c),'anchor_bounds',Mismatch)
    need(cr[2*(k+lo):2*(k+hi)]==sr[2*lo:2*hi],'interior_sequence_mismatch',Mismatch)
    # Expand exact contiguous match maximally. A mismatch cannot be hidden
    # by omitting an interior block or accepting a new content origin.
    while lo>0 and k+lo>0 and c[k+lo-1]==s[lo-1]:lo-=1
    while hi<N and k+hi<len(c) and c[k+hi]==s[hi]:hi+=1
    capture_lo=k+lo;capture_hi=k+hi;loss=lo+(N-hi)
    need(0<=capture_lo<capture_hi<=len(c) and hi-lo==capture_hi-capture_lo,'match_bounds',Mismatch)
    need(loss<=MAX_LOSS,'combined_edge_loss_exceeds_4800',Mismatch)
    need(cr[2*capture_lo:2*capture_hi]==sr[2*lo:2*hi],'interior_sequence_mismatch',Mismatch)
    need(not any(c[:capture_lo]) and not any(c[capture_hi:]),'nonzero_outside_sequence',Mismatch)
    return dict(source_begin=lo,source_end=hi,capture_begin=capture_lo,capture_end=capture_hi,
                edge_loss_samples=loss,matched_samples=hi-lo,source_content_origin_index=k,
                capture_sha256=sha256(cr).hexdigest(),duration_s=float(Fraction(hi-lo,RATE)),gap_samples=0)

def bound_source(source,expected_source_sha256):
    s=pcm(source,True);sr=le_bytes(s)
    need(digest(expected_source_sha256) and sha256(sr).hexdigest()==expected_source_sha256,'source_binding')
    return s,sr

def sequence(source,capture,expected_source_sha256):
    s,sr=bound_source(source,expected_source_sha256);c=pcm(capture);cr=le_bytes(c)
    starts=[]
    for anchor in ANCHORS:
        needle=sr[2*anchor:2*(anchor+ANCHOR_LEN)]
        need(len(needle)==2*ANCHOR_LEN and sample_hits(sr,needle,1)==[anchor],'source_anchor_not_unique')
        hits=sample_hits(cr,needle,1)
        need(len(hits)==1,'capture_anchor_missing_or_ambiguous',Mismatch)
        starts.append(hits[0]-anchor)
    need(len(set(starts))==1,'sequence_index_discontinuity',Mismatch)
    # SOURCE CONTENT INDEX ORIGIN ONLY, never a clock correction.
    return dict(match_segment(s,c,sr,cr,starts[0],ANCHORS[0],ANCHORS[-1]+ANCHOR_LEN),anchors_count=len(ANCHORS))

def restart_witness(source,capture,expected_source_sha256):
    # Predeclared negative: source indices [0,N/2) followed by [0,N/2)
    # exactly. Evidence must show that deliberate restart, not arbitrary
    # silence, different waveform, failed playback or an invalid capture.
    s,sr=bound_source(source,expected_source_sha256);c=pcm(capture);cr=le_bytes(c)
    half=N//2;anchors=tuple(RATE*i for i in range(1,6));starts=[]
    for a in anchors:
        needle=sr[2*a:2*(a+ANCHOR_LEN)]
        need(sample_hits(sr,needle,1)==[a],'negative_source_anchor_not_unique')
        hits=sample_hits(cr,needle,2)
        need(len(hits)==2 and hits[1]-hits[0]==half,'negative_restart_anchor_not_observed',Mismatch)
        starts.append(hits[0]-a)
    need(len(set(starts))==1,'negative_restart_index_discontinuity',Mismatch)
    # This is an expected numeric comparator in memory, never an audio
    # rendering or a changed/retimed input file.
    expected=s[:half]+s[:half];er=sr[:2*half]+sr[:2*half]
    r=match_segment(expected,c,er,cr,starts[0],anchors[0],half+anchors[-1]+ANCHOR_LEN)
    return dict(r,restart_source_index=0,restart_at_expected_sample=half,anchors_count=len(anchors))

CASE_KEYS=('name','samples','buffers','visual','host_binding','clock_name','source_clock_name','clock_object_equal','start_ns','discont_mask')
BUFFER_KEYS=('first_sample','samples','bytes','running_ns','pts_ns','duration_ns','arrival_before_ns','arrival_after_ns','flags')
FRAME_KEYS=('running_ns','arrival_after_ns','arrival_before_ns','classification','raw_sha256')

class AudioClock:
    def __init__(self,rows,total,max_res,baseline_peak):
        self.rows=rows;self.total=total;self.starts=[r['first_sample'] for r in rows]
        self.max_residual_ns=max_res;self.baseline_peak=baseline_peak
    def event_time(self,j):
        need(integer(j,0,self.total-1),'sample_index_outside_capture')
        b=self.rows[bisect_right(self.starts,j)-1]
        need(b['first_sample']<=j<b['first_sample']+b['samples'],'sample_index_not_covered')
        return Fraction(b['running_ns'])+STEP*(j-b['first_sample'])
    def matched_span_residual(self,begin,end):
        # Additional, stricter seq12 proposal: local residual alone can
        # accumulate/cancel across a 12s capture. Do not rebase actual PTS.
        # A flag belongs to the whole buffer, including any intersection
        # with the matched interval (even if the buffer starts before it).
        need(not any(b['flags']&DISCONT_MASK for b in self.rows
                     if b['first_sample']<end and b['first_sample']+b['samples']>begin),
             'matched_span_discontinuity')
        start=self.event_time(begin);finish=self.event_time(end-1)+STEP
        residual=abs((finish-start)-STEP*(end-begin))
        for b in self.rows:
            j=b['first_sample']
            if begin<j<end:
                residual=max(residual,abs(Fraction(b['running_ns'])-start-STEP*(j-begin)))
        need(residual<=2_000_000,'matched_span_cumulative_pts_residual')
        return residual
    def no_discont_near(self,lo,hi):
        rows=[b for b in self.rows if lo<=b['running_ns']<=hi]
        need(rows and not any(b['flags']&DISCONT_MASK for b in rows),'capture_discontinuity_near_marker')

def audio_clock(case):
    exact_keys(case,CASE_KEYS)
    need(case['name'] in CASES and digest(case['host_binding']),'case_binding')
    need(case['clock_name']==case['source_clock_name']==CLOCK and case['clock_object_equal'] is True and case['discont_mask']==DISCONT_MASK,'clock_identity_declaration')
    need(integer(case['start_ns'],100_000_001),'invalid_start')
    c=pcm(case['samples']);rows=case['buffers']
    need(type(rows) is list and 2<=len(rows)<=MAX_BUFFERS,'audio_buffer_count')
    total=0;last=None;residual=Fraction(0);baseline_count=0;peak=0
    for b in rows:
        exact_keys(b,BUFFER_KEYS)
        need(all(integer(v) for v in b.values()) and b['first_sample']==total and b['samples']>0 and b['bytes']==2*b['samples'],'audio_buffer_shape')
        need(b['arrival_before_ns']<=b['arrival_after_ns'] and total+b['samples']<=len(c),'audio_buffer_bounds')
        if last is not None:
            need(b['running_ns']>last['running_ns'] and b['arrival_before_ns']>=last['arrival_before_ns'],'audio_time_order')
            residual=max(residual,abs(Fraction(b['running_ns']-last['running_ns'])-STEP*last['samples']))
            need(residual<=2_000_000,'audio_pts_residual')
        if b['arrival_after_ns']<case['start_ns']-100_000_000:
            baseline_count+=b['samples'];peak=max(peak,max(abs(x) for x in c[total:total+b['samples']]))
        total+=b['samples'];last=b
    need(total==len(c),'audio_buffer_coverage')
    need(baseline_count>=2400 and Fraction(peak,32768)<Fraction(1,1000),'baseline_not_silent')
    return AudioClock(rows,total,residual,Fraction(peak,32768))

def visual_bracket(case,cal=False):
    rows=case['visual'];labels=('red','blue') if cal else ('first','second')
    need(type(rows) is list and (100 if cal else 400)<len(rows)<=MAX_BUFFERS,'video_frame_count')
    seen={};last=None
    for v in rows:
        exact_keys(v,FRAME_KEYS)
        need(all(integer(v[k]) for k in ('running_ns','arrival_after_ns','arrival_before_ns')) and v['arrival_before_ns']<=v['arrival_after_ns'],'video_time_shape')
        need(v['classification'] in (*labels,'other') and digest(v['raw_sha256']),'video_classification')
        need(v['raw_sha256'] not in seen or seen[v['raw_sha256']]==v['classification'],'inconsistent_classification')
        seen[v['raw_sha256']]=v['classification']
        if last:need(v['running_ns']>last['running_ns'] and v['arrival_before_ns']>=last['arrival_before_ns'],'video_time_order')
        last=v
    first=next((i for i,v in enumerate(rows) if v['arrival_after_ns']>=case['start_ns'] and v['classification']==labels[0]),None)
    need(first is not None and first>0 and rows[first-1]['classification']!=labels[0],'first_visual_marker_not_observed',Mismatch)
    # Prospectively require ordered observed markers. The independent
    # observer must distinguish actual presented slides from editor frames.
    need(not any(v['classification']==labels[1] and v['arrival_after_ns']>=case['start_ns']
                 for v in rows[:first]),'premature_second_visual_marker',Mismatch)
    second=next((i for i in range(first+1,len(rows)) if rows[i]['classification']==labels[1]),None)
    need(second is not None,'second_visual_marker_not_observed',Mismatch)
    previous=max(i for i in range(first,second) if rows[i]['classification']==labels[0])
    lo=rows[previous]['running_ns'];hi=rows[second]['running_ns']
    need(0<hi-lo<=(25_000_000 if cal else 50_000_000),'visual_boundary_width',Mismatch)
    need(not any(v['classification']==labels[0] for v in rows[second+1:]),'visual_restart',Mismatch)
    first_lo=rows[first-1]['running_ns'];first_hi=rows[first]['running_ns']
    return lo,hi,lo-first_hi,hi-first_lo

def calibration(case):
    need(case['name'] in CASES[:2],'calibration_case')
    clock=audio_clock(case);need(len(clock.rows)>100,'calibration_audio_buffer_count')
    c=case['samples'];runs=[];i=0;levels=set()
    for value,g in groupby(map(abs,c)):
        n=sum(1 for _ in g);levels.add(value)
        if value:runs.append((value,i,i+n,n))
        i+=n
    need([r[0] for r in runs]==[3000,9000] and levels<={0,3000,9000},'calibration_levels_or_order',Mismatch)
    need(all(abs(Fraction(r[3],RATE)-2)<=Fraction(1,10) for r in runs),'calibration_duration',Mismatch)
    a,b=runs;ae=clock.event_time(a[2]-1)+STEP;bs=clock.event_time(b[1]);alo=min(ae,bs);ahi=max(ae,bs)
    need(ahi-alo<=50_000_000,'calibration_audio_marker_width',Mismatch)
    clock.no_discont_near(alo-100_000_000,ahi+100_000_000)
    vlo,vhi,_,_=visual_bracket(case,True)
    low=vlo-ahi-2_000_000;high=vhi-alo+2_000_000;expected=0 if case['name']=='aligned' else 120_000_000
    need(expected-50_000_000<=low<=high<=expected+50_000_000,'calibration_interval',Mismatch)
    if expected:need(high< -50_000_000 or low>50_000_000,'negative_delayed_would_pass_aligned',Mismatch)
    return dict(low_ns=float(low),high_ns=float(high),expected_ns=expected,pass_numeric=True)

def direct(case,source,source_sha256,negative=False):
    exact_keys(case,CASE_KEYS)
    need(case['name']==('direct-negative' if negative else 'direct-positive') and case['visual'] is None,'direct_case')
    clock=audio_clock(case)
    # Negative must be a valid capture whose content contradicts the
    # sequence proof, not a failed clock/input/baseline. Initial capture
    # discontinuity before steady baseline is not a playback observation.
    need(not any(b['flags']&DISCONT_MASK for b in clock.rows if b['arrival_after_ns']>=case['start_ns']-100_000_000),'direct_capture_discontinuity')
    if negative:
        try:witness=restart_witness(source,case['samples'],source_sha256)
        except Mismatch:raise Invalid('negative_restart_not_observed') from None
        span=clock.matched_span_residual(witness['capture_begin'],witness['capture_end'])
        try:sequence(source,case['samples'],source_sha256)
        except Mismatch as e:return dict(expected_content_rejection=True,content_reason=str(e),restart_witness=witness,matched_span_residual_ns=float(span))
        raise Mismatch('negative_direct_unexpectedly_satisfied')
    r=sequence(source,case['samples'],source_sha256)
    span=clock.matched_span_residual(r['capture_begin'],r['capture_end'])
    return dict(sequence=r,matched_span_residual_ns=float(span))

def reader(case,source,source_sha256):
    need(case['name'] in CASES[4:],'reader_case')
    clock=audio_clock(case);need(len(clock.rows)>500,'reader_audio_buffer_count')
    lo,hi,dlo,dhi=visual_bracket(case)
    need(dlo<=6*NS<=dhi,'visual_dwell_not_containing_6s',Mismatch)
    clock.no_discont_near(lo-200_000_000,hi+200_000_000)
    common=dict(dwell_contains_6s=True,dwell_interval_ns=[dlo,dhi],visual_boundary_ns=[lo,hi],visual_width_ns=hi-lo,max_pts_residual_ns=float(clock.max_residual_ns))
    if case['name']=='reader-silent':
        need(not any(case['samples']),'silent_control_nonzero',Mismatch);return dict(common,silent=True)
    r=sequence(source,case['samples'],source_sha256)
    span=clock.matched_span_residual(r['capture_begin'],r['capture_end'])
    on=clock.event_time(r['capture_begin']);end=clock.event_time(r['capture_end']-1)+STEP
    # Original global4 guards, using original physical sample times.
    need(abs(Fraction(r['matched_samples'],RATE)-12)<=Fraction(1,10),'global_duration',Mismatch)
    need(on<lo-50_000_000 and end>hi+350_000_000,'global_crossing_margin',Mismatch)
    return dict(common,sequence=r,on_running_ns=float(on),end_running_ns=float(end),matched_span_residual_ns=float(span))

def evaluate_six(cases,source,source_sha256):
    # Single pass through exactly six predeclared controls; do not run an
    # analyzer on a later case after a blocked case. Input is materialized
    # numeric vectors only, not an execution authorization/orchestrator.
    need(type(cases) is list and len(cases)==len(CASES) and all(type(c) is dict for c in cases) and tuple(c.get('name') for c in cases)==CASES,'case_order')
    need(digest(source_sha256) and sha256(le_bytes(pcm(source,True))).hexdigest()==source_sha256,'source_binding')
    result=dict(review_status='blocked',authority='none',evidence_status='not_verified',gate_effect='none',offset_applied=False,cases=[])
    host=cases[0].get('host_binding')
    for c in cases:
        case_name=c['name']
        try:
            need(digest(host) and c.get('host_binding')==host,'same_host_binding_declaration')
            if case_name in CASES[:2]:
                details=calibration(c)
                if case_name=='aligned':
                    uncertainty=max(abs(details['low_ns']),abs(details['high_ns']))
                    need(0<uncertainty<=50_000_000,'calibration_uncertainty_bound')
                    result['calibration_uncertainty_ns']=uncertainty
            elif case_name in CASES[2:4]:details=direct(c,source,source_sha256,case_name=='direct-negative')
            else:details=reader(c,source,source_sha256)
        except Invalid as exc:
            result['cases'].append(dict(name=case_name,status='inconclusive',reason=str(exc)));return result
        except Mismatch as exc:
            result['cases'].append(dict(name=case_name,status='numeric_mismatch',reason=str(exc)));return result
        result['cases'].append(dict(name=case_name,status='numeric_controls_satisfied',details=details))
    result['review_status']='all_numeric_controls_satisfied'
    return result
