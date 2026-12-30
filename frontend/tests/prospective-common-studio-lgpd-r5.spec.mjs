// Successor: initial explicit fence and explicit destination save; unchanged legacy privacy, source and no-IA oracles.
// Reconciliation-only E2E, fictional data, actual loopback app. The historical
// C01 durability and native legal gates remain separate RED/NOT RUN.
import {test,expect} from '@playwright/test';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {startLocalApplication} from '../../src/runtime/local-app.mjs';
import {ensureProfile,ensureTerms} from './profile-fixture.mjs';
const id=randomUUID,sha=b=>createHash('sha256').update(b).digest('hex');
const release=code=>({schema:1,kind:'fixture',versionCode:code,versionName:'6.5.'+code+'-fixture',source:'1'.repeat(40)});
const endpoint='/api/studio2',title='Apresentação fictícia integrada QA';
async function api(page,path,data){
 return page.evaluate(async({path,data})=>{const token=sessionStorage.getItem('planejatech.session.v2'),h={Authorization:'Bearer '+token};const r=await fetch('/session',{headers:h});if(!r.ok)throw Error('session fixture failed');const s=await r.json();const q=await fetch(path,{method:'POST',headers:{...h,'X-CSRF-Token':s.csrfToken,'Content-Type':'application/json'},body:JSON.stringify(data)});if(!q.ok)throw Error('API '+q.status+' '+await q.text());return q.json();},{path,data});
}
async function open(page){
 const mobile=page.getByRole('button',{name:'Menu de navegação'});if(await mobile.isVisible())await mobile.click();
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
 await page.getByRole('button',{name:'Estúdio Criativo 2.2',exact:true}).click();
 await page.getByRole('button',{name:'Biblioteca de projetos',exact:true}).click();
 await page.getByRole('button',{name:'Abrir '+title,exact:true}).click();
}
function readState(dir){
 const d=new DatabaseSync(join(dir,'planejatech.sqlite3'),{readOnly:true});
 try{
  const receipts=d.prepare('SELECT version_code FROM release_terms_acceptances ORDER BY seq').all().map(x=>x.version_code);
  const projects=d.prepare('SELECT * FROM studio_projects ORDER BY id').all().map(x=>({...x}));
  const revisions=d.prepare('SELECT * FROM studio_revisions ORDER BY project_id,revision').all().map(x=>({...x}));
  const exports=d.prepare('SELECT id,project_id,revision,format,byte_count,sha256,data FROM studio_presentation_exports ORDER BY id').all().map(({data,...x})=>({...x,observedSha:sha(data),observedBytes:data.length}));
  const profile=d.prepare('SELECT singleton,revision,full_name,display_name,role FROM teacher_profile').all().map(x=>({...x}));
  return {receipts,projects,revisions,exports,profile};
 }finally{d.close();}
}
test('actual web common-source: mandatory new release terms and rights gate, silent compatible slide copy, optional IA, reopen unchanged source',async({page})=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-common-lgpd-studio-')),external=[],requests=[];let app;
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(['http:','https:'].includes(u.protocol)&&u.hostname!=='127.0.0.1'&&u.hostname!=='localhost'){external.push(u.origin);return route.abort();}return route.continue();});
 page.on('request',req=>{if(req.method()==='POST'){const u=new URL(req.url());if(u.pathname==='/api/studio2/ai'&&req.postDataJSON()?.action==='request')requests.push('generation');}});
 async function launch(code){await app?.close();app=await startLocalApplication({dataDirectory:dir,requireAssets:true,versionedTermsFixture:release(code)});await page.goto(app.launchUrl);}
 try{
  await page.setViewportSize({width:390,height:844});await launch(100100);
  await expect(page.getByRole('heading',{name:'Antes de começar'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Menu principal'})).toHaveCount(0);
  expect(readState(dir).receipts).toEqual([]);
  await ensureProfile(page);expect(readState(dir).receipts).toEqual([100100]);
  let p=await api(page,endpoint,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title,kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
  p=await api(page,endpoint,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides:[1,2].map(n=>({id:id(),title:'Quadro '+n,text:'Texto fictício '+n,imageAssetId:null,characterVersionId:null,videoAssetId:null,audioAssetId:null,transition:'none',duration:2,question:''}))}});
  await open(page);
  const panel=page.getByRole('region',{name:'Apresentação de slides',exact:true}),assistant=page.getByRole('region',{name:'Assistente criativo',exact:true});
  await expect(assistant.getByText(/IA desativada/i)).toBeVisible();await expect(panel).toBeVisible();
  await page.getByLabel('Conferi o projeto para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();
  await expect.poll(async()=> (await api(page,endpoint,{action:'get',projectId:p.id})).reviewed).toBe(true);
  const fence=panel.getByRole('button',{name:'Confirmar encerramento da solicitação anterior',exact:true});await expect(fence).toBeVisible();await expect(panel.getByRole('button',{name:'Exportar PPTX editável',exact:true})).toBeDisabled();await fence.click();await expect(panel.getByRole('button',{name:'Exportar PPTX editável',exact:true})).toBeEnabled();
  const before=readState(dir);expect(before.exports).toHaveLength(0);
  await panel.getByRole('button',{name:'Exportar PPTX editável',exact:true}).click();
  const dlg=page.getByRole('dialog',{name:'Exportar PPTX editável'});await expect(dlg).toBeVisible();
  await dlg.getByRole('radio',{name:/LibreOffice/}).check();
  const prepared=page.waitForResponse(r=>r.ok()&&r.request().method()==='POST'&&new URL(r.url()).pathname===endpoint&&r.request().postDataJSON()?.action==='prepareReservedPresentation');await dlg.getByRole('button',{name:'Exportar arquivo',exact:true}).click();const m=(await(await prepared).json()).manifest;const save=panel.getByRole('button',{name:'Salvar esta mesma cópia',exact:true});await expect(save).toBeVisible();const [d]=await Promise.all([page.waitForEvent('download'),save.click()]);
  expect(await d.failure()).toBeNull();const b=await readFile(await d.path());expect(b.length).toBeGreaterThan(0);expect(b.length).toBe(m.bytes);expect(sha(b)).toBe(m.sha256);
  const saved=readState(dir);expect(saved.exports).toHaveLength(1);expect(saved.exports[0].observedSha).toBe(sha(b));expect(saved.exports[0].observedBytes).toBe(b.length);expect(saved.exports[0].sha256).toBe(sha(b));expect(saved.projects).toEqual(before.projects);expect(saved.revisions).toEqual(before.revisions);expect(saved.profile).toEqual(before.profile);
  await launch(100101);await expect(page.getByRole('heading',{name:'Antes de continuar'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Menu principal'})).toHaveCount(0);expect(readState(dir)).toEqual(saved);
  await ensureTerms(page,{required:true,versionName:'6.5.100101-fixture',exerciseRefusal:true});
  await expect(page.getByRole('button',{name:'Começar planejamento'})).toBeVisible();
  await open(page);await expect(panel).toBeVisible();await expect(assistant.getByText(/IA desativada/i)).toBeVisible();await expect(panel.getByRole('button',{name:'Salvar esta mesma cópia',exact:true})).toBeVisible();
  const again=readState(dir);expect(again.receipts).toEqual([100100,100101]);
  expect({...again,receipts:saved.receipts}).toEqual(saved);expect(requests).toEqual([]);expect(external).toEqual([]);
 }finally{await app?.close();await rm(dir,{recursive:true,force:true});}
});
