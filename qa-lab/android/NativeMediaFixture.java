package br.com.planejatech.medialonglab;
import android.media.*;
import android.os.SystemClock;
import org.json.*;
import java.io.*;
import java.nio.*;
import java.util.*;
/** Offline lab only. Two flat-color YUV scenes and a non-musical probe tone. */
public final class NativeMediaFixture {
 static final int FPS=24,SECONDS=180,MAX=64*1024*1024;
 static final class Sample { final byte[] data;final long pts;final int flags;Sample(byte[] d,long p,int f){data=d;pts=p;flags=f;} }
 static final class Encoded { MediaFormat format;final List<Sample> samples=new ArrayList<>();int bytes; }
 static Encoded encode(String mime, MediaFormat format, int frameCount,java.util.function.IntFunction<byte[]> frameProvider,java.util.function.IntToLongFunction timeProvider) throws Exception {
  MediaCodec codec=MediaCodec.createEncoderByType(mime);Encoded r=new Encoded();boolean started=false;
  try {
   codec.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);codec.start();started=true;
   int cursor=0;boolean sentEnd=false,ended=false;long limit=SystemClock.elapsedRealtime()+600000;
   MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
   while(!ended && SystemClock.elapsedRealtime()<limit){
    if(Thread.currentThread().isInterrupted())throw new InterruptedException("cancelled");
    if(!sentEnd){
     int i=codec.dequeueInputBuffer(2000);
     if(i>=0){ByteBuffer b=codec.getInputBuffer(i);b.clear();
      if(cursor==frameCount){codec.queueInputBuffer(i,0,0,SECONDS*1000000L,MediaCodec.BUFFER_FLAG_END_OF_STREAM);sentEnd=true;}
      else{byte[] f=frameProvider.apply(cursor);if(f.length>b.remaining())throw new IOException("encoder input capacity");b.put(f);codec.queueInputBuffer(i,0,f.length,timeProvider.applyAsLong(cursor),0);cursor++;}
     }
    }
    int o=codec.dequeueOutputBuffer(info,2000);
    if(o==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){if(r.format!=null)throw new IOException("format changed twice");r.format=codec.getOutputFormat();}
    else if(o>=0){ByteBuffer b=codec.getOutputBuffer(o);if(info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){if(r.bytes+info.size>MAX)throw new IOException("fixture cap");byte[] data=new byte[info.size];b.position(info.offset);b.get(data);r.samples.add(new Sample(data,info.presentationTimeUs,info.flags&~MediaCodec.BUFFER_FLAG_END_OF_STREAM));r.bytes+=data.length;}ended=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;codec.releaseOutputBuffer(o,false);}
   }
   if(!ended||r.format==null||r.samples.isEmpty())throw new IOException("encoder incomplete");
   return r;
  }finally{if(started)try{codec.stop();}catch(Exception ignored){}codec.release();}
 }
 static Encoded video(int w,int h) throws Exception {
  MediaFormat f=MediaFormat.createVideoFormat("video/avc",w,h);
  f.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
  f.setInteger(MediaFormat.KEY_BIT_RATE,2_000_000);f.setInteger(MediaFormat.KEY_FRAME_RATE,FPS);f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
  // Two reusable frame buffers, 24 distinct color changes, no raw movie kept in memory.
  byte[] pixels=new byte[w*h*3/2]; int[] last={-1};
  return encode("video/avc",f,FPS*SECONDS,n->{int scene=n/(FPS*SECONDS/24);if(scene!=last[0]){Arrays.fill(pixels,0,w*h,(byte)(40+scene*8));Arrays.fill(pixels,w*h,pixels.length,(byte)128);last[0]=scene;}return pixels;},n->n*1000000L/FPS);

 }
 static Encoded audio() throws Exception {
  int rate=48000;MediaFormat f=MediaFormat.createAudioFormat("audio/mp4a-latm",rate,1);f.setInteger(MediaFormat.KEY_AAC_PROFILE,MediaCodecInfo.CodecProfileLevel.AACObjectLC);f.setInteger(MediaFormat.KEY_BIT_RATE,96000);
  int count=rate*SECONDS,block=1024,n=(count+block-1)/block;
  return encode("audio/mp4a-latm",f,n,c->{int start=c*block,len=Math.min(block,count-start);ByteBuffer out=ByteBuffer.allocate(len*2).order(ByteOrder.LITTLE_ENDIAN);for(int i=0;i<len;i++)out.putShort((short)(3000*Math.sin(2*Math.PI*440*(start+i)/rate)));return out.array();},c->c*block*1000000L/rate);

 }
 static void writeSamples(MediaMuxer mux,int track,Encoded e) {List<Sample> ordered=new ArrayList<>(e.samples);ordered.sort(Comparator.comparingLong(v->v.pts));for(Sample s:ordered){MediaCodec.BufferInfo i=new MediaCodec.BufferInfo();i.set(0,s.data.length,s.pts,s.flags);mux.writeSampleData(track,ByteBuffer.wrap(s.data),i);}}
 static JSONObject compose(File dir,int w,int h)throws Exception {
  long start=SystemClock.elapsedRealtime();Encoded v=video(w,h),a=audio();File file=new File(dir,"native-"+h+".mp4");MediaMuxer mux=new MediaMuxer(file.getAbsolutePath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);boolean started=false;
  try{int vi=mux.addTrack(v.format),ai=mux.addTrack(a.format);mux.start();started=true;writeSamples(mux,vi,v);writeSamples(mux,ai,a);mux.stop();started=false;}finally{if(started)try{mux.stop();}catch(Exception ignored){}mux.release();}
  return new JSONObject().put("width",w).put("height",h).put("video_samples",v.samples.size()).put("audio_samples",a.samples.size()).put("file",file.getName()).put("bytes",file.length()).put("elapsed_ms",SystemClock.elapsedRealtime()-start);
 }
 static void run(File dir){JSONArray values=new JSONArray();for(int h:new int[]{720}){try{values.put(compose(dir,h==720?1280:1920,h));}catch(Exception e){try{values.put(new JSONObject().put("height",h).put("error",e.getClass().getSimpleName()));}catch(Exception ignored){}}}
  try(FileOutputStream f=new FileOutputStream(new File(dir,"native-video.json"))){f.write(values.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));}catch(Exception ignored){}
 }
}
