from pathlib import Path
from hashlib import sha256
import sys,struct,wave,subprocess,json
def digest(b):return sha256(b).hexdigest()
out=Path(sys.argv[1]);out.mkdir(exist_ok=True);report={}
# Exact same technical levels as prior fictional fixture, no music. 2s black
# lead, two 2s markers, 3s black tail, known audio lead/delay.
for delay in (0,120):
    raw=out/f'control-{delay}.rgb'; wav=out/f'control-{delay}.wav'; mkv=out/f'control-{delay}.mkv'
    with raw.open('wb') as f:
        for i in range(900):
            rgb=(255,0,0) if 200<=i<400 else (0,0,255) if 400<=i<600 else (0,0,0);f.write(bytes(rgb)*(320*180))
    with wave.open(str(wav),'wb') as f:
        f.setnchannels(1);f.setsampwidth(2);f.setframerate(48000)
        start=96000+delay*48
        f.writeframes(b''.join(struct.pack('<h',(3000 if i<start+96000 else 9000)*(1 if i%2==0 else -1) if start<=i<start+192000 else 0) for i in range(9*48000)))
    subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-f','rawvideo','-pixel_format','rgb24','-video_size','320x180','-framerate','100','-i',str(raw),'-i',str(wav),'-c:v','ffv1','-c:a','pcm_s16le',str(mkv)],check=True,timeout=30)
    raw.unlink();report[str(delay)]={'video':digest(mkv.read_bytes()),'audio':digest(wav.read_bytes())}
(out/'fixtures.json').write_text(json.dumps(report,indent=2))
