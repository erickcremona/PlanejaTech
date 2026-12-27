package org.example.planeja.a11yfixture;
import android.app.Activity;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.*;
import android.webkit.*;
import java.io.*;

public final class MainActivity extends Activity {
 @Override public void onCreate(Bundle state){
  super.onCreate(state);
  LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);
  root.setOnApplyWindowInsetsListener((v,insets)->{android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());v.setPadding(i.left,i.top,i.right,i.bottom);return insets;});
  CheckBox nativeBox=new CheckBox(this);nativeBox.setText("QA_NATIVE");
  TextView result=new TextView(this);result.setText("QA_NATIVE_RESULT_OFF");
  TextView events=new TextView(this);events.setText("QA_NATIVE_EVENTS pd=0 pu=0 click=0 change=0 kd=0 ku=0");
  int[] count={0};
  Button go=new Button(this);go.setText("QA_NATIVE_GO");go.setEnabled(false);
  nativeBox.setOnCheckedChangeListener((b,checked)->{result.setText("QA_NATIVE_RESULT_"+(checked?"ON":"OFF"));go.setEnabled(checked);events.setText("QA_NATIVE_EVENTS pd=0 pu=0 click=0 change="+(++count[0])+" kd=0 ku=0");});
  root.addView(nativeBox);root.addView(result);root.addView(events);root.addView(go);
  WebView web=new WebView(this);WebView.setWebContentsDebuggingEnabled(false);
  WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);
  settings.setDomStorageEnabled(false);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
  settings.setBlockNetworkLoads(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  settings.setSupportMultipleWindows(false);settings.setJavaScriptCanOpenWindowsAutomatically(false);
  root.addView(web,new LinearLayout.LayoutParams(-1,0,1f));setContentView(root);
  try(InputStream i=getAssets().open("comparison.html");ByteArrayOutputStream out=new ByteArrayOutputStream()){
   byte[] bytes=new byte[2048];for(int n;(n=i.read(bytes))!=-1;)out.write(bytes,0,n);
   web.loadDataWithBaseURL(null,out.toString("UTF-8"),"text/html","UTF-8",null);
  }catch(IOException error){throw new IllegalStateException("fixture HTML missing",error);}
 }
}
