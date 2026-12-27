// QA only: navigation to a known UI control; never accepts, taps, or changes storage.
const nodes=x=>x.match(/<node\b[^>]*>/g)??[];
function rect(n){const b=n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);return b&&+b[3]>+b[1]&&+b[4]>+b[2]?b.slice(1).map(Number):null}
export async function findAccessibleControl({dump,swipe,settle,match,marker,maxScrolls=6}){
 for(let i=0;i<=maxScrolls;i++){
  const all=nodes(dump()),targets=all.filter(marker);
  if(!targets.length)throw Error('known semantic control missing');
  const visible=targets.filter(rect);
  if(visible.length){
   const exact=visible.filter(match);
   if(exact.length!==1)throw Error('visible control semantic state mismatch or ambiguous');
   const [x1,y1,x2,y2]=rect(exact[0]);return [Math.round((x1+x2)/2),Math.round((y1+y2)/2)];
  }
  if(i===maxScrolls)throw Error('known control not visible within scroll budget');
  const containers=all.filter(n=>n.includes('class="android.webkit.WebView"')&&n.includes('scrollable="true"')).map(rect).filter(Boolean);
  if(containers.length!==1)throw Error('missing or ambiguous scrollable WebView');
  const [x1,y1,x2,y2]=containers[0],x=Math.round((x1+x2)/2),h=y2-y1;
  swipe([x,Math.round(y1+h*.75),x,Math.round(y1+h*.25)]);
  await settle();
 }
}
