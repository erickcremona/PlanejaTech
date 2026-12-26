package br.com.planejatech.homologacao;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.util.Arrays;
import java.util.Locale;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** One native video operation, private staging, strictly scoped handles. UI
 * state is confined to main looper; all file/codec work is on one worker. */
final class StudioVideoBridge {
 static final int SAVE_REQUEST=96;
 interface Host {boolean trusted();boolean canStart();void event(String event,JSONObject detail);}
 private static final String ENCODE="planeja-android-studio-video",COPY="planeja-android-studio-video-copy";
 private final Activity activity;private final Host host;private final Handler main=new Handler(Looper.getMainLooper());
 private final ExecutorService worker=Executors.newSingleThreadExecutor(r->new Thread(r,"PlanejaTech-studio-video"));
 private Job active;private boolean destroyed;private String pendingId,pendingMetadata;
 private static final class Job {
  final String id,event;volatile boolean cancelled;boolean busy,picking,notified;String phase="starting";Runnable expiry;
  StudioVideoComposer.Meta meta;StudioVideoComposer.CopyMeta copy;File file;StudioVideoComposer encoder;int offset;
  Job(String i,String e){id=i;event=e;}
 }
 interface Work {JSONObject run()throws Exception;}
 StudioVideoBridge(Activity a,Host h){activity=a;host=h;}
 boolean busy(){return active!=null;}
 static void clearStale(File cache){File[] files=cache.listFiles((d,n)->n.matches("studio-av-(?:encode|copy)-[0-9]+\\.pending"));if(files!=null)for(File f:files)if(f.isFile())f.delete();}
 private JSONObject state(String name)throws Exception{return new JSONObject().put("state",name);}
 private void emit(Job j,JSONObject detail){if(destroyed||!host.trusted())return;try{detail.put("id",j.id);host.event(j.event,detail);}catch(Exception ignored){}}
 private void failure(String id,String event,String reason){try{StudioVideoComposer.uuid(id);if(!destroyed&&host.trusted())host.event(event,state("failed").put("id",id).put("reason",reason));}catch(Exception ignored){}}
 private void touch(Job j){if(j.expiry!=null)main.removeCallbacks(j.expiry);j.expiry=()->{if(active==j&&!j.busy){cancel(j.id,j.event,"timeout");}};main.postDelayed(j.expiry,j.picking?120000:35000);}
 private void cleanup(Job j){if(j.encoder!=null){j.encoder.close();j.encoder=null;}if(j.file!=null){j.file.delete();j.file=null;}}
 private void release(Job j){if(j.expiry!=null)main.removeCallbacks(j.expiry);if(active==j)active=null;if(destroyed){pendingId=null;pendingMetadata=null;worker.shutdown();return;}
  if(pendingId!=null){String id=pendingId,json=pendingMetadata;pendingId=null;pendingMetadata=null;start(id,json);}
 }
 private void finishFailure(Job j,String reason){
  if(!j.notified){j.notified=true;try{emit(j,state(j.cancelled?"cancelled":"failed").put("reason",reason));}catch(Exception ignored){}}
  release(j);
 }
 private void submit(Job j,Work work,String next,boolean terminal,boolean picker){
  j.busy=true;if(j.expiry!=null)main.removeCallbacks(j.expiry);
  worker.execute(()->{
   JSONObject result=null;String failure=null;
   try{StudioVideoComposer.check(()->j.cancelled);result=work.run();StudioVideoComposer.check(()->j.cancelled);}
   catch(Exception e){failure=j.cancelled?"cancelled":"native_media_failed";}
   if(failure!=null||terminal||j.cancelled)cleanup(j);
   final JSONObject ready=result;final String error=failure;
   main.post(()->{
    if(active!=j)return;j.busy=false;
    if(error!=null||j.cancelled){if(j.file!=null||j.encoder!=null){j.busy=true;worker.execute(()->{cleanup(j);main.post(()->{j.busy=false;finishFailure(j,error==null?"cancelled":error);});});}else finishFailure(j,error==null?"cancelled":error);return;}
    if(terminal){if(ready!=null)emit(j,ready);release(j);return;}
    j.phase=next;
    if(picker){
     try{if(!host.trusted())throw new IOException();Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("video/mp4");intent.putExtra(Intent.EXTRA_TITLE,"PlanejaTech-video-"+j.copy.jobId+".mp4");j.picking=true;activity.startActivityForResult(intent,SAVE_REQUEST);touch(j);}
     catch(Exception e){j.picking=false;cancel(j.id,j.event,"picker_unavailable");}
    }else{if(ready!=null)emit(j,ready);touch(j);}
   });
  });
 }
 private Job get(String id,String event,String phase){
  Job j=active;if(j==null||!j.id.equals(id)||!j.event.equals(event)){failure(id,event,"stale_handle");return null;}
  if(destroyed||!host.trusted()||j.cancelled||j.busy||!j.phase.equals(phase)){cancel(id,event,"invalid_sequence");return null;}return j;
 }
 private byte[] chunk(String data,int max)throws IOException{
  if(data==null||data.length()==0||data.length()>4*((max+2)/3))throw new IOException("chunk");
  byte[] b=Base64.decode(data,Base64.NO_WRAP);if(b.length<1||b.length>max||!Base64.encodeToString(b,Base64.NO_WRAP).equals(data)){Arrays.fill(b,(byte)0);throw new IOException("base64");}return b;
 }
 private Job newJob(String id,String event){
  try{StudioVideoComposer.uuid(id);if(destroyed||!host.trusted()||!host.canStart()||active!=null)throw new IOException();Job j=new Job(id,event);active=j;return j;}
  catch(Exception e){failure(id,event,"unavailable");return null;}
 }
 void start(String id,String json){
  // An explicit resume arriving while a cancelled codec unwinds may wait
  // for the one physical slot, never start another encoder concurrently.
  if(active!=null&&active.cancelled&&!active.picking&&active.event.equals(ENCODE)&&pendingId==null&&!destroyed&&host.trusted()){
   try{StudioVideoComposer.uuid(id);if(id.equals(active.id)||json==null||json.length()>2048)throw new IOException();pendingId=id;pendingMetadata=json;return;}catch(Exception e){failure(id,ENCODE,"invalid_resume");return;}
  }
  Job j=newJob(id,ENCODE);if(j==null)return;
  submit(j,()->{if(json==null||json.length()>2048)throw new IOException();j.meta=new StudioVideoComposer.Meta(json,id);j.file=StudioVideoComposer.staging(activity.getCacheDir(),"studio-av-encode-");j.encoder=new StudioVideoComposer(j.meta,j.file,()->j.cancelled);return state("ready");},"encoding",false,false);
 }
 void frame(String id,int index,int offset,String data){
  Job j=get(id,ENCODE,"encoding");if(j==null)return;
  submit(j,()->{byte[] b=chunk(data,StudioVideoComposer.INPUT_CHUNK);try{return state("frame-ack").put("index",index).put("offset",j.encoder.writeFrame(index,offset,b));}finally{Arrays.fill(b,(byte)0);}},"encoding",false,false);
 }
 void audio(String id,int offset,String data){
  Job j=get(id,ENCODE,"encoding");if(j==null)return;
  submit(j,()->{byte[] b=chunk(data,StudioVideoComposer.INPUT_CHUNK);try{return state("audio-ack").put("offset",j.encoder.writeAudio(offset,b));}finally{Arrays.fill(b,(byte)0);}},"encoding",false,false);
 }
 void finish(String id){
  Job j=get(id,ENCODE,"encoding");if(j==null)return;
  submit(j,()->{JSONObject r=j.encoder.finish();j.encoder=null;j.offset=0;return r.put("state","encoded");},"encoded",false,false);
 }
 void read(String id,int offset,int length){
  Job j=get(id,ENCODE,"encoded");if(j==null)return;
  submit(j,()->{
   if(offset!=j.offset||offset<0||length<1||length>StudioVideoComposer.OUTPUT_CHUNK||(long)offset+length>j.file.length())throw new IOException();
   byte[] b=new byte[length];try(RandomAccessFile in=new RandomAccessFile(j.file,"r")){in.seek(offset);in.readFully(b);j.offset+=length;return state("result-chunk").put("offset",offset).put("data",Base64.encodeToString(b,Base64.NO_WRAP));}finally{Arrays.fill(b,(byte)0);}
  },"encoded",false,false);
 }
 void close(String id){
  Job j=get(id,ENCODE,"encoded");if(j==null)return;
  submit(j,()->{if(j.offset!=j.file.length())throw new IOException();return null;},"closed",true,false);
 }
 void beginCopy(String id,String json){
  Job j=newJob(id,COPY);if(j==null)return;
  submit(j,()->{if(json==null||json.length()>2048)throw new IOException();j.copy=new StudioVideoComposer.CopyMeta(json);j.file=StudioVideoComposer.staging(activity.getCacheDir(),"studio-av-copy-");return state("ready");},"copying",false,false);
 }
 void copyChunk(String id,int offset,String data){
  Job j=get(id,COPY,"copying");if(j==null)return;
  submit(j,()->{
   byte[] b=chunk(data,StudioVideoComposer.OUTPUT_CHUNK);try{
    if(offset!=j.offset||offset<0||(long)offset+b.length>j.copy.bytes||j.file.length()!=offset)throw new IOException();
    try(FileOutputStream out=new FileOutputStream(j.file,true)){out.write(b);}j.offset+=b.length;return state("copy-ack").put("offset",j.offset);
   }finally{Arrays.fill(b,(byte)0);}
  },"copying",false,false);
 }
 void finishCopy(String id){
  Job j=get(id,COPY,"copying");if(j==null)return;
  submit(j,()->{if(j.offset!=j.copy.bytes||j.file.length()!=j.copy.bytes||!StudioVideoComposer.digest(j.file,()->j.cancelled).equals(j.copy.sha256))throw new IOException("copy hash");
   StudioVideoComposer.probe(j.file,j.copy.width,j.copy.height,j.copy.frameCount,0,()->j.cancelled);return null;
  },"picking",false,true);
 }
 void pickerResult(int result,Intent intent){
  Job j=active;if(j==null||!j.event.equals(COPY)||!j.picking)return;j.picking=false;
  Uri uri=intent==null?null:intent.getData();
  if(j.cancelled){cancel(j.id,COPY,"cancelled");return;}
  if(result==Activity.RESULT_CANCELED){cancel(j.id,COPY,"picker_cancelled");return;}
  if(result!=Activity.RESULT_OK){cancel(j.id,COPY,"picker_invalid");return;}
  if(uri==null||!"content".equals(uri.getScheme())||j.busy||!host.trusted()){cancel(j.id,COPY,"picker_invalid");return;}
  submit(j,()->{
   // ACTION_CREATE_DOCUMENT selects a new document. Refuse nonempty or
   // unreadable destinations before opening any output stream. Do not
   // truncate, remove or rename external documents, even on failure.
   try(InputStream existing=activity.getContentResolver().openInputStream(uri)){
    StudioVideoComposer.check(()->j.cancelled);
    if(existing==null||existing.read()!=-1)return state("failed").put("reason","destination_not_empty_or_unreadable");
   }catch(Exception e){return state("failed").put("reason","destination_not_empty_or_unreadable");}
   StudioVideoComposer.check(()->j.cancelled);
   final byte[] b=new byte[StudioVideoComposer.OUTPUT_CHUNK];
   try{
    // Request append, not truncation, and verify only after flush and close.
    // SAF providers are external; a copy interrupted by cancellation may
    // leave a partial document. Never report it saved or delete it.
    try(InputStream in=new FileInputStream(j.file);OutputStream out=activity.getContentResolver().openOutputStream(uri,"wa")){
     if(out==null)throw new IOException("destination");int total=0;
     while(true){
      StudioVideoComposer.check(()->j.cancelled);int n=in.read(b);if(n==-1)break;
      if(n==0||(long)total+n>j.copy.bytes)throw new IOException("copy length");
      out.write(b,0,n);total+=n;
     }
     if(total!=j.copy.bytes)throw new IOException("copy");out.flush();
    }
    StudioVideoComposer.check(()->j.cancelled);
    final MessageDigest digest=MessageDigest.getInstance("SHA-256");
    int actual=0;
    try(InputStream destination=activity.getContentResolver().openInputStream(uri)){
     if(destination==null)throw new IOException("destination verify");
     while(true){
      StudioVideoComposer.check(()->j.cancelled);int n=destination.read(b);if(n==-1)break;
      if(n==0||(long)actual+n>j.copy.bytes)throw new IOException("destination length");
      digest.update(b,0,n);actual+=n;
     }
    }
    StringBuilder hex=new StringBuilder(64);for(byte value:digest.digest())hex.append(String.format(Locale.ROOT,"%02x",value&255));
    String observedSha=hex.toString();
    if(actual!=j.copy.bytes||!observedSha.equals(j.copy.sha256))throw new IOException("destination integrity");
    return state("saved").put("bytes",actual).put("sha256",observedSha);
   }catch(Exception e){return state("failed").put("reason","destination_may_be_partial");}
   finally{Arrays.fill(b,(byte)0);}
  },"saved",true,false);
 }
 void cancel(String id,String event,String reason){
  if(ENCODE.equals(event)&&id!=null&&id.equals(pendingId)){pendingId=null;pendingMetadata=null;try{host.event(event,state("cancelled").put("id",id).put("reason",reason));}catch(Exception ignored){}return;}
  Job j=active;if(j==null||!j.id.equals(id)||!j.event.equals(event))return;
  j.cancelled=true;if(j.expiry!=null)main.removeCallbacks(j.expiry);
  if(!j.notified){j.notified=true;try{emit(j,state("cancelled").put("reason",reason));}catch(Exception ignored){}}
  if(j.busy||j.picking)return; // keep physical worker/picker slot until its true end
  j.busy=true;worker.execute(()->{cleanup(j);main.post(()->{j.busy=false;release(j);});});
 }
 void destroy(){destroyed=true;Job j=active;if(j==null){worker.shutdown();return;}j.picking=false;cancel(j.id,j.event,"destroyed");}
}
