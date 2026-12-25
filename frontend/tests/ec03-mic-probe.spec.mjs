// DIAGNOSTIC ONLY. Copy this file into the ephemeral CI checkout as
// frontend/tests/ec03-mic-probe.spec.mjs, run the ordinary Playwright config:
// npm --prefix frontend run test:browser -- tests/ec03-mic-probe.spec.mjs
// Never replace frozen oracles. No captured raw data, URLs, device labels,
// device IDs, credentials, or native error messages are emitted.
import {test,expect} from '@playwright/test';
import {fixture} from './acomp-fixture.mjs';
test.use({launchOptions:{args:['--use-fake-device-for-media-stream']}});
test('EC03 diagnostic: actual synthetic microphone boundary',async({page,context,browser})=>{
 const report={browser:browser.version(),probe:'EC03 microphone',events:[],outcome:'not_run'};
 let h;
 const allowedNames=new Set(['Error','TypeError','NotAllowedError','NotFoundError','NotReadableError','OverconstrainedError','AbortError','SecurityError','NotSupportedError','InvalidStateError','EncodingError','OperationError','TimeoutError']);
 const safeName=e=>allowedNames.has(e?.name)?e.name:'OtherError';
 try{
  // Prove the actual process has the fake device switch. If unprovable,
  // do not open a device even if the requested configuration includes it.
  const cdp=await context.newCDPSession(page);
  try{
   const actual=await cdp.send('Browser.getBrowserCommandLine');
   report.fakeDevice=actual.arguments.some(x=>x==='--use-fake-device-for-media-stream'||x.startsWith('--use-fake-device-for-media-stream='));
   report.fakeUI=actual.arguments.includes('--use-fake-ui-for-media-stream');
   report.headless=actual.arguments.some(x=>x==='--headless'||x.startsWith('--headless='));
  }catch(e){report.commandLineError=safeName(e)}finally{await cdp.detach()}
  if(report.fakeDevice!==true){report.outcome='fake_device_not_proven';throw Error('Synthetic microphone launch flag not observed');}
  await page.addInitScript(()=>{
   const events=[];window.qaMicProbeEvents=events;
   const names=new Set(['Error','TypeError','NotAllowedError','NotFoundError','NotReadableError','OverconstrainedError','AbortError','SecurityError','NotSupportedError','InvalidStateError','EncodingError','OperationError','TimeoutError']);
   const safe=e=>names.has(e?.name)?e.name:'OtherError';
   const add=(stage,details={})=>events.push({stage,...details});
   if(navigator.mediaDevices?.getUserMedia){
    const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async options=>{
     add('getUserMedia.request',{audio:options?.audio===true||typeof options?.audio==='object',video:options?.video===true,activation:!!navigator.userActivation?.isActive,visible:document.visibilityState==='visible'});
     try{
      const stream=await native(options);
      // Device identifiers, labels and content are intentionally omitted.
      add('getUserMedia.success',{trackKinds:stream.getTracks().map(t=>t.kind),live:stream.getTracks().map(t=>t.readyState==='live')});
      return stream;
     }catch(e){add('getUserMedia.error',{name:safe(e)});throw e;}
    }});
   }
   if(window.MediaRecorder){
    const native=window.MediaRecorder;
    Object.defineProperty(window,'MediaRecorder',{configurable:true,value:new Proxy(native,{
     construct(target,args){
      add('MediaRecorder.construct');
      let recorder;
      try{recorder=Reflect.construct(target,args,target);}catch(e){add('MediaRecorder.construct.error',{name:safe(e)});throw e;}
      const start=recorder.start.bind(recorder);
      Object.defineProperty(recorder,'start',{configurable:true,value:(...args)=>{
       add('MediaRecorder.start');
       try{const value=start(...args);add('MediaRecorder.start.return',{recording:recorder.state==='recording'});return value;}catch(e){add('MediaRecorder.start.error',{name:safe(e)});throw e;}
      }});
      recorder.addEventListener('start',()=>add('MediaRecorder.start.event'));
      recorder.addEventListener('error',e=>add('MediaRecorder.error',{name:safe(e.error)}));
      recorder.addEventListener('stop',()=>add('MediaRecorder.stop.event'));
      // Never read or serialize dataavailable blobs in this diagnostic.
      return recorder;
     }
    })});
   }
  });
  h=await fixture(page);
  await page.route('**/*',r=>{const u=new URL(r.request().url());return ['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)?r.abort():r.continue()});
  await context.grantPermissions(['microphone'],{origin:new URL(page.url()).origin});
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
  await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('Diagnóstico fictício de voz');
  await page.getByLabel('Tema',{exact:true}).fill('Experiência fictícia');
  await page.getByLabel('Objetivos pedagógicos',{exact:true}).fill('Escuta');
  await page.getByLabel('Tipo de projeto',{exact:true}).selectOption('video');
  await page.getByRole('button',{name:'Adicionar cena',exact:true}).click();
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  await page.getByRole('button',{name:'Áudio',exact:true}).click();
  const panel=page.getByRole('region',{name:'Áudio do projeto',exact:true});
  const record=panel.getByRole('button',{name:'Gravar minha voz',exact:true});
  await expect(record).toBeVisible();
  report.capabilities=await page.evaluate(async()=>{
   const policy=document.permissionsPolicy??document.featurePolicy;
   let permissionState='unknown';
   try{permissionState=(await navigator.permissions.query({name:'microphone'})).state}catch{}
   return {secure:window.isSecureContext,loopback:['127.0.0.1','localhost'].includes(location.hostname),microphonePolicy:policy?.allowsFeature?.('microphone')??null,cameraPolicy:policy?.allowsFeature?.('camera')??null,permissionState,mediaDevices:!!navigator.mediaDevices?.getUserMedia,mediaRecorder:typeof window.MediaRecorder==='function',offlineAudioContext:typeof window.OfflineAudioContext==='function',codecs:['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].map(mime=>{try{return !!window.MediaRecorder?.isTypeSupported?.(mime)}catch{return false}})};
  });
  // Prove no request preceded the user's authorized gesture.
  report.requestsBeforeConsent=await page.evaluate(()=>window.qaMicProbeEvents.filter(x=>x.stage==='getUserMedia.request').length);
  if(report.requestsBeforeConsent!==0)throw Error('Microphone requested before consent');
  await record.click();await panel.getByRole('button',{name:'Autorizar e iniciar',exact:true}).click();
  const started=panel.getByRole('status').filter({hasText:/Gravando/}),denied=panel.getByRole('alert');
  try{await expect.poll(async()=>await started.isVisible()?'recording':await denied.isVisible()?'alert':'waiting',{timeout:7000}).not.toBe('waiting');}catch{}
  report.outcome=await started.isVisible()?'recording':await denied.isVisible()?'alert':'timeout';
  // Native capability observations only, after the user's gesture. No names.
  report.deviceKinds=await page.evaluate(async()=>{try{return (await navigator.mediaDevices.enumerateDevices()).map(x=>x.kind)}catch{return []}});
  if(report.outcome==='recording'){
   await panel.getByRole('button',{name:'Cancelar gravação',exact:true}).click();
   await expect(panel.getByText(/Gravação cancelada/)).toBeVisible();
  }
  report.events=await page.evaluate(()=>window.qaMicProbeEvents);
  if(report.outcome!=='recording')throw Error('Real synthetic microphone did not initialize');
 }catch(e){report.error=safeName(e);throw e;}
 finally{
  // JSON contains booleans, enumerated names, device kinds, and stages only.
  // Never attach screenshots or traces that can expose local session tokens.
  try{if(h&&report.events.length===0)report.events=await page.evaluate(()=>window.qaMicProbeEvents??[])}catch{}
  console.log('EC03_MIC_PROBE '+JSON.stringify(report));
  await test.info().attach('EC03-microphone-probe',{body:JSON.stringify(report,null,2),contentType:'application/json'});
  await h?.close();
 }
});
