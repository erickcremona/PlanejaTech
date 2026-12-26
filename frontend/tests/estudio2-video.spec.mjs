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

// Supplemental genuine local clip import/composition; exact own technical fixture embedded.
test('clipe próprio: trim explícito, frames reais e áudio misturado; sem substituição silenciosa',async({page})=>{
 test.setTimeout(120000);
 const h=await fixture(page),external=[];
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(['https:','http:'].includes(u.protocol)&&!['localhost','127.0.0.1'].includes(u.hostname)){external.push(u.origin);return r.abort()}return r.continue()});
 try{
  const raw=Buffer.from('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','base64'),originalHash=sha(raw);
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
  const click=name=>page.getByRole('button',{name,exact:true}).click();await click('Estúdio Criativo 2.2');await click('Criação rápida');await page.getByLabel('Título do projeto',{exact:true}).fill('Clipe fictício QA');
  await page.getByLabel('Tema',{exact:true}).fill('Cores de papel');await page.getByLabel('Tipo de projeto',{exact:true}).selectOption('video');await click('Guardar rascunho');await click('Adicionar cena');
  const picker=page.getByLabel('Importar clipe da cena 1',{exact:true});await page.getByLabel('Autorização do clipe',{exact:true}).selectOption('own');await page.getByLabel('Proveniência do clipe',{exact:true}).fill('Calibração QA própria, cores e ruído não musical');await picker.setInputFiles({name:'calibration-av.webm',mimeType:'video/webm',buffer:raw});
  await expect(page.getByText('Clipe pronto para revisão',{exact:true})).toBeVisible();
  const audioChoice=page.getByLabel('Áudio original do clipe da cena 1',{exact:true});await audioChoice.selectOption('mix');
  await page.getByLabel('Início do clipe da cena 1 (ms)',{exact:true}).fill('0');await page.getByLabel('Duração da cena 1 (s)',{exact:true}).fill('2');await click('Usar clipe nesta cena 1');
  await click('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();const p=(await h.api('/api/studio2',{action:'list'}))[0],saved=await h.api('/api/studio2',{action:'get',projectId:p.id});
  const original=await h.api('/api/studio2/assets',{action:'inspect',assetId:saved.draft.scenes[0].clipAssetId});expect(original.sha256).toBe(originalHash);
  await page.getByLabel('Conferi o projeto para uso pedagógico',{exact:true}).check();await click('Confirmar revisão');await click('Vídeo');const panel=page.getByRole('region',{name:'Vídeo do projeto'}),format=panel.getByLabel('Formato do vídeo');
  // WebM fixture playback is only valid on a browser proven to decode VP8/Opus.
  // On a different surface, execute actual compatible profile fixture or report not verified.
  await expect(format.locator('option[value="webm-vp8-opus"]')).toBeEnabled();await format.selectOption('webm-vp8-opus');await panel.getByRole('button',{name:'Compor vídeo',exact:true}).click();await expect(panel.getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:60000});
  const video=panel.locator('video');await expect.poll(()=>video.evaluate(v=>v.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate(v=>{const ctx=new AudioContext(),src=ctx.createMediaElementSource(v),analyser=ctx.createAnalyser(),gain=ctx.createGain();src.connect(analyser);analyser.connect(gain);gain.gain.value=0;gain.connect(ctx.destination);const q=[];const c=document.createElement('canvas');c.width=8;c.height=8;const paint=c.getContext('2d',{willReadFrequently:true}),pcm=new Float32Array(analyser.fftSize);const listener=()=>void ctx.resume();document.addEventListener('click',listener,{once:true,capture:true});const timer=setInterval(()=>{if(v.paused||v.ended)return;analyser.getFloatTimeDomainData(pcm);paint.drawImage(v,0,0,8,8);const rgb=paint.getImageData(0,0,8,8).data;const avg=k=>Array.from(rgb).filter((_,i)=>i%4===k).reduce((a,b)=>a+b,0)/64;q.push({t:v.currentTime,red:avg(0),blue:avg(2),rms:Math.sqrt(pcm.reduce((a,b)=>a+b*b,0)/pcm.length)})},25);window.__clipQA={q,stop:()=>{clearInterval(timer);return ctx.close()}}});
  await panel.getByRole('button',{name:'Reproduzir prévia',exact:true}).click();await expect.poll(()=>video.evaluate(v=>v.ended),{timeout:12000}).toBe(true);
  const samples=await page.evaluate(async()=>{const q=window.__clipQA.q;await window.__clipQA.stop();delete window.__clipQA;return q});
  const first=samples.filter(x=>x.t>.2&&x.t<.75),last=samples.filter(x=>x.t>1.25&&x.t<1.75);
  expect(first.length).toBeGreaterThan(3);expect(last.length).toBeGreaterThan(3);
  expect(first.some(x=>x.red-x.blue>80)).toBe(true);expect(last.some(x=>x.blue-x.red>80)).toBe(true);
  expect(first.some(x=>x.rms>.01)).toBe(true);expect(last.some(x=>x.rms>.01)).toBe(true);
  const [d]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Salvar cópia',exact:true}).click()]);expect(await d.failure()).toBeNull();expect(d.suggestedFilename()).toMatch(/\.webm$/);const b=await readFile(await d.path());await d.saveAs(test.info().outputPath('clip-mixed-'+sha(b)+'.webm'));
  expect((await h.api('/api/studio2/assets',{action:'inspect',assetId:original.id})).sha256).toBe(originalHash);expect(external).toEqual([]);
  await test.info().attach('clip-decoded-samples',{body:JSON.stringify({samples,output:sha(b),original:originalHash}),contentType:'application/json'});
  // Explicitly re-use the same original, trim to the blue second, and mute
  // only its original audio by teacher choice. No hidden crop or mute.
  await page.getByLabel('Duração da cena 1 (s)',{exact:true}).fill('1');
  await page.getByLabel('Início do clipe da cena 1 (ms)',{exact:true}).fill('1000');
  await page.getByLabel('Áudio original do clipe da cena 1',{exact:true}).selectOption('silent');
  await click('Usar clipe nesta cena 1');await click('Guardar rascunho');
  await expect.poll(async()=> (await h.api(e,{action:'get',projectId:p.id})).draft.scenes[0].clipStartMs).toBe(1000);
  const revised=await h.api(e,{action:'get',projectId:p.id});expect(revised.draft.scenes[0]).toMatchObject({clipAssetId:original.id,clipStartMs:1000,clipAudio:'silent',duration:1});
  await page.getByLabel('Conferi o projeto para uso pedagógico',{exact:true}).check();await click('Confirmar revisão');
  await panel.getByRole('button',{name:'Compor vídeo',exact:true}).click();await expect(panel.getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:60000});
  const trimmed=panel.locator('video');await expect.poll(()=>trimmed.evaluate(v=>v.readyState)).toBeGreaterThanOrEqual(2);
  const actual=await trimmed.evaluate(async v=>{
   const c=document.createElement('canvas');c.width=8;c.height=8;const ctx=c.getContext('2d');ctx.drawImage(v,0,0,8,8);const px=ctx.getImageData(0,0,8,8).data,avg=k=>Array.from(px).filter((_,i)=>i%4===k).reduce((a,b)=>a+b,0)/64;
   const bytes=await(await fetch(v.currentSrc||v.src)).arrayBuffer(),audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(bytes);
   let peak=0;for(let i=0;i<audio.numberOfChannels;i++)for(const x of audio.getChannelData(i))peak=Math.max(peak,Math.abs(x));
   return {duration:v.duration,red:avg(0),blue:avg(2),peak};
  });
  expect(actual.duration).toBeGreaterThan(.85);expect(actual.duration).toBeLessThan(1.15);expect(actual.blue-actual.red).toBeGreaterThan(80);expect(actual.peak).toBeLessThan(.001);
  expect((await h.api(a,{action:'inspect',assetId:original.id})).sha256).toBe(originalHash);
 }finally{await h.close()}
});


test('narração por cena pode ser escolhida de áudio canônico e permanece após reabrir',async({page})=>{
 const h=await fixture(page);
 try{
  const s=await seed(h);await open(page);
  await page.getByLabel('Narração da cena 1',{exact:true}).selectOption(s.audio.id);
  await page.getByText('Clipe e narração da cena 2',{exact:true}).click();await page.getByLabel('Narração da cena 2',{exact:true}).selectOption(s.audio.id);
  await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
  await expect.poll(async()=> (await h.api(e,{action:'get',projectId:s.p.id})).draft.scenes.map(c=>c.narrationAssetId)).toEqual([s.audio.id,s.audio.id]);
  await review(page,h,s.p);
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await open(page);
  await expect(page.getByLabel('Narração da cena 1',{exact:true})).toHaveValue(s.audio.id);
  await page.getByText('Clipe e narração da cena 2',{exact:true}).click();await expect(page.getByLabel('Narração da cena 2',{exact:true})).toHaveValue(s.audio.id);
  expect(await read(h,s.audio)).toEqual(s.original);
 }finally{await h.close();}
});

// Separate actual capability boundaries: no lowered resolution or shortened
// maximum duration. The attached file is independently decoded in QA.
for(const profile of [{resolution:'1080p',width:1920,height:1080,seconds:4,scenes:2},{resolution:'720p',width:1280,height:720,seconds:180,scenes:24}])test('capacidade real EC04 navegador '+profile.resolution+' '+profile.seconds+'s',async({page})=>{
 test.setTimeout(profile.seconds===180?480000:120000);
 page.on('console',m=>{const v=m.text();if(v.startsWith('EC04_CADENCE '))console.log(v);});
 const h=await fixture(page),external=await noExternal(page);
 try{
  const s=await seed(h);
  let p=s.p;
  if(profile.scenes===24){
   const scene=p.draft.scenes,track=p.draft.tracks[0];
   p=await h.api(e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,scenes:Array.from({length:24},(_,i)=>({...scene[i%2],id:id(),duration:i%2?8:7})),tracks:[track,{...track,id:id(),startMs:176000}]}});
  }
  await open(page);await enterVideo(page);await panel(page).getByLabel('Resolução do vídeo',{exact:true}).selectOption(profile.resolution);
  await expect(panel(page).getByRole('button',{name:'Compor vídeo',exact:true})).toBeDisabled();const accepted=await review(page,h,p);
  const format=await chooseFormat(page);await panel(page).getByRole('button',{name:'Compor vídeo',exact:true}).click();
  await expect(panel(page).getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:profile.seconds===180?390000:90000});
  const video=panel(page).locator('video');await expect(video).toBeVisible();await expect.poll(()=>video.evaluate(v=>v.readyState)).toBeGreaterThanOrEqual(2);
  const observed=await video.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration}));expect(observed.width).toBe(profile.width);expect(observed.height).toBe(profile.height);expect(Math.abs(observed.duration-profile.seconds)).toBeLessThan(.25);
  const jobs=await h.api(e,{action:'jobs',projectId:p.id,limit:10}),job=jobs.find(j=>j.status==='completed');expect(job).toBeTruthy();expect(job.result.width).toBe(profile.width);expect(job.result.height).toBe(profile.height);expect(Math.abs(job.result.frameCount-profile.seconds*24)).toBeLessThanOrEqual(1);
  const [download]=await Promise.all([page.waitForEvent('download'),panel(page).getByRole('button',{name:'Salvar cópia',exact:true}).click()]);expect(await download.failure()).toBeNull();const file=await readFile(await download.path());
  const artifactName='ec04-capability-'+profile.resolution+'-'+profile.seconds+'s-'+sha(file)+(format==='mp4-avc-aac'?'.mp4':'.webm');await download.saveAs(test.info().outputPath(artifactName));expect(sha(file)).toBe(job.result.sha256);expect(file.length).toBe(job.result.bytes);
  await test.info().attach('capability-manifest',{body:JSON.stringify({artifactName,format,sha256:sha(file),bytes:file.length,...profile,observed}),contentType:'application/json'});
  await h.reopen();await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();await open(page);await enterVideo(page);await panel(page).getByLabel('Resolução do vídeo',{exact:true}).selectOption(profile.resolution);await panel(page).getByRole('button',{name:'Conferir vídeo guardado',exact:true}).click();await expect(panel(page).getByText('Vídeo pronto para conferir',{exact:true})).toBeVisible({timeout:90000});
  expect(await h.api(e,{action:'get',projectId:p.id})).toEqual(accepted);expect((await h.api(e,{action:'status',jobId:job.id})).result.sha256).toBe(sha(file));expect(await read(h,s.sourceAudio)).toEqual(s.original);expect(await read(h,s.photo)).toEqual(s.image);expect(external).toEqual([]);
 }finally{await h.close();}
});
