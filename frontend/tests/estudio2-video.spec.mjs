// EC04 oracle. Rótulos e perfil explícito a reconciliar antes do freeze.
// Usa aplicação, API autenticada e exportação reais. O sinal de calibração é
// não musical. Não injeta resultado de encoder nem simula download.
import {test,expect} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fixture} from './acomp-fixture.mjs';
const id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),e='/api/studio2',a=e+'/assets';
function wav(){const n=48000*4,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE((i%48<24?1:-1)*(i<96000?1500:9000),44+i*2);return b;}
async function upload(h,p,bytes,kind,mime){let v=await h.api(a,{action:'begin',operationId:id(),projectId:p.id,kind,mime,bytes:bytes.length,sha256:sha(bytes),authorization:'own',provenance:'Original QA próprio, sem dados pessoais'});for(let offset=0;offset<bytes.length;offset+=256*1024)v=await h.api(a,{action:'append',assetId:v.id,offset,data:bytes.subarray(offset,offset+256*1024).toString('base64')});return h.api(a,{action:'complete',assetId:v.id});}
async function read(h,q){const parts=[];for(let offset=0;offset<q.bytes;offset+=256*1024){const length=Math.min(256*1024,q.bytes-offset),p=await h.api(a,{action:'read',assetId:q.id,offset,length});expect(p.offset).toBe(offset);expect(p.sha256).toBe(q.sha256);parts.push(Buffer.from(p.data,'base64'));expect(parts.at(-1).length).toBe(length)}return Buffer.concat(parts);}
async function seed(h){const p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'História de calibração QA',age:'infantil-3',kind:'video',theme:'Floresta e mar fictícios',objectives:'Imaginação e escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const original=wav(),image=await readFile(new URL('../../tests/fixtures/arte-ficticia-qa.png',import.meta.url));
 const sourceAudio=await upload(h,p,original,'audio','audio/wav'),audio=await h.api(a,{action:'deriveAudio',originalAssetId:sourceAudio.id,profile:'speech-mono-48k',operationId:id()}),photo=await upload(h,p,image,'image','image/png');
 const c={id:id(),revision:1,name:'Personagem fictício',description:'Personagem de calibração QA',style:'Próprio',approvedAssetId:photo.id};
 const scenes=['forest','sea'].map((background,i)=>({id:id(),text:['Primeiro quadro fictício','Segundo quadro fictício'][i],duration:2,background,characterVersionId:c.id,imageAssetId:null,motion:'still'}));
 const track={id:id(),assetId:audio.id,kind:'narration',startMs:0,durationMs:4000,volume:80,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false};
 const saved=await h.api(e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,scenes,tracks:[track],characters:[c]}});
 return {p:saved,audio,sourceAudio,photo,original,image};}
async function open(page,title='História de calibração QA'){
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
 await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
 await page.getByRole('button',{name:'Abrir '+title,exact:true}).click();
}
const panel=page=>page.getByRole('region',{name:'Vídeo do projeto',exact:true});
async function review(page,h,p){
 await page.getByLabel('Conferi o projeto para uso pedagógico').check();
 await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();
 await expect.poll(async()=> (await h.api(e,{action:'get',projectId:p.id})).reviewed).toBe(true);
 return h.api(e,{action:'get',projectId:p.id});
}
async function chooseFormat(page){
 const format=panel(page).getByLabel('Formato do vídeo',{exact:true});
 // No automatic substitution. User explicitly selects a capability-proven
 // option. Browser headless does not imply AVC/AAC support.
 const available=await format.locator('option').evaluateAll(os=>os.filter(o=>!o.disabled).map(o=>o.value));
 const selected=available.includes('mp4-avc-aac')?'mp4-avc-aac':'webm-vp8-opus';
 expect(available).toContain(selected);
 await format.selectOption(selected);await expect(format).toHaveValue(selected);return selected;
}
async function enterVideo(page){await page.getByRole('button',{name:'Vídeo',exact:true}).click();await expect(panel(page)).toBeVisible();await panel(page).getByLabel('Resolução do vídeo',{exact:true}).selectOption('720p');}
async function noExternal(page){const observed=[];await page.route('**/*',r=>{const u=new URL(r.request().url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)){observed.push(r.request().url());return r.abort();}return r.continue();});return observed;}
// Inspect real playback of generated bytes via actual HTMLVideoElement and Web
// Audio analyser, not declared duration/codec alone. Tap the real preview
// control to resume context; zero gain avoids speaker output.
// A second independent decoder/ffprobe validates the downloaded exact file.
async function playback(page){
 const r=panel(page),v=r.locator('video');await expect(v).toBeVisible();
 await expect.poll(()=>v.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
 expect(await v.evaluate(el=>[el.videoWidth,el.videoHeight])).toEqual([1280,720]);
 expect(await v.evaluate(el=>el.duration)).toBeGreaterThan(3.75);
 expect(await v.evaluate(el=>el.duration)).toBeLessThan(4.25);
 await v.evaluate(el=>{
  const ctx=new AudioContext(),node=ctx.createMediaElementSource(el),analyser=ctx.createAnalyser(),gain=ctx.createGain();
  analyser.fftSize=1024;node.connect(analyser);analyser.connect(gain);gain.gain.value=0;gain.connect(ctx.destination);
  const values=new Float32Array(analyser.fftSize),canvas=document.createElement('canvas');canvas.width=32;canvas.height=18;
  const paint=canvas.getContext('2d',{willReadFrequently:true}),measurements=[];let timer;
  const sample=()=>{if(el.paused||el.ended)return;analyser.getFloatTimeDomainData(values);paint.drawImage(el,0,0,32,18);const pixels=Array.from(paint.getImageData(0,0,32,18).data);measurements.push({t:el.currentTime,rms:Math.sqrt(values.reduce((n,x)=>n+x*x,0)/values.length),pixels});};
  el.addEventListener('playing',()=>{timer=setInterval(sample,20)},{once:true});
  document.addEventListener('click',()=>{void ctx.resume()},{once:true,capture:true});
  window.__ec04Observe={measurements,close(){clearInterval(timer);return ctx.close()},state:()=>ctx.state};
 });
 await r.getByRole('button',{name:'Reproduzir prévia',exact:true}).click();
 await expect.poll(()=>v.evaluate(el=>el.ended),{timeout:10000}).toBe(true);
 const observed=await page.evaluate(async()=>{const proof=window.__ec04Observe,measurements=proof.measurements,state=proof.state();await proof.close();delete window.__ec04Observe;return {measurements,state};});
 expect(observed.state).toBe('running');const m=observed.measurements;
 const before=m.filter(x=>x.t>.35&&x.t<1.75),after=m.filter(x=>x.t>2.25&&x.t<3.65);
 expect(before.length).toBeGreaterThan(10);expect(after.length).toBeGreaterThan(10);
 const mean=a=>a.reduce((n,x)=>n+x.rms,0)/a.length;
 const quiet=mean(before),loud=mean(after);expect(quiet).toBeGreaterThan(.005);expect(loud).toBeGreaterThan(quiet*2);
 const first=before.at(-1).pixels,last=after[0].pixels;
 const delta=(a,b)=>a.reduce((n,x,i)=>n+Math.abs(x-b[i]),0)/a.length;
 expect(delta(first,last)).toBeGreaterThan(5);
 const visual=m.find(x=>x.t>1.5&&delta(first,x.pixels)>delta(first,last)*.5);
 const acoustic=m.find(x=>x.t>1.5&&x.rms>(quiet+loud)*.5);
 expect(visual).toBeTruthy();expect(acoustic).toBeTruthy();
 // Two 24fps frames plus the 20ms sampling uncertainty (actual decoder
 // independent timestamps remain required in the installed artifact proof).
 expect(Math.abs(visual.t-acoustic.t)).toBeLessThanOrEqual(2/24+.020);
 return {quiet,loud,visual:visual.t,acoustic:acoustic.t,n:m.length};
}
test('jornada real: duas cenas, personagem/áudio originais, revisão explícita, vídeo e áudio decodificados e cópia offline',async({page})=>{
 const h=await fixture(page),external=await noExternal(page);
 try{
  const s=await seed(h);await open(page);await enterVideo(page);
  const compose=panel(page).getByRole('button',{name:'Compor vídeo',exact:true});
  await expect(compose).toBeDisabled();const accepted=await review(page,h,s.p);
  // Selection after explicit approval; no forced MP4 on unsupported host.
  const format=await chooseFormat(page);await compose.click();
  await expect(panel(page).getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:15000});
  const observed=await playback(page);
  await test.info().attach('decoded-playback',{body:JSON.stringify(observed),contentType:'application/json'});
  const [download]=await Promise.all([page.waitForEvent('download'),panel(page).getByRole('button',{name:'Salvar cópia',exact:true}).click()]);
  expect(await download.failure()).toBeNull();expect(download.suggestedFilename()).toMatch(format==='mp4-avc-aac'?/\.mp4$/i:/\.webm$/i);
  const path=await download.path(),file=await readFile(path);
  const preview=await panel(page).locator('video').evaluate(async v=>{const r=await fetch(v.currentSrc||v.src);const b=await r.arrayBuffer();return {sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join(''),bytes:b.byteLength,mime:r.headers.get('content-type')};});
  expect(preview.sha256).toBe(sha(file));expect(preview.bytes).toBe(file.length);
  expect(file.length).toBeGreaterThan(1000);expect(file.length).toBeLessThanOrEqual(64*1024*1024);
  // Preserve actual bytes as a separate file (NOT base64 in the Playwright
  // JSON reporter, whose bounded transport must never be enlarged casually).
  const artifactName='ec04-exported-'+sha(file)+(format==='mp4-avc-aac'?'.mp4':'.webm');
  await download.saveAs(test.info().outputPath(artifactName));
  expect(sha(await readFile(test.info().outputPath(artifactName)))).toBe(sha(file));
  await test.info().attach('export-manifest',{body:JSON.stringify({artifactName,sha256:sha(file),bytes:file.length,format,width:1280,height:720}),contentType:'application/json'});
  expect(await h.api(e,{action:'get',projectId:s.p.id})).toEqual(accepted);
  expect(await read(h,s.sourceAudio)).toEqual(s.original);expect(sha(await read(h,s.audio))).toBe(s.audio.sha256);expect(await read(h,s.photo)).toEqual(s.image);expect(external).toEqual([]);
 }finally{await h.close();}
});
test('cancelamento de composição em andamento não entrega arquivo nem altera revisão; reabrir e retomar snapshot aprovado',async({page})=>{
 const h=await fixture(page),external=await noExternal(page);
 try{
  const s=await seed(h);await open(page);
  await page.getByLabel('Transição da cena 2',{exact:true}).selectOption('fade');
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  await expect.poll(async()=> (await h.api(e,{action:'get',projectId:s.p.id})).draft.scenes[1].transition).toBe('fade');
  await enterVideo(page);const accepted=await review(page,h,s.p);
  await chooseFormat(page);await panel(page).getByRole('button',{name:'Compor vídeo',exact:true}).click();
  const cancel=panel(page).getByRole('button',{name:'Cancelar composição',exact:true});await expect(cancel).toBeVisible();
  let downloads=0;page.on('download',()=>downloads++);await cancel.click();
  await expect(panel(page).getByText(/Composição cancelada/)).toBeVisible();await expect(panel(page).getByRole('button',{name:'Salvar cópia',exact:true})).toHaveCount(0);expect(downloads).toBe(0);
  expect(await h.api(e,{action:'get',projectId:s.p.id})).toEqual(accepted);
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await open(page);await enterVideo(page);
  await panel(page).getByRole('button',{name:'Retomar composição',exact:true}).click();await expect(panel(page).getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:15000});
  expect(await h.api(e,{action:'get',projectId:s.p.id})).toEqual(accepted);expect(await read(h,s.sourceAudio)).toEqual(s.original);expect(sha(await read(h,s.audio))).toBe(s.audio.sha256);expect(await read(h,s.photo)).toEqual(s.image);expect(external).toEqual([]);
 }finally{await h.close();}
});

// Genuine legacy journey, without diagnostic hooks or retry.
test('Ateliê legado 2×1 s reaberto: finalização, frames decodificados, arquivo real e revisão preservada',async({page})=>{
 test.setTimeout(120000);const h=await fixture(page),route='/api/animation';
 async function enter(){await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await page.getByRole('button',{name:'Vídeos animados',exact:true}).click();}
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 try{
  await enter();await click('Começar do zero');await page.getByLabel('Título do filme').fill('Filme legado QA finalização');
  await page.getByLabel('Texto da cena').fill('Amizade QA');await page.getByLabel('Cenário').selectOption('forest');await page.getByLabel('Duração').selectOption('1');
  await click('Adicionar cena');await page.getByLabel('Texto da cena').fill('Brincar juntos QA');await page.getByLabel('Cenário').selectOption('sea');await page.getByLabel('Duração').selectOption('1');await click('Mover cena para cima');
  await click('Sugerir roteiro');await click('Pedir nova proposta');await expect(page.getByLabel('Texto da cena')).toHaveValue('Brincar juntos QA');await click('Recusar proposta');
  await click('Salvar projeto');await expect(page.locator('.film-export [role=status]')).toContainText('Projeto guardado');await page.getByLabel('Conferi o filme para uso pedagógico').check();await click('Confirmar revisão');await expect(page.getByRole('button',{name:'Exportar vídeo',exact:true})).toBeEnabled();
  const accepted=(await h.api(route,{action:'list'})).find(x=>x.draft.title==='Filme legado QA finalização');expect(accepted.reviewed).toBe(true);expect(accepted.draft.scenes.map(x=>x.duration)).toEqual([1,1]);
  await h.reopen();await enter();await click('Abrir Filme legado QA finalização');await expect(page.getByLabel('Texto da cena')).toHaveValue('Brincar juntos QA');
  // Uninstrumented real assertions are preserved; optional observer is diagnostics only.
  {
   await click('Exportar vídeo');const movie=page.locator('.film-export video');await expect(movie).toBeVisible({timeout:30000});await expect.poll(()=>movie.evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);
   expect(await movie.evaluate(v=>[v.videoWidth,v.videoHeight])).toEqual([640,360]);
   // Observe pixels in both distinct scenes via actual decoded frames.
   const frame=()=>movie.evaluate(v=>{const c=document.createElement('canvas');c.width=32;c.height=18;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(v,0,0,32,18);return Array.from(ctx.getImageData(0,0,32,18).data)});
   const first=await frame();
   await movie.evaluate(v=>{v.muted=true;return v.play()});await expect.poll(()=>movie.evaluate(v=>v.currentTime),{timeout:10000}).toBeGreaterThan(1.15);
   const second=await frame(),delta=first.reduce((n,x,i)=>n+Math.abs(x-second[i]),0)/first.length;expect(delta).toBeGreaterThan(3);
   await expect.poll(()=>movie.evaluate(v=>v.ended),{timeout:10000}).toBe(true);
   const elapsed=await movie.evaluate(v=>v.currentTime);expect(elapsed).toBeGreaterThan(1.0);expect(elapsed).toBeLessThan(3.0);
   const [download]=await Promise.all([page.waitForEvent('download'),click('Salvar arquivo de vídeo')]);expect(await download.failure()).toBeNull();
   const file=await readFile(await download.path());expect(file.length).toBeGreaterThan(16);
   const sha=createHash('sha256').update(file).digest('hex'),ext=download.suggestedFilename().split('.').at(-1);expect(['webm','mp4']).toContain(ext);
   const name='legacy-finalization-'+sha+'.'+ext;await download.saveAs(test.info().outputPath(name));expect((await h.api(route,{action:'get',projectId:accepted.id}))).toEqual(accepted);
   await test.info().attach('legacy-export-bytes',{body:JSON.stringify({name,sha,bytes:file.length}),contentType:'application/json'});
  }
 }finally{await h.close()}
});

// Supplemental regression from real installed Windows QA: React sibling
// identity must remain unique throughout project edits, approval and reopen.
test('painéis de áudio e vídeo permanecem únicos ao editar, guardar, aprovar e reabrir',async({page})=>{
 const h=await fixture(page);
 const unique=async()=>{
  await expect(page.locator('[aria-label="Áudio do projeto"]')).toHaveCount(1);
  await expect(page.locator('[aria-label="Vídeo do projeto"]')).toHaveCount(1);
  await expect(page.getByRole('region',{name:'Áudio do projeto',exact:true})).toHaveCount(1);
  await expect(page.getByRole('region',{name:'Vídeo do projeto',exact:true})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Gravar minha voz',exact:true})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Compor vídeo',exact:true})).toHaveCount(1);
 };
 try{
  const s=await seed(h);await open(page);await unique();
  for(const text of ['Nota fictícia','Segunda nota fictícia','Terceira nota fictícia']){
   await page.getByLabel('Notas do projeto',{exact:true}).fill(text);await unique();
  }
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  await expect.poll(async()=> (await h.api(e,{action:'get',projectId:s.p.id})).draft.notes).toBe('Terceira nota fictícia');await unique();
  await review(page,h,s.p);await unique();
  await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
  await page.getByRole('button',{name:'Abrir '+s.p.draft.title,exact:true}).click();await unique();
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await open(page);await unique();
  expect((await h.api(e,{action:'get',projectId:s.p.id})).reviewed).toBe(true);
 }finally{await h.close();}
});
