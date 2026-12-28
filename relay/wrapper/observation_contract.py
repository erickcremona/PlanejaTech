"""Pure shutdown + passive focus trace contract, not host/reader authority."""
from analyzer import need,integer
def shutdown_capture(stop,await_null,observe_errors,prior_error):
    info=dict(stop_accepted=False,state=None,errors=[],prior_error=prior_error,clean=False)
    try:
        info['stop_accepted']=stop() is True
    except Exception as e:info['shutdown_exception']=str(e)[:300]
    # Always attempt bounded wait even after failed state transition.
    try:info['state']=list(await_null())
    except Exception as e:info['shutdown_exception']=(info.get('shutdown_exception','')+' '+str(e))[:300]
    try:info['errors']=list(observe_errors())
    except Exception as e:info['errors']=['shutdown_error_observation_failed:'+str(e)[:300]]
    info['clean']=(info['stop_accepted'] and info['state']==['success','null','void'] and
                   not info['errors'] and not prior_error and 'shutdown_exception' not in info)
    return info

KEYS={'before_ns','after_ns','window','pid','role','geometry','group','pid_starttime','viewable','active_confirmed'}
class PresentationTrace:
    """Bounded sampling + active-window event trace; no inferred focus in gaps."""
    def __init__(self,editor,pgroup,start,deadline,max_gap=250_000_000):
        need(all(integer(x,1) for x in (editor,pgroup,start,deadline,max_gap)) and start<deadline,'focus_trace_config')
        self.editor=editor;self.group=pgroup;self.start=start;self.deadline=deadline;self.max_gap=max_gap
        self.rows=[];self.presentation_window=None;self.presentation_owner=None;self.editor_owner=None;self.finalized=False
    def observe(self,r):
        need(not self.finalized and len(self.rows)<200 and type(r) is dict and set(r)==KEYS,'focus_trace_shape')
        need(all(integer(r[k],1) for k in ('before_ns','after_ns','window','pid','group','pid_starttime')) and
             r['before_ns']<=r['after_ns'] and r['after_ns']-r['before_ns']<=self.max_gap and
             r['group']==self.group and r['viewable'] is True and r['active_confirmed'] is True,'focus_identity_or_query_uncertain')
        need(type(r['geometry']) is list and len(r['geometry'])==4 and all(type(x) is int for x in r['geometry']),'focus_geometry_shape')
        if self.rows:
            last=self.rows[-1]
            need(last['after_ns']<=r['before_ns'] and r['before_ns']-last['after_ns']<=self.max_gap,'focus_sample_gap')
        else:
            need(r['role']=='editor' and r['window']==self.editor and r['before_ns']<=self.start and self.start-r['before_ns']<=self.max_gap,'missing_pretrigger_editor')
        owner=(r['pid'],r['pid_starttime'])
        if r['role']=='editor':
            need(self.presentation_window is None and r['window']==self.editor,'focus_returned_to_editor')
            need(self.editor_owner in (None,owner),'editor_owner_changed');self.editor_owner=owner
            need(r['before_ns']<=self.start+2_000_000_000,'presentation_not_established')
        else:
            need(r['role']=='presentation' and r['window']!=self.editor and r['geometry']==[0,0,1280,720] and r['before_ns']>=self.start,'presentation_geometry_or_identity')
            need(self.presentation_window in (None,r['window']) and self.presentation_owner in (None,owner),'presentation_focus_or_owner_changed')
            if self.presentation_window is None:need(r['before_ns']<=self.start+2_000_000_000,'presentation_not_established')
            self.presentation_window=r['window'];self.presentation_owner=owner
        self.rows.append(dict(r))
    def finalize(self,events):
        need(self.presentation_window is not None and len(self.rows)>=3 and self.rows[-1]['after_ns']>=self.deadline,'focus_coverage_incomplete')
        need(type(events) is list and len(events)<=256 and all(integer(v,1) for v in events),'focus_event_shape')
        collapsed=[]
        for v in events:
            if not collapsed or collapsed[-1]!=v:collapsed.append(v)
        need(collapsed==[self.editor,self.presentation_window],'focus_event_sequence')
        self.finalized=True
        return {'presentation_window':self.presentation_window,'editor_window':self.editor,'observations':len(self.rows),
                'event_count':len(events),'max_admitted_gap_ns':self.max_gap,'continuous_focus_not_claimed':True}

PROC_KEYS={'pid','group','session','uid','starttime','state'}
def owned_members(scope,rows):
    """Only independently enumerated same unique session/group owners.
    Scope proof established at launch; process-group leader need not survive.
    Unknown/invalid members block signaling; PIDFD recheck by runtime required.
    """
    need(set(scope)=={'group','session','uid','starttime'} and scope['group']==scope['session'] and all(integer(v,0) for v in scope.values()),'invalid_scope_identity')
    found=[]
    for r in rows:
        need(type(r) is dict and set(r)==PROC_KEYS and all(integer(r[k],0) for k in PROC_KEYS-{'state'}) and type(r['state']) is str and len(r['state'])==1,'invalid_proc_record')
        if r['group']!=scope['group'] and r['session']!=scope['session']:continue
        need(r['group']==scope['group'] and r['session']==scope['session'] and r['uid']==scope['uid'] and r['starttime']>=scope['starttime'],'uncertain_process_group_owner')
        if r['state']!='Z':found.append(r)
    need(len(found)<=64 and len({r['pid'] for r in found})==len(found),'process_scope_bound')
    return found

def cleanup_contract(residual,before,after):
    need(not residual and set(before)==set(after)=={'inputs','windows'} and before==after,'case_cleanup_unverified')
    return True

def validate_event_timing(events,editor,presentation,start,deadline):
    need(type(events) is list and 2<=len(events)<=256,'focus_event_count')
    last=0;ids=[];presentation_seen=False
    for r in events:
        need(type(r) is dict and set(r)=={'observed_ns','window','raw'} and integer(r['observed_ns'],1) and integer(r['window'],1) and isinstance(r['raw'],str) and len(r['raw'])<=256,'focus_event_record')
        t,w=r['observed_ns'],r['window']
        need(t>=last,'focus_event_time_order');last=t
        if w==editor:need(not presentation_seen,'focus_event_return_to_editor')
        elif w==presentation:
            need(start<=t<=deadline or presentation_seen and t>=start,'focus_event_outside_presentation_interval')
            presentation_seen=True
        else:need(False,'focus_event_unknown_window')
        ids.append(w)
    need(ids[0]==editor and events[0]['observed_ns']<=start and presentation_seen,'focus_event_start_identity')
    return ids

def validate_capture_end(trace,shutdown,teardown,rows):
    """Capture must be confirmed NULL before final verified presentation
    observation; every retained buffer arrival ends no later than that
    actual stop bound. No retiming, dropping, or truncating excess rows.
    """
    need(shutdown.get('clean') is True and integer(shutdown.get('null_confirmed_ns'),1),'capture_null_end_unproven')
    end=shutdown['null_confirmed_ns']
    need(trace.rows and trace.rows[-1]['role']=='presentation' and end>=trace.deadline and
         trace.rows[-1]['before_ns']>=end,'focus_not_observed_after_capture_null')
    last=trace.rows[-1]['after_ns']
    need(type(teardown) is dict and set(teardown)=={'start_ns','end_ns','clean'} and teardown['clean'] is True and
         integer(teardown['start_ns'],1) and integer(teardown['end_ns'],1) and
         last<=teardown['start_ns']<=teardown['end_ns'] and
         teardown['end_ns']-last<=trace.max_gap,'focus_observer_teardown_uncertain')
    need(type(rows) is dict and set(rows)=={'audio','video'} and all(type(v) is list and v for v in rows.values()),'retained_streams_missing')
    latest={}
    for kind,stream in rows.items():
        for row in stream:
            v=row['values'];b,a=v['arrival_before_ns'],v['arrival_after_ns']
            need(integer(b,1) and integer(a,1) and b<=a<=end,'retained_arrival_after_capture_end')
        latest[kind]=max(row['values']['arrival_after_ns'] for row in stream)
    return dict(capture_null_confirmed_ns=end,focus_final_observed_ns=last,
                observer_teardown=dict(teardown),retained_latest_arrival_ns=latest)
