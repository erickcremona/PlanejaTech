// Render only the teacher's local scene data; no network sources, HTML, or audio.
export const ANIMATION_WIDTH=640, ANIMATION_HEIGHT=360;

export function sceneFrameAt(scenes,elapsedSeconds){
 if(!Array.isArray(scenes)||!scenes.length||scenes.some(s=>!Number.isFinite(s?.duration)||s.duration<=0))throw Error('O projeto precisa de cenas válidas.');
 let remainder=Math.max(0,Number.isFinite(elapsedSeconds)?elapsedSeconds:0);
 for(let index=0;index<scenes.length;index++){
  const scene=scenes[index];
  if(remainder<scene.duration||index===scenes.length-1)return {index,scene,elapsedSeconds:Math.min(remainder,scene.duration)};
  remainder-=scene.duration;
 }
}

export function wrapCaption(ctx,value,maxWidth){
 if(!(maxWidth>0))throw Error('Largura inválida.');
 const lines=[];
 for(const paragraph of String(value??'').split(/\r?\n/)){
  let line='';
  for(let word of paragraph.trim().split(/\s+/u).filter(Boolean)){
   const candidate=line?line+' '+word:word;
   if(ctx.measureText(candidate).width<=maxWidth){line=candidate;continue}
   if(line){lines.push(line);line=''}
   if(ctx.measureText(word).width<=maxWidth){line=word;continue}
   // Break exceptionally long words without splitting Unicode graphemes.
   const chars=typeof Intl.Segmenter==='function'?[...new Intl.Segmenter('pt-BR',{granularity:'grapheme'}).segment(word)].map(x=>x.segment):Array.from(word);
   for(const c of chars){
    if(line&&ctx.measureText(line+c).width>maxWidth){lines.push(line);line=''}
    line+=c;
   }
  }
  lines.push(line);
 }
 return lines;
}

const ellipse=(ctx,x,y,rx,ry,fill,angle=0,stroke=null,width=2)=>{
 ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
 if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
};
const round=(ctx,x,y,w,h,r,color,stroke=null)=>{
 r=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fillStyle=color;ctx.fill();
 if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke()}
};
const path=(ctx,points,color,stroke=null,width=2)=>{
 ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);for(const [x,y] of points.slice(1))ctx.lineTo(x,y);
 if(color){ctx.closePath();ctx.fillStyle=color;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=width;ctx.stroke()}
};
function gradient(ctx,top,bottom){const g=ctx.createLinearGradient(0,0,0,360);g.addColorStop(0,top);g.addColorStop(1,bottom);ctx.fillStyle=g;ctx.fillRect(0,0,640,360)}
function cloud(ctx,x,y,s){
 ctx.save();ctx.translate(x,y);ctx.scale(s,s);
 ellipse(ctx,0,9,36,13,'#fff9ef');ellipse(ctx,-12,0,18,16,'#fff9ef');ellipse(ctx,11,-5,22,22,'#fff9ef');ellipse(ctx,33,8,16,11,'#fff9ef');ctx.restore();
}
function tree(ctx,x,y,s,color='#83b071'){
 ctx.save();ctx.translate(x,y);ctx.scale(s,s);
 round(ctx,-10,0,20,90,6,'#a16e4f');
 ellipse(ctx,0,0,48,61,color);ellipse(ctx,-38,15,25,33,color);ellipse(ctx,35,19,30,37,'#a5c989');
 path(ctx,[[-7,50],[-7,5],[-22,-6]],null,'#d2ad78',4);ctx.restore();
}
function flower(ctx,x,y,s,color){
 ctx.save();ctx.translate(x,y);ctx.scale(s,s);path(ctx,[[0,15],[0,-4]],null,'#4b8054',3);ellipse(ctx,-6,7,5,2,'#77a05f',-.5);ellipse(ctx,6,2,5,2,'#77a05f',.5);
 for(let i=0;i<5;i++){const a=i*Math.PI*2/5;ellipse(ctx,Math.cos(a)*7,Math.sin(a)*7-7,5,5,color)}
 ellipse(ctx,0,-7,4,4,'#f2b23c');ctx.restore();
}
function sceneBackground(ctx,key){
 switch(key){
 case 'sea':
  gradient(ctx,'#accde9','#fff5db');ellipse(ctx,533,61,27,27,'#ffd383');cloud(ctx,111,57,.8);
  ctx.fillStyle='#7cc5d6';ctx.fillRect(0,147,640,135);
  for(let i=0;i<9;i++){const x=28+i*78,y=160+(i%3)*18;ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+12,y-7,x+26,y);ctx.quadraticCurveTo(x+38,y+7,x+51,y);ctx.strokeStyle='#c8edf0';ctx.lineWidth=3;ctx.stroke()}
  ctx.beginPath();ctx.moveTo(0,251);ctx.quadraticCurveTo(285,229,640,258);ctx.lineTo(640,360);ctx.lineTo(0,360);ctx.closePath();ctx.fillStyle='#edd6a6';ctx.fill();break;
 case 'classroom':
  gradient(ctx,'#f4e7d2','#f5d3ad');ctx.fillStyle='#dabb91';ctx.fillRect(0,247,640,113);
  round(ctx,45,35,214,133,12,'#c6a17e');round(ctx,53,43,198,117,9,'#547e70');path(ctx,[[78,102],[105,102],[115,81],[134,122],[145,102],[186,102]],null,'#f8e9bd',4);
  round(ctx,416,30,145,120,9,'#9d775c');round(ctx,423,37,131,106,5,'#cae5ee');path(ctx,[[489,38],[489,143]],null,'#9d775c',5);path(ctx,[[423,87],[554,87]],null,'#9d775c',5);
  round(ctx,454,190,142,47,6,'#b38456');for(let i=0;i<6;i++)round(ctx,467+i*18,165+(i%2)*8,13,29-(i%2)*8,3,['#b776c1','#f1b54a','#7da1ca'][i%3]);ellipse(ctx,320,288,152,25,'#e3ccec');break;
 case 'sky':
  gradient(ctx,'#b4d7ed','#fef1cf');ellipse(ctx,536,60,30,30,'#ffcf64');cloud(ctx,111,77,1.1);cloud(ctx,444,113,.75);
  ellipse(ctx,182,272,227,76,'#b1cf96');ellipse(ctx,470,267,239,81,'#91b585');ctx.fillStyle='#b7d59e';ctx.fillRect(0,279,640,81);break;
 case 'garden':
  gradient(ctx,'#d2e7e6','#fff1d0');ellipse(ctx,552,56,27,27,'#f8c965');cloud(ctx,135,48,.7);
  ellipse(ctx,161,252,200,61,'#aaca8d');ellipse(ctx,465,257,250,72,'#9bc284');ctx.fillStyle='#9cbe81';ctx.fillRect(0,273,640,87);
  for(let i=0;i<13;i++)flower(ctx,18+i*50,245+(i%4)*17,1+(i%3)*.2,['#ecacbd','#f7da80','#d7b8ed'][i%3]);break;
 default:
  gradient(ctx,'#d1e4db','#f8ecc8');cloud(ctx,141,40,.8);ellipse(ctx,537,56,25,25,'#f7cf7e');
  ellipse(ctx,197,219,250,80,'#9cbba0');ellipse(ctx,510,214,217,86,'#8daf92');
  tree(ctx,69,117,1.4,'#659773');tree(ctx,581,99,1.6,'#689b79');tree(ctx,174,107,.83,'#99bd87');tree(ctx,483,123,.92,'#7fa877');
  ctx.fillStyle='#97ba80';ctx.fillRect(0,242,640,118);ellipse(ctx,316,317,181,65,'#d1b98c');
  for(let i=0;i<5;i++)flower(ctx,27+i*23,274+(i%2)*12,.75,'#f4d58c');
 }
}
function smile(ctx,x,y,s=1){
 ctx.beginPath();ctx.moveTo(x-7*s,y);ctx.quadraticCurveTo(x,y+7*s,x+7*s,y);ctx.strokeStyle='#402b42';ctx.lineWidth=2.4*s;ctx.lineCap='round';ctx.stroke();
}
function eye(ctx,x,y,s=1){ellipse(ctx,x,y,3.5*s,4.3*s,'#392c40');ellipse(ctx,x-1.1*s,y-1.5*s,1.15*s,1.25*s,'#fff9ef')}
function fox(ctx){
 ellipse(ctx,39,9,45,20,'#dc894b',-.56);ellipse(ctx,71,-9,20,14,'#fff2d4',-.56);
 ellipse(ctx,0,1,35,45,'#d98c4c');ellipse(ctx,0,10,21,31,'#fff1d1');
 ellipse(ctx,-18,43,15,8,'#754c3f');ellipse(ctx,18,43,15,8,'#754c3f');
 path(ctx,[[-38,-60],[-34,-101],[-7,-73]],'#eb9b56','#a76546');path(ctx,[[38,-60],[34,-101],[7,-73]],'#eb9b56','#a76546');
 path(ctx,[[-31,-67],[-30,-89],[-15,-72]],'#f9c09d');path(ctx,[[31,-67],[30,-89],[15,-72]],'#f9c09d');
 ellipse(ctx,0,-52,41,35,'#e89c54');
 path(ctx,[[-37,-44],[-23,-52],[0,-37],[23,-52],[37,-44],[24,-24],[0,-16],[-24,-24]],'#fff2d4');
 ellipse(ctx,0,-34,6,4,'#49344b');eye(ctx,-17,-53);eye(ctx,17,-53);smile(ctx,0,-25,.8);
}
function owl(ctx){
 ellipse(ctx,-22,5,19,36,'#92728d',.25);ellipse(ctx,22,5,19,36,'#92728d',-.25);
 ellipse(ctx,0,3,36,46,'#b797ae');ellipse(ctx,0,12,22,27,'#f9e6c1');
 ellipse(ctx,-15,44,10,7,'#e5a35a');ellipse(ctx,15,44,10,7,'#e5a35a');
 path(ctx,[[-31,-60],[-31,-88],[-9,-73]],'#ad8da8');path(ctx,[[31,-60],[31,-88],[9,-73]],'#ad8da8');
 ellipse(ctx,0,-48,38,34,'#b797ae');ellipse(ctx,-14,-48,17,18,'#fff2d8');ellipse(ctx,14,-48,17,18,'#fff2d8');
 eye(ctx,-14,-48,1.35);eye(ctx,14,-48,1.35);path(ctx,[[-6,-40],[0,-29],[6,-40]],'#eab15f');
 for(let i=0;i<3;i++)path(ctx,[[-9+i*9,-1],[-6+i*9,4],[-3+i*9,-1]],null,'#bc997e',2);
}
function turtle(ctx){
 ellipse(ctx,-41,14,14,9,'#7eb16b',.2);ellipse(ctx,34,23,13,9,'#77a96a');ellipse(ctx,-17,31,13,8,'#77a96a');
 ellipse(ctx,42,-9,24,23,'#8abb79');ellipse(ctx,9,14,45,31,'#b7cf89');
 ellipse(ctx,-13,-5,43,38,'#589676');ellipse(ctx,-13,-6,39,34,'#85b080');
 path(ctx,[[-13,-33],[7,-19],[1,2],[-25,2],[-33,-19]],null,'#4b8765',3);
 path(ctx,[[-13,-33],[-15,-43]],null,'#4b8765',3);path(ctx,[[7,-19],[23,-26]],null,'#4b8765',3);path(ctx,[[1,2],[12,23]],null,'#4b8765',3);path(ctx,[[-25,2],[-40,16]],null,'#4b8765',3);path(ctx,[[-33,-19],[-48,-18]],null,'#4b8765',3);
 eye(ctx,48,-14);smile(ctx,49,0,.6);ellipse(ctx,56,-3,5,3,'#e8ac9b');
}
function bird(ctx,t){
 path(ctx,[[-31,4],[-61,-14],[-51,15],[-31,23]],'#6795b8');ellipse(ctx,-6,6,38,30,'#83b5ce');ellipse(ctx,17,-22,27,28,'#96c7df');
 ellipse(ctx,-7,11,24,15,'#6595b8',Math.sin(t*5)*.22);
 path(ctx,[[38,-27],[57,-18],[38,-10]],'#eab66b');eye(ctx,25,-25);
 path(ctx,[[-8,32],[-8,45],[-19,45]],null,'#b18452',4);path(ctx,[[8,33],[8,45],[18,45]],null,'#b18452',4);ellipse(ctx,26,-8,6,4,'#ebb9b1');
}
function butterfly(ctx,t,motion){
 const flutter=motion==='still'?1:.83+.17*Math.cos(t*5);
 ctx.save();ctx.scale(flutter,1);
 ellipse(ctx,-29,-26,32,37,'#eebdb3',-.65);ellipse(ctx,29,-26,32,37,'#eebdb3',.65);ellipse(ctx,-20,15,24,27,'#b99ccd',.65);ellipse(ctx,20,15,24,27,'#b99ccd',-.65);
 ellipse(ctx,-33,-32,11,13,'#f7dcab',-.4);ellipse(ctx,33,-32,11,13,'#f7dcab',.4);ellipse(ctx,-22,11,9,11,'#e7c7ef');ellipse(ctx,22,11,9,11,'#e7c7ef');ctx.restore();
 ellipse(ctx,0,-3,9,33,'#886987');ellipse(ctx,0,-37,12,13,'#987b98');
 path(ctx,[[-5,-45],[-15,-60],[-18,-61]],null,'#886987',2.5);path(ctx,[[5,-45],[15,-60],[18,-61]],null,'#886987',2.5);
 eye(ctx,-4,-39,.55);eye(ctx,4,-39,.55);smile(ctx,0,-32,.45);
}
function character(ctx,scene,t){
 if(scene.character==='none')return;
 let x=320,y=['turtle','bird','butterfly'].includes(scene.character)?218:193,scale=1.36;
 switch(scene.motion){
 case 'walk':x+=Math.sin(t*Math.PI/Math.max(1,scene.duration)-Math.PI/2)*150;y+=Math.sin(t*7)*2;break;
 case 'float':y-=Math.sin(t*2.7)*9+7;break;
 case 'pop':scale*=1+0.09*Math.sin(t*4);break;
 }
 if(scene.character!=='butterfly')ellipse(ctx,x,260,63,10,'#654c5a22');
 ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
 switch(scene.character){
 case 'fox':fox(ctx);break;
 case 'owl':owl(ctx);break;
 case 'turtle':turtle(ctx);break;
 case 'bird':bird(ctx,scene.motion==='still'?0:t);break;
 case 'butterfly':butterfly(ctx,t,scene.motion);break;
 }ctx.restore();
}
export function layoutCaption(ctx,text){
 let size=23,lines;
 do{ctx.font='600 '+size+'px system-ui, sans-serif';lines=wrapCaption(ctx,text,560);if(lines.length*size*1.25<=92||size<=13)break;size--}while(size>=13);
 // Long sequences of intentional line breaks cannot force the caption outside
 // the frame. Reflow whitespace without dropping the teacher's characters.
 if(lines.length*size*1.25>200){
  size=23;const compact=String(text).replace(/\s+/gu,' ').trim();
  do{ctx.font='600 '+size+'px system-ui, sans-serif';lines=wrapCaption(ctx,compact,560);if(lines.length*size*1.25<=200||size<=10)break;size--}while(size>=10);
 }
 const height=Math.max(48,lines.length*size*1.25+20),top=360-height-12;
 return {size,lines,height,top};
}
function caption(ctx,text){
 if(!text?.trim())return;
 const {size,lines,height,top}=layoutCaption(ctx,text);
 round(ctx,23,top,594,height,14,'#fffaf0f5','#d4b6bc');ctx.fillStyle='#3f2f49';ctx.textAlign='center';ctx.textBaseline='middle';
 lines.forEach((line,i)=>ctx.fillText(line,320,top+10+(i+.5)*size*1.25));
}
export function drawScene(canvas,scene,elapsedSeconds=0){
 if(!canvas||!Number.isFinite(canvas.width)||!Number.isFinite(canvas.height)||canvas.width<=0||canvas.height<=0)throw Error('Tela de animação inválida.');
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Não foi possível desenhar a cena.');
 const t=Math.min(scene.duration,Math.max(0,Number.isFinite(elapsedSeconds)?elapsedSeconds:0));
 ctx.save();
 try{
  ctx.setTransform(canvas.width/ANIMATION_WIDTH,0,0,canvas.height/ANIMATION_HEIGHT,0,0);
  sceneBackground(ctx,scene.background);character(ctx,scene,t);caption(ctx,scene.text);
 }finally{ctx.restore()}
}
