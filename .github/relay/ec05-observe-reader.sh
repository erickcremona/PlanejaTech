#!/usr/bin/env bash
# Independent fictional QA only. Preserve evidence even on unsupported reader.
set -Eeuo pipefail
mode=setup; stage=initializing
out="$RUNNER_TEMP/ec05-reader-observed"
mkdir -p "$out" "$RUNNER_TEMP/ec05-fixtures"
printf '%s  %s\n' 5c80b6e5040d9789d33449eb6c43d1dce0c36f2953fd8faadec6c6afb5293e6b .github/relay/ec05-fixtures/global.pptx | sha256sum -c
printf '%s  %s\n' 38e0803482fd47b4c5bfbaabee322cbb78c16e8381432ced58913217c239e19d .github/relay/ec05-fixtures/perSlide.pptx | sha256sum -c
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
# Capture native Pulse PCM directly; FFmpeg -t stopped by timestamp with
# 255299 samples for six seconds in actual V4. Never pad or resample to fill.
cat > "$RUNNER_TEMP/ec05-pulse-capture.py" <<'PY_CAPTURE'
import os,sys,time,wave,json,selectors,subprocess,signal,pathlib,math
wav=pathlib.Path(sys.argv[1]); trace=pathlib.Path(sys.argv[2]); ready=pathlib.Path(sys.argv[3]); seconds=float(sys.argv[4])
assert 1<=seconds<=20
rate=48000; unit=2; maxbytes=int((seconds+3)*rate*unit)
p=None; sel=selectors.DefaultSelector(); chunks=[]; pcm=bytearray(); error=None; cancelled=False
first_mono=None; first_wall=None; start=time.monotonic_ns(); end=None
def stop_signal(*args):
 global cancelled
 cancelled=True
signal.signal(signal.SIGINT,stop_signal);signal.signal(signal.SIGTERM,stop_signal)
with trace.with_suffix('.stderr.log').open('wb') as stderr:
 try:
  p=subprocess.Popen(['parec','--raw','--format=s16le','--rate=48000','--channels=1','--device=ec05_fixture_sink.monitor','--client-name=EC05Monitor','--latency-msec=30','--process-time-msec=10'],stdout=subprocess.PIPE,stderr=stderr)
  os.set_blocking(p.stdout.fileno(),False);sel.register(p.stdout,selectors.EVENT_READ)
  while not cancelled:
   now=time.monotonic_ns()
   if first_mono is None and now-start>4_000_000_000:raise RuntimeError('No monitor PCM within four seconds')
   if first_mono is not None and now-first_mono>=seconds*1e9:break
   events=sel.select(.05)
   for key,_ in events:
    data=os.read(key.fd,65536)
    if not data:raise RuntimeError('Monitor stream closed before requested interval')
    mono=time.monotonic_ns();wall=time.time_ns()
    if first_mono is None:first_mono=mono;first_wall=wall
    pcm.extend(data)
    chunks.append({'monotonicNs':mono,'wallNs':wall,'bytes':len(data),'totalBytes':len(pcm)})
    if len(pcm)>maxbytes or len(chunks)>8000:raise RuntimeError('Capture bound exceeded')
    if not ready.exists() and mono-first_mono>=600_000_000 and len(pcm)>=int(.5*rate*unit):
     ready.write_text(json.dumps({'firstReadMonoNs':first_mono,'firstReadWallNs':first_wall,'initialBytes':chunks[0]['bytes'],'actualBytesAtReady':len(pcm)}))
  end=time.monotonic_ns()
 except Exception as e:error=str(e);end=time.monotonic_ns()
 finally:
  if p is not None:
   p.terminate()
   try:p.wait(timeout=3)
   except subprocess.TimeoutExpired:p.kill();p.wait()
  sel.close()
# Write exact actual PCM only, even for failed/cancelled diagnostic.
if len(pcm)%2:
 error=error or 'Partial PCM sample';pcm=pcm[:-1] # mark failed; WAV contains whole samples only
with wave.open(str(wav),'wb') as f:
 f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(pcm)
count=len(pcm)//unit;duration=count/rate
if chunks:
 wallspan=(chunks[-1]['monotonicNs']-first_mono)/1e9
 # Account for first actual chunk duration, then compare actual received
 # bytes and measured wall time. No synthetic samples or timestamp repair.
 estimated_span=wallspan+chunks[0]['bytes']/(rate*unit)
 maxgap=max(((b['monotonicNs']-a['monotonicNs'])/1e9 for a,b in zip(chunks,chunks[1:])),default=0)
 maxdrift=max((abs((q['monotonicNs']-first_mono)/1e9-(q['totalBytes']-chunks[0]['bytes'])/(rate*unit)) for q in chunks),default=0)
 # Bounded acquisition jitter only; require full requested duration and
 # synchronous byte progression. V4 loss of >10% necessarily fails.
 continuous=not cancelled and not error and duration>=seconds*.98 and duration<=seconds*1.02 and abs(duration-estimated_span)<=.12 and maxgap<=.20 and maxdrift<=.15
else:estimated_span=wallspan=maxgap=maxdrift=None;continuous=False
trace.write_text(json.dumps({'error':error,'cancelled':cancelled,'sampleRate':rate,'requestedSeconds':seconds,'firstReadMonoNs':first_mono,'firstReadWallNs':first_wall,'endMonoNs':end,'pcmFrames':count,'pcmSeconds':duration,'measuredSpanSec':estimated_span,'maxReadGapSec':maxgap,'maxCumulativeDriftSec':maxdrift,'continuous':continuous,'chunks':chunks},indent=2))
if not continuous and not cancelled:raise SystemExit('Native Pulse clock continuity not proved: '+str(error))
PY_CAPTURE
start_monitor() {
  local wav="$1" trace="$2" seconds="$3" ready="${2%.json}-ready.json"
  /usr/bin/python3 "$RUNNER_TEMP/ec05-pulse-capture.py" "$wav" "$trace" "$ready" "$seconds" &
  capturepid=$!
  for i in $(seq 1 80); do
    [[ -s "$ready" ]] && return 0
    kill -0 "$capturepid" || return 1
    sleep .1
  done
  return 1
}
# Positive control: extract the known immutable technical WAV from fixture
# into an unrelated directory. Do not place audio beside the relocated deck.
mkdir -p "$RUNNER_TEMP/ec05-control"
unzip -p "$RUNNER_TEMP/ec05-fixtures/global.pptx" ppt/media/asset2.wav > "$RUNNER_TEMP/ec05-control/calibration.wav"
printf '%s  %s\n' 7ba468cdd9caeed94a33df79cab15d5a11ccc058ca9bc78b3045e1935d89d09d "$RUNNER_TEMP/ec05-control/calibration.wav" | sha256sum -c
date +%s%N > "$out/control-capture-start-ns"
start_monitor "$out/control-monitor.wav" "$out/control-monitor-native.json" 8
sleep .5
timeout 10 gst-launch-1.0 -q filesrc location="$RUNNER_TEMP/ec05-control/calibration.wav" ! wavparse ! audioconvert ! audioresample ! pulsesink device=ec05_fixture_sink > "$out/control-gstreamer.log" 2>&1
wait "$capturepid"; capturepid=""
/usr/bin/python3 - "$out/control-monitor.wav" <<'PY'
import wave, struct, math,sys
with wave.open(sys.argv[1]) as f:
 assert (f.getnchannels(),f.getsampwidth(),f.getframerate())==(1,2,48000)
 a=[v[0] for v in struct.iter_unpack('<h',f.readframes(f.getnframes()))]
r=[(sum(v*v for v in a[i:i+2400])/2400)**.5/32768 for i in range(0,len(a)-2400,2400)]
assert len(a)>=int(8*48000*.98), 'Continuous monitor did not produce full PCM duration'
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
    start_monitor "$out/$mode-monitor.wav" "$out/$mode-monitor-native.json" 12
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
    mv "$out/$mode-monitor-native.json" "$out/$mode-late-modal-monitor-native.json"
    mv "$out/$mode-monitor-native-ready.json" "$out/$mode-late-modal-monitor-native-ready.json"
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
  # V2 captured during the actual fade (global still displayed slide 1;
  # per-slide screenshot contained overlaid OCR). Observe semantic target
  # under a bounded deadline without any additional key or tolerance edit.
  [[ "$(xdotool getactivewindow)" == "$((win))" ]]
  record_stage capture-slide2-semantic
  semantic_deadline=$(( $(date +%s%N) + 2000000000 ))
  observed=0
  for attempt in $(seq 1 8); do
    [[ "$(xdotool getactivewindow)" == "$((win))" ]]
    capture_screen "$out/$mode-slide2.png"
    date +%s%N > "$out/$mode-slide2-observed-ns"
    ocr="$(tesseract "$out/$mode-slide2.png" stdout -l eng --psm 11 2>/dev/null | tr '\n' ' ' | tr '[:upper:]' '[:lower:]')"
    printf '%s %s %s\n' "$attempt" "$(cat "$out/$mode-slide2-observed-ns")" "$ocr" >> "$out/$mode-slide2-semantic.txt"
    if [[ "$ocr" == *'segundo quadro'* && "$ocr" != *'primeiro quadro'* ]]; then observed=1;break;fi
    [[ $(date +%s%N) -lt $semantic_deadline ]] || break
    sleep .12
  done
  printf '%s\n' "$observed" > "$out/$mode-slide2-semantic-observed.txt"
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
import pathlib,sys,wave,struct,math,json,subprocess,re,itertools,collections
from PIL import Image,ImageChops
p=pathlib.Path(sys.argv[1]); results=[]
for mode in ('global','perSlide'):
 def f(name):return p/(mode+'-'+name)
 def time(name):return int(f(name+'-ns').read_text())
 with wave.open(str(f('monitor.wav'))) as w:
  assert (w.getnchannels(),w.getsampwidth(),w.getframerate())==(1,2,48000)
  a=[v[0] for v in struct.iter_unpack('<h',w.readframes(w.getnframes()))]
 rms=[{'timeSec':i/48000,'rms':math.sqrt(sum(v*v for v in a[i:i+2400])/2400)/32768} for i in range(0,len(a)-2400,2400)]
 # Native PCM byte clock evidence, first-read wall arrival (minus actual
 # first received chunk duration), and worst bounded acquisition jitter.
 clock=json.loads(f('monitor-native.json').read_text())
 assert clock['continuous'] and clock['pcmFrames']==len(a), 'Native monitor continuity/sample count not proven'
 origin=clock['firstReadWallNs']-round(clock['chunks'][0]['bytes']/96000*1e9)
 assert abs(origin-time('capture-start'))<3e9, 'Monitor wall anchor unavailable'
 start=(time('start-presentation')-origin)/1e9; transition=(time('transition')-origin)/1e9
 assert .2<start<3 and transition>start and transition+4<len(a)/48000, 'Monitor must cover real presentation interval'
 assert len(a)>=int(12*48000*.98), 'Continuous monitor PCM duration insufficient'
 imgs=[Image.open(f('slide%d.png'%i)).convert('RGB') for i in (1,2)]
 delta=ImageChops.difference(*imgs); changed=sum(max(px)>12 for px in delta.getdata())
 titles=[subprocess.check_output(['tesseract',str(f('slide%d.png'%i)),'stdout','-l','eng','--psm','11'],stderr=subprocess.DEVNULL,text=True).lower() for i in (1,2)]
 visible=changed>2000 and 'primeiro quadro' in ' '.join(titles[0].split()) and 'segundo quadro' in ' '.join(titles[1].split())
 audible=[x for x in rms if x['rms']>.012]
 # Full 50ms bins must be wholly before/after the observed transition.
 # Bound uncertainty by measured acquisition drift+gap, round upward to a
 # whole bin; fail if that guard exceeds 100ms or leaves no usable windows.
 # Do not alter PCM or timestamps. Prior V5 run remains failed.
 guardBasis=clock['maxReadGapSec']+clock['maxCumulativeDriftSec']
 guard=math.ceil(guardBasis/.05)*.05
 assert guardBasis>0 and guard>=guardBasis and guard<=.1, 'Transition guard not bounded'
 pre=[x['rms'] for x in rms if start+guard<=x['timeSec'] and x['timeSec']+.05<=transition-guard]
 post=[x['rms'] for x in rms if transition+.2<=x['timeSec'] and x['timeSec']+.05<=transition+1.3]
 assert len(pre)>=3 and len(post)>=3, 'Complete classification windows missing'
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
 # Additional strict sample-level guard on these exact original calibration
 # fixtures: reject overlapping/mixed amplitudes, unexpected level, gaps or
 # restart, and verify the actual second 2s clip. This is not a general
 # music/voice waveform classifier and not a replacement of RMS evidence.
 amplitudeCounts=collections.Counter(map(abs,a)); runs=[]; cursor=0
 for level,g in itertools.groupby(map(abs,a)):
  n=sum(1 for _ in g)
  if level:runs.append((level,cursor/48000,(cursor+n)/48000,n))
  cursor+=n
 expected=[1500] if mode=='global' else [3000,9000]
 exactOrder=[q[0] for q in runs]==expected
 exactLevels=set(amplitudeCounts)<=set(expected+[0])
 if mode=='global':
  sampleGuard=exactOrder and exactLevels and runs[0][1]<transition-guard and runs[0][2]>transition+.35 and abs(runs[0][2]-runs[0][1]-4)<=.1
 else:
  sampleGuard=exactOrder and exactLevels and abs(runs[0][2]-transition)<=guard and abs(runs[1][1]-transition)<=guard and abs(runs[1][2]-runs[1][1]-2)<=.1 and 0<=runs[1][1]-runs[0][2]<=2*guard
 audio=bool(audio and sampleGuard)
 record={'transitionGuardSec':guard,'transitionGuardBasisSec':guardBasis,'completePreWindows':len(pre),'completePostWindows':len(post),'sampleGuard':sampleGuard,'observedAmplitudeCounts':dict(amplitudeCounts),'observedNonzeroRuns':runs[:20],'observedNonzeroRunCount':len(runs),'mode':mode,'captureProcessStartNs':time('capture-start'),'firstReadWallAnchorNs':origin,'clockMeasuredSec':clock['measuredSpanSec'],'clockMaxReadGapSec':clock['maxReadGapSec'],'clockMaxCumulativeDriftSec':clock['maxCumulativeDriftSec'],'pcmFrames':len(a),'baselinePeakRms':baseline,'visibleDistinctSlides':visible,'changedPixels':changed,'ocr':titles,'captureStartNs':origin,'presentationStartSec':start,'transitionSec':transition,'prePeakRms':pre_peak,'postPeakRms':post_peak,'audioAcrossSlideTransition':audio,'audibleOnsetSec':onset,'audibleEndSec':end,'maxAudibleGapSec':max((b['timeSec']-a['timeSec'] for a,b in zip(audible,audible[1:])),default=None),'maxRms':max(x['rms'] for x in rms),'rms':rms}
 f('pcm-observed.json').write_text(json.dumps(record,indent=2)); results.append({k:v for k,v in record.items() if k!='rms'});print(mode,'different slides',visible,'audio',audio,'max RMS',record['maxRms'])
(p/'result.json').write_text(json.dumps(results,indent=2))
if not all(r['visibleDistinctSlides'] and r['audioAcrossSlideTransition'] for r in results):raise SystemExit('Independent reader capability not proved for both profiles; evidence retained')
PY
