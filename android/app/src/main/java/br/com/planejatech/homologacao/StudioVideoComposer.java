package br.com.planejatech.homologacao;

import android.media.*;
import android.opengl.*;
import android.os.Build;
import android.os.SystemClock;
import android.view.Surface;
import org.json.JSONObject;
import java.io.*;
import java.nio.*;
import java.security.MessageDigest;
import java.util.*;

/** A single worker-owned, local, timestamped AVC/AAC composition. */
final class StudioVideoComposer implements Closeable {
 static final int INPUT_CHUNK=256*1024, OUTPUT_CHUNK=128*1024, CAP=64*1024*1024;
 static final int RATE=48000,FPS=24,MAX_FRAMES=4320;
 private static final long CODEC_WAIT=15000,RESERVE=64L*1024*1024;
 interface Cancel { boolean cancelled(); }
 static final class Meta {
  final String jobId,attemptId,snapshotHash,format;
  final int width,height,frameCount,channels,audioFrames;
  Meta(String json,String id)throws Exception {
   JSONObject j=new JSONObject(json);exact(j,"jobId","attemptId","snapshotHash","width","height","fps","frameCount","sampleRate","channels","audioFrames","format");
   jobId=uuid(j.getString("jobId"));attemptId=uuid(j.getString("attemptId"));snapshotHash=sha(j.getString("snapshotHash"));format=j.getString("format");
   width=integer(j,"width");height=integer(j,"height");frameCount=integer(j,"frameCount");channels=integer(j,"channels");audioFrames=integer(j,"audioFrames");
   if(!id.equals(attemptId)||jobId.equals(attemptId)||!"mp4-avc-aac".equals(format)||!dimensions(width,height)||integer(j,"fps")!=FPS||integer(j,"sampleRate")!=RATE||frameCount<24||frameCount>MAX_FRAMES||frameCount%24!=0||(channels!=1&&channels!=2)||audioFrames!=frameCount*2000)throw new IOException("profile");
  }
 }
 static final class CopyMeta {
  final String jobId,sha256,format;final int bytes,width,height,frameCount,durationMs;
  CopyMeta(String json)throws Exception{
   JSONObject j=new JSONObject(json);exact(j,"jobId","format","bytes","sha256","width","height","frameCount","durationMs");
   jobId=uuid(j.getString("jobId"));sha256=sha(j.getString("sha256"));format=j.getString("format");
   bytes=integer(j,"bytes");width=integer(j,"width");height=integer(j,"height");frameCount=integer(j,"frameCount");durationMs=integer(j,"durationMs");
   if(!"mp4-avc-aac".equals(format)||bytes<32||bytes>CAP||!dimensions(width,height)||frameCount<24||frameCount>MAX_FRAMES||frameCount%24!=0||Math.abs(durationMs-frameCount*1000/FPS)>125)throw new IOException("copy profile");
  }
 }
 static boolean dimensions(int w,int h){return w==1280&&h==720||w==1920&&h==1080;}
 static String uuid(String id)throws IOException{if(id==null||!id.matches("[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}"))throw new IOException("id");return id;}
 static String sha(String value)throws IOException{if(value==null||!value.matches("[a-f0-9]{64}"))throw new IOException("hash");return value;}
 static void exact(JSONObject j,String... names)throws IOException{HashSet<String> allowed=new HashSet<>(Arrays.asList(names));if(j.length()!=allowed.size())throw new IOException("fields");Iterator<String> keys=j.keys();while(keys.hasNext())if(!allowed.contains(keys.next()))throw new IOException("fields");}
 static int integer(JSONObject j,String key)throws Exception{Object v=j.get(key);if(!(v instanceof Number)||((Number)v).doubleValue()!=((Number)v).intValue())throw new IOException("integer");return ((Number)v).intValue();}
 static File staging(File cache,String prefix)throws IOException{if(cache.getUsableSpace()<CAP+RESERVE)throw new IOException("space");return File.createTempFile(prefix,".pending",cache);}
 static void check(Cancel cancel)throws IOException{if(cancel.cancelled())throw new IOException("cancelled");}
 private final Meta m;private final File file;private final Cancel cancel;
 private MediaCodec video,audio;private MediaMuxer mux;private InputGl gl;private Surface surface;
 private final ByteBuffer frame;
 private int frameOffset=0,nextFrame=0,audioOffset=0,videoTrack=-1,audioTrack=-1,videoPackets=0;
 private long outputBytes=0,queuedBytes=0,lastVideoPts=-1,lastAudioPts=-1;
 private boolean started=false,videoEos=false,audioEos=false,closed=false;
 private static final class Packet {final boolean video;final byte[] data;final long pts;final int flags;Packet(boolean v,byte[] b,long p,int f){video=v;data=b;pts=p;flags=f;}}
 private final ArrayDeque<Packet> pending=new ArrayDeque<>();
 StudioVideoComposer(Meta meta,File target,Cancel token)throws Exception{
  m=meta;file=target;cancel=token;frame=ByteBuffer.allocateDirect(m.width*m.height*4);
  try{
   check(cancel);
   MediaFormat vf=MediaFormat.createVideoFormat("video/avc",m.width,m.height);
   vf.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
   vf.setInteger(MediaFormat.KEY_BIT_RATE,m.width==1280?2_000_000:4_000_000);
   vf.setInteger(MediaFormat.KEY_FRAME_RATE,FPS);vf.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
   vf.setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
   if(Build.VERSION.SDK_INT>=29)vf.setInteger(MediaFormat.KEY_MAX_B_FRAMES,0);
   video=MediaCodec.createEncoderByType("video/avc");video.configure(vf,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);surface=video.createInputSurface();video.start();
   MediaFormat af=MediaFormat.createAudioFormat("audio/mp4a-latm",RATE,m.channels);
   af.setInteger(MediaFormat.KEY_AAC_PROFILE,MediaCodecInfo.CodecProfileLevel.AACObjectLC);af.setInteger(MediaFormat.KEY_BIT_RATE,m.channels==1?96000:128000);
   audio=MediaCodec.createEncoderByType("audio/mp4a-latm");audio.configure(af,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);audio.start();
   mux=new MediaMuxer(file.getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
   gl=new InputGl(surface,m.width,m.height);
  }catch(Exception e){close();throw e;}
 }
 int writeFrame(int index,int offset,byte[] data)throws Exception{
  check(cancel);
  if(index!=nextFrame||index>=m.frameCount||offset!=frameOffset||data.length<1||data.length>INPUT_CHUNK||offset+data.length>frame.capacity()||audioOffset!=index*2000*m.channels*2)throw new IOException("frame sequence");
  frame.put(data);frameOffset+=data.length;
  if(frameOffset==frame.capacity()){
   frame.flip();drain(false);gl.draw(frame,index*1_000_000_000L/FPS);frame.clear();nextFrame++;frameOffset=0;drain(false);
   return frame.capacity();
  }
  return frameOffset;
 }
 int writeAudio(int offset,byte[] data)throws Exception{
  check(cancel);int align=m.channels*2;
  if(offset!=audioOffset||data.length<align||data.length>INPUT_CHUNK||data.length%align!=0||offset+data.length>m.audioFrames*align||nextFrame==0||offset+data.length>nextFrame*2000*align)throw new IOException("audio sequence");
  int pos=0;while(pos<data.length){check(cancel);int input=availableAudio();ByteBuffer b=audio.getInputBuffer(input);if(b==null)throw new IOException("audio input");b.clear();
   int n=Math.min(data.length-pos,b.remaining());n-=n%align;if(n<=0)throw new IOException("audio capacity");b.put(data,pos,n);
   long pts=(long)(audioOffset/align)*1_000_000L/RATE;audio.queueInputBuffer(input,0,n,pts,0);pos+=n;audioOffset+=n;drain(false);
  }return audioOffset;
 }
 private int availableAudio()throws Exception{long end=SystemClock.elapsedRealtime()+CODEC_WAIT;while(SystemClock.elapsedRealtime()<end){check(cancel);int index=audio.dequeueInputBuffer(10000);if(index>=0)return index;drain(false);}throw new IOException("audio timeout");}
 private boolean drainOne(boolean v,long wait)throws Exception{
  MediaCodec c=v?video:audio;MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();int index=c.dequeueOutputBuffer(info,wait);
  if(index==MediaCodec.INFO_TRY_AGAIN_LATER)return false;
  if(index==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
   if(v?videoTrack!=-1:audioTrack!=-1)throw new IOException("format repeat");
   int track=mux.addTrack(c.getOutputFormat());if(v)videoTrack=track;else audioTrack=track;
   if(videoTrack>=0&&audioTrack>=0){mux.start();started=true;while(!pending.isEmpty()){Packet p=pending.removeFirst();writePacket(p.video,ByteBuffer.wrap(p.data),p.data.length,p.pts,p.flags);Arrays.fill(p.data,(byte)0);}queuedBytes=0;}
   return true;
  }
  if(index<0)return true;
  try{
   if((info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0&&info.size>0){
    ByteBuffer out=c.getOutputBuffer(index);if(out==null||info.offset<0||info.size>out.capacity()-info.offset)throw new IOException("encoded packet");
    outputBytes+=info.size;if(outputBytes>CAP)throw new IOException("output limit");
    if(info.presentationTimeUs<0||(v?lastVideoPts:lastAudioPts)>=info.presentationTimeUs)throw new IOException("PTS");
    if(v){lastVideoPts=info.presentationTimeUs;videoPackets++;}else lastAudioPts=info.presentationTimeUs;
    out.position(info.offset);out.limit(info.offset+info.size);ByteBuffer slice=out.slice();int flags=info.flags&~MediaCodec.BUFFER_FLAG_END_OF_STREAM;
    if(started)writePacket(v,slice,info.size,info.presentationTimeUs,flags);
    else{
     if(queuedBytes+info.size>4*1024*1024||pending.size()>=128)throw new IOException("mux formats delayed");
     byte[] b=new byte[info.size];slice.get(b);queuedBytes+=b.length;pending.addLast(new Packet(v,b,info.presentationTimeUs,flags));
    }
   }
   if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0){if(v)videoEos=true;else audioEos=true;}
  }finally{c.releaseOutputBuffer(index,false);}
  return true;
 }
 private void writePacket(boolean v,ByteBuffer data,int size,long pts,int flags){MediaCodec.BufferInfo bi=new MediaCodec.BufferInfo();bi.set(0,size,pts,flags);mux.writeSampleData(v?videoTrack:audioTrack,data,bi);}
 private void drain(boolean wait)throws Exception{for(int i=0;i<128;i++){check(cancel);boolean progress=false;if(!videoEos)progress|=drainOne(true,wait?5000:0);if(!audioEos)progress|=drainOne(false,wait?5000:0);if(!progress)return;}}
 JSONObject finish()throws Exception{
  check(cancel);if(nextFrame!=m.frameCount||audioOffset!=m.audioFrames*m.channels*2||frameOffset!=0)throw new IOException("incomplete");
  video.signalEndOfInputStream();int i=availableAudio();audio.queueInputBuffer(i,0,0,(long)m.audioFrames*1_000_000/RATE,MediaCodec.BUFFER_FLAG_END_OF_STREAM);
  long end=SystemClock.elapsedRealtime()+CODEC_WAIT;
  while(!videoEos||!audioEos){check(cancel);if(SystemClock.elapsedRealtime()>end)throw new IOException("EOS timeout");drain(true);}
  if(!started||videoPackets!=m.frameCount)throw new IOException("incomplete video");
  mux.stop();started=false;close();check(cancel);
  JSONObject result=probe(file,m.width,m.height,m.frameCount,m.channels,cancel);
  result.put("format",m.format);result.put("width",m.width);result.put("height",m.height);result.put("frameCount",m.frameCount);result.put("durationMs",m.frameCount*1000/FPS);result.put("bytes",file.length());result.put("sha256",digest(file,cancel));return result;
 }
 @Override public void close(){if(closed)return;closed=true;
  while(!pending.isEmpty())Arrays.fill(pending.removeFirst().data,(byte)0);
  if(gl!=null)try{gl.close();}catch(Exception ignored){}
  if(surface!=null)try{surface.release();}catch(Exception ignored){}
  if(video!=null){try{video.stop();}catch(Exception ignored){}try{video.release();}catch(Exception ignored){}}
  if(audio!=null){try{audio.stop();}catch(Exception ignored){}try{audio.release();}catch(Exception ignored){}}
  if(mux!=null){try{if(started)mux.stop();}catch(Exception ignored){}try{mux.release();}catch(Exception ignored){}}
 }
 static String digest(File f,Cancel cancel)throws Exception{MessageDigest d=MessageDigest.getInstance("SHA-256");try(InputStream in=new FileInputStream(f)){byte[] b=new byte[32768];int n;while((n=in.read(b))!=-1){check(cancel);d.update(b,0,n);}}StringBuilder hex=new StringBuilder(64);for(byte b:d.digest())hex.append(String.format(Locale.ROOT,"%02x",b&255));return hex.toString();}

 /** Observe actual decoded tracks, not renderer MIME or just container magic. */
 static JSONObject probe(File f,int width,int height,int wantedFrames,int wantedChannels,Cancel cancel)throws Exception{
  if(f.length()<32||f.length()>CAP)throw new IOException("size");
  try(RandomAccessFile magic=new RandomAccessFile(f,"r")){magic.seek(4);if(magic.readInt()!=0x66747970)throw new IOException("container");}
  MediaExtractor ext=new MediaExtractor();int vt=-1,at=-1,channels=0;
  try{ext.setDataSource(f.getPath());if(ext.getTrackCount()!=2)throw new IOException("tracks");
   for(int i=0;i<2;i++){MediaFormat t=ext.getTrackFormat(i);String mime=t.getString(MediaFormat.KEY_MIME);
    if("video/avc".equals(mime)&&vt==-1){if(t.getInteger(MediaFormat.KEY_WIDTH)!=width||t.getInteger(MediaFormat.KEY_HEIGHT)!=height)throw new IOException("resolution");vt=i;}
    else if("audio/mp4a-latm".equals(mime)&&at==-1){channels=t.getInteger(MediaFormat.KEY_CHANNEL_COUNT);if(t.getInteger(MediaFormat.KEY_SAMPLE_RATE)!=RATE||(channels!=1&&channels!=2)||(wantedChannels!=0&&wantedChannels!=channels))throw new IOException("audio profile");at=i;}
    else throw new IOException("codec");
   }
  }finally{ext.release();}
  if(vt<0||at<0)throw new IOException("codec");
  Decode video=decodeTrack(f,vt,true,width,height,channels,wantedFrames,cancel),audio=decodeTrack(f,at,false,width,height,channels,wantedFrames,cancel);
  long durationUs=(long)wantedFrames*1_000_000/FPS;
  if(video.frames!=wantedFrames||video.first<0||video.first>100000||Math.abs(video.last-(durationUs-1_000_000/FPS))>125000||Math.abs(audio.frames-wantedFrames*2000L)>2048||audio.first<0||audio.first>100000||Math.abs(audio.last-durationUs)>125000)throw new IOException("decoded timing");
  JSONObject r=new JSONObject();r.put("videoDecodedFrames",video.frames);r.put("audioDecodedFrames",audio.frames);r.put("videoFirstPtsUs",video.first);r.put("videoLastPtsUs",video.last);r.put("audioFirstPtsUs",audio.first);r.put("audioLastPtsUs",audio.last);r.put("audioPeak",audio.peak);r.put("audioRms",Math.sqrt(audio.energy/Math.max(1,audio.frames*channels)));return r;
 }
 /** Independently decode a user-selected source clip before exposing its original bytes. */
 static void probeClip(File f,String mime,Cancel cancel)throws Exception{
  if(f.length()<16||f.length()>50L*1024*1024||!("video/mp4".equals(mime)||"video/webm".equals(mime)))throw new IOException("clip size");
  MediaExtractor e=new MediaExtractor();int vt=-1,at=-1,w=0,h=0,ch=0,frames=0;long first=-1,last=-1;
  try{e.setDataSource(f.getPath());if(e.getTrackCount()<1||e.getTrackCount()>2)throw new IOException("clip tracks");
   for(int i=0;i<e.getTrackCount();i++){MediaFormat t=e.getTrackFormat(i);String type=t.getString(MediaFormat.KEY_MIME);
    if(("video/mp4".equals(mime)?"video/avc":"video/x-vnd.on2.vp8").equals(type)&&vt<0){
     vt=i;w=t.getInteger(MediaFormat.KEY_WIDTH);h=t.getInteger(MediaFormat.KEY_HEIGHT);
     if(w<320||h<180||w>1280||h>720||w*9!=h*16||w%2!=0||h%2!=0)throw new IOException("clip resolution");
    }else if(("video/mp4".equals(mime)?"audio/mp4a-latm":"audio/opus").equals(type)&&at<0){
     at=i;ch=t.getInteger(MediaFormat.KEY_CHANNEL_COUNT);if(t.getInteger(MediaFormat.KEY_SAMPLE_RATE)!=48000||(ch!=1&&ch!=2))throw new IOException("clip audio profile");
    }else throw new IOException("clip codec");
   }
   if(vt<0)throw new IOException("clip missing video");e.selectTrack(vt);
   while(e.getSampleTrackIndex()!=-1){check(cancel);long pts=e.getSampleTime();if(pts<0||pts<=last||pts>180_000_000L||++frames>4320)throw new IOException("clip sample order");
    if(first<0)first=pts;if(Math.abs((pts-first)-(frames-1)*1_000_000L/FPS)>85000)throw new IOException("clip frame timing");last=pts;if(!e.advance())break;}
  }finally{e.release();}
  if(BuildConfig.DEBUG&&BuildConfig.FIXTURE)android.util.Log.i("PlanejaClipQA","video-track frames="+frames+" firstUs="+first+" lastUs="+last+" hasAudio="+(at>=0));if(frames<24||first>100000)throw new IOException("clip duration");
  if(BuildConfig.DEBUG&&BuildConfig.FIXTURE)android.util.Log.i("PlanejaClipQA","decode-video-start");Decode v=decodeTrack(f,vt,true,w,h,ch,frames,cancel);if(BuildConfig.DEBUG&&BuildConfig.FIXTURE)android.util.Log.i("PlanejaClipQA","video-decoded frames="+v.frames+" firstUs="+v.first+" lastUs="+v.last);
  if(v.frames!=frames||v.first<0||Math.abs(v.first-first)>85000||Math.abs(v.last-last)>85000)throw new IOException("clip decoded timing");
  if(at>=0){if(BuildConfig.DEBUG&&BuildConfig.FIXTURE)android.util.Log.i("PlanejaClipQA","decode-audio-start");Decode a=decodeTrack(f,at,false,w,h,ch,frames,cancel);if(BuildConfig.DEBUG&&BuildConfig.FIXTURE)android.util.Log.i("PlanejaClipQA","audio-decoded frames="+a.frames+" firstUs="+a.first+" lastUs="+a.last);if(a.first<0||a.first>100000||Math.abs(a.frames-frames*2000L)>2048)throw new IOException("clip audio timing");}
 }
 private static final class Decode{long frames=0,first=-1,last=-1;double peak=0,energy=0;}
 private static Decode decodeTrack(File file,int track,boolean video,int width,int height,int channels,int wantedFrames,Cancel cancel)throws Exception{
  MediaExtractor e=new MediaExtractor();MediaCodec decoder=null;Decode r=new Decode();
  try{
   e.setDataSource(file.getPath());MediaFormat format=e.getTrackFormat(track);e.selectTrack(track);
   if(video)format.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
   decoder=MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));decoder.configure(format,null,null,0);decoder.start();
   boolean inputEos=false,outputEos=false;int pcmEncoding=2;MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
   long end=SystemClock.elapsedRealtime()+60000+2L*wantedFrames*1000/FPS, lastProgress=SystemClock.elapsedRealtime(),lastInput=-1;
   while(!outputEos){
    check(cancel);long now=SystemClock.elapsedRealtime();if(now>end||now-lastProgress>CODEC_WAIT)throw new IOException("decode timeout");
    if(!inputEos){int ix=decoder.dequeueInputBuffer(5000);if(ix>=0){ByteBuffer input=decoder.getInputBuffer(ix);if(input==null)throw new IOException("decoder input");input.clear();int n=e.readSampleData(input,0);if(n<0){decoder.queueInputBuffer(ix,0,0,Math.max(0,lastInput),MediaCodec.BUFFER_FLAG_END_OF_STREAM);inputEos=true;}else{long pts=e.getSampleTime();if(BuildConfig.DEBUG&&BuildConfig.FIXTURE&&lastInput<0)android.util.Log.i("PlanejaClipQA","first-input video="+video+" ptsUs="+pts+" bytes="+n);if(BuildConfig.DEBUG&&BuildConfig.FIXTURE&&pts<0)android.util.Log.i("PlanejaClipQA","negative-input-pts video="+video+" ptsUs="+pts);if(pts<0||lastInput>=pts||n>input.capacity())throw new IOException("sample order");lastInput=pts;decoder.queueInputBuffer(ix,0,n,pts,0);e.advance();}lastProgress=now;}}
    int ix=decoder.dequeueOutputBuffer(info,5000);
    if(ix==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){MediaFormat out=decoder.getOutputFormat();if(video){int visibleW=out.getInteger(MediaFormat.KEY_WIDTH),visibleH=out.getInteger(MediaFormat.KEY_HEIGHT);if(out.containsKey("crop-left")&&out.containsKey("crop-right")&&out.containsKey("crop-top")&&out.containsKey("crop-bottom")){visibleW=out.getInteger("crop-right")-out.getInteger("crop-left")+1;visibleH=out.getInteger("crop-bottom")-out.getInteger("crop-top")+1;}if(visibleW!=width||visibleH!=height)throw new IOException("decoded size");}else{if(out.getInteger(MediaFormat.KEY_SAMPLE_RATE)!=RATE||out.getInteger(MediaFormat.KEY_CHANNEL_COUNT)!=channels)throw new IOException("decoded audio format");pcmEncoding=out.containsKey(MediaFormat.KEY_PCM_ENCODING)?out.getInteger(MediaFormat.KEY_PCM_ENCODING):2;if(pcmEncoding!=2&&pcmEncoding!=4)throw new IOException("decoded PCM");}lastProgress=now;}
    else if(ix>=0){try{
     if(info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
      if(BuildConfig.DEBUG&&BuildConfig.FIXTURE&&r.first<0)android.util.Log.i("PlanejaClipQA","first-output video="+video+" ptsUs="+info.presentationTimeUs+" size="+info.size);if(BuildConfig.DEBUG&&BuildConfig.FIXTURE&&info.presentationTimeUs<0)android.util.Log.i("PlanejaClipQA","negative-decoded-pts video="+video+" ptsUs="+info.presentationTimeUs);if(info.presentationTimeUs<0||r.last>=info.presentationTimeUs)throw new IOException("decoded PTS");if(r.first<0)r.first=info.presentationTimeUs;r.last=info.presentationTimeUs;
      if(video){r.frames++;if(r.frames>wantedFrames)throw new IOException("extra frames");}
      else{int sampleBytes=pcmEncoding==4?4:2,align=channels*sampleBytes;if(info.size%align!=0)throw new IOException("decoded PCM length");ByteBuffer out=decoder.getOutputBuffer(ix);if(out==null||info.offset<0||info.size>out.capacity()-info.offset)throw new IOException("decoder output");out.position(info.offset);out.limit(info.offset+info.size);out.order(ByteOrder.nativeOrder());while(out.remaining()>=sampleBytes){double v=pcmEncoding==4?out.getFloat():out.getShort()/32768.0;if(!Double.isFinite(v)||Math.abs(v)>1.001)throw new IOException("decoded PCM amplitude");r.peak=Math.max(r.peak,Math.abs(v));r.energy+=v*v;}r.frames+=info.size/align;if(r.frames>wantedFrames*2000L+2048)throw new IOException("extra audio");}
     }
     if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0)outputEos=true;lastProgress=now;
    }finally{decoder.releaseOutputBuffer(ix,false);}}
   }
   return r;
  }finally{if(decoder!=null){try{decoder.stop();}catch(Exception ignored){}try{decoder.release();}catch(Exception ignored){}}e.release();}
 }

 private static final class InputGl implements Closeable {
  EGLDisplay display=EGL14.EGL_NO_DISPLAY;EGLContext context=EGL14.EGL_NO_CONTEXT;EGLSurface window=EGL14.EGL_NO_SURFACE;
  int program=0,texture=0,position,uv,sampler;final int w,h;
  final FloatBuffer vertices=floats(-1,-1,1,-1,-1,1,1,1),tex=floats(0,1,1,1,0,0,1,0);
  static FloatBuffer floats(float... v){FloatBuffer f=ByteBuffer.allocateDirect(v.length*4).order(ByteOrder.nativeOrder()).asFloatBuffer();f.put(v).position(0);return f;}
  InputGl(Surface surface,int width,int height)throws Exception{w=width;h=height;
   try{
    display=EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);if(display==EGL14.EGL_NO_DISPLAY||!EGL14.eglInitialize(display,new int[2],0,new int[2],0))throw new IOException("EGL init");
    int[] attrs={EGL14.EGL_RED_SIZE,8,EGL14.EGL_GREEN_SIZE,8,EGL14.EGL_BLUE_SIZE,8,EGL14.EGL_ALPHA_SIZE,8,EGL14.EGL_RENDERABLE_TYPE,EGL14.EGL_OPENGL_ES2_BIT,0x3142,1,EGL14.EGL_NONE};
    EGLConfig[] configs=new EGLConfig[1];int[] n=new int[1];if(!EGL14.eglChooseConfig(display,attrs,0,configs,0,1,n,0)||n[0]!=1)throw new IOException("EGL config");
    context=EGL14.eglCreateContext(display,configs[0],EGL14.EGL_NO_CONTEXT,new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION,2,EGL14.EGL_NONE},0);
    window=EGL14.eglCreateWindowSurface(display,configs[0],surface,new int[]{EGL14.EGL_NONE},0);if(context==EGL14.EGL_NO_CONTEXT||window==EGL14.EGL_NO_SURFACE||!EGL14.eglMakeCurrent(display,window,window,context))throw new IOException("EGL surface");
    int vs=shader(GLES20.GL_VERTEX_SHADER,"attribute vec2 pos;attribute vec2 uv;varying vec2 t;void main(){gl_Position=vec4(pos,0.,1.);t=uv;}");
    int fs=shader(GLES20.GL_FRAGMENT_SHADER,"precision mediump float;varying vec2 t;uniform sampler2D image;void main(){gl_FragColor=texture2D(image,t);}");
    program=GLES20.glCreateProgram();GLES20.glAttachShader(program,vs);GLES20.glAttachShader(program,fs);GLES20.glLinkProgram(program);GLES20.glDeleteShader(vs);GLES20.glDeleteShader(fs);
    int[] ok=new int[1];GLES20.glGetProgramiv(program,GLES20.GL_LINK_STATUS,ok,0);if(ok[0]!=GLES20.GL_TRUE)throw new IOException("shader");
    position=GLES20.glGetAttribLocation(program,"pos");uv=GLES20.glGetAttribLocation(program,"uv");sampler=GLES20.glGetUniformLocation(program,"image");
    int[] textures=new int[1];GLES20.glGenTextures(1,textures,0);texture=textures[0];GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,texture);GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR);GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR);GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_S,GLES20.GL_CLAMP_TO_EDGE);GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_T,GLES20.GL_CLAMP_TO_EDGE);GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D,0,GLES20.GL_RGBA,w,h,0,GLES20.GL_RGBA,GLES20.GL_UNSIGNED_BYTE,null);checkGl();
   }catch(Exception ex){close();throw ex;}
  }
  static int shader(int type,String source)throws IOException{int id=GLES20.glCreateShader(type);GLES20.glShaderSource(id,source);GLES20.glCompileShader(id);int[] ok=new int[1];GLES20.glGetShaderiv(id,GLES20.GL_COMPILE_STATUS,ok,0);if(ok[0]!=GLES20.GL_TRUE){GLES20.glDeleteShader(id);throw new IOException("shader");}return id;}
  static void checkGl()throws IOException{if(GLES20.glGetError()!=GLES20.GL_NO_ERROR)throw new IOException("GL");}
  void draw(ByteBuffer rgba,long nanos)throws Exception{
   GLES20.glViewport(0,0,w,h);GLES20.glUseProgram(program);GLES20.glActiveTexture(GLES20.GL_TEXTURE0);GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,texture);GLES20.glTexSubImage2D(GLES20.GL_TEXTURE_2D,0,0,0,w,h,GLES20.GL_RGBA,GLES20.GL_UNSIGNED_BYTE,rgba);
   GLES20.glUniform1i(sampler,0);vertices.position(0);tex.position(0);GLES20.glEnableVertexAttribArray(position);GLES20.glEnableVertexAttribArray(uv);GLES20.glVertexAttribPointer(position,2,GLES20.GL_FLOAT,false,0,vertices);GLES20.glVertexAttribPointer(uv,2,GLES20.GL_FLOAT,false,0,tex);GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP,0,4);checkGl();
   if(!EGLExt.eglPresentationTimeANDROID(display,window,nanos)||!EGL14.eglSwapBuffers(display,window))throw new IOException("presentation");
  }
  public void close(){if(display==EGL14.EGL_NO_DISPLAY)return;try{if(context!=EGL14.EGL_NO_CONTEXT&&window!=EGL14.EGL_NO_SURFACE){EGL14.eglMakeCurrent(display,window,window,context);if(texture!=0)GLES20.glDeleteTextures(1,new int[]{texture},0);if(program!=0)GLES20.glDeleteProgram(program);}EGL14.eglMakeCurrent(display,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_CONTEXT);if(window!=EGL14.EGL_NO_SURFACE)EGL14.eglDestroySurface(display,window);if(context!=EGL14.EGL_NO_CONTEXT)EGL14.eglDestroyContext(display,context);EGL14.eglReleaseThread();EGL14.eglTerminate(display);}finally{display=EGL14.EGL_NO_DISPLAY;}}
 }
}
