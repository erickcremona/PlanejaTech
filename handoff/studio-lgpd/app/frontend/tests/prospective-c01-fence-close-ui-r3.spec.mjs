// Successor oracle: new explicit initial fence setup only; historical original preserved.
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
 return {api,restart,snapshot,async close(){await app?.close();await rm(dir,{recursive:true,force:true});}};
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

async function baselineFence(page,tr){const f=panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});await expect(f).toBeVisible();await expect(exportButton(page)).toBeDisabled();expect(tr.writes).toEqual([]);const [r]=await Promise.all([page.waitForResponse(r=>r.ok()&&input(r.request())?.action==='fenceEmptyPresentationIntent'),f.click()]);const q=tr.writes[0];expect(await r.json()).toEqual({status:'empty',generation:q.expectedGeneration+1});expect(tr.writes.map(x=>x.action)).toEqual(['fenceEmptyPresentationIntent']);await expect(exportButton(page)).toBeEnabled();tr.writes.splice(0);}

async function reopenAndObserve(page,tr,q,p,state,restart){
 const n=tr.statuses.length;
 await restart();await open(page);
 await expect.poll(()=>tr.statuses.length).toBeGreaterThan(n);
 const s=tr.statuses.slice(n).at(-1);bound(s,q,p,state);
 await expect(exportButton(page)).toBeDisabled();
 if(state==='reserved')await expect(recover(page)).toBeVisible();else await expect(save(page)).toBeVisible();
 return s;
}

test('C01 explicit fence after unobserved reserve and reload; normal prepare, destination and close are separate',async({page})=>{
 const tr=trace(page);await blockExternal(page,tr);const h=await fixture(page);let aborted=false;
 try{
  const p=await seed(h),accepted=await approved(page,h,p);await baselineFence(page,tr);const before=h.snapshot();
  const boundary=async route=>{if(!aborted&&input(route.request())?.action==='reservePresentationIntent'){await route.abort('failed');aborted=true;return;}return route.continue();};
  await page.route('**/api/studio2',boundary);await choose(page);await expect.poll(()=>aborted).toBe(true);
  await expect(panel(page).getByRole('button',{name:'Verificar preparação',exact:true})).toBeVisible();expect(h.snapshot()).toEqual(before);
  const old=tr.writes[0];expect(old.action).toBe('reservePresentationIntent');await page.unroute('**/api/studio2',boundary);
  await page.reload();await open(page);
  const fence=panel(page).getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});
  await expect(fence).toBeVisible({timeout:3000});await expect(exportButton(page)).toBeDisabled();expect(tr.writes).toHaveLength(1);expect(h.snapshot()).toEqual(before);
  const [fenced]=await Promise.all([page.waitForResponse(r=>r.ok()&&input(r.request())?.action==='fenceEmptyPresentationIntent'),fence.click()]);expect(await fenced.json()).toEqual({status:'empty',generation:old.expectedGeneration+1});
  const afterFence=h.snapshot();expect(afterFence.typed.studio_presentation_intents).toHaveLength(0);expect(afterFence.exports).toHaveLength(0);expect(afterFence.original).toEqual(before.original);
  await choose(page);await expect(save(page)).toBeVisible();expect(tr.downloads).toHaveLength(0);
  const fresh=tr.writes.find((q,i)=>i>1&&q.action==='reservePresentationIntent');expect(fresh.intentId).not.toBe(old.intentId);expect(fresh.expectedGeneration).toBe(old.expectedGeneration+1);
  expect(tr.writes.map(q=>q.action)).toEqual(['reservePresentationIntent','fenceEmptyPresentationIntent','reservePresentationIntent','prepareReservedPresentation']);
  const s=await h.api({action:'presentationIntentStatus'});bound(s,fresh,accepted,'ready');blobMatches(h.snapshot(),s.manifest,accepted);
  const [out]=await Promise.all([page.waitForEvent('download'),save(page).click()]);await readActualDownload(out,s.manifest);expect(tr.downloads).toHaveLength(1);
  const committed=h.snapshot(),close=panel(page).getByRole('button',{name:'Encerrar preparação',exact:true});
  const [closed]=await Promise.all([page.waitForResponse(r=>r.ok()&&input(r.request())?.action==='closePresentationIntent'),close.click()]);expect(await closed.json()).toEqual({status:'empty',generation:fresh.expectedGeneration+1});
  await expect(exportButton(page)).toBeEnabled();const final=h.snapshot();expect(final.exports).toEqual(committed.exports);expect(final.original).toEqual(before.original);expect(final.typed.studio_presentation_intents[0].status).toBe('closed');expect(final.typed.studio_presentation_slot[0].active_intent_id).toBeNull();
  expect(tr.writes.map(q=>q.action)).toEqual(['reservePresentationIntent','fenceEmptyPresentationIntent','reservePresentationIntent','prepareReservedPresentation','closePresentationIntent']);
  expect(tr.external).toEqual([]);
 }finally{await h.close();}
});
