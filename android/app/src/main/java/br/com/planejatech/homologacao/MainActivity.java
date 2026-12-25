package br.com.planejatech.homologacao;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.content.res.AssetFileDescriptor;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintManager;
import android.webkit.*;
import android.widget.*;
import android.view.*;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.zip.*;

public final class MainActivity extends Activity {
 private static final int SAVE=90, IMPORT_ART=91, SAVE_VIDEO=92, IMPORT_STUDIO_PNG=93;
 private static final int MAX_STUDIO_PNG=8*1024*1024, STUDIO_PNG_CHUNK=256*1024;
 private static final long STUDIO_PNG_TIMEOUT_MS=30000;
 private static final int MAX_ART_FILE=5*1024*1024, MAX_ART_SIDE=320;
 private static final int MAX_DOC=16*1024*1024;
 private static final int MAX_VIDEO=16*1024*1024;
 private final Handler handler=new Handler(Looper.getMainLooper());
 private WebView web; private String origin,exportId,artId,videoId; private byte[] exportBytes,videoBytes,studioPngBytes; private String studioPngId; private int studioPngOffset; private boolean studioPngPicking,studioPngReading; private StudioPngRequest studioPngRequest; private volatile boolean destroyed;
 static {System.loadLibrary("node");System.loadLibrary("planeja");}
 private static native int startNode(String script,String data,String handoff,String mode,String library,String home);
 @Override public void onCreate(Bundle state){super.onCreate(state);TextView loading=new TextView(this);loading.setText("PlanejaTech\nPreparando seu espaço de planejamento…");loading.setTextSize(19);loading.setGravity(Gravity.CENTER);setContentView(loading);new Thread(()->prepare(),"PlanejaTech-prepare").start();}
 private static void mkdir(File f)throws IOException{if(!f.isDirectory()&&!f.mkdirs())throw new IOException();if(!f.setReadable(false,false)||!f.setWritable(false,false)||!f.setExecutable(false,false)||!f.setReadable(true,true)||!f.setWritable(true,true)||!f.setExecutable(true,true))throw new IOException();}
 private void prepare(){try{
  File base=getNoBackupFilesDir().getCanonicalFile();mkdir(base);File data=new File(base,"data");mkdir(data);File cache=new File(base,"runtime-65");mkdir(cache);
  // Assets are packaged in one bounded archive in the signed APK. The archive is
  // extracted into private storage; source and data never share directories.
  try(InputStream input=getAssets().open("generated/product.zip");ZipInputStream zip=new ZipInputStream(input)){ZipEntry e;long total=0;int count=0;while((e=zip.getNextEntry())!=null){if(++count>2048)throw new IOException();String n=e.getName();if(e.isDirectory()||!n.matches("[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*")||Arrays.stream(n.split("/")).anyMatch(x->x.equals(".")||x.equals("..")))throw new IOException();File f=new File(cache,n).getCanonicalFile();if(!f.getPath().startsWith(cache.getCanonicalPath()+File.separator))throw new IOException();mkdir(f.getParentFile());try(OutputStream out=new FileOutputStream(f)){byte[] buf=new byte[16384];int len;while((len=zip.read(buf))!=-1){total+=len;if(total>64*1024*1024)throw new IOException();out.write(buf,0,len);}}f.setReadable(true,true);f.setWritable(true,true);}}
  File handoff=new File(base,"launch.json"),pending=new File(base,"launch.json.pending");handoff.delete();pending.delete();File script=new File(cache,"android/runtime.mjs");if(!script.isFile())throw new IOException();String library=new File(getApplicationInfo().nativeLibraryDir,"libplaneja.so").getAbsolutePath();
  new Thread(()->{int exit=startNode(script.getPath(),data.getPath(),handoff.getPath(),BuildConfig.FIXTURE?"fixture":"live",library,base.getPath());if(!destroyed)runOnUiThread(()->failure());},"PlanejaTech-runtime").start();
  for(int i=0;i<300&&!destroyed;i++){if(handoff.isFile()){String json;try(InputStream stream=new FileInputStream(handoff)){ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] b=new byte[1024];int n;while((n=stream.read(b))!=-1){if(bytes.size()+n>4096)throw new IOException();bytes.write(b,0,n);}json=bytes.toString("UTF-8");}handoff.delete();JSONObject j=new JSONObject(json);if(BuildConfig.DEBUG){JSONObject proof=new JSONObject();proof.put("vaultVerified",j.optBoolean("vaultVerified"));proof.put("live",j.optBoolean("live"));proof.put("runtime",j.optString("runtime"));proof.put("platform",j.optString("platform"));try(OutputStream o=new FileOutputStream(new File(base,"qa-proof.json"))){o.write(proof.toString().getBytes(StandardCharsets.UTF_8));}}String url=j.getString("launchUrl");Uri uri=Uri.parse(url);if(!"http".equals(uri.getScheme())||!"127.0.0.1".equals(uri.getHost())||uri.getPort()<=0||!"/".equals(uri.getPath())||uri.getQuery()!=null||uri.getFragment()==null||!uri.getFragment().matches("[A-Za-z0-9_-]{43}"))throw new IOException();origin="http://127.0.0.1:"+uri.getPort();runOnUiThread(()->open(url));return;}Thread.sleep(100);}if(!destroyed)runOnUiThread(()->failure());
 }catch(Exception e){if(!destroyed)runOnUiThread(()->failure());}}
 private void failure(){if(destroyed)return;new AlertDialog.Builder(this).setTitle("Não foi possível abrir o PlanejaTech").setMessage("Feche o aplicativo e tente novamente. Nenhuma conta ou pagamento é necessário para abrir o planejamento.").setPositiveButton("Fechar",(d,w)->finish()).setCancelable(false).show();}
 private boolean local(Uri u){return u!=null&&"http".equals(u.getScheme())&&"127.0.0.1".equals(u.getHost())&&origin.equals("http://127.0.0.1:"+u.getPort())&&u.getUserInfo()==null;}
 private boolean external(Uri u){if(!"https".equals(u.getScheme())||u.getUserInfo()!=null||u.getPort()!=-1)return false;return "chatgpt.com".equals(u.getHost())&&"/settings/usage".equals(u.getPath())&&u.getQuery()==null&&u.getFragment()==null||"auth.openai.com".equals(u.getHost())&&"/api/accounts/authorize".equals(u.getPath())&&u.getFragment()==null&&u.getQueryParameter("redirect_uri")!=null&&u.getQueryParameter("redirect_uri").matches("http://127\\.0\\.0\\.1:[0-9]{1,5}/auth/callback")&&"code".equals(u.getQueryParameter("response_type"))&&"https://api.openai.com/v1".equals(u.getQueryParameter("resource"));}
 private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
 private void open(String url){if(destroyed)return;WebView.setWebContentsDebuggingEnabled(BuildConfig.FIXTURE&&BuildConfig.DEBUG);web=new WebView(this);WebView.setWebContentsDebuggingEnabled(BuildConfig.FIXTURE&&BuildConfig.DEBUG);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setGeolocationEnabled(false);s.setMediaPlaybackRequiresUserGesture(true);s.setSaveFormData(false);CookieManager.getInstance().setAcceptCookie(false);web.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest request){request.deny();}@Override public void onGeolocationPermissionsShowPrompt(String o,GeolocationPermissions.Callback callback){callback.invoke(o,false,false);}});
 web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){Uri u=r.getUrl();if(r.isForMainFrame()&&local(u)&&"/".equals(u.getPath())&&u.getQuery()==null)return false;if(r.isForMainFrame()&&r.hasGesture()&&external(u)){try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}}return true;}@Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){return local(r.getUrl())?null:blocked();}@Override public void onReceivedSslError(WebView v,SslErrorHandler h,android.net.http.SslError e){h.cancel();}});
 web.addJavascriptInterface(new Documents(),"PlanejaAndroid");
 FrameLayout frame=new FrameLayout(this);frame.addView(web,new FrameLayout.LayoutParams(-1,-1));frame.setOnApplyWindowInsetsListener((v,insets)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());android.graphics.Insets ime=insets.getInsets(WindowInsets.Type.ime());v.setPadding(i.left,i.top,i.right,Math.max(i.bottom,ime.bottom));}return insets;});setContentView(frame);web.loadUrl(url);
 }
 private final class Documents {
  @JavascriptInterface public void save(String id,String name,String mime,String content){runOnUiThread(()->{try{if(destroyed||studioPngPicking||studioPngId!=null||exportId!=null||videoId!=null||artId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}")||name==null||!name.matches("[A-Za-z0-9_ .-]{1,140}\\.(csv|docx)")||name.contains("..")||content==null||content.length()>MAX_DOC*2||!("text/csv;charset=utf-8".equalsIgnoreCase(mime)||"text/csv; charset=utf-8".equalsIgnoreCase(mime)||"text/csv".equals(mime)||"application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mime)))throw new Exception();byte[] data=Base64.decode(content,Base64.DEFAULT);if(data.length==0||data.length>MAX_DOC)throw new Exception();exportId=id;exportBytes=data;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(mime.split(";")[0]);i.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(i,SAVE);}catch(Exception e){if(id!=null&&id.equals(exportId)){exportId=null;clearBytes();}complete(id,false);}});}
  // Dedicated video route: never broaden the CSV/DOCX bridge or allow
  // arbitrary paths, MIME types, external storage permission or background writes.
  @JavascriptInterface public void saveVideo(String id,String name,String mime,String content){runOnUiThread(()->{
   final boolean webm="video/webm".equals(mime),mp4="video/mp4".equals(mime);
   if(id!=null&&id.equals(videoId))return;
   if(destroyed||studioPngPicking||studioPngId!=null||exportId!=null||videoId!=null||artId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}")||name==null||!(webm||mp4)||!name.matches("[A-Za-z0-9-]{1,120}\\."+(webm?"webm":"mp4"))||content==null||content.length()>4*((MAX_VIDEO+2)/3)||content.length()<24){completeVideo(id,false,true);return;}
   videoId=id;
   new Thread(()->{
    byte[] data=null;
    try{
     data=Base64.decode(content,Base64.NO_WRAP);
     if(data.length<16||data.length>MAX_VIDEO||!Base64.encodeToString(data,Base64.NO_WRAP).equals(content)||!validVideo(data,webm))throw new IOException();
     final byte[] ready=data;data=null;
     runOnUiThread(()->{
      if(destroyed||!id.equals(videoId)){Arrays.fill(ready,(byte)0);return;}
      try{videoBytes=ready;Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType(mime);intent.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(intent,SAVE_VIDEO);}
      catch(Exception e){videoId=null;clearVideo();completeVideo(id,false,true);}
     });
    }catch(Exception e){runOnUiThread(()->{if(id.equals(videoId)){videoId=null;completeVideo(id,false,true);}});}
    finally{if(data!=null)Arrays.fill(data,(byte)0);}
   },"PlanejaTech-video-validate").start();
  });}
  @JavascriptInterface public void importArt(String id){runOnUiThread(()->{try{
   if(destroyed||studioPngPicking||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}"))throw new IOException();
   artId=id;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/png","image/jpeg"});startActivityForResult(i,IMPORT_ART);
  }catch(Exception e){if(id!=null&&id.equals(artId))artId=null;finishArt(id,null,false);}});}
  // Dedicated, gesture-driven PNG picker. Only the URI returned by the
  // system picker is read; no arbitrary path/URI enters this bridge.
  @JavascriptInterface public void chooseStudioPng(String id){runOnUiThread(()->{
   if(studioPngReading&&studioPngId==null){studioPngEvent(id,"busy",0,null);return;}
   if(!studioPngOrigin()||studioPngPicking||studioPngReading||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||id==null||!id.matches("[a-f0-9-]{36}")){studioPngEvent(id,"error",0,null);return;}
   studioPngId=id;studioPngPicking=true;
   try{Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/png");i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivityForResult(i,IMPORT_STUDIO_PNG);}
   catch(Exception e){studioPngPicking=false;clearStudioPng();studioPngEvent(id,"error",0,null);}
  });}
  @JavascriptInterface public void readStudioPng(String id,int offset){runOnUiThread(()->{
   if(!studioPngOrigin()||id==null||!id.equals(studioPngId)||studioPngBytes==null||offset!=studioPngOffset||offset<0||offset>=studioPngBytes.length){studioPngEvent(id,"error",0,null);return;}
   int end=Math.min(offset+STUDIO_PNG_CHUNK,studioPngBytes.length);byte[] part=Arrays.copyOfRange(studioPngBytes,offset,end);studioPngOffset=end;
   try{studioPngEvent(id,"chunk",offset,Base64.encodeToString(part,Base64.NO_WRAP));}finally{Arrays.fill(part,(byte)0);}
   if(end==studioPngBytes.length)clearStudioPng();
  });}
  @JavascriptInterface public void closeStudioPng(String id){runOnUiThread(()->{if(id!=null&&id.equals(studioPngId)){cancelStudioPngRead();clearStudioPng();}});}
  @JavascriptInterface public void print(){runOnUiThread(()->{if(!destroyed&&web!=null){PrintManager pm=(PrintManager)getSystemService(PRINT_SERVICE);pm.print("PlanejaTech",web.createPrintDocumentAdapter("PlanejaTech"),null);}});}
 }
 private void complete(String id,boolean ok){if(web!=null&&!destroyed&&id!=null)web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-export',{detail:{id:"+JSONObject.quote(id)+",saved:"+ok+"}}))",null);}
 private void completeVideo(String id,boolean saved,boolean failed){if(web!=null&&!destroyed&&id!=null)web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-video',{detail:{id:"+JSONObject.quote(id)+",saved:"+saved+",failed:"+failed+"}}))",null);}
 private void clearVideo(){if(videoBytes!=null)Arrays.fill(videoBytes,(byte)0);videoBytes=null;}
 private static boolean validVideo(byte[] data,boolean webm){
  // Compare the container declaration and inspect a real video track from
  // in-memory bytes using Android's media extractor. No temp file or URI is
  // created merely to validate a renderer request.
  if(webm){
   if((data[0]&255)!=0x1a||(data[1]&255)!=0x45||(data[2]&255)!=0xdf||(data[3]&255)!=0xa3)return false;
   boolean type=false;for(int i=4;i+3<Math.min(4096,data.length);i++)if(data[i]=='w'&&data[i+1]=='e'&&data[i+2]=='b'&&data[i+3]=='m'){type=true;break;}if(!type)return false;
  }else if(data[4]!='f'||data[5]!='t'||data[6]!='y'||data[7]!='p')return false;
  android.media.MediaExtractor extractor=new android.media.MediaExtractor();
  android.media.MediaDataSource source=new android.media.MediaDataSource(){
   @Override public int readAt(long position,byte[] buffer,int offset,int size){
    if(size==0)return 0;if(position<0||position>=data.length)return -1;
    int count=Math.min(size,data.length-(int)position);System.arraycopy(data,(int)position,buffer,offset,count);return count;
   }
   @Override public long getSize(){return data.length;}
   @Override public void close(){}
  };
  try{
   extractor.setDataSource(source);if(extractor.getTrackCount()!=1)return false;
   android.media.MediaFormat format=extractor.getTrackFormat(0);String type=format.getString(android.media.MediaFormat.KEY_MIME);
   if(type==null||!type.startsWith("video/")||format.getInteger(android.media.MediaFormat.KEY_WIDTH)!=640||format.getInteger(android.media.MediaFormat.KEY_HEIGHT)!=360)return false;
   // An unknown MediaRecorder WebM duration is valid. Reject a known duration
   // substantially outside the bounded editor's range.
   if(format.containsKey(android.media.MediaFormat.KEY_DURATION)){long usec=format.getLong(android.media.MediaFormat.KEY_DURATION);if(usec>62000000L)return false;}
   extractor.selectTrack(0);return extractor.getSampleTrackIndex()==0&&extractor.getSampleTime()>=0;
  }catch(Exception e){return false;}finally{extractor.release();try{source.close();}catch(IOException ignored){}}
 }
 private void clearBytes(){if(exportBytes!=null)Arrays.fill(exportBytes,(byte)0);exportBytes=null;}
 private JSONObject readArt(Uri uri)throws Exception{
  if(uri==null||!"content".equals(uri.getScheme()))throw new IOException();
  String mime=getContentResolver().getType(uri);if(!"image/png".equals(mime)&&!"image/jpeg".equals(mime))throw new IOException();
  byte[] source;try(InputStream in=getContentResolver().openInputStream(uri);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
   if(in==null)throw new IOException();byte[] buf=new byte[16384];int n;while((n=in.read(buf))!=-1){if(bytes.size()+n>MAX_ART_FILE)throw new IOException();bytes.write(buf,0,n);}source=bytes.toByteArray();
  }
  android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();bounds.inJustDecodeBounds=true;
  android.graphics.BitmapFactory.decodeByteArray(source,0,source.length,bounds);
  if(!mime.equals(bounds.outMimeType)||bounds.outWidth<1||bounds.outHeight<1||bounds.outWidth>8192||bounds.outHeight>8192||(long)bounds.outWidth*bounds.outHeight>12000000L)throw new IOException();
  android.graphics.BitmapFactory.Options opts=new android.graphics.BitmapFactory.Options();
  int large=Math.max(bounds.outWidth,bounds.outHeight);opts.inSampleSize=1;while(large/opts.inSampleSize>MAX_ART_SIDE*2)opts.inSampleSize*=2;opts.inPreferredConfig=android.graphics.Bitmap.Config.ARGB_8888;
  android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(source,0,source.length,opts);Arrays.fill(source,(byte)0);if(bitmap==null)throw new IOException();
  android.graphics.Bitmap scaled=null;try{
   double scale=Math.min(1.0,(double)MAX_ART_SIDE/Math.max(bitmap.getWidth(),bitmap.getHeight()));int w=Math.max(1,(int)Math.round(bitmap.getWidth()*scale)),h=Math.max(1,(int)Math.round(bitmap.getHeight()*scale));
   scaled=android.graphics.Bitmap.createScaledBitmap(bitmap,w,h,true);int[] pixels=new int[w*h];scaled.getPixels(pixels,0,w,0,0,w,h);byte[] rgb=new byte[w*h*3];
   for(int i=0,j=0;i<pixels.length;i++){int c=pixels[i],a=(c>>>24);for(int shift=16;shift>=0;shift-=8)rgb[j++]=(byte)((((c>>>shift)&255)*a+255*(255-a)+127)/255);}
   JSONObject out=new JSONObject();out.put("width",w);out.put("height",h);out.put("pixels",Base64.encodeToString(rgb,Base64.NO_WRAP));Arrays.fill(rgb,(byte)0);return out;
  }finally{if(scaled!=null&&scaled!=bitmap)scaled.recycle();bitmap.recycle();}
 }
 private void finishArt(String id,JSONObject artwork,boolean cancelled){if(id==null||destroyed||web==null)return;
  try{JSONObject detail=new JSONObject();detail.put("id",id);detail.put("artwork",artwork==null?JSONObject.NULL:artwork);detail.put("cancelled",cancelled);web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-art',{detail:"+detail.toString()+"}))",null);}catch(Exception ignored){}
 }
 private boolean studioPngOrigin(){return !destroyed&&web!=null&&local(Uri.parse(web.getUrl()==null?"":web.getUrl()))&&"/".equals(Uri.parse(web.getUrl()).getPath());}
 private void clearStudioPng(){if(studioPngBytes!=null)Arrays.fill(studioPngBytes,(byte)0);studioPngBytes=null;studioPngId=null;studioPngOffset=0;}
 private void studioPngEvent(String id,String state,int number,String payload){if(id==null||!studioPngOrigin())return;try{JSONObject d=new JSONObject();d.put("id",id);d.put("state",state);if("ready".equals(state))d.put("bytes",number);if("chunk".equals(state)){d.put("offset",number);d.put("data",payload);}web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-studio-png',{detail:"+d.toString()+"}))",null);}catch(Exception ignored){}}
 // Request-scoped cancellation: cancellation during provider open uses
 // CancellationSignal, during stream reads closes the active resource. An
 // uncooperative provider may not return; abandon its logical request after
 // timeout but retain one physical-worker slot until it actually exits.
 private static final class StudioPngRequest {
  final String id; final CancellationSignal signal=new CancellationSignal();
  volatile boolean cancelled; volatile InputStream stream; volatile AssetFileDescriptor descriptor;
  Runnable timeout; boolean workerFinished,cancelFinished,closeFinished;
  StudioPngRequest(String id){this.id=id;}
 }
 private static void closePngResource(Closeable resource){if(resource!=null)try{resource.close();}catch(Exception ignored){}}
 private void releaseStudioPngWorker(StudioPngRequest request){
  if(studioPngRequest==request&&request.workerFinished&&(!request.cancelled||request.cancelFinished&&request.closeFinished)){studioPngRequest=null;studioPngReading=false;}
 }
 private void cancelStudioPngRead(){
  StudioPngRequest request=studioPngRequest;if(request==null||request.cancelled)return;
  request.cancelled=true;if(request.timeout!=null)handler.removeCallbacks(request.timeout);
  // Provider cancellation and descriptor close must not block the UI. Each
  // is requested just once, even after repeated close/timeout/destroy.
  new Thread(()->{try{request.signal.cancel();}catch(Exception ignored){}finally{runOnUiThread(()->{request.cancelFinished=true;releaseStudioPngWorker(request);});}},"PlanejaTech-png-cancel").start();
  new Thread(()->{try{closePngResource(request.stream);closePngResource(request.descriptor);}finally{runOnUiThread(()->{request.closeFinished=true;releaseStudioPngWorker(request);});}},"PlanejaTech-png-close").start();
 }
 private byte[] readStudioPngOriginal(Uri uri,StudioPngRequest request)throws IOException{
  // The system picker requested image/png. Do not call an uncancellable
  // provider metadata query; validate original PNG bytes here and fully in Node.
  if(request.cancelled||uri==null||!"content".equals(uri.getScheme()))throw new IOException();
  if(request.cancelled)throw new IOException();
  try(AssetFileDescriptor descriptor=getContentResolver().openAssetFileDescriptor(uri,"r",request.signal)){
   request.descriptor=descriptor;if(descriptor==null||request.cancelled)throw new IOException();
   try(InputStream in=descriptor.createInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
    request.stream=in;if(request.cancelled)throw new IOException();byte[] buffer=new byte[16384];int n;
    while((n=in.read(buffer))!=-1){if(destroyed||request.cancelled||out.size()+n>MAX_STUDIO_PNG)throw new IOException();out.write(buffer,0,n);}
    if(request.cancelled)throw new IOException();byte[] bytes=out.toByteArray();byte[] magic={(byte)137,80,78,71,13,10,26,10};
    if(bytes.length<33||!Arrays.equals(magic,Arrays.copyOf(bytes,8))){Arrays.fill(bytes,(byte)0);throw new IOException();}
    return bytes;
   }finally{request.stream=null;}
  }finally{request.descriptor=null;}
 }
 @Override protected void onActivityResult(int request,int result,Intent intent){super.onActivityResult(request,result,intent);
  if(request==IMPORT_STUDIO_PNG){studioPngPicking=false;String id=studioPngId;if(id==null)return;
   if(result!=RESULT_OK||intent==null||intent.getData()==null){clearStudioPng();studioPngEvent(id,"cancelled",0,null);return;}
   Uri uri=intent.getData();studioPngReading=true;StudioPngRequest read=new StudioPngRequest(id);studioPngRequest=read;
   read.timeout=()->{if(studioPngRequest==read&&!read.cancelled&&id.equals(studioPngId)){cancelStudioPngRead();clearStudioPng();studioPngEvent(id,"timeout",0,null);}};
   handler.postDelayed(read.timeout,STUDIO_PNG_TIMEOUT_MS);
   new Thread(()->{byte[] bytes=null;try{bytes=readStudioPngOriginal(uri,read);}catch(Exception ignored){}final byte[] ready=bytes;runOnUiThread(()->{
    handler.removeCallbacks(read.timeout);
    if(studioPngRequest!=read){if(ready!=null)Arrays.fill(ready,(byte)0);return;}
    read.workerFinished=true;releaseStudioPngWorker(read);
    if(read.cancelled||!studioPngOrigin()||!id.equals(studioPngId)){if(ready!=null)Arrays.fill(ready,(byte)0);return;}
    if(ready==null){clearStudioPng();studioPngEvent(id,"error",0,null);return;}
    studioPngBytes=ready;studioPngOffset=0;studioPngEvent(id,"ready",ready.length,null);
   });},"PlanejaTech-studio-png").start();return;
  }
  if(request==IMPORT_ART){String id=artId;if(id==null)return;
   if(result!=RESULT_OK||intent==null||intent.getData()==null){artId=null;finishArt(id,null,true);return;}
   Uri uri=intent.getData();new Thread(()->{JSONObject output=null;try{output=readArt(uri);}catch(Exception ignored){}JSONObject ready=output;runOnUiThread(()->{if(id.equals(artId)){artId=null;finishArt(id,ready,false);}});},"PlanejaTech-art").start();return;
  }
  if(request==SAVE_VIDEO){
   String id=videoId;if(id==null)return;
   if(result!=RESULT_OK){videoId=null;clearVideo();completeVideo(id,false,false);return;}
   Uri uri=intent==null?null:intent.getData();
   if(uri==null||!"content".equals(uri.getScheme())||videoBytes==null){videoId=null;clearVideo();completeVideo(id,false,true);return;}
   final byte[] bytes=videoBytes;videoBytes=null;
   new Thread(()->{
    boolean success=false;
    try{if(!destroyed)try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){if(out!=null){out.write(bytes);out.flush();success=true;}}}
    catch(Exception e){success=false;}finally{Arrays.fill(bytes,(byte)0);}
    final boolean saved=success;
    runOnUiThread(()->{if(id.equals(videoId)){videoId=null;completeVideo(id,saved,!saved);}});
   },"PlanejaTech-video-save").start();return;
  }
 if(request!=SAVE||exportId==null)return;String id=exportId;boolean saved=false;try{if(result==RESULT_OK&&intent!=null&&intent.getData()!=null&&"content".equals(intent.getData().getScheme()))try(OutputStream out=getContentResolver().openOutputStream(intent.getData(),"w")){if(out!=null){out.write(exportBytes);saved=true;}}}catch(Exception ignored){}finally{exportId=null;clearBytes();complete(id,saved);}}
 @Override public void onBackPressed(){moveTaskToBack(true);}
 @Override protected void onDestroy(){destroyed=true;clearBytes();clearVideo();cancelStudioPngRead();clearStudioPng();studioPngPicking=false;studioPngReading=false;videoId=null;if(web!=null){web.removeJavascriptInterface("PlanejaAndroid");web.destroy();}super.onDestroy();if(isFinishing())android.os.Process.killProcess(android.os.Process.myPid());}
}
