package org.example.planeja.a11yfixture;
import android.app.*;
import android.content.*;
import android.graphics.Rect;
import android.os.*;
import android.view.*;
import java.io.*;
import java.util.regex.*;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.*;
import java.util.*;

public final class DiagnosticInstrumentation extends Instrumentation {
 private static final String PKG="org.example.planeja.a11yfixture", CB="android.widget.CheckBox", BTN="android.widget.Button";
 private UiAutomation automation;
 @Override public void onCreate(Bundle args){super.onCreate(args);start();}
 @Override public void onStart(){
  Bundle result=new Bundle();JSONObject report=new JSONObject();int code=Activity.RESULT_OK;String stage="setup";JSONArray snapshots=new JSONArray();
  try {
   report.put("scope","fixture-only");report.put("productGate","NOT_RUN");report.put("diagnosticOnly",true).put("snapshots",snapshots);
   if(!PKG.equals(getTargetContext().getPackageName())||Build.VERSION.SDK_INT!=35||!"user".equals(Build.TYPE))throw new IllegalStateException("unexpected fixture target");
   Intent launch=new Intent(getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);
   startActivitySync(launch);automation=getUiAutomation();
   report.put("imageFingerprint",Build.FINGERPRINT);
   android.content.pm.PackageInfo web=android.webkit.WebView.getCurrentWebViewPackage();
   if(web==null)throw new IllegalStateException("WebView provider unavailable");
   report.put("webViewPackage",web.packageName);report.put("webViewVersion",web.versionName);
   JSONObject cases=new JSONObject();report.put("cases",cases);
   snapshots.put(snap("beforeControls"));
   for(String prefix:new String[]{"QA_NATIVE","QA_HTML_SIMPLE","QA_HTML_EQUIV"}){
    stage=prefix;snapshots.put(snap("before_"+prefix));
    cases.put(prefix,runControl(prefix,false));
    snapshots.put(snap("after_"+prefix));
   }
   stage="customObserveOnly";snapshots.put(snap(stage));
   report.put("status","OBSERVED");
  }catch(Exception e){
   code=Activity.RESULT_CANCELED;
   try{report.put("status","HARNESS_ERROR");report.put("stage",stage);report.put("errorType",e.getClass().getSimpleName());snapshots.put(snap("failure_"+stage));}catch(JSONException ignored){}
  } finally {
   result.putString("fixtureJson",report.toString());
   finish(code,result);
  }
 }

 private static final String[] DIAG_CONTROLS={"QA_NATIVE","QA_HTML_SIMPLE","QA_HTML_EQUIV","QA_ARIA_CUSTOM","QA_HTML_DISABLED","QA_ARIA_DISABLED","QA_HTML_BUTTON"};
 private JSONObject snap(String stage){
 JSONObject r=new JSONObject();try{
  r.put("stage",stage);AccessibilityNodeInfo root=root();Rect viewport=new Rect();root.getBoundsInScreen(viewport);
  r.put("viewport",new JSONArray(Arrays.asList(viewport.left,viewport.top,viewport.right,viewport.bottom)));
  JSONArray rows=new JSONArray();r.put("rows",rows);ArrayDeque<AccessibilityNodeInfo> stack=new ArrayDeque<>();stack.push(root);
  int count=0;Map<String,Integer> found=new HashMap<>(),exact=new HashMap<>(),visible=new HashMap<>();
  while(!stack.isEmpty()){
   if(++count>1000)throw new IllegalStateException("hierarchy budget");AccessibilityNodeInfo n=stack.pop();
   for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo c=n.getChild(i);if(c!=null)stack.push(c);}
   if(n.getPackageName()==null||!PKG.contentEquals(n.getPackageName()))continue;
   String cls=String.valueOf(n.getClassName());if(!cls.matches("android\\.[A-Za-z0-9_.]+"))cls="OTHER";
   JSONArray marks=new JSONArray();Rect b=new Rect();n.getBoundsInScreen(b);boolean in=Rect.intersects(b,viewport)&&!b.isEmpty();
   for(String p:DIAG_CONTROLS)for(String suffix:new String[]{"","_GO","_RESULT_ON","_RESULT_OFF","_EVENTS"}){
    String label=p+suffix;if(!(marker(n.getText(),label)||marker(n.getContentDescription(),label)))continue;marks.put(label);
    if(suffix.isEmpty()){found.put(p,found.getOrDefault(p,0)+1);if(cls.equals(p.equals("QA_HTML_BUTTON")?BTN:CB)){exact.put(p,exact.getOrDefault(p,0)+1);if(in&&n.isVisibleToUser())visible.put(p,visible.getOrDefault(p,0)+1);}}
   }
   if(marks.length()==0&&n!=root&&!n.isScrollable()&&!cls.equals("android.webkit.WebView"))continue;
   rows.put(new JSONObject().put("markers",marks).put("class",cls).put("bounds",new JSONArray(Arrays.asList(b.left,b.top,b.right,b.bottom))).put("inViewport",in).put("visibleToUser",n.isVisibleToUser()).put("checkable",n.isCheckable()).put("checked",n.isChecked()).put("enabled",n.isEnabled()).put("clickable",n.isClickable()).put("focused",n.isFocused()).put("focusable",n.isFocusable()).put("scrollable",n.isScrollable()).put("stateDescriptionPresent",n.getStateDescription()!=null));
  }
  JSONObject targets=new JSONObject();for(String p:DIAG_CONTROLS){int f=found.getOrDefault(p,0),e=exact.getOrDefault(p,0);targets.put(p,f==0?"MISSING_MARKER":e==0?"CLASS_MISMATCH":e!=1?"AMBIGUOUS_EXPECTED_CLASS":visible.getOrDefault(p,0)==1?"EXPECTED_CLASS_VISIBLE":"EXPECTED_CLASS_OFFSCREEN");}
  r.put("targetStatus",targets).put("nodeCount",count).put("status","OBSERVED");
 }catch(Exception e){try{r.put("status","HARNESS_ERROR").put("errorType",e.getClass().getSimpleName());}catch(JSONException ignored){}}
 return r;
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
    return c.put("result",status).put("buttonEnabled",b.getBoolean("enabled")).put("button",b).put("events",findEventsFrom(root,prefix));
   }catch(IllegalStateException e){if(SystemClock.uptimeMillis()>end)throw e;SystemClock.sleep(250);}
  }while(true);
 }
 private static final String[] EVENT_KEYS={"pd","pu","click","change","kd","ku"};
 private JSONObject findEventsFrom(AccessibilityNodeInfo root,String prefix)throws Exception {
  return findFrom(root,prefix+"_EVENTS","android.widget.TextView","android.view.View").getJSONObject("events");
 }
 private static boolean expectedTransition(JSONObject before,JSONObject after,boolean expected)throws JSONException{
  return after.getString("result").equals(expected?"ON":"OFF")&&after.getBoolean("buttonEnabled")==expected&&after.getJSONObject("events").getInt("change")==before.getJSONObject("events").getInt("change")+1;
 }
 private JSONObject waitTransition(String prefix,JSONObject before,boolean expected)throws Exception{
  long started=SystemClock.uptimeMillis();JSONObject last;
  while(true){
   last=observe(prefix);
   if(expectedTransition(before,last,expected))return last.put("transitionObserved",true).put("waitMs",SystemClock.uptimeMillis()-started);
   if(last.getJSONObject("events").getInt("change")>before.getJSONObject("events").getInt("change")+1||SystemClock.uptimeMillis()-started>=10000)
    return last.put("transitionObserved",false).put("waitMs",SystemClock.uptimeMillis()-started);
   SystemClock.sleep(250);
  }
 }

 private JSONObject sampleFixed(String prefix,JSONObject confirmed)throws Exception{
  JSONArray samples=new JSONArray();long anchor=SystemClock.uptimeMillis();
  samples.put(new JSONObject().put("plannedMs",0).put("startedMs",0).put("state",confirmed));
  for(int planned:new int[]{250,500,1000}){
   SystemClock.sleep(Math.max(0,anchor+planned-SystemClock.uptimeMillis()));
   long began=SystemClock.uptimeMillis()-anchor;JSONObject entry=new JSONObject().put("plannedMs",planned).put("startedMs",began);
   try{AccessibilityNodeInfo root=root();JSONObject node=findFrom(root,prefix,CB),button=findFrom(root,prefix+"_GO",BTN),events=findEventsFrom(root,prefix);String result=null;
    for(String v:new String[]{"ON","OFF"}){try{findFrom(root,prefix+"_RESULT_"+v,"android.widget.TextView","android.view.View");}catch(IllegalStateException e){if(!"missing fixture control".equals(e.getMessage()))throw e;continue;}if(result!=null)throw new IllegalStateException("ambiguous result");result=v;}
    if(result==null)throw new IllegalStateException("result absent");entry.put("state",node.put("result",result).put("buttonEnabled",button.getBoolean("enabled")).put("events",events));
   }catch(Exception e){entry.put("status","HARNESS_ERROR").put("errorType",e.getClass().getSimpleName());}
   samples.put(entry.put("finishedMs",SystemClock.uptimeMillis()-anchor));
  }
  return new JSONObject().put("confirmedChange",confirmed.getJSONObject("events").getInt("change")).put("samples",samples);
 }

 private JSONObject runControl(String prefix,boolean keyboard)throws Exception{
  JSONArray samples=new JSONArray();JSONArray fixed=new JSONArray();JSONObject before=observe(prefix);samples.put(before);
  if(!before.getBoolean("enabled")||!"OFF".equals(before.getString("result"))||before.getBoolean("buttonEnabled"))throw new IllegalStateException("expected enabled OFF control");
  for(boolean expected:new boolean[]{true,false}){
   if(keyboard){if(!observe(prefix).getBoolean("focused"))throw new IllegalStateException("keyboard target lost focus");shellInput("input keyevent 62");}else tap(before);
   before=waitTransition(prefix,before,expected);samples.put(before);
   if(prefix.equals("QA_NATIVE")&&before.getBoolean("transitionObserved"))fixed.put(sampleFixed(prefix,before));
   if(!before.getBoolean("transitionObserved")){
    boolean anyNoncheckable=false;for(int i=0;i<samples.length();i++)anyNoncheckable|=!samples.getJSONObject(i).getBoolean("checkable");
    return new JSONObject().put("samples",samples).put("fixedSemanticSamples",fixed).put("behavior","FAIL").put("semantic",anyNoncheckable?"FAIL":"NOT_VERIFIED");
   }
  }
  boolean semantic=true,behavior=true;
  for(int i=0;i<3;i++){
   JSONObject x=samples.getJSONObject(i);boolean expected=i==1;
   semantic &=x.getBoolean("checkable")&&x.getBoolean("enabled")&&x.getBoolean("checked")==expected;
   behavior &=x.getString("result").equals(expected?"ON":"OFF")&&x.getBoolean("buttonEnabled")==expected;
   if(keyboard){
    semantic &=x.getBoolean("focused");behavior &=x.getBoolean("focused");
    if(i>0){
     JSONObject prev=samples.getJSONObject(i-1).getJSONObject("events"),current=x.getJSONObject("events");
     behavior &=current.getInt("kd")==prev.getInt("kd")+1&&current.getInt("ku")==prev.getInt("ku")+1;
    }
   }
  }
  return new JSONObject().put("samples",samples).put("fixedSemanticSamples",fixed).put("semantic",semantic?"PASS":"FAIL").put("behavior",behavior?"PASS":"FAIL");
 }
 private JSONObject focusCustomWithTab()throws Exception{
  boolean first=observe("QA_ARIA_CUSTOM").getBoolean("focused"),moved=!first;
  JSONArray focus=new JSONArray().put(first);
  for(int i=0;i<16;i++){
   shellInput("input keyevent 61");SystemClock.sleep(300);
   boolean current=observe("QA_ARIA_CUSTOM").getBoolean("focused");focus.put(current);
   if(!current)moved=true;
   if(moved&&current)return new JSONObject().put("status","OBSERVED").put("focusSequence",focus);
  }
  return new JSONObject().put("status","NOT_OBSERVED").put("focusSequence",focus);
 }
 private JSONObject negative(String prefix)throws Exception{
  AccessibilityNodeInfo root=root();JSONObject before=findFrom(root,prefix,CB),start=findEventsFrom(root,prefix);
  if(prefix.equals("QA_HTML_DISABLED")&&before.getBoolean("enabled"))throw new IllegalStateException("HTML disabled positive guard unexpectedly enabled");
  tap(before);long started=SystemClock.uptimeMillis();JSONArray seen=new JSONArray();boolean behavior=true,semantic=before.getBoolean("checkable")&&!before.getBoolean("enabled")&&!before.getBoolean("checked");
  do{
   root=root();JSONObject after=findFrom(root,prefix,CB),events=findEventsFrom(root,prefix);
   seen.put(new JSONObject().put("node",after).put("events",events));
   behavior &=events.getInt("change")==start.getInt("change")&&!after.getBoolean("checked");
   semantic &=after.getBoolean("checkable")&&!after.getBoolean("enabled")&&!after.getBoolean("checked");
   if(!behavior)break;SystemClock.sleep(250);
  }while(SystemClock.uptimeMillis()-started<3000);
  JSONObject last=seen.getJSONObject(seen.length()-1),keyboard=new JSONObject().put("status","NOT_RUN").put("reason","disabled control did not receive focus after real tap");
  if(prefix.equals("QA_ARIA_DISABLED")&&last.getJSONObject("node").getBoolean("focused")){
   JSONObject base=last.getJSONObject("events");shellInput("input keyevent 62");started=SystemClock.uptimeMillis();
   JSONArray samples=new JSONArray();boolean stable=true;JSONObject ev=null;
   do{
    root=root();JSONObject n=findFrom(root,prefix,CB);ev=findEventsFrom(root,prefix);samples.put(new JSONObject().put("node",n).put("events",ev));
    stable &=ev.getInt("change")==base.getInt("change")&&!n.getBoolean("checked");
    if(!stable)break;SystemClock.sleep(250);
   }while(SystemClock.uptimeMillis()-started<3000);
   boolean received=ev!=null&&ev.getInt("kd")==base.getInt("kd")+1&&ev.getInt("ku")==base.getInt("ku")+1;
   keyboard=new JSONObject().put("status",received?"OBSERVED":"NOT_VERIFIED").put("behavior",received&&stable?"PASS":!stable?"FAIL":"NOT_VERIFIED").put("observations",samples);
  }
  boolean touchReached=last.getJSONObject("events").getInt("click")>start.getInt("click");
  return new JSONObject().put("before",before).put("eventsBefore",start).put("observations",seen).put("keyboard",keyboard).put("touchReached",touchReached).put("behavior",!behavior?"FAIL":prefix.equals("QA_ARIA_DISABLED")&&!touchReached?"NOT_VERIFIED":"PASS").put("semantic",semantic?"PASS":"FAIL");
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
  JSONObject result=new JSONObject().put("label",label).put("class",n.getClassName().toString()).put("bounds",new JSONArray(Arrays.asList(b.left,b.top,b.right,b.bottom))).put("checkable",n.isCheckable()).put("checked",n.isChecked()).put("enabled",n.isEnabled()).put("clickable",n.isClickable()).put("stateDescription",state==null?JSONObject.NULL:state).put("focused",n.isFocused()).put("focusable",n.isFocusable()).put("actions",actions);
  if(label.endsWith("_EVENTS")){
   String regex=Pattern.quote(label);for(String key:EVENT_KEYS)regex+=" "+key+"=(0|[1-9][0-9]{0,3})";
   Pattern pattern=Pattern.compile(regex);
   Set<String> texts=new HashSet<>();if(n.getText()!=null)texts.add(n.getText().toString());if(n.getContentDescription()!=null)texts.add(n.getContentDescription().toString());
   JSONObject events=null;
   for(String t:texts){Matcher matcher=pattern.matcher(t);if(matcher.matches()){if(events!=null)throw new IllegalStateException("ambiguous event counter");events=new JSONObject();for(int i=0;i<EVENT_KEYS.length;i++)events.put(EVENT_KEYS[i],Integer.parseInt(matcher.group(i+1)));}}
   if(events==null)throw new IllegalStateException("missing event counter");result.put("events",events);
  }
  return result;
 }
 private static boolean marker(CharSequence t,String s){return t!=null&&(t.toString().equals(s)||(t.toString().startsWith(s)&&t.length()>s.length()&&Character.isWhitespace(t.charAt(s.length()))));}
 private void tap(JSONObject n)throws Exception{
  JSONArray b=n.getJSONArray("bounds");
  JSONArray current=find(n.getString("label"),CB).getJSONArray("bounds");
  if(!b.toString().equals(current.toString()))throw new IllegalStateException("target moved before touch");
  int x=(b.getInt(0)+b.getInt(2))/2,y=(b.getInt(1)+b.getInt(3))/2;
  if(x<0||y<0||x>900||y>2400)throw new IllegalStateException("touch outside fixture viewport");
  shellInput("input tap "+x+" "+y);
 }
 private void shellInput(String command)throws Exception{
  // Fixed synthetic commands only: same Android shell route as external adb input,
  // not injection via UiAutomation MotionEvent and not an app-internal action.
  if(!command.matches("input (tap [0-9]+ [0-9]+|keyevent (61|62))"))throw new IllegalArgumentException("unexpected fixture command");
  root();
  // API 35 UiAutomationConnection invokes Runtime.exec directly, not a shell expression.
  // The returned descriptor is stdout, not a process exit code. Actual observed state is the oracle.
  ParcelFileDescriptor pfd=automation.executeShellCommand(command);
  try(InputStream in=new ParcelFileDescriptor.AutoCloseInputStream(pfd);ByteArrayOutputStream out=new ByteArrayOutputStream()){
   byte[] b=new byte[128];for(int n;(n=in.read(b))!=-1;){if(out.size()+n>1024)throw new IllegalStateException("input command output oversized");out.write(b,0,n);}
   if(!out.toString("UTF-8").trim().isEmpty())throw new IllegalStateException("unexpected fixture input output");
  }
 }
}
