package br.com.planejatech.qatermosr2;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.graphics.Rect;
import android.view.View;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.os.ParcelFileDescriptor;
import java.util.ArrayList;
import java.util.List;
import java.util.Arrays;
public final class ProbeInstrumentation extends Instrumentation {
 private UiAutomation ui;private ProbeActivity activity;
 private final List<String> passed=new ArrayList<>();
 private String stage="setup",baseline="not_observed";
 private int baselineCallbacks=0;
 private boolean controlTap=false;
 private int[] oldCheck,oldConfirm,newCheck,newConfirm;
 @Override public void onCreate(Bundle args){super.onCreate(args);start();}
 private void require(boolean ok){if(!ok)throw new AssertionError(stage);}
 private AccessibilityNodeInfo find(AccessibilityNodeInfo n,String text){if(n==null)return null;if(text.equalsIgnoreCase(n.getText()==null?"":n.getText().toString())&&"br.com.planejatech.qatermosr2".contentEquals(n.getPackageName()==null?"":n.getPackageName()))return n;for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo x=find(n.getChild(i),text);if(x!=null)return x;}return null;}
 private AccessibilityNodeInfo node(String text){for(int i=0;i<50;i++){AccessibilityNodeInfo root=ui.getRootInActiveWindow(),n=find(root,text);if(n!=null&&root.getWindowId()==n.getWindowId())return n;SystemClock.sleep(100);}throw new AssertionError(stage);}
 private boolean stateIs(boolean checked,boolean enabled){for(int i=0;i<15;i++){AccessibilityNodeInfo c=node(ProbeActivity.CHECK),b=node(ProbeActivity.CONFIRM);if(c.isCheckable()&&c.isChecked()==checked&&b.isEnabled()==enabled)return true;SystemClock.sleep(100);}return false;}
 private void state(boolean checked,boolean enabled){require(stateIs(checked,enabled));}
 private void accessible(String t){require(node(t).performAction(AccessibilityNodeInfo.ACTION_CLICK));waitForIdleSync();}
 private boolean focused(View v){boolean[] f={false};runOnMainSync(()->f[0]=v.hasFocus());return f[0];}
 private void touch(String t,View view,String prefix){
  stage=prefix+"_bounds";Rect rect=new Rect();node(t).getBoundsInScreen(rect);require(!rect.isEmpty());
  boolean[] appropriate={false};runOnMainSync(()->{int[] xy=new int[2];view.getLocationOnScreen(xy);Rect visible=new Rect();appropriate[0]=view.isAttachedToWindow()&&view.isShown()&&view.hasWindowFocus()&&view.getGlobalVisibleRect(visible)&&!visible.isEmpty()&&rect.centerX()>=xy[0]&&rect.centerX()<xy[0]+view.getWidth()&&rect.centerY()>=xy[1]&&rect.centerY()<xy[1]+view.getHeight();});require(appropriate[0]);
  SystemClock.sleep(100);Rect second=new Rect();node(t).getBoundsInScreen(second);require(rect.equals(second));
  long now=SystemClock.uptimeMillis();
  stage=prefix+"_down";MotionEvent down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,rect.exactCenterX(),rect.exactCenterY(),0);down.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);boolean d=ui.injectInputEvent(down,true);down.recycle();require(d);
  stage=prefix+"_up";MotionEvent up=MotionEvent.obtain(now,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,rect.exactCenterX(),rect.exactCenterY(),0);up.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);boolean u=ui.injectInputEvent(up,true);up.recycle();require(u);waitForIdleSync();SystemClock.sleep(250);
 }
 private int[] trace(boolean checkbox,int before){int[] a=new int[5];runOnMainSync(()->{a[0]=checkbox?activity.checkDown:activity.confirmDown;a[1]=checkbox?activity.checkUp:activity.confirmUp;a[2]=checkbox?activity.checkClicks:activity.confirmClicks;a[3]=before;a[4]=(checkbox?activity.check:activity.confirm).hasFocus()?1:0;});return a;}
 private boolean consumed(int[] a){return Arrays.equals(a,new int[]{1,1,0,0,1});}
 private void count(int n){for(int i=0;i<20&&ProbeActivity.callbacks.get()!=n;i++)SystemClock.sleep(100);require(ProbeActivity.callbacks.get()==n);}
 private ProbeActivity launch(){Intent i=new Intent(getTargetContext(),ProbeActivity.class);i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);return (ProbeActivity)startActivitySync(i);}
 private void reopen(){accessible(ProbeActivity.REOPEN);state(false,false);}
 private void pass(String id){passed.add(id);}
 private void keyFocus(View v){for(int i=0;i<8&&!focused(v);i++){sendKeyDownUpSync(KeyEvent.KEYCODE_TAB);waitForIdleSync();}require(focused(v));}
 private String ar(int[] a){return a==null?"null":Arrays.toString(a);}
 private String payload(String status){
  return "{\"status\":\""+status+"\",\"stage\":\""+stage+"\",\"scenarios\":["+(passed.isEmpty()?"":"\""+String.join("\",\"",passed)+"\"")+"],\"callback_count\":"+ProbeActivity.callbacks.get()+",\"baseline_callbacks\":"+baselineCallbacks+",\"baseline_finding\":\""+baseline+"\",\"control_tap\":"+controlTap+",\"old_checkbox\":"+ar(oldCheck)+",\"old_confirm\":"+ar(oldConfirm)+",\"new_checkbox\":"+ar(newCheck)+",\"new_confirm\":"+ar(newConfirm)+"}";
 }
 @Override public void onStart(){Bundle out=new Bundle();try{
  ui=getUiAutomation();ProbeActivity.legacyFocusMode=true;activity=launch();stage="legacy_initial";state(false,false);count(0);
  stage="control_reopen";runOnMainSync(()->activity.dialog.dismiss());int g=activity.generation;touch(ProbeActivity.REOPEN,activity.open,"control");stage="control_ready";state(false,false);require(activity.generation>g&&activity.openClicks==1);controlTap=true;
  int bf=focused(activity.check)?1:0;touch(ProbeActivity.CHECK,activity.check,"legacy_check");oldCheck=trace(true,bf);stage="legacy_check_state";
  if(consumed(oldCheck)&&stateIs(false,false)){count(0);baseline="focus_consumed_checkbox";}
  else{
    require(stateIs(true,true)&&oldCheck[0]==1&&oldCheck[1]==1&&oldCheck[2]==1);
    bf=focused(activity.confirm)?1:0;touch(ProbeActivity.CONFIRM,activity.confirm,"legacy_confirm");oldConfirm=trace(false,bf);stage="legacy_confirm_state";
    if(consumed(oldConfirm)&&stateIs(true,true)){count(0);baseline="focus_consumed_confirm";}
    else{count(1);require(oldConfirm[0]==1&&oldConfirm[1]==1&&oldConfirm[2]==1);baseline="not_reproduced";}
  }
  baselineCallbacks=ProbeActivity.callbacks.get();
  ProbeActivity.legacyFocusMode=false;stage="corrected_reopen";activity=launch();state(false,false);
  bf=focused(activity.check)?1:0;touch(ProbeActivity.CHECK,activity.check,"corrected_check");newCheck=trace(true,bf);stage="corrected_check_state";state(true,true);count(baselineCallbacks);require(newCheck[0]==1&&newCheck[1]==1&&newCheck[2]==1);
  bf=focused(activity.confirm)?1:0;touch(ProbeActivity.CONFIRM,activity.confirm,"corrected_confirm");newConfirm=trace(false,bf);stage="corrected_confirm_callback";count(baselineCallbacks+1);require(newConfirm[0]==1&&newConfirm[1]==1&&newConfirm[2]==1);pass("touch_click");
  stage="keyboard_reopen";reopen();stage="keyboard_focus_check";keyFocus(activity.check);stage="keyboard_check_click";sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);waitForIdleSync();stage="keyboard_check_state";state(true,true);stage="keyboard_focus_confirm";keyFocus(activity.confirm);stage="keyboard_confirm_click";sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);waitForIdleSync();stage="keyboard_confirm_callback";count(baselineCallbacks+2);stage="keyboard_click";pass(stage);
  stage="refuse_and_back";reopen();accessible(ProbeActivity.CHECK);state(true,true);accessible("Recusar");count(baselineCallbacks+2);reopen();accessible(ProbeActivity.CHECK);state(true,true);accessible("Voltar");count(baselineCallbacks+2);reopen();pass(stage);
  stage="recreate_while_marked";accessible(ProbeActivity.CHECK);state(true,true);ProbeActivity old=activity;int oldGen=old.generation;runOnMainSync(old::recreate);for(int i=0;i<100&&(ProbeActivity.current==null||ProbeActivity.current==old);i++)SystemClock.sleep(100);activity=ProbeActivity.current;require(activity!=null&&activity!=old);state(false,false);require(activity.generation>oldGen);count(baselineCallbacks+2);pass(stage);
  stage="background_reopen";accessible(ProbeActivity.CHECK);state(true,true);try(java.io.InputStream in=new ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand("input keyevent 3"))){while(in.read()!=-1){} }for(int i=0;i<50&&!activity.stopped;i++)SystemClock.sleep(100);require(activity.stopped);count(baselineCallbacks+2);activity=launch();state(false,false);count(baselineCallbacks+2);pass(stage);
  stage="finish_reopen";accessible(ProbeActivity.CHECK);state(true,true);ProbeActivity prior=activity;runOnMainSync(prior::finish);for(int i=0;i<60&&ProbeActivity.current==prior;i++)SystemClock.sleep(100);activity=launch();state(false,false);count(baselineCallbacks+2);pass(stage);
  stage="complete";out.putString("stream","\nQA_RESULT="+payload("passed")+"\n");finish(-1,out);
 }catch(Throwable e){out.putString("stream","\nQA_RESULT="+payload("failed")+"\n");finish(0,out);}}
}
