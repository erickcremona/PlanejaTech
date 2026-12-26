#!/usr/bin/env bash
# Independent synthetic QA-only test: real presentation, virtual output device.
# No production dependency, no user data/cloud generation.
set -euo pipefail
out="$RUNNER_TEMP/ec05-reader-observed"
mkdir -p "$out" "$RUNNER_TEMP/ec05-fixtures"
printf '%s  %s\n' 492d367bf34cdb78e23d58dca1a72b4e1c3dfaa7c4e672c64d2aa7d4d8ec9c53 .github/relay/ec05-fixtures/global.pptx | sha256sum -c
printf '%s  %s\n' 8501edf09ad3b31a8bf7190f10df937934843b4d4311fee82227ba241382c5da .github/relay/ec05-fixtures/perSlide.pptx | sha256sum -c
cp .github/relay/ec05-fixtures/{global,perSlide}.pptx "$RUNNER_TEMP/ec05-fixtures/"
libreoffice --version > "$out/reader-version.txt"
ffmpeg -version | head -1 > "$out/decoder-version.txt"
export DISPLAY=:93
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp > "$out/xvfb.log" 2>&1 &
xvpid=$!
trap 'kill "$xvpid" 2>/dev/null || true; pulseaudio --kill 2>/dev/null || true' EXIT
for i in $(seq 1 30); do xdpyinfo >/dev/null 2>&1 && break; sleep .2; done
xdpyinfo >/dev/null
openbox --sm-disable > "$out/window-manager.log" 2>&1 &
wmpid=$!
pulseaudio --start --exit-idle-time=-1
pactl load-module module-null-sink sink_name=ec05_fixture_sink sink_properties=device.description=EC05Fixture channels=1 rate=48000 > "$out/monitor-module.txt"
pactl set-default-sink ec05_fixture_sink
export PULSE_SINK=ec05_fixture_sink
pactl list short sinks > "$out/sinks.txt"
pactl list short sources > "$out/sources.txt"
grep -q 'ec05_fixture_sink.monitor' "$out/sources.txt"
for mode in global perSlide; do
  # Copy just the package into a separate location without any source WAV.
  install -D "$RUNNER_TEMP/ec05-fixtures/$mode.pptx" "$RUNNER_TEMP/relocated-$mode/$mode.pptx"
  (
    date +%s%N > "$out/$mode-capture-start-ns"
    ffmpeg -nostdin -loglevel error -f pulse -i ec05_fixture_sink.monitor -t 12 -ac 1 -ar 48000 -c:a pcm_s16le "$out/$mode-monitor.wav"
  ) &
  capturepid=$!
  sleep .3
  libreoffice "-env:UserInstallation=file://$RUNNER_TEMP/lo-$mode" --norestore --nodefault --nofirststartwizard --show "$RUNNER_TEMP/relocated-$mode/$mode.pptx" > "$out/$mode-reader.log" 2>&1 &
  lopid=$!
  # A real GUI presentation window must be mapped and maximized, not a conversion.
  win=""
  for i in $(seq 1 45); do
    win="$(xdotool getactivewindow 2>/dev/null || true)"
    if [[ -n "$win" ]]; then
      geom="$(xdotool getwindowgeometry "$win" 2>/dev/null || true)"
      if grep -q 'Geometry: 1280x720' <<<"$geom"; then break; fi
    fi
    win=""; sleep .15
  done
  if [[ -z "$win" ]]; then
    wmctrl -lG > "$out/$mode-no-presentation-window.txt" || true
    kill "$lopid" 2>/dev/null || true
    wait "$capturepid" || true
    continue
  fi
  date +%s%N > "$out/$mode-slide1-observed-ns"
  xdotool getwindowname "$win" > "$out/$mode-window.txt"
  wmctrl -lG > "$out/$mode-windows.txt"
  ffmpeg -nostdin -loglevel error -y -f x11grab -video_size 1280x720 -i "$DISPLAY" -frames:v 1 "$out/$mode-slide1.png"
  sleep .8
  date +%s%N > "$out/$mode-transition-ns"
  xdotool key --window "$win" Right
  sleep .5
  ffmpeg -nostdin -loglevel error -y -f x11grab -video_size 1280x720 -i "$DISPLAY" -frames:v 1 "$out/$mode-slide2.png"
  sleep 2.5
  xdotool key --window "$win" Escape || true
  kill "$lopid" 2>/dev/null || true
  wait "$capturepid" || true
done
kill "$wmpid" 2>/dev/null || true
/usr/bin/python3 - "$out" <<'PY'
import pathlib,sys,wave,struct,math,json
d=pathlib.Path(sys.argv[1])
for mode in ('global','perSlide'):
 p=d/(mode+'-monitor.wav')
 if not p.exists(): continue
 with wave.open(str(p)) as f:
  assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,48000)
  b=f.readframes(f.getnframes())
 values=[v for (v,) in struct.iter_unpack('<h',b)]
 samples=[]
 for off in range(0,len(values)-2400,2400):
  block=values[off:off+2400]
  rms=math.sqrt(sum(v*v for v in block)/len(block))/32768
  samples.append({'seconds':off/48000,'rms':rms})
 status={'mode':mode,'frames':len(values),'captureStartNs':(d/(mode+'-capture-start-ns')).read_text().strip(),'rms':samples}
 for key in ('slide1-observed-ns','transition-ns'):
  path=d/(mode+'-'+key)
  if path.exists():status[key]=path.read_text().strip()
 (d/(mode+'-pcm-observed.json')).write_text(json.dumps(status,indent=2))
 print(mode,'captured frames',len(values),'max rms',max(x['rms'] for x in samples))
PY
# This diagnostic always returns actual evidence; approval requires separate analysis.
