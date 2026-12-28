"""Pure contract: no GI import; rejects unrepresentable segment/capture metadata."""
from fractions import Fraction
from hashlib import sha256
from analyzer import need, integer, MAX_BUFFERS, MAX_BYTES
NONE=2**64-1
RGB_BYTES=820*130*3
# These are exact raw-pixel SHA digests from historical successful global4
# actual crop, independently recomputed from the archived PNGs. No OCR guess.
SLIDES={'4241f20506ade4d9620a63903d87159b8adf01a2957cbd4b276959f8dbd947c2':'first',
'39cfe80e1aca7bc96f86b2810e5a5c96a03a23429f8f907a97afd56c8e57ecc5':'second'}
CAL={'8c99f6b795658b6438ac6c063a7a597091f0964bfd79dad1507f45226fdd8d56':'red',
'48270e7e9c56c24353451cfb5e20577c38180ad700d0a82a24a6b980da062bc7':'blue'}
KNOWN_OTHER={'reader':{'740cce366a872f0c437a08b0a748b512127d19e0a21ab2ad62d8894e8f39333f','b67db0ece8cb1050c42fa7c45c2839ddcdcc6956eb1f78cd07f12b3962bfdd1d'},'cal':{'9dbc300540101c9e55a906773f17a813d14c772e0c1ed308c91747e881d86ffd'}}
SEG_KEYS=('format','rate','applied_rate','flags','start','stop','time','base','offset')
def segment_running(seg,pts):
 need(set(seg)==set(SEG_KEYS) and seg['format']=='time' and seg['rate']==seg['applied_rate']==1.0 and seg['flags']==0,'unsupported_segment')
 need(all(integer(seg[k]) for k in ('start','time','base','offset')) and seg['offset']==0,'segment_fields')
 need(integer(pts) and pts>=seg['start'] and (seg['stop']==NONE or integer(seg['stop']) and pts<seg['stop']),'pts_outside_segment')
 return seg['base']+pts-seg['start']
def validate_caps(kind,caps,size,duration):
 need(integer(duration,1),'missing_duration')
 if kind=='audio':
  need(caps=={'media':'audio/x-raw','format':'S16LE','rate':48000,'channels':1,'layout':'interleaved'} and size>0 and size%2==0,'audio_caps')
  need(abs(Fraction(duration)-Fraction(size//2*10**9,48000))<=1,'duration_sample_mismatch')
 else:need(caps=={'media':'video/x-raw','format':'RGB','width':820,'height':130,'fps_n':100,'fps_d':1} and size==RGB_BYTES,'video_caps')
def classify(kind,raw_hash,ocr=None,posttrigger=False):
 # All OCR detections that do not match the independently archived presented
 # pixel marker are inconclusive, not invisible 'other'. Exact positive hashes
 # establish identity of the presented region; OCR is an additional check.
 if kind=='cal':
  need(not posttrigger or raw_hash in CAL or raw_hash in KNOWN_OTHER['cal'],'unrecognized_posttrigger_frame')
  return CAL.get(raw_hash,'other')
 if raw_hash in SLIDES:
  label=SLIDES[raw_hash]; needle={'first':'primeiro quadro','second':'segundo quadro'}[label]
  other={'first':'segundo quadro','second':'primeiro quadro'}[label]
  need(ocr is not None and needle in ocr and other not in ocr,'ocr_pixel_mismatch')
  return label
 need(ocr is not None and 'primeiro quadro' not in ocr and 'segundo quadro' not in ocr,'unrecognized_possible_slide')
 need(not posttrigger or raw_hash in KNOWN_OTHER['reader'],'unrecognized_posttrigger_frame')
 return 'other'
def bounded(existing_size,add,limit=64*1024*1024):
 need(type(add) is int and add>=0 and existing_size+add<=limit,'evidence_bound')
