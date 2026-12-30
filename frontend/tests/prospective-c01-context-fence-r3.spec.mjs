// Prospective C01-R03/R06: real loopback UI, actual committed server response
// discarded by Playwright transport, then real renderer reload/runtime restart.
// Not frozen. Proposed accessible recovery control names require visual binding.
import {test,expect} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {ensureProfile} from './profile-fixture.mjs';
const endpoint='/api/studio2', id=()=>randomUUID(), sha=b=>createHash('sha256').update(b).digest('hex');
const actions=new Set(['reservePresentationIntent','prepareReservedPresentation','preparePresentation','closePresentationIntent','fenceEmptyPresentationIntent','cancelPresentation']);
function input(req){return req.method()==='POST'&&new URL(req.url()).pathname===endpoint?req.postDataJSON():null;}
const panel=p=>p.getByRole('region',{name:'Apresentação de slides',exact:true});
const exportButton=p=>panel(p).getByRole('button',{name:'Exportar PPTX editável',exact:true});
const recover=p=>panel(p).getByRole('button',{name:'Continuar preparação',exact:true});
const save=p=>panel(p).getByRole('button',{name:'Salvar esta mesma cópia',exact:true});
async function fixture(page){
 const dir=await mkdtemp(join(tmpdir(),'planeja-c01-reload-'));let app;
 async function launch(){app=await startLocalApplication({dataDirectory:dir,requireAssets:true});await page.goto(app.launchUrl);await ensureProfile(page);}
 try{await launch();}catch(e){await app?.close();await rm(dir,{recursive:true,force:true});throw e;}
 async function api(data){return page.evaluate(async({path,data})=>{
  const token=sessionStorage.getItem('planejatech.session.v2');const h={Authorization:'Bearer '+token};
  const sessionResponse=await fetch('/session',{headers:h});if(!sessionResponse.ok)throw Error('fixture session');
  const session=await sessionResponse.json();const r=await fetch(path,{method:'POST',headers:{...h,'X-CSRF-Token':session.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok)throw Error('fixture API '+r.status+' '+await r.text());return r.json();
 },{path:endpoint,data});}
 async function restart(){await app.close();await launch();}
 function snapshot(){
  const db=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});
  try{
   const original=Object.fromEntries(['studio_projects','studio_revisions','studio_assets','studio_asset_chunks','studio_character_versions','studio_asset_derivations','studio_clip_metadata','operations'].map(n=>[n,db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]));
   const exports=db.prepare('SELECT * FROM studio_presentation_exports ORDER BY id').all().map(({data,...rest})=>({...rest,observedBytes:data.length,observedSha:sha(data)}));
   const typed=Object.fromEntries(['studio_presentation_intents','studio_presentation_slot'].map(n=>[n,db.prepare('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?').get(n)?db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all():null]));
   return {original,exports,typed};
  }finally{db.close();}
 }
 return {dir,api,restart,snapshot,async close(){await app?.close();await rm(dir,{recursive:true,force:true});}};
}
async function seed(h){
 let p=await h.api({action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação recuperação QA',kind:'slides',age:'infantil-3',theme:'Imaginação fictícia',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[]}});
 p=await h.api({action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides:[1,2].map(n=>({id:id(),title:'Quadro '+n,text:'Texto fictício '+n,imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,transition:'none',duration:2,question:''}))}});
 return p;
}
async function open(page){await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();await page.getByRole('button',{name:'Abrir Apresentação recuperação QA',exact:true}).click();await page.getByRole('button',{name:'Apresentação',exact:true}).click();await expect(panel(page)).toBeVisible();}
async function approved(page,h,p){await open(page);await page.getByLabel('Conferi o projeto para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();await expect.poll(async()=> (await h.api({action:'get',projectId:p.id})).reviewed).toBe(true);return h.api({action:'get',projectId:p.id});}
async function choose(page){await exportButton(page).click();const dialog=page.getByRole('dialog',{name:'Exportar PPTX editável'});await expect(dialog).toBeVisible();await dialog.getByRole('radio',{name:/LibreOffice/}).check();await dialog.getByRole('button',{name:'Exportar arquivo',exact:true}).click();}
function bound(s,q,p,state){expect(s.status).toBe(state);expect(s.intentId).toBe(q.intentId);expect(s.generation).toBe(q.expectedGeneration);expect(s.projectId).toBe(p.id);expect(s.revision).toBe(p.revision);expect(s.current).toBe(true);}
function blobMatches(s,m,p){expect(m).toMatchObject({format:'pptx',status:'ready'});expect(s.exports).toHaveLength(1);expect(s.exports[0]).toMatchObject({id:m.id,project_id:p.id,revision:p.revision,sha256:m.sha256,observedSha:m.sha256,byte_count:m.bytes,observedBytes:m.bytes});}
async function readActualDownload(d,manifest){expect(await d.failure()).toBeNull();const bytes=await readFile(await d.path());expect(bytes.length).toBe(manifest.bytes);expect(sha(bytes)).toBe(manifest.sha256);}
function trace(page){
 const external=[],writes=[],downloads=[],statuses=[];
 page.on('request',req=>{const q=input(req);if(q&&actions.has(q.action))writes.push(q);});
 page.on('response',async res=>{if(input(res.request())?.action!=='presentationIntentStatus')return;try{if(res.ok())statuses.push(await res.json());}catch{}});
 page.on('download',d=>downloads.push(d));
 return {external,writes,downloads,statuses};
}
async function blockExternal(page,tr){await page.route('**/*',route=>{const u=new URL(route.request().url());if(['http:','https:'].includes(u.protocol)&&!['127.0.0.1','localhost'].includes(u.hostname)){tr.external.push(u.pathname);return route.abort();}return route.continue();});}
async function reopenAndObserve(page,tr,q,p,state,restart){
 const n=tr.statuses.length;
 await restart();await open(page);
 await expect.poll(()=>tr.statuses.length).toBeGreaterThan(n);
 const s=tr.statuses.slice(n).at(-1);bound(s,q,p,state);
 await expect(exportButton(page)).toBeDisabled();
 if(state==='reserved')await expect(recover(page)).toBeVisible();else await expect(save(page)).toBeVisible();
 return s;
}


async function explicitFence(page){const f=panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});await expect(f).toBeVisible();await expect(exportButton(page)).toBeDisabled();await f.click();await expect(exportButton(page)).toBeEnabled();}
async function ifFence(page){const f=panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});await expect.poll(async()=>await f.isVisible()||await exportButton(page).isEnabled()).toBe(true);if(await f.isVisible())await explicitFence(page);}
test('C01 fresh renderer with cleared advisory requires explicit generation fence, no automatic writes',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);
 try{const p=await seed(h);await approved(page,h,p);await ifFence(page);let aborted=false;
  const boundary=async route=>{if(!aborted&&input(route.request())?.action==='reservePresentationIntent'){aborted=true;return route.abort('failed');}return route.continue();};
  await page.route('**/api/studio2',boundary);await choose(page);await expect(panel(page).getByRole('button',{name:'Verificar preparação'})).toBeVisible();const before=h.snapshot(),calls=tr.writes.length;
  await page.unroute('**/api/studio2',boundary);
  await page.evaluate(()=>sessionStorage.removeItem('planejatech.studio.c01.uncertain.v1'));
  await page.reload();await open(page);
  const fence=panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});await expect(fence).toBeVisible({timeout:3000});await expect(exportButton(page)).toBeDisabled();expect(tr.writes).toHaveLength(calls);expect(h.snapshot()).toEqual(before);
  await explicitFence(page);expect(tr.writes.at(-1).action).toBe('fenceEmptyPresentationIntent');expect(h.snapshot().exports).toHaveLength(0);expect(h.snapshot().original).toEqual(before.original);
 }finally{await h.close();}
});
test('C01 committed deferred reserve response after context revocation must not dispatch prepare',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);
 let release;const deferred=new Promise(r=>{release=r});let reserved;
 try{const p=await seed(h),accepted=await approved(page,h,p);await ifFence(page);const before=h.snapshot();
  const boundary=async route=>{if(input(route.request())?.action==='reservePresentationIntent'){const real=await route.fetch();reserved=await real.json();await deferred;await route.fulfill({response:real});return;}return route.continue();};
  await page.route('**/api/studio2',boundary);await choose(page);
  await expect.poll(()=>reserved?.status).toBe('reserved');const q=tr.writes.at(-1);bound(reserved,q,accepted,'reserved');
  // Existing legal gate event unmounts the product UI even while busy.
  await page.evaluate(()=>window.dispatchEvent(new Event('planeja-terms-required')));
  await expect(panel(page)).toHaveCount(0);
  release();await expect.poll(async()=>{const s=await h.api({action:'presentationIntentStatus'});return s.status;}).toBe('reserved');
  // A later explicit authenticated reload shows the original durable owner.
  await page.reload();await open(page);await expect(recover(page)).toBeVisible();expect(tr.writes.filter(x=>x.action==='prepareReservedPresentation')).toHaveLength(0);expect(h.snapshot().exports).toHaveLength(0);expect(h.snapshot().original).toEqual(before.original);
 }finally{release();await h.close();}
});

test('C01 self-consistent stale stored choice allows close but never prepare or read',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);
 try{const p=await seed(h),accepted=await approved(page,h,p);await ifFence(page);
  const current=await h.api({action:'presentationIntentStatus'}),q={action:'reservePresentationIntent',intentId:id(),expectedGeneration:current.generation,projectId:p.id,expectedRevision:accepted.revision,format:'pptx',readerProfile:'libreoffice-compatible'};
  await h.api(q);const db=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{const row=db.prepare('SELECT * FROM studio_presentation_intents').get(),canonical={projectId:row.project_id,revision:row.revision,format:row.format,readerProfile:'standard',videoOmission:null,omitPerSlideAudioConfirmed:null};db.prepare('UPDATE studio_presentation_intents SET reader_profile=?,choice_sha256=?').run('standard',sha(JSON.stringify(canonical)));}finally{db.close();}
  const stale=await h.api({action:'presentationIntentStatus'});expect(stale.current).toBe(false);expect(stale.manifest).toBeUndefined();const before=h.snapshot(),count=tr.writes.length;
  await page.reload();await open(page);const close=panel(page).getByRole('button',{name:'Encerrar preparação',exact:true});await expect(close).toBeVisible();await expect(recover(page)).toHaveCount(0);await expect(save(page)).toHaveCount(0);await expect(exportButton(page)).toBeDisabled();expect(tr.writes).toHaveLength(count);expect(h.snapshot()).toEqual(before);
  await close.click();await expect(exportButton(page)).toBeEnabled();expect(tr.writes.at(-1)).toMatchObject({action:'closePresentationIntent',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});expect(h.snapshot().exports).toEqual(before.exports);expect(h.snapshot().original).toEqual(before.original);
 }finally{await h.close();}
});
test('C01 fresh authenticated tab and restarted origin each fence unknown empty generation',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);let tab;
 try{const p=await seed(h);await approved(page,h,p);await ifFence(page);const before=h.snapshot(),origin=new URL(page.url()).origin;tab=await page.context().newPage();const second=trace(tab);await blockExternal(tab,second);await tab.goto(origin);await open(tab);await expect(panel(tab).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true})).toBeVisible();await expect(exportButton(tab)).toBeDisabled();expect(second.writes).toEqual([]);expect(h.snapshot()).toEqual(before);await tab.close();tab=null;
  await h.restart();await open(page);await expect(panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true})).toBeVisible();expect(h.snapshot()).toEqual(before);
 }finally{await tab?.close();await h.close();}
});
test('C01 fresh tab explicit CAS fence rejects delayed old request before backend commit',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);let tab,release;const held=new Promise(r=>{release=r});let q,answer;
 try{const p=await seed(h);await approved(page,h,p);await ifFence(page);const before=h.snapshot();
  const boundary=async route=>{const payload=input(route.request());if(payload?.action==='reservePresentationIntent'){q=payload;await held;const result=await route.fetch();answer=result.status();await route.fulfill({response:result});return;}return route.continue();};
  await page.route('**/api/studio2',boundary);await choose(page);await expect.poll(()=>q?.action).toBe('reservePresentationIntent');
  const origin=new URL(page.url()).origin;tab=await page.context().newPage();const second=trace(tab);await blockExternal(tab,second);await tab.goto(origin);await open(tab);
  await explicitFence(tab);expect(second.writes).toEqual([{action:'fenceEmptyPresentationIntent',expectedGeneration:q.expectedGeneration,confirmed:true}]);
  release();await expect.poll(()=>answer).toBe(409);await expect(panel(page).getByRole('button',{name:'Verificar preparação'})).toBeVisible();
  const after=h.snapshot();expect(after.exports).toEqual(before.exports);expect(after.original).toEqual(before.original);expect(after.typed.studio_presentation_intents).toEqual(before.typed.studio_presentation_intents);expect(tr.writes.filter(x=>x.action==='prepareReservedPresentation')).toEqual([]);
 }finally{release();await tab?.close();await h.close();}
});
test('C01 destination rebind rejects altered exact backend status before any chunk or download',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);let statusReads=0,chunkReads=0;
 try{const p=await seed(h);await approved(page,h,p);await ifFence(page);await choose(page);await expect(save(page)).toBeVisible();const before=h.snapshot();
  const route=async r=>{const q=input(r.request());if(q?.action==='readReservedPresentation'){chunkReads++;return r.continue();}if(q?.action==='presentationIntentStatus'){statusReads++;const response=await r.fetch(),s=await response.json();return r.fulfill({response,json:{...s,choice:{...s.choice,videoOmission:false}}});}return r.continue();};
  await page.route('**/api/studio2',route);await save(page).click();await expect(panel(page).getByRole('alert')).toContainText('Nenhuma nova preparação foi solicitada');expect(statusReads).toBe(1);expect(chunkReads).toBe(0);expect(tr.downloads).toHaveLength(0);expect(h.snapshot()).toEqual(before);await page.unroute('**/api/studio2',route);
 }finally{await h.close();}
});
