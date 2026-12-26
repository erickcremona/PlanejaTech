package br.com.planejatech.homologacao;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.io.*;
import java.util.concurrent.*;
import java.util.Arrays;
import org.json.JSONObject;

/** Dedicated local PPTX SAF copy; the bridge never accepts a destination path. */
final class StudioPresentationBridge {
 static final int SAVE_REQUEST=98;
 static final String MIME="application/vnd.openxmlformats-officedocument.presentationml.presentation";
 static final String EVENT="planeja-android-studio-presentation";
 static final int CHUNK=256*1024, LIMIT=64*1024*1024;
 interface Host {boolean trusted();boolean canStart();void event(JSONObject detail);}
 interface Work {void run() throws Exception;}
 final Activity activity; final Host host;final Handler main=new Handler(Looper.getMainLooper());
 final ExecutorService worker=Executors.newSingleThreadExecutor();
 Job active;boolean destroyed;
 static final class Job {
  final String id;File file;String hash,name;int bytes,offset;volatile boolean cancelled;boolean working,picking;Runnable expiry;
  Job(String id){this.id=id;}
 }
 StudioPresentationBridge(Activity a,Host h){activity=a;host=h;}
 boolean busy(){return active!=null;}
 static void clearStale(File cache){File[] files=cache.listFiles((d,n)->n.startsWith("studio-slide-")&&n.endsWith(".pending"));if(files!=null)for(File f:files)if(f.isFile())f.delete();}
 boolean idValid(String id){return id!=null&&id.matches("[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}");}
 void event(String id,String state,int offset){if(!destroyed&&host.trusted()&&idValid(id))try{JSONObject d=new JSONObject().put("id",id).put("state",state);if("ack".equals(state))d.put("offset",offset);if("saved".equals(state)&&active!=null&&active.id.equals(id))d.put("bytes",active.bytes).put("sha256",active.hash);host.event(d);}catch(Exception ignored){}}
 void refresh(Job j){if(j.expiry!=null)main.removeCallbacks(j.expiry);j.expiry=()->{if(active==j)close(j.id);};main.postDelayed(j.expiry,j.picking?120000:35000);}
 void release(Job j){if(j.expiry!=null)main.removeCallbacks(j.expiry);if(j.file!=null)j.file.delete();if(active==j)active=null;if(destroyed)worker.shutdown();}
 void submit(Job j,Work work,Runnable done){if(j.expiry!=null)main.removeCallbacks(j.expiry);j.working=true;worker.execute(()->{boolean good=false;try{if(j.cancelled)throw new IOException();work.run();good=!j.cancelled;}catch(Exception ignored){}final boolean ok=good;main.post(()->{j.working=false;if(active!=j)return;if(!ok||j.cancelled||destroyed||!host.trusted()){event(j.id,j.cancelled?"cancelled":"failed",0);release(j);}else done.run();});});}
 void begin(String id,String metadata){if(destroyed||!host.trusted()||!host.canStart()||active!=null||!idValid(id)){event(id,"failed",0);return;}Job j=new Job(id);active=j;
 submit(j,()->{if(metadata==null||metadata.length()>2048)throw new IOException();JSONObject m=new JSONObject(metadata);if(m.length()!=6||!idValid(m.getString("id"))||!"pptx".equals(m.getString("format"))||!MIME.equals(m.getString("mime")))throw new IOException();j.hash=m.getString("sha256");j.bytes=m.getInt("bytes");j.name=m.getString("fileName");if(!j.hash.matches("[a-f0-9]{64}")||j.bytes<=0||j.bytes>LIMIT||!j.name.matches("[A-Za-z0-9][A-Za-z0-9 _.-]{0,140}\\.pptx")||j.name.contains(".."))throw new IOException();j.file=File.createTempFile("studio-slide-",".pending",activity.getCacheDir());},()->{event(id,"ready",0);refresh(j);});}
 Job get(String id){Job j=active;if(j==null||!j.id.equals(id)||j.working||j.picking||j.cancelled||!host.trusted()){event(id,"failed",0);return null;}return j;}
 void append(String id,int offset,String data){Job j=get(id);if(j==null)return;submit(j,()->{if(data==null||data.length()>4*((CHUNK+2)/3))throw new IOException();byte[] b=Base64.decode(data,Base64.NO_WRAP);try{if(b.length<1||b.length>CHUNK||offset!=j.offset||j.file.length()!=offset||(long)offset+b.length>j.bytes||!Base64.encodeToString(b,Base64.NO_WRAP).equals(data))throw new IOException();try(FileOutputStream out=new FileOutputStream(j.file,true)){out.write(b);}j.offset+=b.length;}finally{Arrays.fill(b,(byte)0);}},()->{event(id,"ack",j.offset);refresh(j);});}
 void finish(String id){Job j=get(id);if(j==null)return;submit(j,()->{if(j.offset!=j.bytes||j.file.length()!=j.bytes||!StudioVideoComposer.digest(j.file,()->j.cancelled).equals(j.hash))throw new IOException();try(InputStream in=new FileInputStream(j.file)){if(in.read()!=80||in.read()!=75||in.read()!=3||in.read()!=4)throw new IOException();}},()->{try{j.picking=true;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(MIME);i.putExtra(Intent.EXTRA_TITLE,j.name);activity.startActivityForResult(i,SAVE_REQUEST);refresh(j);}catch(Exception e){j.picking=false;event(id,"failed",0);release(j);}});}
 void pickerResult(int result,Intent intent){Job j=active;if(j==null||!j.picking)return;j.picking=false;if(j.cancelled||result!=Activity.RESULT_OK){event(j.id,"cancelled",0);release(j);return;}Uri uri=intent==null?null:intent.getData();if(uri==null||!"content".equals(uri.getScheme())||!host.trusted()){event(j.id,"failed",0);release(j);return;}
 submit(j,()->{try(InputStream in=new FileInputStream(j.file);OutputStream out=activity.getContentResolver().openOutputStream(uri,"wt")){if(out==null)throw new IOException();byte[] b=new byte[CHUNK];int n,total=0;try{while((n=in.read(b))!=-1){if(j.cancelled)throw new IOException();out.write(b,0,n);total+=n;}out.flush();if(total!=j.bytes)throw new IOException();}finally{Arrays.fill(b,(byte)0);}}},()->{event(j.id,"saved",0);release(j);});}
 void close(String id){Job j=active;if(j==null||!j.id.equals(id))return;j.cancelled=true;if(j.expiry!=null)main.removeCallbacks(j.expiry);event(id,"cancelled",0);if(!j.working&&!j.picking)release(j);}
 void destroy(){destroyed=true;if(active==null){worker.shutdown();return;}active.picking=false;close(active.id);}
}
