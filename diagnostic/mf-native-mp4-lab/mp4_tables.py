# Bounded independent ISO BMFF sample-table reader for nonfragmented
# diagnostic files only. No inference from following packet timestamps.
import struct, fractions
class Box:
 def __init__(self,kind,start,payload,end):self.kind=kind;self.start=start;self.payload=payload;self.end=end
def need(ok,why):
 if not ok: raise ValueError(why)
def parse_tracks(data):
 need(0<len(data)<=64*1024*1024,'ISO BMFF file bound')
 def u32(pos):return struct.unpack_from('>I',data,pos)[0]
 def u64(pos):return struct.unpack_from('>Q',data,pos)[0]
 def boxes(start,end):
  result=[]
  while start<end:
   need(end-start>=8,'truncated box header')
   size=u32(start);kind=data[start+4:start+8];header=8
   if size==1:
    need(end-start>=16,'truncated extended header');size=u64(start+8);header=16
   elif size==0:size=end-start
   need(size>=header and size<=end-start,'invalid box size')
   result.append(Box(kind,start,start+header,start+size));start+=size
   need(len(result)<=10000,'box count limit')
  return result
 def get(parent,kind,optional=False):
  found=[x for x in parent if x.kind==kind]
  if not found and optional:return None
  need(len(found)==1,'missing or duplicate box '+str(kind));return found[0]
 def children(b):return boxes(b.payload,b.end)
 def full(b,version=0):
  need(b.end-b.payload>=4 and data[b.payload]==version,'unsupported full-box version '+str(b.kind))
  return b.payload+4
 def vector(b,width):
  start=full(b);need(b.end-start>=4,'truncated table');n=u32(start);start+=4
  need(0<n<=20000 and b.end-start==n*width,'invalid table count/width '+str(b.kind));return n,start
 top=boxes(0,len(data));need(not any(x.kind in (b'moof',b'mfra') for x in top),'fragmented MP4 not supported')
 moov=children(get(top,b'moov'));need(not any(x.kind==b'mvex' for x in moov),'fragmented movie unsupported')
 mdats=[(x.payload,x.end) for x in top if x.kind==b'mdat'];need(mdats,'no media data')
 tracks=[]
 for tr in [b for b in moov if b.kind==b'trak']:
  tb=children(tr);need(get(tb,b'edts',True) is None,'edit lists require separate explicit evaluation')
  tk=get(tb,b'tkhd');tv=data[tk.payload];need(tv in (0,1),'unsupported tkhd version')
  idoff=tk.payload+(20 if tv else 12);need(idoff+4<=tk.end,'truncated tkhd');tid=u32(idoff)
  md=children(get(tb,b'mdia'));h=get(md,b'hdlr');hs=full(h);need(h.end-hs>=8,'truncated handler');handler=data[hs+4:hs+8].decode('ascii')
  head=get(md,b'mdhd');ver=data[head.payload];need(ver in (0,1),'unsupported mdhd version')
  m=full(head,ver);offset=m+(16 if ver else 8);need(head.end-offset>=(12 if ver else 8),'truncated mdhd')
  scale=u32(offset);duration=(u64 if ver else u32)(offset+4);need(scale>0 and duration>0,'nonpositive track timescale/duration')
  st=children(get(children(get(md,b'minf')),b'stbl'))
  ts=get(st,b'stts');n,start=vector(ts,8);runs=[struct.unpack_from('>II',data,start+8*i) for i in range(n)]
  need(all(c>0 and d>0 for c,d in runs) and sum(c for c,d in runs)<=20000,'missing/zero timing duration or excessive samples')
  durations=[delta for count,delta in runs for _ in range(count)];need(abs(sum(durations)-duration)<=1,'stts and mdhd total duration divergent')
  ctts=get(st,b'ctts',True);composition=[0]*len(durations);ctRuns=[]
  if ctts:
   ver=data[ctts.payload];need(ver in (0,1),'unsupported ctts version');off=full(ctts,ver);need(ctts.end-off>=4,'truncated ctts')
   count=u32(off);off+=4;need(0<count<=20000 and ctts.end-off==count*8,'invalid ctts count')
   ctRuns=[struct.unpack_from('>Ii' if ver else '>II',data,off+8*i) for i in range(count)]
   need(all(c>0 for c,d in ctRuns) and sum(c for c,d in ctRuns)==len(durations),'ctts sample count divergent')
   composition=[d for c,d in ctRuns for _ in range(c)]
  sz=get(st,b'stsz');off=full(sz);need(sz.end-off>=8,'truncated stsz');fixed=u32(off);count=u32(off+4);off+=8
  need(count==len(durations) and (sz.end-off==0 if fixed else sz.end-off==4*count),'stsz and stts sample count/size divergent')
  sizes=[fixed]*count if fixed else [u32(off+4*i) for i in range(count)];need(all(s>0 for s in sizes),'zero sample size')
  sc=get(st,b'stsc');n,off=vector(sc,12);chunkRuns=[struct.unpack_from('>III',data,off+12*i) for i in range(n)]
  need(chunkRuns[0][0]==1 and all(c>0 and samples>0 and desc==1 for c,samples,desc in chunkRuns) and all(a[0]<b[0] for a,b in zip(chunkRuns,chunkRuns[1:])),'invalid stsc map')
  co=get(st,b'stco',True);wide=get(st,b'co64',True);need(bool(co)!=bool(wide),'exact one chunk offset table required')
  cbox=co or wide;n,off=vector(cbox,4 if co else 8);offsets=[(u32 if co else u64)(off+(4 if co else 8)*i) for i in range(n)]
  need(chunkRuns[-1][0]<=len(offsets),'chunk map outside chunk count')
  positions=[];r=0;sample=0
  for chunk,pos in enumerate(offsets,1):
   if r+1<len(chunkRuns) and chunk==chunkRuns[r+1][0]:r+=1
   for _ in range(chunkRuns[r][1]):
    need(sample<count,'chunk sample count overflow');size=sizes[sample]
    need(any(start<=pos and pos+size<=end for start,end in mdats),'sample outside mdat');positions.append(pos);sample+=1;pos+=size
  need(sample==count,'chunk sample count incomplete')
  ticks=0;dts=[];pts=[]
  for d,c in zip(durations,composition):dts.append(ticks);pts.append(ticks+c);ticks+=d
  tracks.append({'trackId':tid,'handler':handler,'timescale':scale,'mdhdDuration':duration,'sttsRuns':runs,'sttsDuration':ticks,'stszCount':count,'cttsRuns':ctRuns,'sttsBoxOffset':ts.start,'cttsBoxOffset':ctts.start if ctts else None,'durations':durations,'dts':dts,'pts':pts,'sizes':sizes,'positions':positions})
 need(len(tracks)==2 and len({x['trackId'] for x in tracks})==2 and sorted(x['handler'] for x in tracks)==['soun','vide'],'expected exactly two distinct media tracks')
 return tracks
def bind_packets(track,stream,packets):
 need(int(stream['id'],0)==track['trackId'],'MP4 stream track ID mismatch')
 need(fractions.Fraction(stream['time_base'])==fractions.Fraction(1,track['timescale']),'MP4 stream timebase mismatch')
 need(len(packets)==track['stszCount'],'MP4 packet count mismatch')
 omitted=[]
 for i,p in enumerate(packets):
  need(int(p['pos'])==track['positions'][i] and int(p['size'])==track['sizes'][i],'MP4 packet physical sample binding divergent')
  need(int(p['dts'])==track['dts'][i] and int(p['pts'])==track['pts'][i],'MP4 sample PTS/DTS binding divergent')
  if p.get('duration') is None:omitted.append(i)
  else:need(int(p['duration'])==track['durations'][i],'MP4 packet duration contradicts stts')
 return omitted
