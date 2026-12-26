#!/usr/bin/env bash
# Independent fictional QA only. Preserve evidence even on unsupported reader.
set -euo pipefail
out="$RUNNER_TEMP/ec05-reader-observed"
mkdir -p "$out" "$RUNNER_TEMP/ec05-fixtures"
printf '%s  %s\n' 492d367bf34cdb78e23d58dca1a72b4e1c3dfaa7c4e672c64d2aa7d4d8ec9c53 .github/relay/ec05-fixtures/global.pptx | sha256sum -c
printf '%s  %s\n' 8501edf09ad3b31a8bf7190f10df937934843b4d4311fee82227ba241382c5da .github/relay/ec05-fixtures/perSlide.pptx | sha256sum -c
cp .github/relay/ec05-fixtures/{global,perSlide}.pptx "$RUNNER_TEMP/ec05-fixtures/"
libreoffice --version > "$out/reader-version.txt"
ffmpeg -version | sed -n '1p' > "$out/decoder-version.txt"
# Validate precisely the actual runtime elements which previously failed to construct.
gst-inspect-1.0 --version > "$out/gstreamer-version.txt"
for element in playbin playbin3 uridecodebin wavparse audioconvert audioresample pulsesink autoaudiosink; do
  gst-inspect-1.0 "$element" > "$out/gstreamer-$element.txt"
done
export DISPLAY=:93
Xvfb "$DISPLAY" -screen 0 1280x720x24 -nolisten tcp > "$out/xvfb.log" 2>&1 &
xvpid=$!
wmpid=""; lopid=""; capturepid=""
trap '[[ -z "$lopid" ]] || kill "$lopid" 2>/dev/null || true; [[ -z "$capturepid" ]] || kill "$capturepid" 2>/dev/null || true; [[ -z "$wmpid" ]] || kill "$wmpid" 2>/dev/null || true; kill "$xvpid" 2>/dev/null || true; pulseaudio --kill 2>/dev/null || true' EXIT
for i in $(seq 1 40); do xdpyinfo >/dev/null 2>&1 && break; sleep .2; done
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
# Positive control: extract the known immutable technical WAV from fixture
# into an unrelated directory. Do not place audio beside the relocated deck.
mkdir -p "$RUNNER_TEMP/ec05-control"
unzip -p "$RUNNER_TEMP/ec05-fixtures/global.pptx" ppt/media/media1.wav > "$RUNNER_TEMP/ec05-control/calibration.wav"
printf '%s  %s\n' 7ba468cdd9caeed94a33df79cab15d5a11ccc058ca9bc78b3045e1935d89d09d "$RUNNER_TEMP/ec05-control/calibration.wav" | sha256sum -c
ffmpeg -nostdin -loglevel error -f pulse -i ec05_fixture_sink.monitor -t 6 -ac 1 -ar 48000 -c:a pcm_s16le "$out/control-monitor.wav" &
capturepid=$!
sleep .5
timeout 10 gst-launch-1.0 -q filesrc location="$RUNNER_TEMP/ec05-control/calibration.wav" ! wavparse ! audioconvert ! audioresample ! pulsesink device=ec05_fixture_sink > "$out/control-gstreamer.log" 2>&1
wait "$capturepid"; capturepid=""
/usr/bin/python3 - "$out/control-monitor.wav" <<'PY'
import wave, struct, math,sys
with wave.open(sys.argv[1]) as f:
 assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,48000)
 a=[v[0] for v in struct.iter_unpack('<h',f.readframes(f.getnframes()))]
r=[(sum(v*v for v in a[i:i+2400])/2400)**.5/32768 for i in range(0,len(a)-2400,2400)]
assert max(r)>.015 and sum(x>.015 for x in r)>40, 'GStreamer/Pulse monitor positive control not proved'
print('Positive control actual PCM peak RMS',max(r))
PY

find_window() {
  local pattern="$1"
  wmctrl -l | awk -v re="$pattern" '$0 ~ re {print $1; exit}'
}
capture_screen() {
  ffmpeg -nostdin -loglevel error -y -f x11grab -video_size 1280x720 -i "$DISPLAY" -frames:v 1 "$1"
}
for mode in global perSlide; do
  mkdir -p "$RUNNER_TEMP/relocated-$mode"
  install -m 0644 "$RUNNER_TEMP/ec05-fixtures/$mode.pptx" "$RUNNER_TEMP/relocated-$mode/$mode.pptx"
  # Open normal editor first, dismiss real Tip of Day by normal dialog Escape,
  # then start slideshow using F5; no hidden preferences/profile alterations.
  libreoffice "-env:UserInstallation=file://$RUNNER_TEMP/lo-$mode" --norestore --nodefault --nofirststartwizard "$RUNNER_TEMP/relocated-$mode/$mode.pptx" > "$out/$mode-reader.log" 2>&1 &
  lopid=$!
  editor=""
  for i in $(seq 1 150); do
    tip="$(find_window 'Tip of the Day:')"
    if [[ -n "$tip" ]]; then
      wmctrl -ia "$tip"; xdotool key Escape; sleep .3
      printf 'Dismissed actual modal via Escape\n' >> "$out/$mode-dialog-actions.txt"
    fi
    editor="$(find_window "$mode[.]pptx.*LibreOffice Impress")"
    [[ -n "$editor" && -z "$(find_window 'Tip of the Day:')" ]] && break
    sleep .2
  done
  wmctrl -lG > "$out/$mode-editor-windows.txt"
  [[ -n "$editor" && -z "$(find_window 'Tip of the Day:')" ]]
  wmctrl -ia "$editor"; sleep .3
  # Start actual monitor before slideshow activation.
  date +%s%N > "$out/$mode-capture-start-ns"
  ffmpeg -nostdin -loglevel error -f pulse -i ec05_fixture_sink.monitor -t 10 -ac 1 -ar 48000 -c:a pcm_s16le "$out/$mode-monitor.wav" &
  capturepid=$!
  sleep .6
  date +%s%N > "$out/$mode-start-presentation-ns"
  xdotool key F5
  win=""
  for i in $(seq 1 120); do
    win="$(find_window "Presenting: $mode")"
    [[ -n "$win" ]] && break
    sleep .1
  done
  wmctrl -lG > "$out/$mode-presentation-windows.txt"
  [[ -n "$win" ]]
  wmctrl -ia "$win"
  # Require presenting window frontmost and exactly the observed GUI geometry.
  [[ "$(xdotool getactivewindow)" == "$((win))" ]]
  xdotool getwindowgeometry "$((win))" > "$out/$mode-presentation-geometry.txt"
  grep -q 'Geometry: 1280x720' "$out/$mode-presentation-geometry.txt"
  sleep .25
  capture_screen "$out/$mode-slide1.png"
  date +%s%N > "$out/$mode-slide1-observed-ns"
  pactl list short sink-inputs > "$out/$mode-slide1-streams.txt"
  sleep .4
  date +%s%N > "$out/$mode-transition-ns"
  xdotool key Right
  sleep .25
  [[ "$(xdotool getactivewindow)" == "$((win))" ]]
  capture_screen "$out/$mode-slide2.png"
  date +%s%N > "$out/$mode-slide2-observed-ns"
  pactl list short sink-inputs > "$out/$mode-slide2-streams.txt"
  sleep 4.0
  xdotool key Escape || true
  kill "$lopid" 2>/dev/null || true; wait "$lopid" || true; lopid=""
  wait "$capturepid"; capturepid=""
  sleep .3
done
/usr/bin/python3 - "$out" <<'PY'
import pathlib,sys,wave,struct,math,json,subprocess,re
from PIL import Image,ImageChops
p=pathlib.Path(sys.argv[1]); results=[]
for mode in ('global','perSlide'):
 def f(name):return p/(mode+'-'+name)
 def time(name):return int(f(name+'-ns').read_text())
 with wave.open(str(f('monitor.wav'))) as w:
  assert (w.getnchannels(),w.getsampwidth(),w.getframerate())==(1,2,48000)
  a=[v[0] for v in struct.iter_unpack('<h',w.readframes(w.getnframes()))]
 rms=[{'timeSec':i/48000,'rms':math.sqrt(sum(v*v for v in a[i:i+2400])/2400)/32768} for i in range(0,len(a)-2400,2400)]
 origin=time('capture-start'); start=(time('start-presentation')-origin)/1e9; transition=(time('transition')-origin)/1e9
 imgs=[Image.open(f('slide%d.png'%i)).convert('RGB') for i in (1,2)]
 delta=ImageChops.difference(*imgs); changed=sum(max(px)>12 for px in delta.getdata())
 titles=[subprocess.check_output(['tesseract',str(f('slide%d.png'%i)),'stdout','-l','eng','--psm','11'],stderr=subprocess.DEVNULL,text=True).lower() for i in (1,2)]
 visible=changed>2000 and 'primeiro quadro' in ' '.join(titles[0].split()) and 'segundo quadro' in ' '.join(titles[1].split())
 audible=[x for x in rms if x['rms']>.012]
 pre=[x['rms'] for x in rms if start<=x['timeSec']<transition]
 post=[x['rms'] for x in rms if transition+.2<=x['timeSec']<transition+1.3]
 # PCM evidence spans the specific observed transition. Distinct real
 # amplitude is required for per-slide fixture; global should remain audible.
 pre_peak=max(pre,default=0); post_peak=max(post,default=0)
 audio=pre_peak>.012 and post_peak>.012 and (mode!='perSlide' or post_peak>pre_peak*1.8)
 # Global expected duration is 4sec and must not restart at slide transition;
 # observed monitor length, onset/end, and gap all recorded; don't equate
 # arbitrary reader delay with a successful timing proof.
 onset=audible[0]['timeSec'] if audible else None; end=audible[-1]['timeSec']+.05 if audible else None
 if mode=='global':
  maxgap=max((b['timeSec']-a['timeSec'] for a,b in zip(audible,audible[1:])),default=0)
  audio=bool(audio and 3.6<=end-onset<=4.4 and transition-onset>.15 and end-transition>.35 and maxgap<=.2)
 record={'mode':mode,'visibleDistinctSlides':visible,'changedPixels':changed,'ocr':titles,'captureStartNs':origin,'presentationStartSec':start,'transitionSec':transition,'prePeakRms':pre_peak,'postPeakRms':post_peak,'audioAcrossSlideTransition':audio,'audibleOnsetSec':onset,'audibleEndSec':end,'maxAudibleGapSec':max((b['timeSec']-a['timeSec'] for a,b in zip(audible,audible[1:])),default=None),'maxRms':max(x['rms'] for x in rms),'rms':rms}
 f('pcm-observed.json').write_text(json.dumps(record,indent=2)); results.append({k:v for k,v in record.items() if k!='rms'});print(mode,'different slides',visible,'audio',audio,'max RMS',record['maxRms'])
(p/'result.json').write_text(json.dumps(results,indent=2))
if not all(r['visibleDistinctSlides'] and r['audioAcrossSlideTransition'] for r in results):raise SystemExit('Independent reader capability not proved for both profiles; evidence retained')
PY
