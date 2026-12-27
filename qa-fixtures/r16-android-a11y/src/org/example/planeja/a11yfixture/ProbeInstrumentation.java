package org.example.planeja.a11yfixture;
import android.app.*;
import android.content.*;
import android.graphics.Rect;
import android.os.*;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.*;
import java.util.*;

public final class ProbeInstrumentation extends Instrumentation {
 private static final String PKG="org.example.planeja.a11yfixture", CB="android.widget.CheckBox", BTN="android.widget.Button";
 private UiAutomation automation;
 @Override public void onCreate(Bundle args){super.onCreate(args);start();}
 @Override public void onStart(){
  Bundle result=new Bundle();JSONObject report=new JSONObject();int code=Activity.RESULT_OK;
  try {
   report.put("scope","fixture-only");report.put("productGate","NOT_RUN");
   if(!PKG.equals(getTargetContext().getPackageName())||Build.VERSION.SDK_INT!=35||!"user".equals(Build.TYPE))throw new IllegalStateException("unexpected fixture target");
   Intent launch=new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);
   startActivitySync(launch);automation=getUiAutomation();
   report.put("imageFingerprint",Build.FINGERPRINT);
   android.content.pm.PackageInfo web=android.webkit.WebView.getCurrentWebViewPackage();
   if(web==null)throw new IllegalStateException("WebView provider unavailable");
   report.put("webViewPackage",web.packageName);report.put("webViewVersion",web.versionName);
   JSONObject cases=new JSONObject();report.put("cases",cases);
   for(String prefix:new String[]{"QA_NATIVE","QA_HTML_SIMPLE","QA_HTML_EQUIV"}){
    JSONArray samples=new JSONArray();JSONObject before=observe(prefix);samples.put(before);
    if(!before.getBoolean("enabled"))throw new IllegalStateException("expected enabled fixture control");
    for(int i=0;i<2;i++){tap(before);before=observe(prefix);samples.put(before);}
    boolean semantic=true,behavior=true;
    for(int i=0;i<3;i++){
     JSONObject s=samples.getJSONObject(i);boolean expected=i==1;
     semantic &= s.getBoolean("checkable")&&s.getBoolean("enabled")&&s.getBoolean("checked")==expected;
     behavior &= s.getString("result").equals(expected?"ON":"OFF")&&s.getBoolean("buttonEnabled")==expected;
    }
    cases.put(prefix,new JSONObject().put("samples",samples).put("semantic",semantic?"PASS":"FAIL").put("behavior",behavior?"PASS":"FAIL"));
   }
   JSONObject disabled=find("QA_HTML_DISABLED",CB),plain=find("QA_HTML_BUTTON",BTN);
   if(disabled.getBoolean("enabled"))throw new IllegalStateException("negative unexpectedly enabled");
   tap(disabled);JSONObject after=find("QA_HTML_DISABLED",CB);
   report.put("negative",new JSONObject().put("disabledBefore",disabled).put("disabledAfter",after).put("plain",plain)
    .put("behavior",!after.getBoolean("enabled")&&!after.getBoolean("checked")?"PASS":"FAIL")
    .put("semantic",disabled.getBoolean("checkable")&&after.getBoolean("checkable")&&!plain.getBoolean("checkable")&&!plain.getBoolean("checked")&&plain.getBoolean("enabled")?"PASS":"FAIL"));
   report.put("status","OBSERVED");
  }catch(Exception e){
   code=Activity.RESULT_CANCELED;
   try{report.put("status","HARNESS_ERROR");report.put("errorType",e.getClass().getSimpleName());}catch(JSONException ignored){}
  } finally {
   result.putString("fixtureJson",report.toString());
   finish(code,result);
  }
 }
 private JSONObject observe(String prefix)throws Exception{
  // Every observation reconstructed from one fresh accessibility tree.
  long end=SystemClock.uptimeMillis()+15000;
  do {
   try{
    AccessibilityNodeInfo root=root();
    JSONObject c=findFrom(root,prefix,CB),b=findFrom(root,prefix+"_GO",BTN);
    String status=null;
    for(String v:new String[]{"ON","OFF"}){
      try {findFrom(root,prefix+"_RESULT_"+v,"android.widget.TextView","android.view.View");}
      catch(IllegalStateException absent){if(!"missing fixture control".equals(absent.getMessage()))throw absent;continue;}
      if(status!=null)throw new IllegalStateException("ambiguous result");status=v;
    }
    if(status==null)throw new IllegalStateException("result absent");
    return c.put("result",status).put("buttonEnabled",b.getBoolean("enabled")).put("button",b);
   }catch(IllegalStateException e){if(SystemClock.uptimeMillis()>end)throw e;SystemClock.sleep(250);}
  }while(true);
 }
 private AccessibilityNodeInfo root(){
  AccessibilityNodeInfo root=automation.getRootInActiveWindow();
  if(root==null||root.getPackageName()==null||!PKG.contentEquals(root.getPackageName()))throw new IllegalStateException("fixture not foreground");
  return root;
 }
 private JSONObject find(String label,String... classes)throws Exception{return findFrom(root(),label,classes);}
 private JSONObject findFrom(AccessibilityNodeInfo root,String label,String... classes)throws Exception{
  ArrayDeque<AccessibilityNodeInfo> stack=new ArrayDeque<>();ArrayList<AccessibilityNodeInfo> matches=new ArrayList<>();stack.push(root);
  int count=0;
  while(!stack.isEmpty()){
   if(++count>1000)throw new IllegalStateException("unexpected hierarchy size");
   AccessibilityNodeInfo n=stack.pop();
   if(n.getPackageName()!=null&&PKG.contentEquals(n.getPackageName())&&(marker(n.getText(),label)||marker(n.getContentDescription(),label))&&Arrays.asList(classes).contains(String.valueOf(n.getClassName())))matches.add(n);
   for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo child=n.getChild(i);if(child!=null)stack.push(child);}
  }
  if(matches.isEmpty())throw new IllegalStateException("missing fixture control");
  if(matches.size()!=1)throw new IllegalStateException("ambiguous fixture control");
  AccessibilityNodeInfo n=matches.get(0);Rect b=new Rect();n.getBoundsInScreen(b);
  if(b.isEmpty()||!n.isVisibleToUser())throw new IllegalStateException("fixture control not visible");
  JSONArray actions=new JSONArray();for(AccessibilityNodeInfo.AccessibilityAction a:n.getActionList())actions.put(a.getId());
  // Only fixture-specific known marker plus semantic fields, not arbitrary tree text.
  String state=n.getStateDescription()==null?null:n.getStateDescription().toString();
  return new JSONObject().put("label",label).put("class",n.getClassName().toString()).put("bounds",new JSONArray(Arrays.asList(b.left,b.top,b.right,b.bottom))).put("checkable",n.isCheckable()).put("checked",n.isChecked()).put("enabled",n.isEnabled()).put("clickable",n.isClickable()).put("stateDescription",state==null?JSONObject.NULL:state).put("focusable",n.isFocusable()).put("actions",actions);
 }
 private static boolean marker(CharSequence t,String s){return t!=null&&(t.toString().equals(s)||(t.toString().startsWith(s)&&t.length()>s.length()&&Character.isWhitespace(t.charAt(s.length()))));}
 private void tap(JSONObject n)throws Exception{
  JSONArray b=n.getJSONArray("bounds");
  root(); // fixture foreground at the moment of interaction
  float x=(b.getInt(0)+b.getInt(2))/2f,y=(b.getInt(1)+b.getInt(3))/2f;
  long now=SystemClock.uptimeMillis();
  MotionEvent down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,x,y,0);down.setSource(InputDevice.SOURCE_TOUCHSCREEN);
  boolean accepted=automation.injectInputEvent(down,true);down.recycle();
  if(!accepted)throw new IllegalStateException("touch down failed");
  MotionEvent up=MotionEvent.obtain(now,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,x,y,0);up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
  accepted=automation.injectInputEvent(up,true);up.recycle();
  if(!accepted)throw new IllegalStateException("touch up failed");
  SystemClock.sleep(800);
 }
}
