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
