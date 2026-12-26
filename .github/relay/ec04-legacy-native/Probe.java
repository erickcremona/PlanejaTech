package br.com.planeja.legacyvideolab;

import android.app.Activity;
import android.os.Bundle;
import android.os.Build;
import android.os.SystemClock;
import android.view.Surface;
import android.widget.TextView;
import android.media.*;
import android.opengl.*;
import android.graphics.Rect;
import android.util.Log;
import org.json.JSONObject;
import java.io.*;
import java.nio.*;
import java.security.MessageDigest;

/** Standalone synthetic-only media feasibility experiment. No product data, bridge, or network. */
public final class Probe extends Activity {
 static final int W=640,H=360,FPS=24,CAP=16*1024*1024;
 static final String TAG="EC04LegacyNative";
 volatile boolean cancelled;
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  int seconds=getIntent().getIntExtra("seconds",0);
  TextView text=new TextView(this);text.setText("EC04 silent native test "+seconds+"s");text.setTextSize(24);setContentView(text);
  if(seconds!=1&&seconds!=2&&seconds!=4&&seconds!=60){Log.e(TAG,"EC04_FAIL unsupported duration");finish();return;}
  new Thread(()->run(seconds,text),"legacy-silent-diagnostic").start();
 }
 @Override protected void onDestroy(){cancelled=true;super.onDestroy();}
 private void check(long deadline)throws IOException{if(cancelled||SystemClock.elapsedRealtime()>deadline)throw new IOException("cancel or deadline");}
 private void run(int seconds,TextView text){
  final int n=seconds*FPS;File partial=new File(getFilesDir(),"probe-"+seconds+".pending"),result=new File(getFilesDir(),"probe-"+seconds+".mp4");
  long started=SystemClock.elapsedRealtime(),deadline=started+Math.max(60_000,seconds*6_000L);
  try{
   if(partial.exists()||result.exists())throw new IOException("already attempted");
   if(getFilesDir().getUsableSpace()<CAP+64L*1024*1024)throw new IOException("space");
   String encoder=encode(partial,n,deadline),decoder=verifyNative(partial,n,deadline);
   long bytes=partial.length();if(bytes<32||bytes>CAP)throw new IOException("bytes");
   String sha=digest(partial);if(!partial.renameTo(result))throw new IOException("stage promotion");
   JSONObject receipt=new JSONObject().put("seconds",seconds).put("frames",n).put("bytes",bytes).put("sha256",sha)
    .put("width",W).put("height",H).put("fps",FPS).put("videoTracks",1).put("audioTracks",0)
    .put("codec","video/avc").put("encoder",encoder).put("decoder",decoder).put("nativeDecodedMarkerCount",n)
    .put("elapsedMs",SystemClock.elapsedRealtime()-started).put("status","native-qualified");
   Log.i(TAG,"EC04_RESULT "+receipt);runOnUiThread(()->text.setText("Native codec/decoder qualified: "+seconds+"s; awaiting independent host verification"));
  }catch(Exception error){partial.delete();Log.e(TAG,"EC04_FAIL "+seconds+" "+error.toString());runOnUiThread(()->text.setText("Diagnostic failed: "+seconds+"s"));}
 }
 static long pts(int index){return index*1_000_000L/FPS;}
 static void precise(long actual,int index,long tol)throws IOException{if(index<0||actual<0||Math.abs(actual-pts(index))>tol)throw new IOException("PTS divergence index="+index+" actual="+actual+" expected="+pts(index));}

 /** White/black 11-bit frame-index marker; independent decoder reads every frame's marker.
  *  Fixed geometry with color change by second; generated locally, no external media. */
 static void paint(ByteBuffer rgba,int index){
  IntBuffer out=rgba.asIntBuffer();int bg=(index/FPS)%2==0?0x32649AFF:0xAA6540FF;
  for(int y=0;y<H;y++)for(int x=0;x<W;x++){
   int bit=(x-40)/48;boolean mark=y>=24&&y<104&&x>=40&&x<40+11*48;
   out.put(mark?(((index>>bit)&1)!=0?0xFFFFFFFF:0x000000FF):bg);
  }
  rgba.position(0);
 }
 private String encode(File file,int n,long deadline)throws Exception{
  MediaCodec encoder=null;MediaMuxer mux=null;Surface surface=null;InputGl gl=null;
  final EncodeState state=new EncodeState(n);
  try{
   MediaFormat f=MediaFormat.createVideoFormat("video/avc",W,H);f.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
   f.setInteger(MediaFormat.KEY_BIT_RATE,1_200_000);f.setInteger(MediaFormat.KEY_FRAME_RATE,FPS);f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
   f.setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);if(Build.VERSION.SDK_INT>=29)f.setInteger(MediaFormat.KEY_MAX_B_FRAMES,0);
   encoder=MediaCodec.createEncoderByType("video/avc");String name=encoder.getName();encoder.configure(f,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
   surface=encoder.createInputSurface();encoder.start();mux=new MediaMuxer(file.getAbsolutePath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
   gl=new InputGl(surface,W,H);ByteBuffer rgba=ByteBuffer.allocateDirect(W*H*4);
   for(int i=0;i<n;i++){
    check(deadline);drain(encoder,mux,state,false,deadline);paint(rgba,i);
    gl.draw(rgba,i*1_000_000_000L/FPS);drain(encoder,mux,state,false,deadline);
    if(state.eos)throw new IOException("early EOS");
   }
   encoder.signalEndOfInputStream();while(!state.eos){check(deadline);drain(encoder,mux,state,true,deadline);}
   if(state.frames!=n||state.track<0)throw new IOException("encoded frame count "+state.frames);
   mux.stop();state.stopped=true;return name;
  }finally{
   if(gl!=null)try{gl.close();}catch(Exception ignored){}
   if(encoder!=null){try{encoder.stop();}catch(Exception ignored){}try{encoder.release();}catch(Exception ignored){}}
   if(surface!=null)surface.release();
   if(mux!=null){if(state.track>=0&&!state.stopped)try{mux.stop();}catch(Exception ignored){}try{mux.release();}catch(Exception ignored){}}
  }
 }
 static final class EncodeState{final int n;int track=-1,frames=0;long bytes=0;boolean eos,stopped;EncodeState(int n){this.n=n;}}
 private void drain(MediaCodec encoder,MediaMuxer mux,EncodeState state,boolean wait,long deadline)throws Exception{
  MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
  for(int j=0;j<128&&!state.eos;j++){
   check(deadline);int ix=encoder.dequeueOutputBuffer(info,wait?10_000:0);
   if(ix==MediaCodec.INFO_TRY_AGAIN_LATER)return;
   if(ix==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){if(state.track>=0)throw new IOException("duplicate format");MediaFormat f=encoder.getOutputFormat();
    if(!"video/avc".equals(f.getString(MediaFormat.KEY_MIME)))throw new IOException("wrong encoder format");
    state.track=mux.addTrack(f);mux.start();continue;
   }
   if(ix<0)continue;
   try{
    if((info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0&&info.size>0){
     if(state.track<0||state.frames>=state.n)throw new IOException("encoded extra frame/track");
     precise(info.presentationTimeUs,state.frames,2);
     ByteBuffer b=encoder.getOutputBuffer(ix);if(b==null||info.offset<0||info.size>b.capacity()-info.offset)throw new IOException("output bounds");
     state.bytes+=info.size;if(state.bytes>CAP)throw new IOException("encoded cap");
     b.position(info.offset);b.limit(info.offset+info.size);mux.writeSampleData(state.track,b,info);state.frames++;
    }
    if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0)state.eos=true;
   }finally{encoder.releaseOutputBuffer(ix,false);}
  }
 }
 private String verifyNative(File file,int n,long deadline)throws Exception{
  MediaExtractor extractor=new MediaExtractor();MediaCodec decoder=null;
  try{
   extractor.setDataSource(file.getAbsolutePath());
   if(extractor.getTrackCount()!=1)throw new IOException("not exactly one video track");
   MediaFormat f=extractor.getTrackFormat(0);
   if(!"video/avc".equals(f.getString(MediaFormat.KEY_MIME))||f.getInteger(MediaFormat.KEY_WIDTH)!=W||f.getInteger(MediaFormat.KEY_HEIGHT)!=H)throw new IOException("track profile");
   if(!f.containsKey(MediaFormat.KEY_DURATION)||Math.abs(f.getLong(MediaFormat.KEY_DURATION)-pts(n))>1_000_000/FPS+100)throw new IOException("track duration");
   extractor.selectTrack(0);decoder=MediaCodec.createDecoderByType("video/avc");String name=decoder.getName();
   decoder.configure(f,null,null,0);decoder.start();
   boolean inputEos=false,outputEos=false;int in=0,out=0;MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
   while(!outputEos){
    check(deadline);
    if(!inputEos){int ix=decoder.dequeueInputBuffer(5_000);if(ix>=0){
     ByteBuffer b=decoder.getInputBuffer(ix);if(b==null)throw new IOException("decoder input");b.clear();int size=extractor.readSampleData(b,0);
     if(size<0){decoder.queueInputBuffer(ix,0,0,pts(n),MediaCodec.BUFFER_FLAG_END_OF_STREAM);inputEos=true;}
     else{if(in>=n||size>b.capacity())throw new IOException("extra input");long t=extractor.getSampleTime();precise(t,in,100);decoder.queueInputBuffer(ix,0,size,t,0);in++;extractor.advance();}
    }}
    int ix=decoder.dequeueOutputBuffer(info,5_000);
    if(ix>=0){try{
     if(info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
      if(out>=n)throw new IOException("extra decoded frame");precise(info.presentationTimeUs,out,100);
      Image image=decoder.getOutputImage(ix);if(image==null)throw new IOException("native decoded image unavailable");
      try{checkMarker(image,out);}finally{image.close();}
      out++;
     }
     outputEos=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
    }finally{decoder.releaseOutputBuffer(ix,false);}}
   }
   if(in!=n||out!=n)throw new IOException("native input/output count "+in+"/"+out);return name;
  }finally{if(decoder!=null){try{decoder.stop();}catch(Exception ignored){}try{decoder.release();}catch(Exception ignored){}}extractor.release();}
 }
 static void checkMarker(Image img,int frame)throws IOException{
  Rect crop=img.getCropRect();if(crop.width()!=W||crop.height()!=H)throw new IOException("decoded crop");
  Image.Plane[] planes=img.getPlanes();if(planes.length<1)throw new IOException("decoded planes");
  Image.Plane y=planes[0];ByteBuffer b=y.getBuffer();int base=b.position(),row=y.getRowStride(),pixel=y.getPixelStride(),marker=0;
  for(int bit=0;bit<11;bit++){int sum=0;for(int dy=-2;dy<=2;dy++)for(int dx=-2;dx<=2;dx++){
   int idx=base+(crop.top+64+dy)*row+(crop.left+64+bit*48+dx)*pixel;
   if(idx<base||idx>=b.limit())throw new IOException("decoded marker bounds");sum+=b.get(idx)&255;
  }double avg=sum/25.;if(avg>170)marker|=1<<bit;else if(avg>=85)throw new IOException("ambiguous marker");}
  if(marker!=frame)throw new IOException("decoded marker "+marker+" != "+frame);
 }
 static String digest(File f)throws Exception{MessageDigest d=MessageDigest.getInstance("SHA-256");try(InputStream s=new FileInputStream(f)){byte[] b=new byte[64*1024];for(int n;(n=s.read(b))>0;)d.update(b,0,n);}StringBuilder out=new StringBuilder();for(byte v:d.digest())out.append(String.format(java.util.Locale.ROOT,"%02x",v&255));return out.toString();}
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
