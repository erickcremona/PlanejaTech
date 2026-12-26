// Temporary QA-only instrumentation of exact-map presentation path.
// Apply only a disposable branch before package/build. No PTS or behavior changes.
import {readFile,writeFile} from 'node:fs/promises';import {resolve,join} from 'node:path';
const root=resolve(process.argv[2]??'.');if(process.argv[3]!=='--isolated-diagnostic-copy'||/(?:^|\/)(planeja-ec02-source|ec04-clip-pts-ui|ec04-clip-pts-map)$/.test(root))throw Error('Disposable QA clone required.');
async function patch(name,pairs){const f=join(root,name);let s=(await readFile(f,'utf8')).replace(/\r\n/g,'\n');for(const [a,b] of pairs){if(s.split(a).length!==2)throw Error('Unexpected source '+name+' '+a.slice(0,100));s=s.replace(a,b)}await writeFile(f,s)}
await patch('frontend/src/studio2/clip-pts-fence.mjs',[
 ['const toleranceUs=1000;', 'let traceCount=0;const trace=(data)=>{if(traceCount++<1200)console.info("EC04_MAP_DIAG "+JSON.stringify(data));};\nconst toleranceUs=1000;'],
 ['const {index,expectedUs}=coveringFrame(map,seconds);','const {index,expectedUs,targetUs}=coveringFrame(map,seconds);'],
 ['if(!Number.isSafeInteger(seekUs)||seekUs<=expectedUs||seekUs>=nextUs||seekSeconds>=video.duration)throw Error(\'Quadro do clipe indisponível no tempo solicitado.\');','if(!Number.isSafeInteger(seekUs)||seekUs<=expectedUs||seekUs>=nextUs||seekSeconds>=video.duration)throw Error(\'Quadro do clipe indisponível no tempo solicitado.\');const note=(stage,extra={})=>trace({stage,index,expectedUs,targetUs,seekUs,nextUs,currentUs:Math.round(video.currentTime*1e6),ready:video.readyState,seeking:video.seeking,...extra});note("seekRequested");'],
 ['Math.abs(video.currentTime-verified.seekTime)<=.001)return;', 'Math.abs(video.currentTime-verified.seekTime)<=.001){note("reusedVerified",{actualUs:Math.round(verified.mediaTime*1e6)});return;}'],
 ['function onSeeked(){seeked=true;if(ready())finish();}', 'function onSeeked(){seeked=true;note("seeked");if(ready())finish();}'],
 ['observed=metadata?.mediaTime;if(ready())','observed=metadata?.mediaTime;note("presented",{actualUs:Number.isFinite(observed)?Math.round(observed*1e6):null,presentedFrames:metadata?.presentedFrames});if(ready())'],
 ['if(error)reject(error);else{verified=', 'if(error){note("rejected",{errorName:error.name});reject(error);}else{note("verified",{actualUs:Math.round(observed*1e6)});verified=']
]);
await patch('frontend/src/studio2/clip-media.mjs',[
 ['return Object.freeze({framePtsUs:Object.freeze([...pts]),endUs,frameMapSha256:q.frameMapSha256});','console.info("EC04_MAP_DIAG "+JSON.stringify({stage:"mapVerified",snapshot,frames:pts.length,firstUs:pts[0],lastUs:pts.at(-1),endUs,hash:q.frameMapSha256}));return Object.freeze({framePtsUs:Object.freeze([...pts]),endUs,frameMapSha256:q.frameMapSha256});']
]);
await patch('frontend/src/studio2/VideoPanel.jsx',[
 ['}catch(e){\n   const cancelled=','}catch(e){\n   const msg=String(e?.message??"");console.info("EC04_MAP_DIAG "+JSON.stringify({stage:"composeError",reason,errorName:e?.name,errorCode:/^[a-z_]{1,40}$/.test(e?.code??msg)?e?.code??msg:null,field:/^[a-zA-Z0-9_.]{1,60}$/.test(e?.field??"")?e.field:null,error:/^(Mapa de quadros|Quadro do clipe|Confirmação de apresentação|Trecho |Composição |Codificação |Duração |Áudio |Vídeo |Não foi possível|Resultado )/.test(msg)?msg.slice(0,180):"unclassified"}));\n   const cancelled=']
]);
await patch('frontend/src/studio2/ClipPanel.jsx',[
 ['}catch(e){if(alive.current){if(e.name===\'AbortError\')','}catch(e){const msg=String(e?.message??"");console.info("EC04_MAP_DIAG "+JSON.stringify({stage:"importError",errorName:e?.name,errorCode:/^[a-z_]{1,40}$/.test(e?.code??msg)?e?.code??msg:null,field:/^[a-zA-Z0-9_.]{1,60}$/.test(e?.field??"")?e.field:null,error:/^(Mapa de quadros|Quadro do clipe|Confirmação de apresentação|Trecho |Decodificação |Clipe )/.test(msg)?msg.slice(0,180):"unclassified"}));if(alive.current){if(e.name===\'AbortError\')']
]);
console.info('QA diagnostic logger injected; collect EC04_MAP_DIAG console messages via existing test harness listener, bounded <=1200 frame observations per renderer.');

// QA-only listener on each surface; stdout retained by Actions.
await patch('android/qa-e2e.mjs',[["page=await view.page();page.setDefaultTimeout(15000);","page=await view.page();page.on('console',m=>{if(m.text().startsWith('EC04_MAP_DIAG '))console.log(m.text())});page.setDefaultTimeout(15000);"]]);
await patch('desktop/installed-e2e.mjs',[["const page=await desktop.firstWindow({timeout:120000});page.setDefaultTimeout(30000);","const page=await desktop.firstWindow({timeout:120000});page.on('console',m=>{if(m.text().startsWith('EC04_MAP_DIAG '))console.log(m.text())});page.setDefaultTimeout(30000);"]]);
await patch('frontend/tests/estudio2-video.spec.mjs',[["import {test,expect} from '@playwright/test';","import {test,expect} from '@playwright/test';\ntest.beforeEach(({page})=>{page.on('console',m=>{if(m.text().startsWith('EC04_MAP_DIAG '))console.log(m.text())})});"]]);
