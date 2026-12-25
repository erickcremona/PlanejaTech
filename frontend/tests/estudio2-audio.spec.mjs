// DRAFT RED-only. Uses real EC02 navigation + local API. New UI labels are
// proposed accessible contract for EC03, to agree before freezing.
// Only metadata-bearing originals must derive a new canonical ID; already
// structural canonical EC01 originals remain valid references (resample as needed).
// The browser microphone test uses Chromium synthetic device; no real voices.
import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {fixture} from './acomp-fixture.mjs';

test.use({launchOptions:{args:['--use-fake-device-for-media-stream']}});
const E='/api/studio2',A=E+'/assets',sha=b=>createHash('sha256').update(b).digest('hex');
function wav(){
 const samples=48000,data=Buffer.alloc(samples*2);for(let i=0;i<samples;i++)data.writeInt16LE(i%32<16?5000:-5000,i*2);
 const fmt=Buffer.alloc(24);fmt.write('fmt ');fmt.writeUInt32LE(16,4);fmt.writeUInt16LE(1,8);fmt.writeUInt16LE(1,10);fmt.writeUInt32LE(48000,12);fmt.writeUInt32LE(96000,16);fmt.writeUInt16LE(2,20);fmt.writeUInt16LE(16,22);
 const junk=Buffer.alloc(12);junk.write('JUNK');junk.writeUInt32LE(4,4);junk.write('QA!!',8);
 const chunk=Buffer.alloc(8);chunk.write('data');chunk.writeUInt32LE(data.length,4);
 const header=Buffer.alloc(12);header.write('RIFF');header.writeUInt32LE(4+fmt.length+junk.length+chunk.length+data.length,4);header.write('WAVE',8);
 return Buffer.concat([header,fmt,junk,chunk,data]);
}
const studio=page=>page.getByRole('region',{name:'Áudio do projeto',exact:true});
async function enter(page,{create=true}={}){
 const nav=page.getByRole('navigation',{name:'Menu principal'});
 await nav.getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
 await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
 if(create){
  await page.getByRole('button',{name:'Criação rápida',exact:true}).click();
  await page.getByLabel('Título do projeto',{exact:true}).fill('Áudio fictício EC03');
  await page.getByLabel('Tema',{exact:true}).fill('Escuta e imaginação');
  await page.getByLabel('Objetivos pedagógicos',{exact:true}).fill('Experiência fictícia');
  await page.getByLabel('Tipo de projeto',{exact:true}).selectOption('video');
  await page.getByRole('button',{name:'Adicionar cena',exact:true}).click();
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
 }else{
  await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
  await page.getByRole('button',{name:'Abrir Áudio fictício EC03',exact:true}).click();
 }
 await page.getByRole('button',{name:'Áudio',exact:true}).click();
 await expect(studio(page)).toBeVisible();
}
function externalGuard(page){
 const bad=[];
 page.on('request',r=>{let u;try{u=new URL(r.url())}catch{return}
  if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname))bad.push(r.url());
  if(['/api/assistant','/api/assistant-external','/api/chatgptplan'].includes(u.pathname)&&r.method()==='POST'&&r.postDataJSON()?.action!=='inspect')bad.push(u.pathname);
 });
 return bad;
}
async function denyNetwork(page){
 await page.route('**/*',r=>{const u=new URL(r.request().url());return ['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)?r.abort():r.continue()});
}
async function readAsset(h,asset){
 const parts=[];for(let offset=0;offset<asset.bytes;offset+=256*1024){const length=Math.min(256*1024,asset.bytes-offset),r=await h.api(A,{action:'read',assetId:asset.id,offset,length});expect(r.offset).toBe(offset);expect(r.sha256).toBe(asset.sha256);parts.push(Buffer.from(r.data,'base64'));}
 return Buffer.concat(parts);
}
async function importWav(page,source){
 const panel=studio(page);
 await panel.getByLabel('Autorização do áudio',{exact:true}).selectOption('authorized');
 await panel.getByLabel('Proveniência do áudio',{exact:true}).fill('Sinal próprio autorizado; QA não musical');
 await panel.getByLabel('Importar WAV autorizado',{exact:true}).setInputFiles({name:'sinal.wav',mimeType:'audio/wav',buffer:source});
 await expect(panel.getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();
}
test('importa WAV real autorizado, conserva original e só toca/guarda derivado revisável',async({page})=>{
 const external=externalGuard(page),h=await fixture(page);await denyNetwork(page);
 try{
  await page.setViewportSize({width:1280,height:900});await enter(page);
  const p=(await h.api(E,{action:'list'}))[0],source=wav(),before=await h.api(E,{action:'get',projectId:p.id});
  await importWav(page,source);
  expect(await h.api(E,{action:'get',projectId:p.id})).toEqual(before);
  const list=await h.api(A,{action:'list',projectId:p.id}),original=list.find(x=>x.sha256===sha(source)),derived=list.find(x=>x.originalAssetId===original?.id&&x.canonical);
  expect(original).toBeTruthy();expect(derived).toBeTruthy();expect(derived.id).not.toBe(original.id);
  expect(await readAsset(h,original)).toEqual(source);
  const canonical=await readAsset(h,derived);expect(canonical.toString('ascii',36,40)).toBe('data');expect(canonical.length).toBe(96044);
  const audio=studio(page).locator('audio');await expect(audio).toBeVisible();
  await expect.poll(()=>audio.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
  const decoded=await audio.evaluate(async el=>{
   const b=await(await fetch(el.currentSrc||el.src)).arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join(''),ctx=new AudioContext();try{const pcm=await ctx.decodeAudioData(b),v=pcm.getChannelData(0);return {duration:pcm.duration,rms:Math.sqrt(v.reduce((n,s)=>n+s*s,0)/v.length),source:el.currentSrc||el.src,digest}}finally{await ctx.close()}
  });
  expect(decoded.source).toMatch(/^blob:/);expect(decoded.digest).toBe(derived.sha256);expect(decoded.digest).not.toBe(original.sha256);expect(decoded.duration).toBeCloseTo(1,2);expect(decoded.rms).toBeGreaterThan(.03);
  await studio(page).getByRole('button',{name:'Usar áudio',exact:true}).click();
  await studio(page).getByLabel('Volume da trilha 1',{exact:true}).fill('40');
  await studio(page).getByLabel('Entrada gradual da trilha 1 (ms)',{exact:true}).fill('100');
  await studio(page).getByLabel('Saída gradual da trilha 1 (ms)',{exact:true}).fill('100');
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  const saved=await h.api(E,{action:'get',projectId:p.id});
  expect(saved.reviewed).toBe(false);expect(saved.draft.tracks).toHaveLength(1);
  expect(saved.draft.tracks[0]).toMatchObject({assetId:derived.id,volume:40,fadeInMs:100,fadeOutMs:100});
  await page.getByLabel('Conferi o projeto para uso pedagógico').check();
  await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();
  expect((await h.api(E,{action:'get',projectId:p.id})).reviewed).toBe(true);
  await test.info().attach('audio-desktop',{body:await page.screenshot(),contentType:'image/png'});
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await enter(page,{create:false});
  await expect(studio(page).getByLabel('Volume da trilha 1',{exact:true})).toHaveValue('40');
  expect((await h.api(E,{action:'get',projectId:p.id})).draft.tracks).toEqual(saved.draft.tracks);
  expect(await readAsset(h,original)).toEqual(source);expect(external).toEqual([]);
 }finally{await h.close()}
});
test('microfone negado e narração local indisponível não criam mídia nem fingem sucesso',async({page})=>{
 // Boundary injection of denial; tests actual UI response, not native hardware.
 await page.addInitScript(()=>{
  window.qaMicRequests=0;
  if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{window.qaMicRequests++;throw new DOMException('QA microphone denied','NotAllowedError')}});
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:undefined});
 });
 const external=externalGuard(page),h=await fixture(page);await denyNetwork(page);
 try{
  await enter(page);const p=(await h.api(E,{action:'list'}))[0],before=await h.api(E,{action:'get',projectId:p.id}),panel=studio(page);
  expect(await page.evaluate(()=>window.qaMicRequests)).toBe(0);
  await panel.getByRole('button',{name:'Gravar minha voz',exact:true}).click();
  await expect(panel.getByRole('dialog',{name:'Permitir gravação de voz',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>window.qaMicRequests)).toBe(0);
  await panel.getByRole('button',{name:'Cancelar',exact:true}).click();
  expect(await page.evaluate(()=>window.qaMicRequests)).toBe(0);
  await panel.getByRole('button',{name:'Gravar minha voz',exact:true}).click();
  await panel.getByRole('button',{name:'Autorizar e iniciar',exact:true}).click();
  await expect(panel.getByRole('alert')).toContainText(/microfone.*(negad|indisponível)/i);expect(await page.evaluate(()=>window.qaMicRequests)).toBe(1);
  await expect(panel.getByLabel('Importar WAV autorizado',{exact:true})).toBeVisible();
  await expect(panel.getByText('Narração local indisponível',{exact:true})).toBeVisible();
  await expect(panel.locator('audio')).toHaveCount(0);await expect(panel.getByText('Áudio pronto para revisão',{exact:true})).toHaveCount(0);
  expect(await h.api(A,{action:'list',projectId:p.id})).toEqual([]);expect(await h.api(E,{action:'get',projectId:p.id})).toEqual(before);expect(external).toEqual([]);
 }finally{await h.close()}
});
test('grava microfone de teste por consentimento, PCM real não vazio e libera todas tracks no cancelamento',async({page,context})=>{
 // Chromium fake media device is a synthetic QA source. Browser APIs/encoder
 // are real. This does NOT replace installed Windows/Android permission E2E.
 await page.addInitScript(()=>{
  window.qaStreams=[];window.qaMicRequests=[];
  if(navigator.mediaDevices){const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async options=>{window.qaMicRequests.push(options);const s=await native(options);window.qaStreams.push(s);return s}});}
 });
 const external=externalGuard(page),h=await fixture(page);await denyNetwork(page);
 try{
  await context.grantPermissions(['microphone'],{origin:new URL(page.url()).origin});
  await enter(page);const p=(await h.api(E,{action:'list'}))[0],panel=studio(page),before=await h.api(E,{action:'get',projectId:p.id});
  const start=async()=>{await panel.getByRole('button',{name:'Gravar minha voz',exact:true}).click();await panel.getByRole('button',{name:'Autorizar e iniciar',exact:true}).click();await expect(panel.getByRole('status').filter({hasText:/Gravando/})).toBeVisible();};
  expect(await page.evaluate(()=>window.qaMicRequests.length)).toBe(0);
  await start();await panel.getByRole('button',{name:'Cancelar gravação',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.qaStreams.flatMap(s=>s.getTracks()).every(t=>t.readyState==='ended'))).toBe(true);
  expect(await h.api(A,{action:'list',projectId:p.id})).toEqual([]);expect(await h.api(E,{action:'get',projectId:p.id})).toEqual(before);
  await start();await expect.poll(()=>page.evaluate(()=>window.qaStreams.at(-1)?.getAudioTracks().length)).toBe(1);
  // A real nonzero interval: wait for user-visible elapsed clock, not arbitrary blob injection.
  await expect(panel.getByText(/00:01/)).toBeVisible({timeout:10000});
  await panel.getByRole('button',{name:'Parar gravação',exact:true}).click();
  await expect(panel.getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();
  const a=panel.locator('audio');await expect.poll(()=>a.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
  const result=await a.evaluate(async el=>{const b=await(await fetch(el.currentSrc||el.src)).arrayBuffer(),ctx=new AudioContext();try{const decoded=await ctx.decodeAudioData(b),v=decoded.getChannelData(0);return {duration:decoded.duration,rms:Math.sqrt(v.reduce((n,s)=>n+s*s,0)/v.length)}}finally{await ctx.close()}});
  expect(result.duration).toBeGreaterThan(.5);expect(result.rms).toBeGreaterThan(0);
  expect(await page.evaluate(()=>window.qaMicRequests.every(x=>x.audio===true||typeof x.audio==='object')&&window.qaMicRequests.every(x=>x.video!==true)&&window.qaStreams.every(s=>s.getVideoTracks().length===0&&s.getTracks().every(t=>t.readyState==='ended')))).toBe(true);
  expect(external).toEqual([]);
 }finally{await h.close()}
});

// Supplemental regression: repeated listening is read-like for the teacher.
// Repeated requests from the saved original must reuse the same PCM derivative
// (including after reopening), rather than consume the media quota each time.
test('conferir novamente o mesmo original reutiliza o PCM e mantém mistura local após reabrir',async({page})=>{
 const external=externalGuard(page),h=await fixture(page);await denyNetwork(page);
 try{
  await enter(page);const panel=studio(page),p=(await h.api(E,{action:'list'}))[0],source=wav(),before=await h.api(E,{action:'get',projectId:p.id});
  await importWav(page,source);
  const savedAssets=await h.api(A,{action:'list',projectId:p.id});
  const original=savedAssets.find(x=>x.sha256===sha(source)),derived=savedAssets.find(x=>x.originalAssetId===original?.id&&x.canonical);
  expect(original).toBeTruthy();expect(derived).toBeTruthy();expect(savedAssets).toHaveLength(2);
  const bytes=await readAsset(h,derived),identity=savedAssets.map(({id,bytes,sha256,originalAssetId})=>({id,bytes,sha256,originalAssetId})).sort((a,b)=>a.id.localeCompare(b.id));
  const inspectPreview=async()=>{
   const a=panel.locator('audio');await expect(a).toBeVisible();await expect.poll(()=>a.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
   return a.evaluate(async el=>{
    const src=el.currentSrc||el.src,b=await(await fetch(src)).arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join(''),ctx=new AudioContext();
    const byteLength=b.byteLength;
    try{const decoded=await ctx.decodeAudioData(b),v=decoded.getChannelData(0);return {src,digest,bytes:byteLength,duration:decoded.duration,rms:Math.sqrt(v.reduce((n,s)=>n+s*s,0)/v.length)};}finally{await ctx.close();}
   });
  };
  const assertOriginalAndDerivative=async()=>{
   const list=await h.api(A,{action:'list',projectId:p.id});
   expect(list.map(({id,bytes,sha256,originalAssetId})=>({id,bytes,sha256,originalAssetId})).sort((a,b)=>a.id.localeCompare(b.id))).toEqual(identity);
   expect(await readAsset(h,original)).toEqual(source);expect(await readAsset(h,derived)).toEqual(bytes);
  };
  const listenAgain=async previous=>{
   const library=panel.locator('details').filter({has:page.locator('summary',{hasText:'Áudios guardados'})});
   if(!await library.evaluate(el=>el.open))await library.locator('summary').click();
   await library.locator('.studio2-card').filter({hasText:'Original guardado'}).getByRole('button',{name:'Conferir áudio guardado',exact:true}).click();
   await expect(panel.getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();
   const preview=await inspectPreview();expect(preview.src).toMatch(/^blob:/);if(previous)expect(preview.src).not.toBe(previous);
   expect(preview.digest).toBe(derived.sha256);expect(preview.bytes).toBe(derived.bytes);expect(preview.duration).toBeCloseTo(1,2);expect(preview.rms).toBeGreaterThan(.03);
   await assertOriginalAndDerivative();return preview.src;
  };
  const first=await inspectPreview(),second=await listenAgain(first.src);await listenAgain(second);
  expect(await h.api(E,{action:'get',projectId:p.id})).toEqual(before);
  await panel.getByRole('button',{name:'Usar áudio',exact:true}).click();
  await panel.getByLabel('Volume da trilha 1',{exact:true}).fill('40');
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  const saved=await h.api(E,{action:'get',projectId:p.id});expect(saved.draft.tracks).toHaveLength(1);expect(saved.draft.tracks[0]).toMatchObject({assetId:derived.id,volume:40});
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await enter(page,{create:false});
  await listenAgain();
  expect((await h.api(E,{action:'get',projectId:p.id})).draft.tracks).toEqual(saved.draft.tracks);
  await panel.getByRole('button',{name:'Ouvir mistura local',exact:true}).click();
  await expect(panel.getByText('Mistura de prévia pronta para ouvir; nenhum original foi alterado.',{exact:true})).toBeVisible();
  const mix=await inspectPreview();expect(mix.src).toMatch(/^blob:/);expect(mix.duration).toBeCloseTo(1,2);expect(mix.rms).toBeGreaterThan(.03);expect(mix.rms).toBeLessThan(.1);
  await assertOriginalAndDerivative();expect(await h.api(E,{action:'get',projectId:p.id})).toEqual(saved);expect(external).toEqual([]);
 }finally{await h.close();}
});
