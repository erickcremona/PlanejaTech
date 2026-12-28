#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C PYTHONDONTWRITEBYTECODE=1
root=/tmp/ec05-lab
[[ "$(id -u)" == 59001 && "$(id -g)" == 59001 && "$HOME" == "$root/home" && "$RUNNER_TEMP" == "$root" && "$DISPLAY" == :95 ]]
cd "/tmp/ec05-payload/wrapper"
sha256sum -c WRAPPER-SHA256SUMS >/dev/null
[[ ! -x /home && ! -x /var/tmp && ! -x /tmp/ec05-audit-export && ! -w /tmp/ec05-payload && ! -e "$HOME" ]]
[[ ! -e /run/user || ! -x /run/user ]]
 /usr/bin/python3 -B /tmp/ec05-payload/lab_identity.py verify "$root/evidence/lab-identity-observed.json"
export TMPDIR="$root/tmp" XDG_CACHE_HOME="$root/cache" XDG_CONFIG_HOME="$root/user-config" XDG_DATA_HOME="$root/data"
mkdir -m 700 "$TMPDIR" "$XDG_CACHE_HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME"
export XDG_RUNTIME_DIR="$root/xdg" PULSE_RUNTIME_PATH="$root/pulse" PULSE_SERVER="unix:$root/pulse/native" PULSE_COOKIE="$root/pulse/cookie" PULSE_SINK=ec05_fixture_sink XAUTHORITY="$root/xauth" GST_XINITTHREADS=1
mkdir -m 700 "$HOME" "$XDG_RUNTIME_DIR" "$PULSE_RUNTIME_PATH" "$root/config" "$root/probe"
for exe in Xvfb xauth openbox pulseaudio pactl pacat xdpyinfo xprop xdotool wmctrl tesseract libreoffice ffmpeg; do command -v "$exe" >/dev/null; done
# No credentials are exposed in output or artifacts.
cookie="$(/usr/bin/od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
[[ "$cookie" =~ ^[0-9a-f]{32}$ ]]
xauth -q -f "$XAUTHORITY" add "$DISPLAY" MIT-MAGIC-COOKIE-1 "$cookie"
unset cookie
head -c 256 /dev/urandom > "$PULSE_COOKIE"
chmod 600 "$PULSE_COOKIE" "$XAUTHORITY"
cat > "$root/config/pulse.pa" <<EOF
load-module module-native-protocol-unix socket=$root/pulse/native auth-cookie=$root/pulse/cookie
load-module module-null-sink sink_name=ec05_fixture_sink sink_properties=device.description=EC05Fixture rate=48000 channels=1 channel_map=mono format=s16le
set-default-sink ec05_fixture_sink
set-default-source ec05_fixture_sink.monitor
EOF
xv= wm= pa= silence=
cleanup() {
 rc=$?; trap - EXIT
 # The isolated PID namespace is an additional external cleanup bound.
 # Signal only our direct children. No host-wide pulseaudio kill.
 for p in "$silence" "$wm" "$pa" "$xv"; do
   [[ -z "$p" ]] || kill -TERM "$p" 2>/dev/null || true
 done
 for p in "$silence" "$wm" "$pa" "$xv"; do
   [[ -z "$p" ]] || wait "$p" 2>/dev/null || true
 done
 exit "$rc"
}
trap cleanup EXIT
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp -auth "$XAUTHORITY" > "$root/probe/xvfb.log" 2>&1 & xv=$!
for i in $(seq 1 40); do xdpyinfo >/dev/null 2>&1 && break; kill -0 "$xv"; sleep .2; done
xdpyinfo >/dev/null
openbox --sm-disable > "$root/probe/openbox.log" 2>&1 & wm=$!
pulseaudio -n --file="$root/config/pulse.pa" --daemonize=no --use-pid-file=no --exit-idle-time=-1 --log-target=stderr > "$root/probe/pulse.log" 2>&1 & pa=$!
for i in $(seq 1 40); do pactl info >/dev/null 2>&1 && break; kill -0 "$pa"; sleep .2; done
pactl info >/dev/null
pactl set-sink-volume ec05_fixture_sink 100%
pactl set-source-volume ec05_fixture_sink.monitor 100%
pactl set-sink-mute ec05_fixture_sink 0
pactl set-source-mute ec05_fixture_sink.monitor 0
pacat --playback --raw --format=s16le --rate=48000 --channels=1 --channel-map=mono --device=ec05_fixture_sink --client-name=EC05ClockSilence /dev/zero > "$root/probe/silence.log" 2>&1 & silence=$!
for i in $(seq 1 30); do [[ -n "$(pactl list short sink-inputs)" ]] && break; kill -0 "$silence"; sleep .2; done
kill -0 "$silence"; kill -0 "$xv"; kill -0 "$wm"; kill -0 "$pa"
pactl --format=json list sinks > "$root/probe/sinks.json"
pactl --format=json list sources > "$root/probe/sources.json"
pactl --format=json list sink-inputs > "$root/probe/sink-inputs.json"
pactl get-default-sink > "$root/probe/default-sink"
pactl get-default-source > "$root/probe/default-source"
# Explicit stream identity + unity gain + mono48k validation. Any deviation
# stops without retry or attempting to repair unknown streams.
 /usr/bin/python3 -B "/tmp/ec05-payload/pulse_contract.py" "$root/probe" "$silence" "$root/evidence/pulse-verified.json"
[[ "$(find "$root/evidence" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort)" == $'lab-identity-observed.json\npulse-verified.json' ]]
export EC05_EXTERNAL_PRECHECK=qualified_once
# Actual R3 wrapper is unchanged. Real invocation is conditional on externally
# verified one-use reservation/runner/runtime receipt and namespace preflight.
timeout --signal=TERM --kill-after=10s 8m /usr/bin/python3 -B run_capture.py "$root/work" "$root/evidence/observed"
