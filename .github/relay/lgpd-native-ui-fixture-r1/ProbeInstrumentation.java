package br.com.planejatech.qatermos;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.graphics.Rect;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.autofill.AutofillValue;
import android.os.ParcelFileDescriptor;
import java.util.ArrayList;
import java.util.List;

public final class ProbeInstrumentation extends Instrumentation {
 private UiAutomation ui;
 private ProbeActivity activity;
 private final List<String> passed=new ArrayList<>();
 private String stage="setup";
 @Override public void onCreate(Bundle args){super.onCreate(args);start();}
 private void require(boolean ok){if(!ok)throw new AssertionError(stage);}
 private AccessibilityNodeInfo find(AccessibilityNodeInfo n,String text){if(n==null)return null;if(text.equalsIgnoreCase(n.getText()==null?"":n.getText().toString()))return n;for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo x=find(n.getChild(i),text);if(x!=null)return x;}return null;}
 private AccessibilityNodeInfo node(String text){for(int i=0;i<50;i++){AccessibilityNodeInfo n=find(ui.getRootInActiveWindow(),text);if(n!=null)return n;SystemClock.sleep(100);}throw new AssertionError(stage);}
 private void state(boolean checked,boolean enabled){for(int i=0;i<40;i++){AccessibilityNodeInfo c=node(ProbeActivity.CHECK),b=node(ProbeActivity.CONFIRM);if(c.isCheckable()&&c.isChecked()==checked&&b.isEnabled()==enabled)return;SystemClock.sleep(100);}throw new AssertionError(stage);}
 private void accessible(String t){require(node(t).performAction(AccessibilityNodeInfo.ACTION_CLICK));waitForIdleSync();}
 private void touch(String t){Rect rect=new Rect();node(t).getBoundsInScreen(rect);require(!rect.isEmpty());long now=SystemClock.uptimeMillis();MotionEvent down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,rect.exactCenterX(),rect.exactCenterY(),0);down.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);require(ui.injectInputEvent(down,true));down.recycle();MotionEvent up=MotionEvent.obtain(now,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,rect.exactCenterX(),rect.exactCenterY(),0);up.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);require(ui.injectInputEvent(up,true));up.recycle();waitForIdleSync();}
 private ProbeActivity launch(){Intent i=new Intent(getTargetContext(),ProbeActivity.class);i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);return (ProbeActivity)startActivitySync(i);}
 private void reopen(){accessible(ProbeActivity.REOPEN);state(false,false);}
 private void count(int n){for(int i=0;i<20&&ProbeActivity.callbacks.get()!=n;i++)SystemClock.sleep(100);require(ProbeActivity.callbacks.get()==n);}
 private void pass(String id){passed.add(id);}
 @Override public void onStart(){Bundle out=new Bundle();try{
  ui=getUiAutomation();activity=launch();
  stage="initial_off";state(false,false);count(0);pass(stage);
  stage="programmatic_autofill";runOnMainSync(()->{activity.check.setChecked(true);activity.check.autofill(AutofillValue.forToggle(true));});state(false,false);count(0);require(activity.check.getAutofillType()==android.view.View.AUTOFILL_TYPE_NONE);accessible(ProbeActivity.CHECK);state(true,true);runOnMainSync(()->activity.check.autofill(AutofillValue.forToggle(false)));state(true,true);accessible(ProbeActivity.CHECK);state(false,false);count(0);pass(stage);
  stage="accessibility_click";accessible(ProbeActivity.CHECK);state(true,true);accessible(ProbeActivity.CONFIRM);count(1);pass(stage);
  stage="touch_click";reopen();touch(ProbeActivity.CHECK);state(true,true);touch(ProbeActivity.CONFIRM);count(2);pass(stage);
  stage="keyboard_click";reopen();runOnMainSync(()->{require(activity.check.requestFocus());});sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);waitForIdleSync();state(true,true);runOnMainSync(()->{require(activity.confirm.requestFocus());});sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);waitForIdleSync();count(3);pass(stage);
  stage="refuse_and_back";reopen();accessible(ProbeActivity.CHECK);state(true,true);accessible("Recusar");count(3);reopen();accessible(ProbeActivity.CHECK);state(true,true);accessible("Voltar");count(3);reopen();pass(stage);
  stage="recreate_while_marked";accessible(ProbeActivity.CHECK);state(true,true);ProbeActivity old=activity;int oldGen=old.generation;runOnMainSync(old::recreate);for(int i=0;i<100&&(ProbeActivity.current==null||ProbeActivity.current==old);i++)SystemClock.sleep(100);activity=ProbeActivity.current;require(activity!=null&&activity!=old);state(false,false);require(activity.generation>oldGen);count(3);pass(stage);
  stage="background_reopen";accessible(ProbeActivity.CHECK);state(true,true);try(java.io.InputStream in=new ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand("input keyevent 3"))){while(in.read()!=-1){} }for(int i=0;i<50&&!activity.stopped;i++)SystemClock.sleep(100);require(activity.stopped);count(3);activity=launch();state(false,false);count(3);pass(stage);
  stage="finish_reopen";accessible(ProbeActivity.CHECK);state(true,true);ProbeActivity prior=activity;runOnMainSync(prior::finish);for(int i=0;i<60&&ProbeActivity.current==prior;i++)SystemClock.sleep(100);activity=launch();state(false,false);count(3);pass(stage);
  out.putString("stream","\nQA_RESULT={\"status\":\"passed\",\"scenarios\":[\""+String.join("\",\"",passed)+"\"],\"callback_count\":"+ProbeActivity.callbacks.get()+"}\n");finish(ActivityResultOk(),out);
 }catch(Throwable e){out.putString("stream","\nQA_RESULT={\"status\":\"failed\",\"stage\":\""+stage+"\",\"scenarios\":["+(passed.isEmpty()?"":"\""+String.join("\",\"",passed)+"\"")+"],\"callback_count\":"+ProbeActivity.callbacks.get()+"}\n");finish(0,out);}}
 private int ActivityResultOk(){return -1;}
}
