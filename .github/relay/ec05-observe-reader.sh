#!/usr/bin/env bash
# Independent fictional QA only. Preserve evidence even on unsupported reader.
set -Eeuo pipefail
mode=setup; stage=initializing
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
wmpid=""; lopid=""; capturepid=""; clockpid=""
trap '[[ -z "$clockpid" ]] || kill "$clockpid" 2>/dev/null || true; [[ -z "$lopid" ]] || kill "$lopid" 2>/dev/null || true; [[ -z "$capturepid" ]] || kill "$capturepid" 2>/dev/null || true; [[ -z "$wmpid" ]] || kill "$wmpid" 2>/dev/null || true; kill "$xvpid" 2>/dev/null || true; pulseaudio --kill 2>/dev/null || true' EXIT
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
# Keep the dedicated monitor clock running even if presentation emits NO
# packets. Digital zero exclusively; not additional content or a fixture edit.
pacat --playback --raw --format=s16le --rate=48000 --channels=1 --device=ec05_fixture_sink --client-name=EC05ClockSilence /dev/zero > "$out/clock-silence.log" 2>&1 &
clockpid=$!
for i in $(seq 1 30); do
  pactl list short sink-inputs > "$out/clock-sink-inputs.txt"
  [[ -s "$out/clock-sink-inputs.txt" ]] && break
  kill -0 "$clockpid"; sleep .2
done
[[ -s "$out/clock-sink-inputs.txt" ]]; kill -0 "$clockpid"
# Pulse demuxer's initial pts is actual wallclock in microseconds. Preserve
# debug_ts packet evidence, wait for real first packet before making a UI move.
start_monitor() {
  local wav="$1" trace="$2" seconds="$3"
  ffmpeg -nostdin -nostats -loglevel info -debug_ts -f pulse -wallclock 1 -sample_rate 48000 -channels 1 -fragment_size 1920 -i ec05_fixture_sink.monitor -t "$seconds" -ac 1 -ar 48000 -c:a pcm_s16le "$wav" 2> "$trace" &
  capturepid=$!
  for i in $(seq 1 80); do
    if grep -Eq 'demuxer[[:space:]]*->[[:space:]].*pkt_pts:[0-9]{15,}' "$trace"; then return 0; fi
    kill -0 "$capturepid" || return 1
    sleep .1
  done
  return 1
}

# Positive control: extract the known immutable technical WAV from fixture
# into an unrelated directory. Do not place audio beside the relocated deck.
mkdir -p "$RUNNER_TEMP/ec05-control"
unzip -p "$RUNNER_TEMP/ec05-fixtures/global.pptx" ppt/media/media1.wav > "$RUNNER_TEMP/ec05-control/calibration.wav"
printf '%s  %s\n' 7ba468cdd9caeed94a33df79cab15d5a11ccc058ca9bc78b3045e1935d89d09d "$RUNNER_TEMP/ec05-control/calibration.wav" | sha256sum -c
date +%s%N > "$out/control-capture-start-ns"
start_monitor "$out/control-monitor.wav" "$out/control-monitor-pts.log" 6
sleep .5
timeout 10 gst-launch-1.0 -q filesrc location="$RUNNER_TEMP/ec05-control/calibration.wav" ! wavparse ! audioconvert ! audioresample ! pulsesink device=ec05_fixture_sink > "$out/control-gstreamer.log" 2>&1
wait "$capturepid"; capturepid=""
/usr/bin/python3 - "$out/control-monitor.wav" <<'PY'
import wave, struct, math,sys
with wave.open(sys.argv[1]) as f:
 assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,48000)
 a=[v[0] for v in struct.iter_unpack('<h',f.readframes(f.getnframes()))]
r=[(sum(v*v for v in a[i:i+2400])/2400)**.5/32768 for i in range(0,len(a)-2400,2400)]
assert len(a)>=int(6*48000*.98), 'Continuous monitor did not produce full PCM duration'
assert max(r)>.015 and sum(x>.015 for x in r)>40, 'GStreamer/Pulse monitor positive control not proved'
assert max(r[:5])<.001, 'Digital-zero baseline not proven'
print('Positive control actual PCM peak RMS',max(r))
PY

find_window() {
  local pattern="$1"
  wmctrl -l | awk -v re="$pattern" '$0 ~ re {print $1; exit}'
}
capture_screen() {
  ffmpeg -nostdin -loglevel error -y -f x11grab -video_size 1280x720 -i "$DISPLAY" -frames:v 1 "$1"
}
record_stage() { stage="$1"; printf '%s %s %s\n' "$(date -u +%FT%T.%3NZ)" "$mode" "$stage" | tee -a "$out/stages.log"; }
on_error() {
 local rc=$?
 printf 'FAILED mode=%s stage=%s exit=%s\n' "$mode" "$stage" "$rc" >> "$out/stages.log"
 wmctrl -lG > "$out/$mode-failed-windows.txt" || true
 capture_screen "$out/$mode-failed-screen.png" || true
 exit "$rc"
}
trap on_error ERR
# Dismiss only observed real Tip of the Day. Escape and then Return on the
# specific foreground dialog's default button, not an arbitrary desktop key.
dismiss_tip() {
 local tip="$1" n
 printf 'Observed Tip of Day %s\n' "$tip" >> "$out/$mode-dialog-actions.txt"
 wmctrl -ia "$tip"
 [[ "$(xdotool getactivewindow)" == "$((tip))" ]] || return 1
 capture_screen "$out/$mode-tip-visible.png" || true
 xdotool key Escape
 for n in $(seq 1 10); do
   [[ -z "$(find_window 'Tip of the Day:')" ]] && { printf 'Closed after Escape\n' >> "$out/$mode-dialog-actions.txt"; return 0; }
   sleep .2
 done
 [[ "$(xdotool getactivewindow)" == "$((tip))" ]] || return 1
 xdotool key Return
 for n in $(seq 1 20); do
   [[ -z "$(find_window 'Tip of the Day:')" ]] && { printf 'Closed after Return\n' >> "$out/$mode-dialog-actions.txt"; return 0; }
   sleep .2
 done
 return 1
}
# Require ten consecutive observations over five seconds AFTER the last
# dialog. In V2 the editor existed while the first-start tip was still queued.
stable_editor() {
 local n tip stable=0
 editor=""
 for n in $(seq 1 120); do
   tip="$(find_window 'Tip of the Day:')"
   if [[ -n "$tip" ]]; then
     record_stage dismissing-tip
     dismiss_tip "$tip" || return 1
     stable=0
   else
     editor="$(find_window "$mode[.]pptx.*LibreOffice Impress")"
     if [[ -n "$editor" ]]; then
       wmctrl -ia "$editor"
       if [[ "$(xdotool getactivewindow)" == "$((editor))" ]]; then
         stable=$((stable+1))
         if (( stable >= 10 )); then return 0; fi
       else stable=0
       fi
     else stable=0
     fi
   fi
   sleep .5
 done
 return 1
}
for mode in global perSlide; do
  record_stage open-relocated-editor
  mkdir -p "$RUNNER_TEMP/relocated-$mode"
  install -m 0644 "$RUNNER_TEMP/ec05-fixtures/$mode.pptx" "$RUNNER_TEMP/relocated-$mode/$mode.pptx"
  libreoffice "-env:UserInstallation=file://$RUNNER_TEMP/lo-$mode" --norestore --nodefault --nofirststartwizard "$RUNNER_TEMP/relocated-$mode/$mode.pptx" > "$out/$mode-reader.log" 2>&1 &
  lopid=$!
  editor=""
  record_stage stabilize-editor
  stable_editor
  wmctrl -lG > "$out/$mode-editor-windows.txt"
  # A second attempt is permitted ONLY when an actual late modal blocked F5
  # before any Presenting window existed. Preserve the first attempt evidence.
  win=""
  for attempt in 1 2; do
    record_stage "prepare-presentation-attempt-$attempt"
    [[ -z "$(find_window 'Tip of the Day:')" ]]
    [[ "$(xdotool getactivewindow)" == "$((editor))" ]]
    date +%s%N > "$out/$mode-capture-start-ns"
    start_monitor "$out/$mode-monitor.wav" "$out/$mode-monitor-pts.log" 12
    sleep .7
    # Verify again immediately before F5. A late modal is a setup issue.
    date +%s%N > "$out/$mode-start-presentation-ns"
    late="$(find_window 'Tip of the Day:')"
    if [[ -z "$late" && "$(xdotool getactivewindow)" == "$((editor))" ]]; then
      xdotool key F5
      record_stage "waiting-presenting-attempt-$attempt"
      for i in $(seq 1 100); do
        win="$(find_window "Presenting: $mode")"
        [[ -n "$win" ]] && break
        late="$(find_window 'Tip of the Day:')"
        [[ -n "$late" ]] && break
        sleep .1
      done
    fi
    wmctrl -lG > "$out/$mode-presentation-attempt-$attempt-windows.txt"
    if [[ -n "$win" ]]; then break; fi
    # Never retry a failed media observation or an unexplained missing window.
    [[ -n "$late" && "$attempt" == 1 ]]
    record_stage actual-late-modal-before-presentation
    kill -INT "$capturepid" 2>/dev/null || true
    wait "$capturepid" || true; capturepid=""
    mv "$out/$mode-monitor.wav" "$out/$mode-late-modal-monitor.wav"
    mv "$out/$mode-monitor-pts.log" "$out/$mode-late-modal-monitor-pts.log"
    mv "$out/$mode-capture-start-ns" "$out/$mode-late-modal-capture-start-ns"
    mv "$out/$mode-start-presentation-ns" "$out/$mode-late-modal-start-presentation-ns"
    dismiss_tip "$late"
    record_stage stabilize-editor-after-late-modal
    stable_editor
  done
  [[ -n "$win" && -z "$(find_window 'Tip of the Day:')" ]]
  record_stage observed-real-presenting-window
  wmctrl -lG > "$out/$mode-presentation-windows.txt"
  wmctrl -ia "$win"
  [[ "$(xdotool getactivewindow)" == "$((win))" ]]
  xdotool getwindowgeometry "$((win))" > "$out/$mode-presentation-geometry.txt"
  grep -q 'Geometry: 1280x720' "$out/$mode-presentation-geometry.txt"
  sleep .25
  record_stage capture-slide1
  capture_screen "$out/$mode-slide1.png"
  date +%s%N > "$out/$mode-slide1-observed-ns"
  pactl list short sink-inputs > "$out/$mode-slide1-streams.txt"
  sleep .4
  date +%s%N > "$out/$mode-transition-ns"
  record_stage transition-to-slide2
  xdotool key Right
  sleep .25
  [[ "$(xdotool getactivewindow)" == "$((win))" ]]
  record_stage capture-slide2
  capture_screen "$out/$mode-slide2.png"
  date +%s%N > "$out/$mode-slide2-observed-ns"
  pactl list short sink-inputs > "$out/$mode-slide2-streams.txt"
  sleep 4.0
  xdotool key Escape || true
  kill "$lopid" 2>/dev/null || true; wait "$lopid" || true; lopid=""
  wait "$capturepid"; capturepid=""
  record_stage monitor-complete
  sleep .3
done
record_stage analyze-real-screenshots-and-pcm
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
 # Use actual first Pulse packet PTS, not process creation as PCM t=0.
 trace=f('monitor-pts.log').read_text()
 matches=re.findall(r'demuxer\s*->\s*[^\n]*?pkt_pts:(\d{15,})',trace)
 assert matches, 'First monitor PTS unobserved'
 origin=int(matches[0])*1000
 assert abs(origin-time('capture-start'))<3e9, 'Monitor PTS is not a verified wallclock anchor'
 start=(time('start-presentation')-origin)/1e9; transition=(time('transition')-origin)/1e9
 assert .2<start<3 and transition>start and transition+4<len(a)/48000, 'Monitor must cover real presentation interval'
 assert len(a)>=int(12*48000*.98), 'Continuous monitor PCM duration insufficient'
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
 baseline=max((x['rms'] for x in rms if 0<=x['timeSec']<start-.1),default=1)
 assert baseline<.001, 'PCM before presentation is not digital silence'
 audio=pre_peak>.012 and post_peak>.012 and (mode!='perSlide' or (.065<=pre_peak<=.12 and .20<=post_peak<=.33 and post_peak>pre_peak*1.8))
 # Global expected duration is 4sec and must not restart at slide transition;
 # observed monitor length, onset/end, and gap all recorded; don't equate
 # arbitrary reader delay with a successful timing proof.
 onset=audible[0]['timeSec'] if audible else None; end=audible[-1]['timeSec']+.05 if audible else None
 if mode=='global':
  maxgap=max((b['timeSec']-a['timeSec'] for a,b in zip(audible,audible[1:])),default=0)
  audio=bool(audio and .03<=pre_peak<=.07 and .03<=post_peak<=.07 and 3.6<=end-onset<=4.4 and transition-onset>.15 and end-transition>.35 and maxgap<=.2)
 record={'mode':mode,'captureProcessStartNs':time('capture-start'),'firstPacketPtsNs':origin,'pcmFrames':len(a),'baselinePeakRms':baseline,'visibleDistinctSlides':visible,'changedPixels':changed,'ocr':titles,'captureStartNs':origin,'presentationStartSec':start,'transitionSec':transition,'prePeakRms':pre_peak,'postPeakRms':post_peak,'audioAcrossSlideTransition':audio,'audibleOnsetSec':onset,'audibleEndSec':end,'maxAudibleGapSec':max((b['timeSec']-a['timeSec'] for a,b in zip(audible,audible[1:])),default=None),'maxRms':max(x['rms'] for x in rms),'rms':rms}
 f('pcm-observed.json').write_text(json.dumps(record,indent=2)); results.append({k:v for k,v in record.items() if k!='rms'});print(mode,'different slides',visible,'audio',audio,'max RMS',record['maxRms'])
(p/'result.json').write_text(json.dumps(results,indent=2))
if not all(r['visibleDistinctSlides'] and r['audioAcrossSlideTransition'] for r in results):raise SystemExit('Independent reader capability not proved for both profiles; evidence retained')
PY
