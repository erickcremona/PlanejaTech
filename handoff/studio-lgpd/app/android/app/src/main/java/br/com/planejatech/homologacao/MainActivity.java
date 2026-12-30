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
 private static final int SAVE=90, IMPORT_ART=91, SAVE_VIDEO=92, IMPORT_STUDIO_PNG=93, IMPORT_STUDIO_WAV=94, STUDIO_MIC_PERMISSION=95, IMPORT_STUDIO_CLIP=97;
 private static final int MAX_STUDIO_CLIP=50*1024*1024, STUDIO_CLIP_CHUNK=128*1024;
 private static final long STUDIO_CLIP_TIMEOUT_MS=150000;
 private static final int MAX_STUDIO_WAV=20*1024*1024, STUDIO_WAV_CHUNK=256*1024;
 private static final long STUDIO_WAV_TIMEOUT_MS=30000;
 private static final int MAX_STUDIO_PNG=8*1024*1024, STUDIO_PNG_CHUNK=256*1024;
 private static final long STUDIO_PNG_TIMEOUT_MS=30000;
 private static final int MAX_ART_FILE=5*1024*1024, MAX_ART_SIDE=320;
 private static final int MAX_DOC=16*1024*1024;
 private static final int MAX_VIDEO=16*1024*1024;
 private final Handler handler=new Handler(Looper.getMainLooper());
 private WebView web; private String origin,exportId,artId,videoId; private byte[] exportBytes,videoBytes,studioPngBytes; private String studioPngId; private int studioPngOffset; private boolean studioPngPicking,studioPngReading; private StudioPngRequest studioPngRequest; private volatile boolean destroyed;
 private String studioWavId; private File studioWavFile; private int studioWavLength,studioWavOffset; private boolean studioWavPicking;
 private StudioWavRequest studioWavRequest; private Runnable studioWavExpiry;
 private String studioClipId; private File studioClipFile; private int studioClipLength,studioClipOffset; private boolean studioClipPicking;
 private StudioClipRequest studioClipRequest; private Runnable studioClipExpiry;
 private String studioClipMime,studioClipSha;
 private StudioVideoBridge studioVideo;
 private StudioPresentationBridge studioPresentation;
 private PermissionRequest studioMicRequest; private AlertDialog studioMicDialog; private boolean studioMicRuntimePending;
 static {System.loadLibrary("node");System.loadLibrary("planeja");}
 private static native int startNode(String script,String data,String handoff,String mode,String library,String home,int versionCode,String versionName,String source);
 @Override public void onCreate(Bundle state){super.onCreate(state);TextView loading=new TextView(this);loading.setText("PlanejaTech\nPreparando seu espaço de planejamento…");loading.setTextSize(19);loading.setGravity(Gravity.CENTER);setContentView(loading);new Thread(()->prepare(),"PlanejaTech-prepare").start();}
 private static void mkdir(File f)throws IOException{if(!f.isDirectory()&&!f.mkdirs())throw new IOException();if(!f.setReadable(false,false)||!f.setWritable(false,false)||!f.setExecutable(false,false)||!f.setReadable(true,true)||!f.setWritable(true,true)||!f.setExecutable(true,true))throw new IOException();}
 private void prepare(){try{
  final android.content.pm.PackageInfo installed=getPackageManager().getPackageInfo(getPackageName(),0);
  if(installed.versionCode!=BuildConfig.VERSION_CODE||!BuildConfig.VERSION_NAME.equals(installed.versionName)||!BuildConfig.RELEASE_SOURCE.matches("[a-f0-9]{40}"))throw new IOException();
  if(!BuildConfig.FIXTURE&&BuildConfig.RELEASE_SOURCE.equals("0000000000000000000000000000000000000000"))throw new IOException();

  StudioVideoBridge.clearStale(getCacheDir());StudioPresentationBridge.clearStale(getCacheDir());
  File[] stagedWav=getCacheDir().listFiles((dir,name)->name.matches("studio-wav-[0-9]+\\.pending"));if(stagedWav!=null)for(File f:stagedWav)if(f.isFile())f.delete();
  File[] stagedClip=getCacheDir().listFiles((dir,name)->name.matches("studio-clip-[0-9]+\\.pending"));if(stagedClip!=null)for(File f:stagedClip)if(f.isFile())f.delete();
  File base=getNoBackupFilesDir().getCanonicalFile();mkdir(base);File data=new File(base,"data");mkdir(data);File cache=new File(base,"runtime-65");mkdir(cache);
  // Assets are packaged in one bounded archive in the signed APK. The archive is
  // extracted into private storage; source and data never share directories.
  try(InputStream input=getAssets().open("generated/product.zip");ZipInputStream zip=new ZipInputStream(input)){ZipEntry e;long total=0;int count=0;while((e=zip.getNextEntry())!=null){if(++count>2048)throw new IOException();String n=e.getName();if(e.isDirectory()||!n.matches("[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*")||Arrays.stream(n.split("/")).anyMatch(x->x.equals(".")||x.equals("..")))throw new IOException();File f=new File(cache,n).getCanonicalFile();if(!f.getPath().startsWith(cache.getCanonicalPath()+File.separator))throw new IOException();mkdir(f.getParentFile());try(OutputStream out=new FileOutputStream(f)){byte[] buf=new byte[16384];int len;while((len=zip.read(buf))!=-1){total+=len;if(total>64*1024*1024)throw new IOException();out.write(buf,0,len);}}f.setReadable(true,true);f.setWritable(true,true);}}
  File handoff=new File(base,"launch.json"),pending=new File(base,"launch.json.pending");handoff.delete();pending.delete();File script=new File(cache,"android/runtime.mjs");if(!script.isFile())throw new IOException();String library=new File(getApplicationInfo().nativeLibraryDir,"libplaneja.so").getAbsolutePath();
  new Thread(()->{int exit=startNode(script.getPath(),data.getPath(),handoff.getPath(),BuildConfig.FIXTURE?"fixture":"live",library,base.getPath(),installed.versionCode,installed.versionName,BuildConfig.RELEASE_SOURCE);if(!destroyed)runOnUiThread(()->failure());},"PlanejaTech-runtime").start();
  for(int i=0;i<300&&!destroyed;i++){if(handoff.isFile()){String json;try(InputStream stream=new FileInputStream(handoff)){ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] b=new byte[1024];int n;while((n=stream.read(b))!=-1){if(bytes.size()+n>4096)throw new IOException();bytes.write(b,0,n);}json=bytes.toString("UTF-8");}handoff.delete();JSONObject j=new JSONObject(json);if(BuildConfig.DEBUG){JSONObject proof=new JSONObject();proof.put("vaultVerified",j.optBoolean("vaultVerified"));proof.put("live",j.optBoolean("live"));proof.put("runtime",j.optString("runtime"));proof.put("platform",j.optString("platform"));try(OutputStream o=new FileOutputStream(new File(base,"qa-proof.json"))){o.write(proof.toString().getBytes(StandardCharsets.UTF_8));}}String url=j.getString("launchUrl");Uri uri=Uri.parse(url);if(!"http".equals(uri.getScheme())||!"127.0.0.1".equals(uri.getHost())||uri.getPort()<=0||!"/".equals(uri.getPath())||uri.getQuery()!=null||uri.getFragment()==null||!uri.getFragment().matches("[A-Za-z0-9_-]{43}"))throw new IOException();origin="http://127.0.0.1:"+uri.getPort();runOnUiThread(()->open(url));return;}Thread.sleep(100);}if(!destroyed)runOnUiThread(()->failure());
 }catch(Exception e){if(!destroyed)runOnUiThread(()->failure());}}
 private void failure(){if(destroyed)return;new AlertDialog.Builder(this).setTitle("Não foi possível abrir o PlanejaTech").setMessage("Feche o aplicativo e tente novamente. Nenhuma conta ou pagamento é necessário para abrir o planejamento.").setPositiveButton("Fechar",(d,w)->finish()).setCancelable(false).show();}
 private boolean local(Uri u){return u!=null&&"http".equals(u.getScheme())&&"127.0.0.1".equals(u.getHost())&&origin.equals("http://127.0.0.1:"+u.getPort())&&u.getUserInfo()==null;}
 private boolean external(Uri u){if(!"https".equals(u.getScheme())||u.getUserInfo()!=null||u.getPort()!=-1)return false;return "chatgpt.com".equals(u.getHost())&&"/settings/usage".equals(u.getPath())&&u.getQuery()==null&&u.getFragment()==null||"auth.openai.com".equals(u.getHost())&&"/api/accounts/authorize".equals(u.getPath())&&u.getFragment()==null&&u.getQueryParameter("redirect_uri")!=null&&u.getQueryParameter("redirect_uri").matches("http://127\\.0\\.0\\.1:[0-9]{1,5}/auth/callback")&&"code".equals(u.getQueryParameter("response_type"))&&"https://api.openai.com/v1".equals(u.getQueryParameter("resource"));}
 private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
 private void open(String url){if(destroyed)return;WebView.setWebContentsDebuggingEnabled(BuildConfig.FIXTURE&&BuildConfig.DEBUG);web=new WebView(this);WebView.setWebContentsDebuggingEnabled(BuildConfig.FIXTURE&&BuildConfig.DEBUG);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setGeolocationEnabled(false);s.setMediaPlaybackRequiresUserGesture(true);s.setSaveFormData(false);CookieManager.getInstance().setAcceptCookie(false);web.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest request){runOnUiThread(()->askStudioMicrophone(request));}@Override public void onPermissionRequestCanceled(PermissionRequest request){runOnUiThread(()->{if(request==studioMicRequest){studioMicRequest=null;dismissStudioMicrophoneDialog();}});}@Override public void onGeolocationPermissionsShowPrompt(String o,GeolocationPermissions.Callback callback){callback.invoke(o,false,false);}});
 web.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){Uri u=r.getUrl();if(r.isForMainFrame()&&local(u)&&"/".equals(u.getPath())&&u.getQuery()==null)return false;if(r.isForMainFrame()&&r.hasGesture()&&external(u)){try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}}return true;}@Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){return local(r.getUrl())?null:blocked();}@Override public void onReceivedSslError(WebView v,SslErrorHandler h,android.net.http.SslError e){h.cancel();}});
 studioVideo=new StudioVideoBridge(this,new StudioVideoBridge.Host(){
  public boolean trusted(){return studioPngOrigin();}
  public boolean canStart(){return studioPngOrigin()&&(studioPresentation==null||!studioPresentation.busy())&&!studioWavBusy()&&!studioClipBusy()&&studioMicRequest==null&&!studioMicRuntimePending&&!studioPngPicking&&!studioPngReading&&studioPngId==null&&exportId==null&&videoId==null&&artId==null;}
  public void event(String event,JSONObject detail){if(studioPngOrigin()&&("planeja-android-studio-video".equals(event)||"planeja-android-studio-video-copy".equals(event)))web.evaluateJavascript("window.dispatchEvent(new CustomEvent("+JSONObject.quote(event)+",{detail:"+detail.toString()+"}))",null);}
 });
 studioPresentation=new StudioPresentationBridge(this,new StudioPresentationBridge.Host(){
  public boolean trusted(){return studioPngOrigin();}
  public boolean canStart(){return studioPngOrigin()&&(studioVideo==null||!studioVideo.busy())&&!studioWavBusy()&&!studioClipBusy()&&studioMicRequest==null&&!studioMicRuntimePending&&!studioPngPicking&&!studioPngReading&&studioPngId==null&&exportId==null&&videoId==null&&artId==null;}
  public void event(JSONObject detail){if(studioPngOrigin())web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-studio-presentation',{detail:"+detail.toString()+"}))",null);}
 });
 web.addJavascriptInterface(new Documents(),"PlanejaAndroid");
 FrameLayout frame=new FrameLayout(this);frame.addView(web,new FrameLayout.LayoutParams(-1,-1));frame.setOnApplyWindowInsetsListener((v,insets)->{if(android.os.Build.VERSION.SDK_INT>=30){android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());android.graphics.Insets ime=insets.getInsets(WindowInsets.Type.ime());v.setPadding(i.left,i.top,i.right,Math.max(i.bottom,ime.bottom));}return insets;});setContentView(frame);web.loadUrl(url);
 }
 private final class Documents {
  @JavascriptInterface public void save(String id,String name,String mime,String content){runOnUiThread(()->{try{if(destroyed||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioMicRequest!=null||studioMicRuntimePending||studioPngPicking||studioPngId!=null||exportId!=null||videoId!=null||artId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}")||name==null||!name.matches("[A-Za-z0-9_ .-]{1,140}\\.(csv|docx)")||name.contains("..")||content==null||content.length()>MAX_DOC*2||!("text/csv;charset=utf-8".equalsIgnoreCase(mime)||"text/csv; charset=utf-8".equalsIgnoreCase(mime)||"text/csv".equals(mime)||"application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mime)))throw new Exception();byte[] data=Base64.decode(content,Base64.DEFAULT);if(data.length==0||data.length>MAX_DOC)throw new Exception();exportId=id;exportBytes=data;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(mime.split(";")[0]);i.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(i,SAVE);}catch(Exception e){if(id!=null&&id.equals(exportId)){exportId=null;clearBytes();}complete(id,false);}});}
  // Dedicated video route: never broaden the CSV/DOCX bridge or allow
  // arbitrary paths, MIME types, external storage permission or background writes.
  @JavascriptInterface public void saveVideo(String id,String name,String mime,String content){runOnUiThread(()->{
   final boolean webm="video/webm".equals(mime),mp4="video/mp4".equals(mime);
   if(id!=null&&id.equals(videoId))return;
   if(destroyed||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioMicRequest!=null||studioMicRuntimePending||studioPngPicking||studioPngId!=null||exportId!=null||videoId!=null||artId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}")||name==null||!(webm||mp4)||!name.matches("[A-Za-z0-9-]{1,120}\\."+(webm?"webm":"mp4"))||content==null||content.length()>4*((MAX_VIDEO+2)/3)||content.length()<24){completeVideo(id,false,true);return;}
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
   if(destroyed||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioMicRequest!=null||studioMicRuntimePending||studioPngPicking||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}"))throw new IOException();
   artId=id;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/png","image/jpeg"});startActivityForResult(i,IMPORT_ART);
  }catch(Exception e){if(id!=null&&id.equals(artId))artId=null;finishArt(id,null,false);}});}
  // Dedicated, gesture-driven PNG picker. Only the URI returned by the
  // system picker is read; no arbitrary path/URI enters this bridge.
  @JavascriptInterface public void chooseStudioPng(String id){runOnUiThread(()->{
   if(studioPngReading&&studioPngId==null){studioPngEvent(id,"busy",0,null);return;}
   if(!studioPngOrigin()||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioMicRequest!=null||studioMicRuntimePending||studioPngPicking||studioPngReading||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||id==null||!id.matches("[a-f0-9-]{36}")){studioPngEvent(id,"error",0,null);return;}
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
  // Audio import is a separate, bounded one-handle route. No path or URI
  // from Javascript is accepted, and no arbitrary storage permission is needed.
  @JavascriptInterface public void chooseStudioWav(String id){runOnUiThread(()->{
   if(!studioPngOrigin()||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioMicRequest!=null||studioMicRuntimePending||studioPngPicking||studioPngReading||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||!validStudioWavId(id)){studioWavEvent(id,"error",0,null);return;}
   studioWavId=id;studioWavPicking=true;
   try{Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("audio/*");i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"audio/wav","audio/x-wav","audio/wave","audio/vnd.wave"});i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivityForResult(i,IMPORT_STUDIO_WAV);}
   catch(Exception e){studioWavPicking=false;clearStudioWav();studioWavEvent(id,"error",0,null);}
  });}
  @JavascriptInterface public void readStudioWav(String id,int offset){runOnUiThread(()->{
   if(!studioPngOrigin()||!validStudioWavId(id)||!id.equals(studioWavId)||studioWavFile==null||offset!=studioWavOffset||offset<0||offset>=studioWavLength){studioWavEvent(id,"error",0,null);return;}
   int amount=Math.min(STUDIO_WAV_CHUNK,studioWavLength-offset);byte[] part=new byte[amount];
   try(RandomAccessFile in=new RandomAccessFile(studioWavFile,"r")){
    if(in.length()!=studioWavLength)throw new IOException();in.seek(offset);in.readFully(part);studioWavOffset+=amount;
    studioWavEvent(id,"chunk",offset,Base64.encodeToString(part,Base64.NO_WRAP));if(studioWavOffset==studioWavLength)clearStudioWav();else refreshStudioWavExpiry(id);
   }catch(Exception e){clearStudioWav();studioWavEvent(id,"error",0,null);}finally{Arrays.fill(part,(byte)0);}
  });}
  @JavascriptInterface public void closeStudioWav(String id){runOnUiThread(()->{if(validStudioWavId(id)&&id.equals(studioWavId)){cancelStudioWavRead();clearStudioWav();}});}
  @JavascriptInterface public void chooseStudioClip(String id){runOnUiThread(()->{
   if(!studioPngOrigin()||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioMicRequest!=null||studioMicRuntimePending||studioPngPicking||studioPngReading||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||!validStudioClipId(id)){studioClipEvent(id,"failed",0,null);return;}
   studioClipId=id;studioClipPicking=true;
   try{Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("video/*");i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"video/mp4","video/webm"});i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivityForResult(i,IMPORT_STUDIO_CLIP);}
   catch(Exception e){studioClipPicking=false;clearStudioClip();studioClipEvent(id,"failed",0,null);}
  });}
  @JavascriptInterface public void readStudioClip(String id,int offset){runOnUiThread(()->{
   if(!studioPngOrigin()||!validStudioClipId(id)||!id.equals(studioClipId)||studioClipFile==null||offset!=studioClipOffset||offset<0||offset>=studioClipLength){studioClipEvent(id,"failed",0,null);return;}
   int amount=Math.min(STUDIO_CLIP_CHUNK,studioClipLength-offset);byte[] part=new byte[amount];
   try(RandomAccessFile in=new RandomAccessFile(studioClipFile,"r")){
    if(in.length()!=studioClipLength)throw new IOException();in.seek(offset);in.readFully(part);studioClipOffset+=amount;
    studioClipEvent(id,"chunk",offset,Base64.encodeToString(part,Base64.NO_WRAP));if(studioClipOffset==studioClipLength)clearStudioClip();else refreshStudioClipExpiry(id);
   }catch(Exception e){clearStudioClip();studioClipEvent(id,"failed",0,null);}finally{Arrays.fill(part,(byte)0);}
  });}
  @JavascriptInterface public void closeStudioClip(String id){runOnUiThread(()->{if(validStudioClipId(id)&&id.equals(studioClipId)){cancelStudioClipRead();clearStudioClip();}});}
  // Dedicated EC04 codec and user-selected copy routes; no path/URI enters JS.
  @JavascriptInterface public void beginStudioPresentationJson(String id,String metadata){runOnUiThread(()->{if(studioPresentation!=null)studioPresentation.begin(id,metadata);});}
  @JavascriptInterface public void appendStudioPresentation(String id,int offset,String data){runOnUiThread(()->{if(studioPresentation!=null)studioPresentation.append(id,offset,data);});}
  @JavascriptInterface public void finishStudioPresentation(String id){runOnUiThread(()->{if(studioPresentation!=null)studioPresentation.finish(id);});}
  @JavascriptInterface public void closeStudioPresentation(String id){runOnUiThread(()->{if(studioPresentation!=null)studioPresentation.close(id);});}
  @JavascriptInterface public void startStudioVideo(String id,String metadata){runOnUiThread(()->{if(studioVideo!=null)studioVideo.start(id,metadata);});}
  @JavascriptInterface public void writeStudioVideoFrame(String id,int index,int offset,String data){runOnUiThread(()->{if(studioVideo!=null)studioVideo.frame(id,index,offset,data);});}
  @JavascriptInterface public void writeStudioVideoAudio(String id,int offset,String data){runOnUiThread(()->{if(studioVideo!=null)studioVideo.audio(id,offset,data);});}
  @JavascriptInterface public void finishStudioVideo(String id){runOnUiThread(()->{if(studioVideo!=null)studioVideo.finish(id);});}
  @JavascriptInterface public void readStudioVideo(String id,int offset,int length){runOnUiThread(()->{if(studioVideo!=null)studioVideo.read(id,offset,length);});}
  @JavascriptInterface public void closeStudioVideo(String id){runOnUiThread(()->{if(studioVideo!=null)studioVideo.close(id);});}
  @JavascriptInterface public void cancelStudioVideo(String id){runOnUiThread(()->{if(studioVideo!=null)studioVideo.cancel(id,"planeja-android-studio-video","cancelled");});}
  @JavascriptInterface public void beginStudioVideoCopy(String id,String metadata){runOnUiThread(()->{if(studioVideo!=null)studioVideo.beginCopy(id,metadata);});}
  @JavascriptInterface public void writeStudioVideoCopy(String id,int offset,String data){runOnUiThread(()->{if(studioVideo!=null)studioVideo.copyChunk(id,offset,data);});}
  @JavascriptInterface public void finishStudioVideoCopy(String id){runOnUiThread(()->{if(studioVideo!=null)studioVideo.finishCopy(id);});}
  @JavascriptInterface public void cancelStudioVideoCopy(String id){runOnUiThread(()->{if(studioVideo!=null)studioVideo.cancel(id,"planeja-android-studio-video-copy","cancelled");});}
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
 // Pending provider I/O is bounded on disk, not a 20 MiB base64/blob
 // duplicated in Java memory. Only one physical worker is allowed; timeout
 // abandons its logical handle and requests cancellation asynchronously.
 private static final class StudioWavRequest {
  final String id;final CancellationSignal signal=new CancellationSignal();
  volatile boolean cancelled;volatile InputStream stream;volatile AssetFileDescriptor descriptor;
  Runnable timeout;boolean workerFinished,cancelFinished,closeFinished;
  StudioWavRequest(String id){this.id=id;}
 }
 private boolean validStudioWavId(String id){return id!=null&&id.matches("[a-fA-F0-9-]{36}");}
 private boolean studioVideoBusy(){return studioVideo!=null&&studioVideo.busy()||studioPresentation!=null&&studioPresentation.busy();}
 private boolean studioWavBusy(){return studioWavPicking||studioWavRequest!=null||studioWavId!=null;}
 private void clearStudioWav(){if(studioWavExpiry!=null)handler.removeCallbacks(studioWavExpiry);studioWavExpiry=null;if(studioWavFile!=null)studioWavFile.delete();studioWavFile=null;studioWavId=null;studioWavLength=0;studioWavOffset=0;}
 private void refreshStudioWavExpiry(String id){if(studioWavExpiry!=null)handler.removeCallbacks(studioWavExpiry);studioWavExpiry=()->{if(id.equals(studioWavId)){clearStudioWav();studioWavEvent(id,"timeout",0,null);}};handler.postDelayed(studioWavExpiry,STUDIO_WAV_TIMEOUT_MS);}
 private void studioWavEvent(String id,String state,int number,String payload){if(!validStudioWavId(id)||!studioPngOrigin())return;try{JSONObject d=new JSONObject();d.put("id",id);d.put("state",state);if("ready".equals(state))d.put("bytes",number);if("chunk".equals(state)){d.put("offset",number);d.put("data",payload);}web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-studio-wav',{detail:"+d.toString()+"}))",null);}catch(Exception ignored){}}
 private void releaseStudioWavWorker(StudioWavRequest r){if(studioWavRequest==r&&r.workerFinished&&(!r.cancelled||r.cancelFinished&&r.closeFinished))studioWavRequest=null;}
 private void cancelStudioWavRead(){
  StudioWavRequest r=studioWavRequest;if(r==null||r.cancelled)return;r.cancelled=true;if(r.timeout!=null)handler.removeCallbacks(r.timeout);
  new Thread(()->{try{r.signal.cancel();}catch(Exception ignored){}finally{runOnUiThread(()->{r.cancelFinished=true;releaseStudioWavWorker(r);});}},"PlanejaTech-wav-cancel").start();
  new Thread(()->{try{closePngResource(r.stream);closePngResource(r.descriptor);}finally{runOnUiThread(()->{r.closeFinished=true;releaseStudioWavWorker(r);});}},"PlanejaTech-wav-close").start();
 }
 private File readStudioWavOriginal(Uri uri,StudioWavRequest r)throws IOException{
  if(r.cancelled||uri==null||!"content".equals(uri.getScheme()))throw new IOException();
  File f=File.createTempFile("studio-wav-",".pending",getCacheDir());boolean ready=false;int length=0;byte[] buffer=new byte[16384];
  try{
   try(AssetFileDescriptor descriptor=getContentResolver().openAssetFileDescriptor(uri,"r",r.signal)){
    r.descriptor=descriptor;if(descriptor==null||r.cancelled||descriptor.getLength()>MAX_STUDIO_WAV)throw new IOException();
    try(InputStream in=descriptor.createInputStream();FileOutputStream out=new FileOutputStream(f)){
     r.stream=in;if(r.cancelled)throw new IOException();int n;
     while((n=in.read(buffer))!=-1){if(destroyed||r.cancelled||length+n>MAX_STUDIO_WAV)throw new IOException();out.write(buffer,0,n);length+=n;}
     out.flush();
    }finally{r.stream=null;}
   }finally{r.descriptor=null;}
   if(r.cancelled||destroyed||length<44)throw new IOException();
   // Native bridge verifies a WAV signature and bound. Node validates all
   // RIFF structure, PCM parameters, duration and the original SHA on upload.
   try(RandomAccessFile in=new RandomAccessFile(f,"r")){
    byte[] header=new byte[12];in.readFully(header);if(header[0]!='R'||header[1]!='I'||header[2]!='F'||header[3]!='F'||header[8]!='W'||header[9]!='A'||header[10]!='V'||header[11]!='E')throw new IOException();
   }
   ready=true;return f;
  }finally{Arrays.fill(buffer,(byte)0);if(!ready)f.delete();}
 }
 private static final class StudioClipRequest {
  String mime,hash;final String id;final CancellationSignal signal=new CancellationSignal();
  volatile boolean cancelled;volatile InputStream stream;volatile AssetFileDescriptor descriptor;
  Runnable timeout;boolean workerFinished,cancelFinished,closeFinished;
  StudioClipRequest(String id){this.id=id;}
 }
 private boolean validStudioClipId(String id){return id!=null&&id.matches("[a-fA-F0-9-]{36}");}
 private boolean studioClipBusy(){return studioClipPicking||studioClipRequest!=null||studioClipId!=null;}
 private void clearStudioClip(){if(studioClipExpiry!=null)handler.removeCallbacks(studioClipExpiry);studioClipExpiry=null;if(studioClipFile!=null)studioClipFile.delete();studioClipFile=null;studioClipId=null;studioClipLength=0;studioClipOffset=0;studioClipMime=null;studioClipSha=null;}
 private void refreshStudioClipExpiry(String id){if(studioClipExpiry!=null)handler.removeCallbacks(studioClipExpiry);studioClipExpiry=()->{if(id.equals(studioClipId)){clearStudioClip();studioClipEvent(id,"failed",0,null);}};handler.postDelayed(studioClipExpiry,30000);}
 private void studioClipEvent(String id,String state,int number,String payload){if(!validStudioClipId(id)||!studioPngOrigin())return;try{JSONObject d=new JSONObject();d.put("id",id);d.put("state",state);if("ready".equals(state)){d.put("bytes",number);d.put("mime",studioClipMime);d.put("sha256",studioClipSha);}if("chunk".equals(state)){d.put("offset",number);d.put("data",payload);}web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-studio-clip',{detail:"+d.toString()+"}))",null);}catch(Exception ignored){}}
 private void releaseStudioClipWorker(StudioClipRequest r){if(studioClipRequest==r&&r.workerFinished&&(!r.cancelled||r.cancelFinished&&r.closeFinished))studioClipRequest=null;}
 private void cancelStudioClipRead(){
  StudioClipRequest r=studioClipRequest;if(r==null||r.cancelled)return;r.cancelled=true;if(r.timeout!=null)handler.removeCallbacks(r.timeout);
  new Thread(()->{try{r.signal.cancel();}catch(Exception ignored){}finally{runOnUiThread(()->{r.cancelFinished=true;releaseStudioClipWorker(r);});}},"PlanejaTech-clip-cancel").start();
  new Thread(()->{try{closePngResource(r.stream);closePngResource(r.descriptor);}finally{runOnUiThread(()->{r.closeFinished=true;releaseStudioClipWorker(r);});}},"PlanejaTech-clip-close").start();
 }
 private File readStudioClipOriginal(Uri uri,StudioClipRequest r)throws Exception{
  if(r.cancelled||uri==null||!"content".equals(uri.getScheme()))throw new IOException();
  File f=File.createTempFile("studio-clip-",".pending",getCacheDir());boolean ready=false;int length=0;byte[] buffer=new byte[16384];
  try{
   try(AssetFileDescriptor descriptor=getContentResolver().openAssetFileDescriptor(uri,"r",r.signal)){
    r.descriptor=descriptor;if(descriptor==null||r.cancelled||descriptor.getLength()>MAX_STUDIO_CLIP)throw new IOException();
    try(InputStream in=descriptor.createInputStream();FileOutputStream out=new FileOutputStream(f)){
     r.stream=in;if(r.cancelled)throw new IOException();int n;
     while((n=in.read(buffer))!=-1){if(destroyed||r.cancelled||length+n>MAX_STUDIO_CLIP)throw new IOException();out.write(buffer,0,n);length+=n;}
     out.flush();
    }finally{r.stream=null;}
   }finally{r.descriptor=null;}
   if(r.cancelled||destroyed||length<16)throw new IOException();
   // Actual container, bounded source track decode and SHA before exposing the permitted original.
   try(RandomAccessFile in=new RandomAccessFile(f,"r")){
    int first=in.readInt(),second=in.readInt();
    if(second==0x66747970)r.mime="video/mp4";else if(first==0x1a45dfa3)r.mime="video/webm";else throw new IOException("container");
   }
   StudioVideoComposer.probeClip(f,r.mime,()->destroyed||r.cancelled);
   r.hash=StudioVideoComposer.digest(f,()->destroyed||r.cancelled);
   ready=true;return f;
  }finally{Arrays.fill(buffer,(byte)0);if(!ready)f.delete();}
 }
 private boolean studioMicOrigin(PermissionRequest request){
  // WebView does not expose a frame id here. The trusted top URL is checked;
  // the app has a default-src 'none' CSP (no embedded frames), blocks all
  // nonlocal requests and navigation, and rejects all non-audio resources.
  if(request==null||!studioPngOrigin())return false;
  Uri u=request.getOrigin();return local(u)&&(u.getPath()==null||u.getPath().isEmpty()||"/".equals(u.getPath()))&&u.getQuery()==null&&u.getFragment()==null&&Arrays.equals(request.getResources(),new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
 }
 private void dismissStudioMicrophoneDialog(){if(studioMicDialog!=null){AlertDialog d=studioMicDialog;studioMicDialog=null;d.setOnCancelListener(null);d.dismiss();}}
 private void finishStudioMicrophone(PermissionRequest request,boolean grant){
  if(studioMicRequest!=request)return;studioMicRequest=null;dismissStudioMicrophoneDialog();
  if(grant&&studioMicOrigin(request)&&checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED)request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
  else request.deny();
 }
 private void askStudioMicrophone(PermissionRequest request){
  if(!studioMicOrigin(request)||studioMicRequest!=null||studioMicRuntimePending||studioVideoBusy()||studioWavBusy()||studioClipBusy()||studioPngPicking||studioPngReading||studioPngId!=null||artId!=null||exportId!=null||videoId!=null||!hasWindowFocus()){request.deny();return;}
  studioMicRequest=request;
  // OS dialog may no longer appear after a previous runtime grant. Always
  // require an independent native confirmation for this specific request.
  studioMicDialog=new AlertDialog.Builder(this).setTitle("Microfone do PlanejaTech").setMessage("Autorizar gravação de voz neste momento? Grave sua própria voz ou áudio autorizado. O arquivo permanece neste dispositivo.").setPositiveButton("Autorizar gravação",(d,w)->{
   studioMicDialog=null;
   if(studioMicRequest!=request||!studioMicOrigin(request)){finishStudioMicrophone(request,false);return;}
   if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED){finishStudioMicrophone(request,true);return;}
   studioMicRuntimePending=true;try{requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},STUDIO_MIC_PERMISSION);}catch(Exception e){studioMicRuntimePending=false;finishStudioMicrophone(request,false);}
  }).setNegativeButton("Cancelar",(d,w)->finishStudioMicrophone(request,false)).setOnCancelListener(d->finishStudioMicrophone(request,false)).show();
 }
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
  super.onRequestPermissionsResult(request,permissions,results);if(request!=STUDIO_MIC_PERMISSION)return;studioMicRuntimePending=false;PermissionRequest p=studioMicRequest;
  if(p!=null)finishStudioMicrophone(p,permissions.length==1&&results.length==1&&android.Manifest.permission.RECORD_AUDIO.equals(permissions[0])&&results[0]==android.content.pm.PackageManager.PERMISSION_GRANTED);
 }
 @Override protected void onActivityResult(int request,int result,Intent intent){super.onActivityResult(request,result,intent);
  if(request==StudioPresentationBridge.SAVE_REQUEST){if(studioPresentation!=null)studioPresentation.pickerResult(result,intent);return;}
  if(request==StudioVideoBridge.SAVE_REQUEST){if(studioVideo!=null)studioVideo.pickerResult(result,intent);return;}
  if(request==IMPORT_STUDIO_WAV){studioWavPicking=false;String id=studioWavId;if(id==null)return;
   if(result!=RESULT_OK||intent==null||intent.getData()==null){clearStudioWav();studioWavEvent(id,"cancelled",0,null);return;}
   Uri uri=intent.getData();StudioWavRequest read=new StudioWavRequest(id);studioWavRequest=read;
   read.timeout=()->{if(studioWavRequest==read&&!read.cancelled&&id.equals(studioWavId)){cancelStudioWavRead();clearStudioWav();studioWavEvent(id,"timeout",0,null);}};
   handler.postDelayed(read.timeout,STUDIO_WAV_TIMEOUT_MS);
   new Thread(()->{File file=null;try{file=readStudioWavOriginal(uri,read);}catch(Exception ignored){}final File ready=file;runOnUiThread(()->{
    handler.removeCallbacks(read.timeout);if(studioWavRequest!=read){if(ready!=null)ready.delete();return;}
    read.workerFinished=true;releaseStudioWavWorker(read);
    if(read.cancelled||!studioPngOrigin()||!id.equals(studioWavId)){if(ready!=null)ready.delete();return;}
    if(ready==null||ready.length()<44||ready.length()>MAX_STUDIO_WAV){if(ready!=null)ready.delete();clearStudioWav();studioWavEvent(id,"error",0,null);return;}
    studioWavFile=ready;studioWavLength=(int)ready.length();studioWavOffset=0;refreshStudioWavExpiry(id);studioWavEvent(id,"ready",studioWavLength,null);
   });},"PlanejaTech-studio-wav").start();return;
  }
  if(request==IMPORT_STUDIO_CLIP){studioClipPicking=false;String id=studioClipId;if(id==null)return;
   if(result!=RESULT_OK||intent==null||intent.getData()==null){clearStudioClip();studioClipEvent(id,"cancelled",0,null);return;}
   Uri uri=intent.getData();StudioClipRequest read=new StudioClipRequest(id);studioClipRequest=read;
   read.timeout=()->{if(studioClipRequest==read&&!read.cancelled&&id.equals(studioClipId)){cancelStudioClipRead();clearStudioClip();studioClipEvent(id,"failed",0,null);}};
   handler.postDelayed(read.timeout,STUDIO_CLIP_TIMEOUT_MS);
   new Thread(()->{File file=null;try{file=readStudioClipOriginal(uri,read);}catch(Exception ignored){}final File ready=file;runOnUiThread(()->{
    handler.removeCallbacks(read.timeout);if(studioClipRequest!=read){if(ready!=null)ready.delete();return;}
    read.workerFinished=true;releaseStudioClipWorker(read);
    if(read.cancelled||!studioPngOrigin()||!id.equals(studioClipId)){if(ready!=null)ready.delete();return;}
    if(ready==null||ready.length()<16||ready.length()>MAX_STUDIO_CLIP){if(ready!=null)ready.delete();clearStudioClip();studioClipEvent(id,"failed",0,null);return;}
    studioClipMime=read.mime;studioClipSha=read.hash;studioClipFile=ready;studioClipLength=(int)ready.length();studioClipOffset=0;refreshStudioClipExpiry(id);studioClipEvent(id,"ready",studioClipLength,null);
   });},"PlanejaTech-studio-clip").start();return;
  }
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
 @Override protected void onDestroy(){destroyed=true;if(studioVideo!=null)studioVideo.destroy();if(studioPresentation!=null)studioPresentation.destroy();clearBytes();clearVideo();cancelStudioWavRead();clearStudioWav();studioWavPicking=false;cancelStudioClipRead();clearStudioClip();studioClipPicking=false;if(studioMicRequest!=null)finishStudioMicrophone(studioMicRequest,false);dismissStudioMicrophoneDialog();studioMicRuntimePending=false;cancelStudioPngRead();clearStudioPng();studioPngPicking=false;studioPngReading=false;videoId=null;if(web!=null){web.removeJavascriptInterface("PlanejaAndroid");web.destroy();}super.onDestroy();if(isFinishing())android.os.Process.killProcess(android.os.Process.myPid());}
}
