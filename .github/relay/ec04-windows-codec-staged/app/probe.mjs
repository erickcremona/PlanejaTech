const stage=s=>console.info('PT-STAGE:'+s);stage('renderer-module');
const b=document.querySelector('#play'),v=document.querySelector('#video'),r=document.querySelector('#result');
const expectedSha='b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f';
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
let url,started=false,finished=false,callback=0,interval=0,deadline=0,begin=0,first=null,last=null,count=0,maxGap=0,presented=null,firstPresented=null,reported=new Set(),playObserved=false;
function visible(){
 const q=v.getBoundingClientRect(),x=Math.floor(q.x+q.width/2),y=Math.floor(q.y+q.height/2);
 return !document.hidden&&q.width>0&&q.height>0&&q.left>=0&&q.top>=0&&q.right<=innerWidth&&q.bottom<=innerHeight&&document.elementFromPoint(x,y)===v;
}
function cleanup(){clearInterval(interval);clearTimeout(deadline);if(callback)v.cancelVideoFrameCallback(callback)}
function fail(){if(finished)return;finished=true;cleanup();r.textContent='Playback failed';stage('renderer-failure')}
function check(){if(!visible()||v.playbackRate!==1||v.defaultPlaybackRate!==1||v.seeking||v.muted)throw Error('playback state')}
function observe(_now,meta){
 try{
  if(finished)return;check();
  if(!Number.isFinite(meta.mediaTime)||!Number.isInteger(meta.presentedFrames)||meta.presentedFrames<1)throw Error('frame observation');
  if(first===null){first=meta.mediaTime;firstPresented=meta.presentedFrames;stage('frame-start')}
  if(last!==null){if(meta.mediaTime<=last||meta.presentedFrames<=presented)throw Error('frame order');maxGap=Math.max(maxGap,meta.mediaTime-last)}
  last=meta.mediaTime;presented=meta.presentedFrames;count++;
  for(const [n,s] of [[1,'frame-progress-1'],[15,'frame-progress-15'],[30,'frame-progress-30'],[45,'frame-progress-45'],[59,'frame-progress-59']]){
   if(meta.mediaTime>=n&&!reported.has(s)){reported.add(s);stage(s)}
  }
  callback=v.requestVideoFrameCallback(observe);
 }catch{fail()}
}
v.addEventListener('error',fail);
for(const event of ['seeking','seeked','ratechange'])v.addEventListener(event,()=>{if(started&&!finished)fail()});
v.addEventListener('pause',()=>{if(started&&!finished&&!v.ended)fail()});
document.addEventListener('visibilitychange',()=>{if(started&&!finished&&document.hidden)fail()});
v.addEventListener('playing',()=>{if(started&&!finished){playObserved=true;stage('playing')}});
v.addEventListener('ended',()=>{
 try{
  check();if(!started||finished||!playObserved||!v.ended||v.duration<59.999||v.duration>60.001||v.videoWidth!==640||v.videoHeight!==360||v.currentTime<59.99||v.currentTime>60.01||performance.now()-begin<59000||first===null||first>.25||last<59.75||count<60||maxGap>1||firstPresented===null||presented===null||presented-firstPresented<59||reported.size!==5)throw Error('ended evidence');
  finished=true;cleanup();
  r.textContent=JSON.stringify({classification:'standalone-exact-candidate-preview',sha256:expectedSha,bytes:6510643,videoWidth:v.videoWidth,videoHeight:v.videoHeight,duration:v.duration,currentTime:v.currentTime,wallMs:Math.round(performance.now()-begin),playbackRate:v.playbackRate,visibilityConfirmed:true,ended:v.ended,observedCallbacks:count,firstObservedMediaTime:first,lastObservedMediaTime:last,maxObservedMediaGap:maxGap,firstPresentedFrames:firstPresented,lastPresentedFrames:presented,allFiveMilestonesObserved:true,encode:'NOT_RUN',mux:'NOT_RUN',productE2E:'NOT_RUN'});
  stage('preview-ended');
 }catch{fail()}
});
b.onclick=()=>{
 try{
  if(started||finished||v.readyState<1||typeof v.requestVideoFrameCallback!=='function')throw Error('play not ready');
  check();if(v.currentTime!==0||v.duration<59.999||v.duration>60.001||v.videoWidth!==640||v.videoHeight!==360)throw Error('metadata');
  started=true;b.disabled=true;begin=performance.now();stage('play-handler');
  callback=v.requestVideoFrameCallback(observe);
  interval=setInterval(()=>{try{check()}catch{fail()}},250);
  deadline=setTimeout(fail,80000);
  v.play().catch(fail);
 }catch{fail()}
};
async function initialize(){
 try{
  if(!isSecureContext||document.hidden||!v.canPlayType('video/webm; codecs="vp8"'))throw Error('capability');
  stage('source-start');
  const response=await fetch('./input/candidate-unpromoted.webm');if(!response.ok)throw Error('source response');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==6510643||await hash(bytes)!==expectedSha)throw Error('exact source');
  stage('source-verified');url=URL.createObjectURL(new Blob([bytes],{type:'video/webm'}));
  const metadata=new Promise((resolve,reject)=>{v.addEventListener('loadedmetadata',resolve,{once:true});v.addEventListener('error',reject,{once:true})});
  v.src=url;await metadata;
  if(v.duration<59.999||v.duration>60.001||v.videoWidth!==640||v.videoHeight!==360||v.currentTime!==0)throw Error('metadata');
  stage('metadata-verified');b.disabled=false;r.textContent='Ready; waiting for play click';stage('renderer-ready');
 }catch{fail()}
}
window.addEventListener('pagehide',()=>{cleanup();if(url)URL.revokeObjectURL(url)});
void initialize();
