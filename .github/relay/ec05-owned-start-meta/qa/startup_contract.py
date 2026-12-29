"""Closed stage report, metadata only; never constitutes reader qualification."""
STAGES=('window_created','pid_property','fullscreen_active_geometry','sole_client','playbin_created','overlay_handle_requested','paused_state_observed','no_playback','owned_after_preroll','pipeline_null','window_destroyed')
def validate(v,exit_code):
 return type(v)is dict and set(v)=={'schema','scope','reason',*STAGES} and v['schema']=='ec05-owned-window-startup-v1' and v['scope']=='startup_only' and v['reason']=='observed' and type(exit_code)is int and exit_code==0 and all(v[k] is True for k in STAGES)
