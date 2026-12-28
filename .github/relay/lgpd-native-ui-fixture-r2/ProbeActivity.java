package br.com.planejatech.qatermosr2;
import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.content.Context;
import android.view.View;
import android.view.autofill.AutofillValue;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.concurrent.atomic.AtomicInteger;

// Separate synthetic native fixture, no product persistence, bridge, network or real information.
public final class ProbeActivity extends Activity {
 public static final String CHECK="Li e aceito os termos fictícios";
 public static final String CONFIRM="Confirmar";
 public static final String REOPEN="Reabrir confirmação";
 public static final AtomicInteger callbacks=new AtomicInteger(), generations=new AtomicInteger();
 public static volatile ProbeActivity current;
 public static volatile boolean legacyFocusMode;
 public int checkDown,checkUp,checkClicks,confirmDown,confirmUp,confirmClicks,openClicks;
 public volatile boolean stopped;
 private boolean marked,completed,showAgain=true;
 public SafeCheck check;
 public Button confirm,open;
 public AlertDialog dialog;
 public int generation;
 public static final class SafeCheck extends CheckBox {
  private boolean authenticClick;
  public SafeCheck(Context c){super(c);setSaveEnabled(false);setSaveFromParentEnabled(false);setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);setFocusable(true);setFocusableInTouchMode(legacyFocusMode);}
  @Override public boolean performClick(){authenticClick=true;try{return super.performClick();}finally{authenticClick=false;}}
  @Override public void setChecked(boolean checked){if(!checked||authenticClick)super.setChecked(checked);}
  @Override public void autofill(AutofillValue value){} // native fixture explicitly excluded
  @Override public int getAutofillType(){return View.AUTOFILL_TYPE_NONE;}
 }
 @Override public void onCreate(Bundle state){super.onCreate(state);current=this;LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(32,32,32,32);TextView t=new TextView(this);t.setText("QA fictício • acesso bloqueado até confirmação");box.addView(t);open=new Button(this);open.setText(REOPEN);open.setOnClickListener(v->{openClicks++;showConfirmation();});box.addView(open);setContentView(box);}
 @Override protected void onResume(){super.onResume();stopped=false;if(showAgain&&!completed){showAgain=false;showConfirmation();}}
 private void reset(){marked=false;if(check!=null)check.setChecked(false);if(confirm!=null)confirm.setEnabled(false);}
 public void showConfirmation(){
  if(dialog!=null&&dialog.isShowing())return;completed=false;marked=false;checkDown=checkUp=checkClicks=confirmDown=confirmUp=confirmClicks=0;generation=generations.incrementAndGet();
  LinearLayout content=new LinearLayout(this);content.setOrientation(LinearLayout.VERTICAL);content.setPadding(32,16,32,8);content.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
  TextView summary=new TextView(this);summary.setText("Versão fictícia 1 • Docente QA • leia antes de salvar.");content.addView(summary);
  check=new SafeCheck(this);check.setText(CHECK);check.setChecked(false);content.addView(check);
  dialog=new AlertDialog.Builder(this).setTitle("Confirmar perfil e termos").setView(content).setNegativeButton("Voltar",(d,w)->reset()).setNeutralButton("Recusar",(d,w)->reset()).setPositiveButton(CONFIRM,null).create();
  dialog.setOnCancelListener(d->reset());dialog.setOnDismissListener(d->reset());dialog.show();
  confirm=dialog.getButton(AlertDialog.BUTTON_POSITIVE);confirm.setEnabled(false);confirm.setFocusable(true);confirm.setFocusableInTouchMode(legacyFocusMode);
  final int own=generation;
  check.setOnTouchListener((v,e)->{if(e.getActionMasked()==android.view.MotionEvent.ACTION_DOWN)checkDown++;if(e.getActionMasked()==android.view.MotionEvent.ACTION_UP)checkUp++;return false;});
  confirm.setOnTouchListener((v,e)->{if(e.getActionMasked()==android.view.MotionEvent.ACTION_DOWN)confirmDown++;if(e.getActionMasked()==android.view.MotionEvent.ACTION_UP)confirmUp++;return false;});
  check.setOnCheckedChangeListener((b,v)->{if(!v){marked=false;confirm.setEnabled(false);}});
  check.setOnClickListener(v->{checkClicks++;if(generation!=own||stopped)return;marked=check.isChecked();confirm.setEnabled(marked);});
  confirm.setOnClickListener(v->{confirmClicks++;if(generation!=own||stopped||!marked||!check.isChecked()||completed)return;completed=true;callbacks.incrementAndGet();reset();dialog.dismiss();});
 }
 @Override protected void onStop(){stopped=true;showAgain=!completed;reset();if(dialog!=null&&dialog.isShowing())dialog.dismiss();super.onStop();}
 @Override protected void onDestroy(){reset();if(dialog!=null&&dialog.isShowing())dialog.dismiss();if(current==this)current=null;super.onDestroy();}
}
