// Separate playback-only successor; the original full export/reader oracle is unchanged and remains pending.
// PROPOSTA RED EC05; rótulos/controles de áudio a reconciliar antes de freeze.
// UI real; sementes via API autenticada, nenhuma mídia ou resposta fake.
import {test,expect} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fixture} from './acomp-fixture.mjs';
const id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),e='/api/studio2',a=e+'/assets';
const titles=['Primeiro quadro QA','Segundo quadro QA'];
function wav(seconds,level){const n=48000*seconds,b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE((i%48<24?1:-1)*level,44+i*2);return b;}
async function upload(h,p,b,kind,mime){let x=await h.api(a,{action:'begin',operationId:id(),projectId:p.id,kind,mime,bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Calibração fictícia própria não musical'});for(let offset=0;offset<b.length;offset+=256*1024)x=await h.api(a,{action:'append',assetId:x.id,offset,data:b.subarray(offset,offset+256*1024).toString('base64')});return h.api(a,{action:'complete',assetId:x.id});}
async function read(h,x){const parts=[];for(let offset=0;offset<x.bytes;offset+=256*1024){const length=Math.min(256*1024,x.bytes-offset),q=await h.api(a,{action:'read',assetId:x.id,offset,length});expect(q.sha256).toBe(x.sha256);expect(q.offset).toBe(offset);parts.push(Buffer.from(q.data,'base64'));expect(parts.at(-1).length).toBe(length)}return Buffer.concat(parts);}
async function seed(h,mode,slideDuration=12){const p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação aula QA',kind:'slides',age:'infantil-3',theme:'Imaginação fictícia',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const png=await readFile(new URL('../../tests/fixtures/arte-ficticia-qa.png',import.meta.url)),photo=await upload(h,p,png,'image','image/png'),character={id:id(),revision:1,name:'Personagem QA',description:'Fictício',style:'Próprio',approvedAssetId:photo.id};
 const bytes=mode==='global'?[wav(slideDuration*2,1500)]:mode==='perSlide'?[wav(slideDuration,3000),wav(slideDuration,9000)]:[],audios=[];for(const b of bytes)audios.push(await upload(h,p,b,'audio','audio/wav'));
 const slides=titles.map((title,i)=>({id:id(),title,text:['História & imaginação','Texto distinto da segunda tela'][i],imageAssetId:null,characterVersionId:character.id,videoAssetId:null,audioAssetId:mode==='perSlide'?audios[i].id:null,transition:i===1?'fade':'none',duration:slideDuration,question:i===1?'O que você observou?':''}));
 const tracks=mode==='global'?[{id:id(),assetId:audios[0].id,kind:'music',startMs:0,durationMs:slideDuration*2000,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false}]:[];
 return {p:await h.api(e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides,tracks,characters:[character]}}),png,photo,audios,bytes};}
async function open(page){await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();await page.getByRole('button',{name:'Abrir Apresentação aula QA',exact:true}).click();}
const panel=page=>page.getByRole('region',{name:'Apresentação de slides',exact:true});
const classroom=page=>page.getByRole('region',{name:'Modo aula',exact:true});
async function review(page,h,p){await page.getByLabel('Conferi o projeto para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();await expect.poll(async()=> (await h.api(e,{action:'get',projectId:p.id})).reviewed).toBe(true);return h.api(e,{action:'get',projectId:p.id});}
async function offline(page){const external=[];await page.route('**/*',r=>{const u=new URL(r.request().url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)){external.push(u.href);return r.abort()}return r.continue()});return external;}
async function audioProof(audio,expected){await expect.poll(()=>audio.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
 const p=await audio.evaluate(async el=>{const bytes=await(await fetch(el.currentSrc||el.src)).arrayBuffer(),ctx=new AudioContext();try{const pcm=await ctx.decodeAudioData(bytes.slice(0)),v=pcm.getChannelData(0);return {digest:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join(''),rms:Math.sqrt(v.reduce((n,x)=>n+x*x,0)/v.length),duration:pcm.duration,src:el.currentSrc||el.src}}finally{await ctx.close()}});
 expect(p.src).toMatch(/^blob:/);expect(p.digest).toBe(sha(expected));expect(p.rms).toBeGreaterThan(.01);expect(p.duration).toBeCloseTo((expected.length-44)/96000,2);return p;}
async function elapsed(audio){await expect.poll(()=>audio.evaluate(el=>el.currentTime)).toBeGreaterThan(.1);return audio.evaluate(el=>({time:el.currentTime,paused:el.paused}));}
async function preserved(h,s,accepted){expect(await h.api(e,{action:'get',projectId:s.p.id})).toEqual(accepted);expect(await read(h,s.photo)).toEqual(s.png);for(let i=0;i<s.audios.length;i++)expect(await read(h,s.audios[i])).toEqual(s.bytes[i]);}
test('modo aula global offline: navegação real, áudio contínuo, pausa/retoma, silenciar e encerrar, personagem preservado',async({page})=>{
 const h=await fixture(page),external=await offline(page);
 try{const s=await seed(h,'global');await open(page);await page.getByRole('button',{name:'Apresentação',exact:true}).click();await expect(panel(page)).toBeVisible();
 const enter=panel(page).getByRole('button',{name:'Iniciar apresentação',exact:true});await expect(enter).toBeDisabled();
 const accepted=await review(page,h,s.p);await enter.click();const classRoom=classroom(page);await expect(classRoom).toBeVisible();await expect(classRoom.getByRole('heading',{name:titles[0],exact:true})).toBeVisible();
 const track=classRoom.locator('audio[aria-label="Trilha global"]');const proof=await audioProof(track,s.bytes[0]);
 const before=await elapsed(track);expect(before.paused).toBe(false);
 await classRoom.getByRole('button',{name:'Próximo slide',exact:true}).click();await expect(classRoom.getByRole('heading',{name:titles[1],exact:true})).toBeVisible();
 await expect(classRoom.locator('audio[aria-label="Áudio deste slide"]')).toHaveCount(0);const after=await audioProof(track,s.bytes[0]);expect(after.digest).toBe(proof.digest);expect(after.duration).toBe(proof.duration);expect(await track.evaluate(el=>el.currentTime)).toBeGreaterThanOrEqual(before.time-.02);
 await expect(classRoom.getByText('O que você observou?',{exact:true})).toBeVisible();const image=classRoom.getByRole('img',{name:'Personagem QA',exact:true});await expect(image).toBeVisible();await expect.poll(()=>image.evaluate(el=>el.naturalWidth)).toBe(32);
 await classRoom.getByRole('button',{name:'Pausar apresentação',exact:true}).click();await expect.poll(()=>track.evaluate(el=>el.paused)).toBe(true);
 const paused=await track.evaluate(el=>el.currentTime);await classRoom.getByRole('button',{name:'Retomar apresentação',exact:true}).click();await expect.poll(()=>track.evaluate(el=>el.currentTime)).toBeGreaterThan(paused+.05);
 await classRoom.getByRole('button',{name:'Silenciar',exact:true}).click();await expect.poll(()=>track.evaluate(el=>el.muted)).toBe(true);
 await classRoom.getByRole('button',{name:'Slide anterior',exact:true}).click();await expect(classRoom.getByRole('heading',{name:titles[0],exact:true})).toBeVisible();
 expect(await track.evaluate(el=>el.currentTime)).toBeGreaterThanOrEqual(paused);
 await track.evaluate(el=>{window.__ec05GlobalElement=el});await classRoom.getByRole('button',{name:'Encerrar apresentação',exact:true}).click();
 await expect(classRoom).toHaveCount(0);await expect.poll(()=>page.evaluate(()=>window.__ec05GlobalElement.paused&&(!window.__ec05GlobalElement.src||!window.__ec05GlobalElement.isConnected))).toBe(true);
 await preserved(h,s,accepted);expect(external).toEqual([]);
 }finally{await h.close();}
});
test('áudio por slide dentro do aplicativo, troca e originais preservados (não exportação)',async({page})=>{
 const h=await fixture(page),external=await offline(page);
 try{
 const s=await seed(h,'perSlide');await open(page);
 // Exercise real editor; seed media associations via authenticated API to
 // isolate the export test. The visible second title is actually edited.
 await page.getByLabel('Título do slide 2',{exact:true}).fill('Segundo quadro QA editado');await page.getByRole('button',{name:'Guardar rascunho',exact:true}).click();
 await expect.poll(async()=> (await h.api(e,{action:'get',projectId:s.p.id})).draft.slides[1].title).toBe('Segundo quadro QA editado');
 const accepted=await review(page,h,s.p);await page.getByRole('button',{name:'Apresentação',exact:true}).click();
 await panel(page).getByRole('button',{name:'Iniciar apresentação',exact:true}).click();const classRoom=classroom(page);
 let local=classRoom.locator('audio[aria-label="Áudio deste slide"]');await audioProof(local,s.bytes[0]);await elapsed(local);
 await local.evaluate(el=>{window.__ec05PreviousSlideAudio={element:el,source:el.currentSrc||el.src}});await classRoom.getByRole('button',{name:'Próximo slide',exact:true}).click();
 await expect(classRoom.getByRole('heading',{name:'Segundo quadro QA editado',exact:true})).toBeVisible();local=classRoom.locator('audio[aria-label="Áudio deste slide"]');
 await audioProof(local,s.bytes[1]);await elapsed(local);await expect(classRoom.locator('audio[aria-label="Trilha global"]')).toHaveCount(0);
 await expect.poll(()=>page.evaluate(()=>{const old=window.__ec05PreviousSlideAudio,now=document.querySelector('audio[aria-label="Áudio deste slide"]');return old.element===now?(now.currentSrc||now.src)!==old.source:old.element.paused})).toBe(true);
 await classRoom.getByRole('button',{name:'Encerrar apresentação',exact:true}).click();await expect(classRoom).toHaveCount(0);

 await preserved(h,s,accepted);expect(external).toEqual([]);
 }finally{await h.close();}
});
