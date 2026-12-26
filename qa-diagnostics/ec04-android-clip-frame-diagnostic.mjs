// QA-only source instrumentation on an isolated branch. Never change seek.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const root=resolve(process.argv[2]??'.');if(process.argv[3]!=='--isolated-diagnostic-copy'||/(?:^|\/)(planeja-ec02-source|ec04-clip-backend|ec04-cadence-backend)$/.test(root))throw Error('Disposable QA clone required.');
async function patch(name,pairs){const f=join(root,name);let s=await readFile(f,'utf8');for(const [a,b] of pairs){if(s.split(a).length!==2)throw Error('Unexpected source '+name+' '+a.slice(0,80));s=s.replace(a,b)}await writeFile(f,s)}
await patch('frontend/src/studio2/clip-media.mjs',[
 ['function close(){video.pause();','const diagCallbacks=new Set();\n function close(){for(const n of diagCallbacks)video.cancelVideoFrameCallback?.(n);diagCallbacks.clear();video.pause();'],
 ["if(video.readyState>=2&&Math.abs(video.currentTime-seconds)<.001)return;await waitVideo(video,'seeked',()=>video.currentTime=seconds,signal);",`const diag=seconds>=.90&&seconds<=1.15,prior=video.currentTime;const note=(stage,extra={})=>{if(diag)console.info('EC04_CLIP_FRAME '+JSON.stringify({stage,target:seconds,current:video.currentTime,prior,ready:video.readyState,seeking:video.seeking,...extra}))};note('seekBefore');
 if(diag&&typeof video.requestVideoFrameCallback==='function'){let n;n=video.requestVideoFrameCallback((_now,m)=>{diagCallbacks.delete(n);note('framePresented',{mediaTime:m.mediaTime,presentedFrames:m.presentedFrames});});diagCallbacks.add(n);}
 if(video.readyState>=2&&Math.abs(video.currentTime-seconds)<.001){note('seekSkipped');return;}await waitVideo(video,'seeked',()=>video.currentTime=seconds,signal);note('seeked');`]
]);
await patch('frontend/src/studio2/video-native.mjs',[
 ["const f=await getFrame(i);if(!(f instanceof Uint8Array||f instanceof Uint8ClampedArray)||f.length!==m.width*m.height*4)throw Error('Quadro inválido.');",`const f=await getFrame(i);if(!(f instanceof Uint8Array||f instanceof Uint8ClampedArray)||f.length!==m.width*m.height*4)throw Error('Quadro inválido.');
 if(i<4||i>=22&&i<=26){const colors=[];for(const [x,y] of [[.1,.1],[.5,.5],[.8,.2]]){const p=(Math.floor(y*m.height)*m.width+Math.floor(x*m.width))*4;colors.push(Array.from(f.subarray(p,p+3)))}console.info('EC04_CLIP_FRAME '+JSON.stringify({stage:'nativeInput',index:i,frameCount:m.frameCount,colors}));}`]
]);
await patch('android/qa-e2e.mjs',[
 ["  await scenario('EC04: clipe próprio, seletor nativo, mix, trim silencioso e original preservado',nativeClipScenario);",`  const clipFrameEvents=[];const listen=m=>{const s=m.text();if(s.startsWith('EC04_CLIP_FRAME ')&&clipFrameEvents.length<250){try{clipFrameEvents.push(JSON.parse(s.slice(16)))}catch{}}};page.on('console',listen);
  try{await scenario('EC04: clipe próprio, seletor nativo, mix, trim silencioso e original preservado',nativeClipScenario);}finally{page.off('console',listen);writeFileSync(join(out,'media-ec04-clip-frame-observation.json'),JSON.stringify(clipFrameEvents,null,2));}`]
]);
console.info('QA-only clip seek and native RGBA diagnostics installed');
