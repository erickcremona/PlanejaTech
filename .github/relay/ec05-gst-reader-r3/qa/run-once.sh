#!/usr/bin/env bash
set -Eeuo pipefail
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
xid= pulse= wm= zero=
# Both inner and outer cleanup use verified pidfds (never raw killpg).
group_owned(){ /usr/bin/python3 "$root/qa/owned_groups.py" present "$1"; }
kill_group(){ /usr/bin/python3 "$root/qa/owned_groups.py" terminate "$1"; }
cleanup(){ local rc=$? failed=0;trap - EXIT
 for f in "$out"/*/owned-child-pgid;do [[ -f "$f" ]] || continue;kill_group "$(cat "$f")"||failed=1;done
 for p in "$zero" "$wm" "$pulse" "$xid";do [[ -z "$p" ]]||kill_group "$p"||failed=1;done
 printf '{"cleanup":"%s","qualificationOnly":true}\n' "$([[ "$failed" == 0 ]] && echo observed || echo blocked)"
 [[ "$failed" == 0 ]] || rc=1
 exit "$rc"
}
trap cleanup EXIT
[[ ! -e /tmp/.X93-lock && ! -e /tmp/.X11-unix/X93 ]]
setsid Xvfb :93 -screen 0 640x360x24 -nolisten tcp -auth "$XAUTHORITY" >"$out/xvfb.log" 2>&1 & xid=$!
for _ in {1..50};do xdpyinfo >/dev/null 2>&1 && break;kill -0 "$xid";sleep .1;done;xdpyinfo >/dev/null
setsid openbox --sm-disable >"$out/wm.log" 2>&1 & wm=$!
setsid pulseaudio -n --daemonize=no --exit-idle-time=-1 --load="module-native-protocol-unix socket=$tmp/pulse/native auth-cookie=$PULSE_COOKIE" --load="module-null-sink sink_name=ec05_owned_sink rate=48000 channels=1" >"$out/pulse.log" 2>&1 & pulse=$!
for _ in {1..50};do pactl info >/dev/null 2>&1 && break;kill -0 "$pulse";sleep .1;done
[[ "$(pactl list short sinks | awk '{print $2}')" == ec05_owned_sink ]]
[[ "$(pactl list short sources | awk '{print $2}')" == ec05_owned_sink.monitor ]]
pactl set-default-sink ec05_owned_sink
setsid pacat --playback --raw --format=s16le --rate=48000 --channels=1 --device=ec05_owned_sink /dev/zero >"$out/zero.log" 2>&1 & zero=$!
for element in pulsesrc pulsesink ximagesrc ximagesink appsink videoconvert playbin avdec_ffv1 matroskademux;do gst-inspect-1.0 "$element" >/dev/null;done
libreoffice --version; gst-inspect-1.0 --version; dpkg-query -W libreoffice-impress pulseaudio gstreamer1.0-pulseaudio gstreamer1.0-x python3-gi gir1.2-gstreamer-1.0 gir1.2-gst-plugins-base-1.0 python3-xlib
(cd "$root/qa"; /usr/bin/python3 -m unittest -v test_oracle test_guard test_owned_groups)
timeout --kill-after=5 90 /usr/bin/python3 "$root/qa/make_fixtures.py" "$root/fixtures" "$tmp/generated"
for _ in {1..20};do [[ "$(pactl list short sink-inputs | wc -l)" == 1 ]]&&break;sleep .1;done
baseline="$(pactl list short sink-inputs)"; [[ "$(wc -l <<<"$baseline")" == 1 ]]
empty_clients(){ [[ -z "$(wmctrl -lp)" && "$(pactl list short sink-inputs)" == "$baseline" && -z "$(pactl list short source-outputs)" ]]; }
check_case(){ local label="$1" mode="$2" file="$3";empty_clients
 timeout --kill-after=12 35 /usr/bin/python3 "$root/qa/capture.py" "$mode" "$out/$label" "$file" || return 1
 [[ -f "$out/$label/owned-child-pgid" ]]
 local x=0;group_owned "$(cat "$out/$label/owned-child-pgid")"||x=$?;[[ "$x" == 1 ]]
 empty_clients
}
# Controls BEFORE and AFTER reader observations. Any failure blocks; no retries.
status=0
for mode in 0 120;do check_case "before-$mode" "$mode" "$tmp/generated/control-$mode.mkv" || status=1;[[ "$status" == 0 ]]||break;done
if [[ "$status" == 0 ]];then
 for mode in global perSlide;do check_case "$mode" "$mode" "$tmp/generated/$mode-markers.pptx" || status=1;empty_clients||break;done
 for mode in 0 120;do check_case "after-$mode" "$mode" "$tmp/generated/control-$mode.mkv" || status=1;empty_clients||break;done
fi
# Closed sanitized records only; no captured bytes, screenshots or user data.
# Explicit absence is NOT success. Independent reproduction later required.
for label in before-0 before-120 global perSlide after-0 after-120;do
 [[ -f "$out/$label/result.json" ]] && cat "$out/$label/result.json" || status=1
 for file in monitor.pcm timestamps.json red.ppm blue.ppm;do
  if [[ -f "$out/$label/$file" ]];then printf 'sha256 %s %s %s\n' "$label" "$file" "$(sha256sum "$out/$label/$file"|cut -d' ' -f1)";fi
 done
done
printf 'derived-fixture-manifest-sha256 %s\n' "$(sha256sum "$tmp/generated/fixtures.json"|cut -d' ' -f1)"
/usr/bin/python3 "$root/qa/guard.py"
exit "$status"
