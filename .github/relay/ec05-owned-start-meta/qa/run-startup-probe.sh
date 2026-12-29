#!/usr/bin/env bash
# Exact one-use guard; actual dispatch remains OFF pending independent review.
set -Eeuo pipefail
export PYTHONDONTWRITEBYTECODE=1
root="$(cd "$(dirname "$0")/.." && pwd)"
/usr/bin/python3 "$root/qa/guard.py"
[[ ! -v DISPLAY && ! -v PULSE_SERVER && ! -e /tmp/.X93-lock && ! -e /tmp/.X11-unix/X93 ]]
tmp="$(mktemp -d "$RUNNER_TEMP/ec05-owned-startup-XXXXXXXX")";chmod 700 "$tmp";umask 077
export DISPLAY=:93 XAUTHORITY="$tmp/xauth" GST_XINITTHREADS=1
export EC05_QUAL_SESSION="$(head -c 16 /dev/urandom|od -An -tx1|tr -d ' \n')"
xauth -f "$XAUTHORITY" add :93 MIT-MAGIC-COOKIE-1 "$(head -c 16 /dev/urandom|od -An -tx1|tr -d ' \n')"
xid= wm= child= stage=setup
cleanup(){ local rc=$? fail=0;trap - EXIT
 for p in "$child" "$wm" "$xid";do [[ -z "$p" ]]||/usr/bin/python3 "$root/qa/owned_groups.py" terminate "$p"||fail=1;done
 [[ "$fail" == 0 ]] || rc=1;printf '{"wrapper_stage":"%s","wrapper_exit":%s,"startup_only":true}\n' "$stage" "$rc";printf '{"cleanup_observed":%s,"startup_only":true}\n' "$([[ "$fail" == 0 ]]&&echo true||echo false)";exit "$rc"
}
trap cleanup EXIT
stage=x_startup
setsid Xvfb :93 -screen 0 640x360x24 -nolisten tcp -auth "$XAUTHORITY" >"$tmp/x.log" 2>&1 & xid=$!
for _ in {1..30};do timeout 1 xdpyinfo >/dev/null 2>&1&&break;kill -0 "$xid";sleep .1;done;timeout 1 xdpyinfo >/dev/null
stage=wm_startup
setsid openbox --sm-disable >"$tmp/wm.log" 2>&1 & wm=$!
for _ in {1..15};do timeout 1 wmctrl -m >/dev/null 2>&1&&break;kill -0 "$wm";sleep .1;done
timeout 1 wmctrl -m >/dev/null 2>&1
clients="$(timeout 1 wmctrl -lp)";[[ -z "$clients" ]]
# No PulseAudio or sound endpoint. One explicitly owned black preroll only.
stage=plugins
for e in playbin ximagesink fakesink avdec_ffv1 matroskademux;do timeout 5 gst-inspect-1.0 "$e" >/dev/null;done
stage=fixture
fixture="$root/fixtures/fictional-black-silent.mkv";digest=a4d4208dde890827f1ac8e3625f689f91782fe416e0847b6a39b8e0d466f989a
printf '%s  %s\n' "$digest" "$fixture"|sha256sum -c >/dev/null
/usr/bin/python3 "$root/qa/guard.py"
stage=child_started
setsid timeout --kill-after=5 12 /usr/bin/python3 "$root/qa/owned_window_probe.py" "$fixture" "$digest" >"$tmp/result.json" 2>"$tmp/child.stderr" & child=$!
status=0;wait "$child"||status=$?
stage=child_result
# Validate closed payload, publish metadata only; no stdout/stderr passthrough.
PYTHONPATH="$root/qa" /usr/bin/python3 - "$tmp/result.json" "$status" <<'PY'
import json,sys,pathlib
from startup_contract import validate,STAGES
p=pathlib.Path(sys.argv[1]);status=int(sys.argv[2]);out={'child_exit':status,'startup_only':True,'passed':False}
try:
 assert p.stat().st_size<=2048
 r=json.loads(p.read_text());assert set(r)=={'schema','scope','reason',*STAGES}
 assert r['reason'] in {'observed','guard','fixture','root_geometry','foreign_clients','window_identity','plugins','paused_transition','preroll','overlay_identity','pipeline_error','startup_failed','runtime_error','cleanup_blocked'}
 assert all(type(r[k])is bool for k in STAGES)
 out.update({k:r[k] for k in STAGES});out['reason']=r['reason'];out['passed']=validate(r,status)
except Exception:out['reason']='invalid_closed_result'
print(json.dumps(out,sort_keys=True));sys.exit(0 if out['passed'] else 1)
PY
stage=final_empty_clients
clients="$(timeout 1 wmctrl -lp)";[[ -z "$clients" ]]
/usr/bin/python3 "$root/qa/guard.py"
stage=complete
