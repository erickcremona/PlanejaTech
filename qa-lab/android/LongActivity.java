package br.com.planejatech.medialonglab;
import android.app.Activity;import android.os.Bundle;import android.widget.TextView;
public final class LongActivity extends Activity { private Thread work; @Override public void onCreate(Bundle b){super.onCreate(b);TextView v=new TextView(this);v.setText("Ensaio local fictício 180 segundos, 24 cenas");setContentView(v);work=new Thread(()->NativeMediaFixture.run(getFilesDir()));work.start();} @Override protected void onDestroy(){if(work!=null&&work.isAlive())work.interrupt();super.onDestroy();} }
