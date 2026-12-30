// Successor oracle: initial generation fence and explicit typed destination, same content and accessibility criteria.
// Prospective browser-only correction oracle, not frozen. Actual API and local
// browser; original fictional non-musical calibration asset, no reader claim.
import {test,expect} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fixture} from './acomp-fixture.mjs';
const id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex'),e='/api/studio2',a=e+'/assets';
const titles=['Quadro fictício com vídeo','Quadro fictício com áudio'];
const panel=page=>page.getByRole('region',{name:'Apresentação de slides',exact:true});
const button=page=>panel(page).getByRole('button',{name:'Exportar PPTX editável',exact:true});
const dialog=page=>page.getByRole('dialog',{name:'Exportar PPTX editável',exact:true});
async function asset(h,p,b,kind,mime){let x=await h.api(a,{action:'begin',operationId:id(),projectId:p.id,kind,mime,bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Calibração fictícia própria não musical'});for(let offset=0;offset<b.length;offset+=256*1024)x=await h.api(a,{action:'append',assetId:x.id,offset,data:b.subarray(offset,offset+256*1024).toString('base64')});return {meta:await h.api(a,{action:'complete',assetId:x.id}),bytes:b};}
async function readAsset(h,x){const pieces=[];for(let offset=0;offset<x.meta.bytes;offset+=256*1024){const length=Math.min(256*1024,x.meta.bytes-offset),r=await h.api(a,{action:'read',assetId:x.meta.id,offset,length});expect(r.offset).toBe(offset);expect(r.sha256).toBe(sha(x.bytes));pieces.push(Buffer.from(r.data,'base64'));}return Buffer.concat(pieces);}
async function seed(h){
 // Read exact prior authorized fictional clip bytes; no missing media generated.
 const historical=await readFile(new URL('./estudio2-slides.spec.mjs',import.meta.url),'utf8'),encoded=historical.match(/const slideClip=\(\)=>Buffer\.from\('([A-Za-z0-9+/=]+)','base64'\);/);expect(encoded).toBeTruthy();
 const clip=Buffer.from(encoded[1],'base64');expect(sha(clip)).toBe('ecd8b40b4b9634e08fc5178b4a92bd410eeb85c248e55ed0958b6a7d10e3c466');
 const wav=await readFile(new URL('../../tests/fixtures/ec05-profile-r3/perSlide-asset2.wav',import.meta.url));expect(sha(wav)).toBe('67c37607213190aff085652616cac965a3a9256e29884e356f01284c3e47e3da');
 let p=await h.api(e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação omissões QA',kind:'slides',age:'infantil-3',theme:'Imaginação fictícia',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const video=await asset(h,p,clip,'clip','video/webm'),audio=await asset(h,p,wav,'audio','audio/wav');expect(video.meta.status).toBe('ready');expect(audio.meta.status).toBe('ready');
 p=await h.api(e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides:titles.map((title,i)=>({id:id(),title,text:'Texto QA '+(i+1),imageAssetId:null,videoAssetId:i===0?video.meta.id:null,characterVersionId:null,audioAssetId:i===1?audio.meta.id:null,transition:'none',duration:2,question:''}))}});
 return {p,video,audio};
}
async function open(page,h,p){await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();await page.getByRole('button',{name:'Abrir Apresentação omissões QA',exact:true}).click();await page.getByRole('button',{name:'Apresentação',exact:true}).click();await page.getByLabel('Conferi o projeto para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();await expect.poll(async()=> (await h.api(e,{action:'get',projectId:p.id})).reviewed).toBe(true);return h.api(e,{action:'get',projectId:p.id});}
async function fence(page){const f=panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});await expect(f).toBeVisible();await expect(button(page)).toBeDisabled();await f.click();await expect(button(page)).toBeEnabled();}
function zipNames(bytes){const eocd=bytes.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));expect(eocd).toBeGreaterThan(0);let pos=bytes.readUInt32LE(eocd+16);const count=bytes.readUInt16LE(eocd+10),names=[];for(let i=0;i<count;i++){expect(bytes.readUInt32LE(pos)).toBe(0x02014b50);const n=bytes.readUInt16LE(pos+28),extra=bytes.readUInt16LE(pos+30),comment=bytes.readUInt16LE(pos+32);names.push(bytes.subarray(pos+46,pos+46+n).toString());pos+=46+n+extra+comment;}return names;}
test('EC05 media omissions disclosed before choosing profile; explicit independent consents, cancel and exact silent copy',async({page})=>{
 const external=[];await page.route('**/*',r=>{const u=new URL(r.request().url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)){external.push(u.href);return r.abort();}return r.continue();});
 const h=await fixture(page);try{const s=await seed(h),accepted=await open(page,h,s.p),requests=[],downloads=[];await fence(page);
 page.on('request',r=>{if(new URL(r.url()).pathname===e&&r.method()==='POST'&&['reservePresentationIntent','prepareReservedPresentation','preparePresentation'].includes(r.postDataJSON()?.action))requests.push(r.postDataJSON());});page.on('download',d=>downloads.push(d));
 await button(page).click();const d=dialog(page),compatible=d.getByRole('radio',{name:'Modo de avaliação para LibreOffice'}),confirm=d.getByRole('button',{name:'Exportar arquivo',exact:true});
 await expect(d).toBeVisible();await expect(compatible).not.toBeChecked();await expect(confirm).toBeDisabled();
 // Teacher must know WHICH media will be omitted before choosing a profile.
 await expect(d.getByText('Esta apresentação contém vídeo.',{exact:true})).toBeVisible({timeout:3000});
 await expect(d.getByText('Esta apresentação contém áudio por slide.',{exact:true})).toBeVisible();
 await expect(d).toContainText(/cópia PPTX.*sem áudio e sem vídeo/i);
 expect(requests).toHaveLength(0);expect(downloads).toHaveLength(0);
 await compatible.check();const video=d.getByRole('checkbox',{name:'Aceito gerar cópia sem vídeo'}),audio=d.getByRole('checkbox',{name:'Aceito gerar cópia sem áudio individual'});
 await expect(video).not.toBeChecked();await expect(audio).not.toBeChecked();await expect(confirm).toBeDisabled();
 await video.check();await expect(confirm).toBeDisabled();await d.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(button(page)).toBeFocused();
 expect(requests).toHaveLength(0);expect(downloads).toHaveLength(0);
 await button(page).click();await expect(compatible).not.toBeChecked();await compatible.check();await expect(video).not.toBeChecked();await expect(audio).not.toBeChecked();
 await audio.check();await expect(confirm).toBeDisabled();await video.check();await expect(confirm).toBeEnabled();
 const responsePromise=page.waitForResponse(r=>new URL(r.url()).pathname===e&&r.request().postDataJSON()?.action==='prepareReservedPresentation');await confirm.click();const response=await responsePromise;
 expect(response.ok()).toBe(true);const ready=await response.json(),m=ready.manifest;expect(downloads).toHaveLength(0);
 const q=requests[0];expect(q).toEqual({action:'reservePresentationIntent',intentId:expect.any(String),expectedGeneration:expect.any(Number),projectId:accepted.id,expectedRevision:accepted.revision,format:'pptx',readerProfile:'libreoffice-compatible',omitPerSlideAudioConfirmed:true,videoOmission:true});expect(requests).toEqual([q,{action:'prepareReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration}]);
 const save=panel(page).getByRole('button',{name:'Salvar esta mesma cópia',exact:true}),[out]=await Promise.all([page.waitForEvent('download'),save.click()]);expect(await out.failure()).toBeNull();const bytes=await readFile(await out.path());expect(sha(bytes)).toBe(m.sha256);expect(bytes.length).toBe(m.bytes);
 const names=zipNames(bytes);expect(names).toContain('ppt/slides/slide1.xml');expect(names).toContain('ppt/slides/slide2.xml');expect(names.filter(n=>n.startsWith('ppt/media/'))).toEqual([]);
 await out.saveAs(test.info().outputPath('evaluation-'+m.sha256+'.pptx'));await writeFile(test.info().outputPath('evaluation-manifest.json'),JSON.stringify({sha256:m.sha256,bytes:m.bytes,profile:'libreoffice-compatible',scope:'silent evaluation copy, no external reader proof',names,sourceVideoSha:sha(s.video.bytes),sourceAudioSha:sha(s.audio.bytes)}));
 expect(downloads).toHaveLength(1);expect(await h.api(e,{action:'get',projectId:accepted.id})).toEqual(accepted);expect(await readAsset(h,s.video)).toEqual(s.video.bytes);expect(await readAsset(h,s.audio)).toEqual(s.audio.bytes);expect(external).toEqual([]);
 }finally{await h.close();}
});
test('EC05 explicit media disclosures and consents remain operable at 320px and 200% text',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 const external=[];await page.route('**/*',r=>{const u=new URL(r.request().url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)){external.push(u.href);return r.abort();}return r.continue();});
 const h=await fixture(page);try{const s=await seed(h),accepted=await open(page,h,s.p),writes=[];await fence(page);
 page.on('request',r=>{if(new URL(r.url()).pathname===e&&r.method()==='POST'&&['reservePresentationIntent','prepareReservedPresentation','preparePresentation'].includes(r.postDataJSON()?.action))writes.push(r.postDataJSON());});
 // Resize the already-open real presentation; navigation on narrow screens
 // is a separate journey with its own menu controls.
 await page.setViewportSize({width:320,height:700});await page.evaluate(()=>document.documentElement.style.fontSize='200%');
 await button(page).focus();await page.keyboard.press('Enter');const d=dialog(page);await expect(d).toBeVisible();
 expect(await d.evaluate(el=>({overflow:el.scrollWidth>el.clientWidth+1,outer:el.getBoundingClientRect().right>innerWidth+1}))).toEqual({overflow:false,outer:false});
 const scrollVisible=async l=>{await l.scrollIntoViewIfNeeded();const b=await l.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return {inside:x>=0&&x<innerWidth&&y>=0&&y<innerHeight,clear:t===el||el.contains(t)}});expect(b).toEqual({inside:true,clear:true});};
 await scrollVisible(d.getByText('Esta apresentação contém vídeo.',{exact:true}));await scrollVisible(d.getByText('Esta apresentação contém áudio por slide.',{exact:true}));
 const compatible=d.getByRole('radio',{name:'Modo de avaliação para LibreOffice'});await compatible.focus();await expect(compatible).toBeFocused();await page.keyboard.press('Space');await expect(compatible).toBeChecked();
 const video=d.getByRole('checkbox',{name:'Aceito gerar cópia sem vídeo'}),audio=d.getByRole('checkbox',{name:'Aceito gerar cópia sem áudio individual'});
 await video.focus();await expect(video).toBeFocused();await page.keyboard.press('Space');await expect(video).toBeChecked();
 await expect(d.getByRole('button',{name:'Exportar arquivo',exact:true})).toBeDisabled();
 await audio.focus();await expect(audio).toBeFocused();await page.keyboard.press('Space');await expect(audio).toBeChecked();
 const confirm=d.getByRole('button',{name:'Exportar arquivo',exact:true});await expect(confirm).toBeEnabled();await scrollVisible(confirm);
 const screenshot=test.info().outputPath('modal-320px-200percent.png');await page.screenshot({path:screenshot});await test.info().attach('modal-320px-200percent',{path:screenshot,contentType:'image/png'});
 const cancel=d.getByRole('button',{name:'Cancelar',exact:true});await cancel.focus();await expect(cancel).toBeFocused();await page.keyboard.press('Enter');
 await expect(d).not.toBeVisible();await expect(button(page)).toBeFocused();expect(writes).toHaveLength(0);expect(await h.api(e,{action:'get',projectId:accepted.id})).toEqual(accepted);expect(external).toEqual([]);
 }finally{await h.close();}
});
