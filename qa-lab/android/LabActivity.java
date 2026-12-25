package br.com.planejatech.medialab;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import android.media.*;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
public final class LabActivity extends Activity {
 public final class Bridge {
 @JavascriptInterface public void progress(String value){if(value.matches("[a-z_0-9]{1,40}"))try{save("progress.json",new JSONObject().put("stage",value).toString());}catch(Exception ignored){}}
 @JavascriptInterface public void result(String value){try{new JSONObject(value);save("receipt.json",value);}catch(Exception e){try{save("failure.json","{\"error\":\"invalid_lab_output\"}");}catch(Exception ignored){}}}}
 private WebView web;
 private TextToSpeech tts;
 private synchronized void save(String name,String data) throws Exception {
  if(data.length()>8*1024*1024)throw new IOException("lab cap");
  try(FileOutputStream f=openFileOutput(name+".tmp",MODE_PRIVATE)){f.write(data.getBytes(StandardCharsets.UTF_8));f.getFD().sync();}
  if(!new File(getFilesDir(),name+".tmp").renameTo(new File(getFilesDir(),name)))throw new IOException("rename failed");
 }
 @Override public void onCreate(Bundle b){super.onCreate(b);
  web=new WebView(this);setContentView(web);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMediaPlaybackRequiresUserGesture(true);
  web.setWebChromeClient(new WebChromeClient(){@Override public boolean onConsoleMessage(ConsoleMessage m){android.util.Log.i("MediaLab","console "+m.messageLevel()+" line "+m.lineNumber());return true;}});
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
   @Override public void onPageFinished(WebView v,String url){v.evaluateJavascript("JSON.stringify({ready:!!document.getElementById('start'),media:typeof MediaRecorder,canvas:typeof HTMLCanvasElement.prototype.captureStream})",value->{try{save("page-ready.json",value);}catch(Exception ignored){}});}
   @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame())try{save("page-error.json",new JSONObject().put("code",e.getErrorCode()).toString());}catch(Exception ignored){}}
  });
  web.addJavascriptInterface(new Bridge(),"Lab");
  web.loadUrl("file:///android_asset/index.html");
  new Thread(()->NativeMediaFixture.run(getFilesDir())).start();
  try{
   JSONArray encoders=new JSONArray();for(MediaCodecInfo info:new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos())if(info.isEncoder())for(String type:info.getSupportedTypes())if(type.equalsIgnoreCase("video/avc")||type.equalsIgnoreCase("audio/mp4a-latm"))encoders.put(new JSONObject().put("name",info.getName()).put("type",type));
   save("native-codecs.json",encoders.toString());
  }catch(Exception ignored){}
  tts=new TextToSpeech(this,status->{try{
   if(status!=TextToSpeech.SUCCESS){save("native-voice.json","{\"available\":false,\"reason\":\"init_failed\"}");return;}
   android.speech.tts.Voice voice=null;int count=0;
   for(android.speech.tts.Voice v:tts.getVoices())if(!v.isNetworkConnectionRequired()&&!v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)){count++;if(voice==null||v.getLocale().getLanguage().equals("pt"))voice=v;}
   if(voice==null){save("native-voice.json","{\"available\":false,\"reason\":\"no_installed_offline_voice\"}");return;}
   final int n=count;tts.setVoice(voice);
   tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){@Override public void onStart(String id){}@Override public void onDone(String id){try{save("native-voice.json",new JSONObject().put("available",true).put("voice_count",n).put("local_wav",new File(getFilesDir(),"narration.wav").length()>44).toString());}catch(Exception ignored){}}@Override public void onError(String id){try{save("native-voice.json","{\"available\":true,\"local_wav\":false}");}catch(Exception ignored){}}});
   int rc=tts.synthesizeToFile("Este é um teste fictício de sala de aula.",new Bundle(),new File(getFilesDir(),"narration.wav"),"qa");
   if(rc!=TextToSpeech.SUCCESS)save("native-voice.json","{\"available\":true,\"local_wav\":false}");
  }catch(Exception e){try{save("native-voice.json","{\"available\":false,\"reason\":\"capability_error\"}");}catch(Exception ignored){}}});
 }
 @Override protected void onDestroy(){if(tts!=null)tts.shutdown();if(web!=null){web.removeJavascriptInterface("Lab");web.destroy();}super.onDestroy();}
}
