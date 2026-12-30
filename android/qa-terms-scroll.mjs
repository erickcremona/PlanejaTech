// QA only: reveal an observed offscreen control inside the actual scrollable WebView.
// Never infer consent from a label, a gesture or a missing accessibility state.
function rect(node){
 const m=node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
 if(!m)return null;
 const [x1,y1,x2,y2]=m.slice(1).map(Number);
 return x2>x1&&y2>y1?{x1,y1,x2,y2}:null;
}
export function termsControlAction(xml,identify,ready){
 const nodes=xml.match(/<node\b[^>]*>/g)??[];
 const matches=nodes.filter(identify);
 if(matches.length!==1)return null;
 const control=matches[0],b=rect(control);
 if(b){
  if(!ready(control))return null;
  return {kind:'tap',points:[Math.round((b.x1+b.x2)/2),Math.round((b.y1+b.y2)/2)]};
 }
 // UIAutomator reported [0,0][0,0] for known controls below the viewport.
 if(!control.includes('bounds="[0,0][0,0]"'))return null;
 const views=nodes.filter(n=>n.includes('class="android.webkit.WebView"')&&n.includes('scrollable="true"')).map(rect).filter(Boolean);
 if(views.length!==1)return null;
 const {x1,y1,x2,y2}=views[0],x=Math.round((x1+x2)/2),h=y2-y1;
 if(h<100)return null;
 return {kind:'scroll',points:[x,Math.round(y1+h*.8),x,Math.round(y1+h*.25),350]};
}
