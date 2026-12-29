#!/usr/bin/env bash
set -Eeuo pipefail
export PYTHONDONTWRITEBYTECODE=1
root="$(cd "$(dirname "$0")/.." && pwd)"
/usr/bin/python3 "$root/qa/guard.py"
[[ ! -v DISPLAY && ! -v PULSE_SERVER ]]
tmp="$(mktemp -d "$RUNNER_TEMP/ec05-owned-XXXXXXXX")"; chmod 700 "$tmp"
out="$tmp/results"; mkdir "$out"
export DISPLAY=:93 XAUTHORITY="$tmp/xauth" PULSE_RUNTIME_PATH="$tmp/pulse" PULSE_SERVER="unix:$tmp/pulse/native" PULSE_COOKIE="$tmp/pulse-cookie" PULSE_SINK=ec05_owned_sink GST_XINITTHREADS=1
export EC05_QUAL_SESSION="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
mkdir -m 700 "$PULSE_RUNTIME_PATH"; umask 077
head -c 256 /dev/urandom >"$PULSE_COOKIE"
xauth -f "$XAUTHORITY" add :93 MIT-MAGIC-COOKIE-1 "$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
xid= pulse= wm= zero= probe=
# Both inner and outer cleanup use verified pidfds (never raw killpg).
group_owned(){ /usr/bin/python3 "$root/qa/owned_groups.py" present "$1"; }
kill_group(){ /usr/bin/python3 "$root/qa/owned_groups.py" terminate "$1"; }
cleanup(){ local rc=$? failed=0;trap - EXIT
 for p in "$probe" "$zero" "$wm" "$pulse" "$xid";do [[ -z "$p" ]]||kill_group "$p"||failed=1;done
 printf '{"cleanup":"%s","calibrationOnly":true}\n' "$([[ "$failed" == 0 ]] && echo observed || echo blocked)"
 [[ "$failed" == 0 ]] || rc=1
 exit "$rc"
}
trap cleanup EXIT
[[ ! -e /tmp/.X93-lock && ! -e /tmp/.X11-unix/X93 ]]
setsid Xvfb :93 -screen 0 640x360x24 -nolisten tcp -auth "$XAUTHORITY" >"$out/xvfb.log" 2>&1 & xid=$!
for _ in {1..50};do timeout 1 xdpyinfo >/dev/null 2>&1 && break;kill -0 "$xid";sleep .1;done;timeout 1 xdpyinfo >/dev/null
setsid openbox --sm-disable >"$out/wm.log" 2>&1 & wm=$!
for _ in {1..15};do timeout 1 wmctrl -m >/dev/null 2>&1&&break;kill -0 "$wm";sleep .1;done
timeout 1 wmctrl -m >/dev/null
setsid pulseaudio -n --daemonize=no --exit-idle-time=-1 --load="module-native-protocol-unix socket=$tmp/pulse/native auth-cookie=$PULSE_COOKIE" --load="module-null-sink sink_name=ec05_owned_sink rate=48000 channels=1" >"$out/pulse.log" 2>&1 & pulse=$!
for _ in {1..50};do timeout 1 pactl info >/dev/null 2>&1 && break;kill -0 "$pulse";sleep .1;done
[[ "$(timeout 2 pactl list short sinks | awk '{print $2}')" == ec05_owned_sink ]]
[[ "$(timeout 2 pactl list short sources | awk '{print $2}')" == ec05_owned_sink.monitor ]]
timeout 2 pactl set-default-sink ec05_owned_sink
timeout 2 pactl set-sink-volume ec05_owned_sink 100%
timeout 2 pactl set-sink-mute ec05_owned_sink 0
setsid pacat --playback --raw --format=s16le --rate=48000 --channels=1 --device=ec05_owned_sink /dev/zero >"$out/zero.log" 2>&1 & zero=$!
export EC05_ZERO_PID="$zero"
for element in pulsesrc pulsesink ximagesrc ximagesink appsink videoconvert playbin avdec_ffv1 matroskademux;do timeout 5 gst-inspect-1.0 "$element" >/dev/null;done
for _ in {1..20};do [[ "$(timeout 1 pactl list short sink-inputs | wc -l)" == 1 ]]&&break;sleep .1;done
baseline="$(timeout 1 pactl list short sink-inputs)"; [[ "$(wc -l <<<"$baseline")" == 1 && -n "$baseline" ]]
empty_clients(){ local w a b;w="$(timeout 1 wmctrl -lp)"||return 1;a="$(timeout 1 pactl list short sink-inputs)"||return 1;b="$(timeout 1 pactl list short source-outputs)"||return 1;[[ -z "$w" && "$a" == "$baseline" && -z "$b" ]]; }
for mode in 0 120;do
 empty_clients
 /usr/bin/python3 "$root/qa/guard.py"
 setsid timeout --kill-after=5 32 /usr/bin/python3 "$root/qa/capture_controls.py" "$mode" "$out/control-$mode" "$root/fixtures/control-$mode.mkv" >"$out/control-$mode.json" 2>"$out/control-$mode.stderr" & probe=$!
 rc=0;wait "$probe"||rc=$?
 # Child is exact manifested source; only sanitized closed result is emitted.
 /usr/bin/python3 "$root/qa/report.py" "$out/control-$mode.json" "$mode" "$rc"
 kill_group "$probe";probe=
 empty_clients
done
/usr/bin/python3 "$root/qa/guard.py"
