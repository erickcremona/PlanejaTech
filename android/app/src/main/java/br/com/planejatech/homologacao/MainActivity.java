package br.com.planejatech.homologacao;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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
 private static final int SAVE=90;
 private static final int MAX_DOC=16*1024*1024;
 private final Handler handler=new Handler(Looper.getMainLooper());
 private WebView web; private String origin,exportId; private byte[] exportBytes; private boolean destroyed;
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
  @JavascriptInterface public void save(String id,String name,String mime,String content){runOnUiThread(()->{try{if(destroyed||exportId!=null||id==null||!id.matches("[a-zA-Z0-9-]{1,80}")||name==null||!name.matches("[A-Za-z0-9_ .-]{1,140}\\.(csv|docx)")||name.contains("..")||content==null||content.length()>MAX_DOC*2||!("text/csv;charset=utf-8".equalsIgnoreCase(mime)||"text/csv; charset=utf-8".equalsIgnoreCase(mime)||"text/csv".equals(mime)||"application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mime)))throw new Exception();byte[] data=Base64.decode(content,Base64.DEFAULT);if(data.length==0||data.length>MAX_DOC)throw new Exception();exportId=id;exportBytes=data;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(mime.split(";")[0]);i.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(i,SAVE);}catch(Exception e){if(id!=null&&id.equals(exportId)){exportId=null;clearBytes();}complete(id,false);}});}
  @JavascriptInterface public void print(){runOnUiThread(()->{if(!destroyed&&web!=null){PrintManager pm=(PrintManager)getSystemService(PRINT_SERVICE);pm.print("PlanejaTech",web.createPrintDocumentAdapter("PlanejaTech"),null);}});}
 }
 private void complete(String id,boolean ok){if(web!=null&&!destroyed&&id!=null)web.evaluateJavascript("window.dispatchEvent(new CustomEvent('planeja-android-export',{detail:{id:"+JSONObject.quote(id)+",saved:"+ok+"}}))",null);}
 private void clearBytes(){if(exportBytes!=null)Arrays.fill(exportBytes,(byte)0);exportBytes=null;}
 @Override protected void onActivityResult(int request,int result,Intent intent){super.onActivityResult(request,result,intent);if(request!=SAVE||exportId==null)return;String id=exportId;boolean saved=false;try{if(result==RESULT_OK&&intent!=null&&intent.getData()!=null&&"content".equals(intent.getData().getScheme()))try(OutputStream out=getContentResolver().openOutputStream(intent.getData(),"w")){if(out!=null){out.write(exportBytes);saved=true;}}}catch(Exception ignored){}finally{exportId=null;clearBytes();complete(id,saved);}}
 @Override public void onBackPressed(){moveTaskToBack(true);}
 @Override protected void onDestroy(){destroyed=true;clearBytes();if(web!=null){web.removeJavascriptInterface("PlanejaAndroid");web.destroy();}super.onDestroy();if(isFinishing())android.os.Process.killProcess(android.os.Process.myPid());}
}
