package br.com.planeja.ec04witness;
import android.app.Activity;import android.os.Bundle;import android.webkit.*;import android.util.Log;import java.io.*;import java.util.*;
public class Probe extends Activity {
 private static final String ORIGIN="http://127.0.0.1:8765";
 @Override public void onCreate(Bundle b){super.onCreate(b);
 WebView.setWebContentsDebuggingEnabled(false);WebView w=new WebView(this);WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setGeolocationEnabled(false);s.setMediaPlaybackRequiresUserGesture(true);s.setSaveFormData(false);CookieManager.getInstance().setAcceptCookie(false);
 w.setWebChromeClient(new WebChromeClient(){@Override public boolean onConsoleMessage(ConsoleMessage m){if(m.message().startsWith("EC04_"))Log.i("EC04Witness",m.message());return true;}@Override public void onPermissionRequest(PermissionRequest r){r.deny();}});
 w.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}@Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
 String url=r.getUrl().toString();if(url.startsWith(ORIGIN+"/")&&r.getMethod().equals("GET")){String key=url.substring(ORIGIN.length()+1);if(key.isEmpty())key="index.html";if(Arrays.asList("index.html","run.mjs","observe-decoded-timeline.mjs","complete.webm","truncated.webm").contains(key)){try{return new WebResourceResponse(key.endsWith(".webm")?"video/webm":key.endsWith(".mjs")?"text/javascript":"text/html",key.endsWith(".webm")?null:"UTF-8",getAssets().open(key));}catch(IOException ignored){}}}
 return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
 }});
 setContentView(w);w.loadUrl(ORIGIN+"/");}
}
