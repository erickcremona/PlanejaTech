import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {_electron,chromium,expect} from '../frontend/node_modules/@playwright/test/index.mjs';
import {ensureProfile} from '../frontend/tests/profile-fixture.mjs';
import {prepareHomologationBase} from '../packaging/homologacao/private-storage.mjs';
import {homologationDirectory,startHomologation} from '../packaging/homologacao/launcher.mjs';
import {acquireFrontendLease} from '../packaging/homologacao/session-lock.mjs';
import {DatabaseSync} from 'node:sqlite';
import {studioMigrations} from '../src/runtime/database.mjs';
import {verifyPackageManifest} from '../packaging/homologacao/catalog-online-launcher.mjs';
import {desktopRequired} from './policy.mjs';

const [exeArg,localArg,outArg]=process.argv.slice(2);
if(process.platform!=='win32'||!exeArg||!localArg||!outArg)throw Error('Windows and isolated fixture paths required');
const exe=resolve(exeArg),local=resolve(localArg),out=resolve(outArg);
await mkdir(local,{recursive:true});await mkdir(out,{recursive:true});
const root=join(resolve(exe,'..'),'resources','app');
assert.equal(verifyPackageManifest(root,desktopRequired),true);
const base=await prepareHomologationBase(local,async()=>true);assert.equal(base.status,'ready');
const data=homologationDirectory(base.dir),dbPath=join(data,'planejatech.sqlite3');
let desktop,web,lease,browser,microphoneFailure=null;const evidence=[];
function mark(s){evidence.push(s);console.log('PASS '+s)}
async function openDesktop({syntheticMic=false}={}){
 desktop=await _electron.launch({executablePath:exe,args:['--offline',...(syntheticMic?['--use-fake-device-for-media-stream']:[])],env:{...process.env,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1'},timeout:120000});
 const page=await desktop.firstWindow({timeout:120000});page.setDefaultTimeout(30000);
 await expect(page.getByRole('heading',{name:'Cadastre seu perfil'}).or(page.getByRole('button',{name:'Começar planejamento'}))).toBeVisible({timeout:90000});
 const p=await desktop.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0],pref=w.webContents.getLastWebPreferences();return {node:process.versions.node,electron:process.versions.electron,visible:w.isVisible(),sandbox:pref.sandbox,contextIsolation:pref.contextIsolation,nodeIntegration:pref.nodeIntegration,webSecurity:pref.webSecurity,webviewTag:pref.webviewTag}});
 assert.equal(p.electron,'45.8.2');assert.equal(p.sandbox,true);assert.equal(p.contextIsolation,true);assert.equal(p.nodeIntegration,false);assert.equal(p.webSecurity,true);assert.equal(p.webviewTag,false);
 await expect.poll(async()=>desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),{timeout:30000}).toBe(true);
 assert.equal(await page.evaluate(()=>typeof require), 'undefined');assert.equal(await page.evaluate(()=>typeof process),'undefined');
 assert.match(page.url(),/^http:\/\/127\.0\.0\.1:\d+\/$/);
 assert.throws(()=>acquireFrontendLease(base.dir),/session_in_use/);
 return page;
}
try{
 let page=await openDesktop();mark('installed native window, sandbox, renderer isolation, exclusive lease');
 await ensureProfile(page);
 await expect(page.locator('.studio-sidebar .brand img')).toBeVisible();await expect.poll(()=>page.locator('.studio-sidebar .brand img').evaluate(i=>i.complete&&i.naturalWidth>0)).toBe(true);
 await page.getByRole('button',{name:'Começar planejamento'}).click();
 await page.getByLabel('Ano letivo').selectOption('2027');await page.getByLabel('Ano / série').selectOption('5');
 await page.getByLabel('Nome da turma').fill('Turma Desktop QA');
 await page.getByLabel('Disciplina',{exact:true}).selectOption('Matemática');
 await page.getByRole('button',{name:'Salvar e continuar'}).click();
 await page.getByLabel('Periodicidade',{exact:true}).selectOption('bimestral');
 await page.getByLabel('Data inicial').fill('2027-03-01');await page.getByLabel('Data final').fill('2027-04-30');
 await page.getByLabel('Objetivos do período').fill('Frações QA');await page.getByLabel('Conteúdos do período').fill('Partes QA');
 await page.getByRole('button',{name:'Salvar período'}).click();await page.getByRole('button',{name:'Planejar aula'}).click();
 await page.getByLabel('Título da aula').fill('Aula Desktop QA');await page.getByLabel('Data da aula').fill('2027-03-05');
 await page.getByLabel('Duração (minutos)').fill('50');await page.getByLabel('Objetivo da aula').fill('Comparar frações QA');
 await page.getByLabel('Metodologia').fill('Discussão QA');await page.getByLabel('Atividades').fill('Exercícios QA');await page.getByLabel('Recursos',{exact:true}).fill('Papel');await page.getByLabel('Avaliação').fill('Observação');
 await page.getByRole('button',{name:'Salvar aula'}).click();await expect(page.getByRole('heading',{name:'Plano de aula salvo'})).toBeVisible();
 await page.screenshot({path:join(out,'desktop-aula.png')});mark('profile, class, period, lesson persisted through GUI');
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await page.getByLabel('Reduzir animações').check();await page.getByLabel('Componentes confortáveis').check();
 await expect(page.getByLabel('Componentes confortáveis')).toBeEnabled();
 await desktop.close();desktop=null;
 page=await openDesktop();await ensureProfile(page);
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await expect(page.getByLabel('Reduzir animações')).toBeChecked();await expect(page.getByLabel('Componentes confortáveis')).toBeChecked();
 await page.getByRole('button',{name:'Meus planos'}).click();await expect(page.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 mark('reopen, preferences and saved lesson');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Relatórios',exact:true}).click();
 await page.getByLabel('Tipo de relatório').selectOption('plan');
 await page.getByLabel('Data inicial').fill('2027-01-01');await page.getByLabel('Data final').fill('2027-12-31');
 await page.getByRole('button',{name:'Atualizar prévia'}).click();await expect(page.locator('.report-paper')).toContainText('Frações QA');
 await page.getByLabel('Conferi o conteúdo do relatório').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();
 // Test-only selection of the Save As destination, after the real app policy.
 // No testing hook is present in the distributed main process.
 const csv=join(out,'relatorio-desktop.csv');
 await desktop.evaluate(({BrowserWindow},destination)=>{
  const ses=BrowserWindow.getAllWindows()[0].webContents.session;
  globalThis.__planejaDownload={status:'waiting'};
  ses.once('will-download',(_event,item)=>{
   const options=item.getSaveDialogOptions();
   globalThis.__planejaDownload={status:'started',dialog:options?.title==='Salvar documento do PlanejaTech'};
   item.setSavePath(destination);
   item.once('done',(_e,state)=>globalThis.__planejaDownload={...globalThis.__planejaDownload,status:state});
  });
 },csv);
 await page.getByRole('button',{name:'Baixar CSV'}).click();
 await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaDownload?.status),{timeout:30000}).toBe('completed');
 assert.equal(await desktop.evaluate(()=>globalThis.__planejaDownload?.dialog),true);
 assert.match(await readFile(csv,'utf8'),/Frações QA/);
 const pdf=await desktop.evaluate(async({BrowserWindow})=>{const p=await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:true});return p.toString('base64')});
 const bytes=Buffer.from(pdf,'base64');assert.equal(bytes.subarray(0,4).toString(),'%PDF');await writeFile(join(out,'relatorio-desktop.pdf'),bytes);
 mark('real CSV download and Electron A4 PDF; native Save As selection simulated by test');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Estúdio Criativo',exact:true}).click();
 await page.getByRole('button',{name:'Preparar arte com IA',exact:true}).click();await page.getByLabel('Tema da arte').selectOption('cores');await page.getByLabel('Estilo da arte').selectOption('outline');await expect(page.getByLabel('Instrução para a IA de imagens')).toHaveValue(/Formas e cores.*Contorno para colorir/);await page.getByRole('button',{name:'Copiar instrução de arte'}).click();await expect(page.getByRole('region',{name:'Preparar criação de arte'}).getByRole('status')).toContainText('Nenhuma solicitação foi enviada');await page.getByRole('button',{name:'Fechar criação de arte'}).click();
 await page.getByRole('button',{name:'Criar kit pedagógico'}).click();await page.getByLabel('Tema',{exact:true}).fill('Animais da floresta Desktop QA');
 await page.getByRole('button',{name:'Preparar kit offline'}).click();await expect(page.getByRole('heading',{name:'Kit pedagógico: Animais da floresta Desktop QA'})).toBeVisible();
 await page.getByRole('button',{name:'Editar texto'}).click();await page.getByLabel('Texto do material').fill('História Desktop QA.');
 await page.getByLabel('Importar ilustração PNG ou JPEG').setInputFiles(resolve('tests/fixtures/arte-ficticia-qa.png'));await expect(page.locator('.creative-print-preview canvas')).toBeVisible();
 await page.locator('.creative-tabs').getByRole('button',{name:'Rotina visual',exact:true}).click();await page.getByRole('button',{name:'Mover cartão 1 para baixo'}).click();await page.getByLabel('Nome do cartão 1').fill('Roda Desktop QA');await expect(page.locator('.creative-print-preview .creative-routine-cards')).toContainText('Roda Desktop QA');
 await page.getByRole('button',{name:'Salvar na biblioteca'}).click();await expect(page.locator('.creative-export [role=status]')).toContainText('Kit guardado');
 await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeDisabled();await page.getByLabel('Conferi os materiais para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();
 await expect(page.getByRole('button',{name:'Imprimir / salvar PDF'})).toBeEnabled();await expect(page.locator('.creative-print')).toContainText('História Desktop QA.');
 await page.emulateMedia({media:'print'});await expect(page.locator('.creative-print')).toBeVisible();await expect(page.locator('.creative-print .creative-sheet')).toHaveCount(6);await page.emulateMedia({media:'screen'});
 const creativePDF=await desktop.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:true})).toString('base64'));
 assert.equal(Buffer.from(creativePDF,'base64').subarray(0,4).toString(),'%PDF');await writeFile(join(out,'estudio-criativo-desktop.pdf'),Buffer.from(creativePDF,'base64'));
 await page.screenshot({path:join(out,'estudio-criativo-desktop.png')});mark('creative kit offline, edit, review, local library and A4 PDF');
 await page.getByRole('button',{name:'Minha biblioteca'}).click();await page.getByRole('button',{name:'Abrir Animais da floresta Desktop QA'}).click();await expect(page.locator('.creative-print')).toContainText('História Desktop QA.');await expect(page.locator('.creative-print-preview canvas')).toBeVisible();
 // Animated film via the installed renderer, local encoder and native download policy.
 await page.getByRole('button',{name:'Voltar ao Estúdio',exact:true}).click();
 await page.getByRole('button',{name:'Vídeos animados',exact:true}).click();
 await page.getByRole('button',{name:'Começar do zero',exact:true}).click();
 await page.getByLabel('Título do filme').fill('Filme Desktop QA');await page.getByLabel('Texto da cena').fill('Amizade QA');await page.getByLabel('Duração').selectOption('1');
 await page.getByRole('button',{name:'Adicionar cena',exact:true}).click();await page.getByLabel('Texto da cena').fill('Juntos na floresta QA');await page.getByLabel('Duração').selectOption('1');await page.getByRole('button',{name:'Mover cena para cima'}).click();
 await page.getByRole('button',{name:'Salvar projeto',exact:true}).click();await expect(page.locator('.film-export [role=status]')).toContainText('Projeto guardado');
 await page.getByLabel('Conferi o filme para uso pedagógico').check();await page.getByRole('button',{name:'Confirmar revisão',exact:true}).click();await expect(page.getByRole('button',{name:'Exportar vídeo'})).toBeEnabled();
 await page.getByRole('button',{name:'Exportar vídeo'}).click();const film=page.locator('.film-export video');await expect(film).toBeVisible({timeout:30000});await expect.poll(()=>film.evaluate(v=>v.readyState),{timeout:30000}).toBeGreaterThanOrEqual(2);
 await desktop.evaluate(({BrowserWindow},destination)=>{globalThis.__planejaMovie='waiting';BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_e,item)=>{const suffix=item.getFilename().endsWith('.mp4')?'.mp4':'.webm';globalThis.__planejaMovieFile=destination+suffix;item.setSavePath(globalThis.__planejaMovieFile);item.once('done',(_e,state)=>globalThis.__planejaMovie=state)})},join(out,'filme-desktop'));
 await page.getByRole('button',{name:'Salvar arquivo de vídeo'}).click();await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaMovie),{timeout:30000}).toBe('completed');const movieBytes=await readFile(await desktop.evaluate(()=>globalThis.__planejaMovieFile));assert.ok(movieBytes.length>1024);assert.ok(movieBytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))||movieBytes.subarray(4,8).toString()==='ftyp');
 await page.getByRole('button',{name:'Meus filmes',exact:true}).click();await page.getByRole('button',{name:'Abrir Filme Desktop QA'}).click();await expect(page.getByLabel('Texto da cena')).toHaveValue('Juntos na floresta QA');await page.screenshot({path:join(out,'filme-desktop.png')});mark('film edit, review, actual video export, local playback and reopen');
 await page.getByRole('button',{name:'Voltar ao Estúdio',exact:true}).click();await page.getByRole('button',{name:'Explorar ideias criativas'}).click();await page.getByRole('button',{name:/Teatro de personagens/}).click();await page.getByRole('button',{name:'Começar do zero',exact:true}).click();await page.getByLabel('Título da criação').fill('Teatro Desktop QA');await page.getByLabel('Conteúdo da criação').fill('História fictícia para encenação.');await page.getByRole('button',{name:'Receber proposta offline'}).click();await page.getByRole('button',{name:'Pedir nova proposta',exact:true}).click();await expect(page.getByLabel('Conteúdo da criação')).toHaveValue('História fictícia para encenação.');await page.getByRole('button',{name:'Recusar proposta',exact:true}).click();await page.getByRole('button',{name:'Salvar rascunho'}).click();await expect(page.getByText('Rascunho guardado na biblioteca.',{exact:true})).toBeVisible();mark('creative idea, alternative rejected, own draft saved');



 // New Estúdio 2.2 in the installed Electron renderer, using its actual
 // file-chooser event and the original PNG bytes, never the legacy raster.
 const studioApi=async(path,body)=>page.evaluate(async({path,body})=>{const headers={Authorization:'Bearer '+sessionStorage.getItem('planejatech.session.v2')};const session=await(await fetch('/session',{headers})).json();const response=await fetch(path,{method:'POST',headers:{...headers,'Content-Type':'application/json','X-CSRF-Token':session.csrfToken},body:JSON.stringify(body)});if(!response.ok)throw Error('studio QA '+response.status);return response.json();},{path,body});
 const uiClick=name=>page.getByRole('button',{name,exact:true}).click(),uiLabel=name=>page.getByLabel(name,{exact:true});
 await uiClick('Voltar ao ateliê');await expect(page.getByRole('heading',{name:'Estúdio Criativo',exact:true})).toBeVisible();await uiClick('Estúdio Criativo 2.2');await uiClick('Criação rápida');await uiLabel('Título do projeto').fill('Acervo EC02 Desktop QA');await uiLabel('Tema').fill('Bosque fictício');await uiLabel('Objetivos pedagógicos').fill('Imaginação');await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
 const studioProject=(await studioApi('/api/studio2',{action:'list'})).find(x=>x.title==='Acervo EC02 Desktop QA');assert.ok(studioProject);
 await uiLabel('Nome do personagem').fill('Luna Desktop QA');await uiLabel('Como você imagina o personagem?').fill('Raposa fictícia');await uiClick('Criar proposta de personagem');await uiLabel('Autorização da imagem').selectOption('own');await uiLabel('Proveniência da imagem').fill('Desenho fictício QA');
 const chooserPromise=page.waitForEvent('filechooser');await uiLabel('Importar desenho de referência').click();const chooser=await chooserPromise;await chooser.setFiles(resolve('tests/fixtures/arte-ficticia-qa.png'));await expect(page.getByText('Imagem pronta para revisão',{exact:true})).toBeVisible();
 const sourcePng=await readFile(resolve('tests/fixtures/arte-ficticia-qa.png')),sourceHash=createHash('sha256').update(sourcePng).digest('hex'),studioAssets=await studioApi('/api/studio2/assets',{action:'list',projectId:studioProject.id});assert.equal(studioAssets.length,1);const studioAsset=studioAssets[0];assert.equal(studioAsset.status,'ready');assert.equal(studioAsset.sha256,sourceHash);assert.equal(studioAsset.bytes,sourcePng.length);
 const studioRead=await studioApi('/api/studio2/assets',{action:'read',assetId:studioAsset.id,offset:0,length:studioAsset.bytes});assert.deepEqual(Buffer.from(studioRead.data,'base64'),sourcePng);
 await uiClick('Usar personagem');await uiClick('Adicionar cena');await uiLabel('Personagem da cena 1').selectOption({label:'Luna Desktop QA · versão 1'});await uiClick('Adicionar slide');await uiLabel('Personagem do slide 1').selectOption({label:'Luna Desktop QA · versão 1'});await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
 const studioSaved=await studioApi('/api/studio2',{action:'get',projectId:studioProject.id}),character=studioSaved.draft.characters[0];assert.equal(character.approvedAssetId,studioAsset.id);assert.equal(studioSaved.draft.scenes[0].characterVersionId,character.id);assert.equal(studioSaved.draft.slides[0].characterVersionId,character.id);await page.screenshot({path:join(out,'desktop-studio2-character.png')});
 await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Biblioteca de projetos');await uiClick('Abrir Acervo EC02 Desktop QA');await expect(uiLabel('Personagem da cena 1')).toHaveValue(character.id);await expect(uiLabel('Personagem do slide 1')).toHaveValue(character.id);assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:studioProject.id}),studioSaved);
 const studioRestored=await studioApi('/api/studio2/assets',{action:'read',assetId:studioAsset.id,offset:0,length:studioAsset.bytes});assert.deepEqual(Buffer.from(studioRestored.data,'base64'),sourcePng);await writeFile(join(out,'desktop-studio2-original.json'),JSON.stringify({bytes:sourcePng.length,sha256:sourceHash,assetId:studioAsset.id,characterVersionId:character.id,fileChooser:'observed; file selection driven by QA',reopened:true},null,2));await page.screenshot({path:join(out,'desktop-studio2-reopened.png')});mark('Estúdio 2.2 installed Electron file chooser, original PNG hash and bytes, character version shared, reopening preserved');
 // EC03: the same installed application with an explicit Chromium synthetic
 // microphone device, never a fake permission UI or teacher recording.
 await desktop.close();desktop=null;page=await openDesktop({syntheticMic:true});await ensureProfile(page);await desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].focus());
 await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Criação rápida');
 await uiLabel('Título do projeto').fill('Áudio EC03 Desktop QA');await uiLabel('Tema').fill('Escuta fictícia');await uiLabel('Objetivos pedagógicos').fill('Escuta e imaginação');await uiLabel('Tipo de projeto').selectOption('video');await uiClick('Adicionar cena');await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();await uiClick('Áudio');
 const audioProject=(await studioApi('/api/studio2',{action:'list'})).find(x=>x.title==='Áudio EC03 Desktop QA');assert.ok(audioProject);
 const audioBefore=await studioApi('/api/studio2',{action:'get',projectId:audioProject.id}),audioPanel=()=>page.getByRole('region',{name:'Áudio do projeto',exact:true});
 const audioClick=name=>audioPanel().getByRole('button',{name,exact:true}).click();
 const assetList=()=>studioApi('/api/studio2/assets',{action:'list',projectId:audioProject.id});
 // Observe actual main-process permission categories and actual Chromium
 // outcomes, without replacing, resolving, or granting getUserMedia.
 const micMainCategories=[];
 const observeMainCategory=(line,source)=>{
  const found=String(line).match(/\bPLANEJA_DESKTOP_AUDIO_(CHECK|REQUEST) ([a-z_]{1,64})\b/);
  if(found&&micMainCategories.length<100)micMainCategories.push({kind:found[1],category:found[2],source});
 };
 desktop.on('console',message=>observeMainCategory(message.text(),'main_console'));
 for(const stream of [desktop.process().stdout,desktop.process().stderr]){
  let pending='';
  stream?.on('data',chunk=>{
   pending=(pending+String(chunk)).slice(-16384);
   const lines=pending.split(/\r?\n/);pending=lines.pop()??'';
   for(const line of lines)observeMainCategory(line,'process_stream');
  });
 }
 await page.evaluate(()=>{
  window.qaObservedStreams=[];window.qaMicRequests=[];
  if(!navigator.mediaDevices?.getUserMedia)return;
  const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async options=>{
   const observed={audio:!!options?.audio,video:!!options?.video,state:'pending'};window.qaMicRequests.push(observed);
   try{const stream=await native(options);window.qaObservedStreams.push(stream);observed.state='resolved';observed.audioTracks=stream.getAudioTracks().length;observed.videoTracks=stream.getVideoTracks().length;return stream;}
   catch(error){observed.state='rejected';observed.error=['NotAllowedError','NotFoundError','NotReadableError','AbortError','SecurityError','OverconstrainedError','NotSupportedError','TypeError'].includes(error?.name)?error.name:'other';throw error;}
  }});
 });
 const boundedDiagnostic=(promise,fallback)=>Promise.race([promise.catch(()=>fallback),new Promise(resolve=>{const timer=setTimeout(()=>resolve(fallback),8000);timer.unref()})]);
 async function collectMicDiagnostic(imageName,error){
  // Only categorical renderer state: no arbitrary DOM text, URL, device name
  // or account information. This is evidence on failure, not a fallback pass.
  const renderer=await boundedDiagnostic(page.evaluate(()=>{
   const panel=document.querySelector('[aria-label="Áudio do projeto"]');
   const classify=text=>/microfone.*(?:negad|indisponível)/i.test(text)?'denied_or_unavailable':/gravando/i.test(text)?'recording':/aguardando autorização/i.test(text)?'awaiting_authorization':/gravação cancelada/i.test(text)?'cancelled':/áudio pronto para revisão/i.test(text)?'preview_ready':'other';
   return {secureContext:isSecureContext,visibility:document.visibilityState,hasFocus:document.hasFocus(),microphoneAPI:typeof navigator.mediaDevices?.getUserMedia==='function',audioContext:typeof AudioContext==='function',mediaRecorder:typeof MediaRecorder==='function',microphonePolicy:(document.permissionsPolicy??document.featurePolicy)?.allowsFeature?.('microphone')??null,alerts:[...panel?.querySelectorAll('[role="alert"]')??[]].map(el=>classify(el.textContent??'')),statuses:[...panel?.querySelectorAll('[role="status"]')??[]].map(el=>classify(el.textContent??'')),requests:window.qaMicRequests??[]};
  }),{state:'unavailable'});
  const installed=await boundedDiagnostic(desktop.evaluate(({app,BrowserWindow})=>{
   const w=BrowserWindow.getAllWindows()[0];return {syntheticDeviceSwitch:app.commandLine.hasSwitch('use-fake-device-for-media-stream'),fakePermissionSwitch:app.commandLine.hasSwitch('use-fake-ui-for-media-stream'),visible:w?.isVisible()??false,focused:w?.isFocused()??false,windowCount:BrowserWindow.getAllWindows().length};
  }),{state:'unavailable'});
  // The existing failure-artifact allowlist uploads desktop-failure.json
  // and PNGs only. Preserve exact categorical observations in that existing
  // record, not in an inaccessible auxiliary result or raw command trace.
  let native={state:'not_written'};
  try{
   const text=await readFile(join(out,imageName.replace(/\.png$/,'-native-diagnostic.json')),'utf8');
   if(text.length>32768)throw Error('Native diagnostic exceeds limit');
   const x=JSON.parse(text.replace(/^\uFEFF/,''));
   const safeTitle=value=>typeof value==='string'&&value.length<=96&&!/[\\/@]|[A-Za-z0-9_-]{40,}/.test(value)?value:'[redacted]';
   const windows=Array.isArray(x.nativeWindows)?x.nativeWindows.slice(0,20).map(w=>({title:safeTitle(w.title),uiaTitle:safeTitle(w.uiaTitle??''),owned:w.owned===true,visible:w.visible===true,enabled:w.enabled===true,buttons:Array.isArray(w.buttons)?w.buttons.slice(0,40).map(safeTitle):[]})):[];
   native={state:x.diagnosticUnavailable===true?'partial':'observed',ownerValid:x.ownerValid===true,ownerPidMatch:x.ownerPidMatch===true,sameSession:x.sameSession===true,launchPidMatch:x.launchPidMatch===true,ownerEnabled:x.ownerEnabled===true,uiaAvailable:x.uiaAvailable===true,ownedPopupCount:Number.isInteger(x.ownedPopupCount)?x.ownedPopupCount:null,targetMainWindow:safeTitle(x.targetMainWindow??''),nativeWindows:windows,exactTitleObserved:x.exactTitleObserved===true,exactButtonObserved:x.exactButtonObserved===true};
  }catch{}
  const nativeError={status:Number.isInteger(error?.status)?error.status:null,code:['ENOENT','ETIMEDOUT','EACCES','EPERM'].includes(error?.code)?error.code:null};
  microphoneFailure={step:imageName.includes('-deny')?'deny':imageName.includes('-authorize')?'authorize':'record',renderer,installed,native,nativeError,mainCategories:[...micMainCategories]};
  console.log('DESKTOP_MIC_DIAGNOSTIC '+JSON.stringify(microphoneFailure));
 }

 async function nativeMicrophoneButton(buttonName,imageName){
  // Use Windows UI Automation against the installed Electron process only.
  // No API interception, no automatic permission grant and no arbitrary input.
  // The launched child PID is not proof of native dialog ownership. Ask
  // the actual Electron main process for its BrowserWindow HWND and PID.
  const identity=await desktop.evaluate(({BrowserWindow})=>{
   const windows=BrowserWindow.getAllWindows();if(windows.length!==1)throw Error('Expected one installed application window');
   const w=windows[0],handle=w.getNativeWindowHandle();
   const hwnd=handle.length===8?handle.readBigUInt64LE():handle.length===4?BigInt(handle.readUInt32LE()):0n;
   return {pid:process.pid,hwnd:hwnd.toString()};
  });
  assert.ok(Number.isInteger(identity.pid)&&identity.pid>0&&/^[1-9][0-9]{0,19}$/.test(identity.hwnd),'Native owner identity unavailable');
  const script=String.raw`
  $ErrorActionPreference='Stop'
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public static class PlanejaOwnedDialog {
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr h);
 [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder value, int max);
 delegate bool WindowVisitor(IntPtr h, IntPtr user);
 [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor callback, IntPtr user);
 [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint thread, WindowVisitor callback, IntPtr user);
 public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h,out p); return p; }
 public static uint ThreadId(IntPtr h) { uint p; return GetWindowThreadProcessId(h,out p); }
 public static string Title(IntPtr h) { var b=new StringBuilder(256); GetWindowText(h,b,b.Capacity); return b.ToString(); }
 public static bool Owns(IntPtr child, IntPtr main, uint pid) {
  if(child==IntPtr.Zero||child==main||!IsWindow(child)||Pid(child)!=pid)return false;
  IntPtr h=child;
  for(int depth=0;depth<8;depth++){
   h=GetWindow(h,4); // GW_OWNER
   if(h==IntPtr.Zero||Pid(h)!=pid)return false;
   if(h==main)return true;
  }
  return false;
 }
 public static IntPtr[] SameProcessWindows(IntPtr main,uint pid){
  var found=new List<IntPtr>();
  Action<IntPtr> add=h=>{if(h!=IntPtr.Zero&&Pid(h)==pid&&!found.Contains(h)&&found.Count<64)found.Add(h);};
  add(main);add(GetLastActivePopup(main));add(GetWindow(main,6)); // GW_ENABLEDPOPUP
  WindowVisitor visitor=(h,u)=>{add(h);return true;};
  uint t=ThreadId(main);if(t!=0)EnumThreadWindows(t,visitor,IntPtr.Zero);
  EnumWindows(visitor,IntPtr.Zero);return found.ToArray();
 }
}
'@
  $appPid=[uint32]$env:PLANEJA_QA_MIC_PID
  $owner=[IntPtr]::new([long]$env:PLANEJA_QA_MIC_HWND)
  $pidFilter=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$appPid)
  $buttonType=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)
  $buttonFilter=[System.Windows.Automation.AndCondition]::new($pidFilter,$buttonType,[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,$env:PLANEJA_QA_MIC_BUTTON))
  $sameProcessButton=[System.Windows.Automation.AndCondition]::new($pidFilter,$buttonType)
  function Safe-Title([string]$name) {
   if(!$name){return ''}
   if($name.Length -gt 96 -or $name.Contains([string][char]92) -or $name -match '(https?://|/|[A-Za-z0-9_-]{40,}|@)'){return '[redacted]'}
   return $name
  }
  $ownerValid=[PlanejaOwnedDialog]::IsWindow($owner)
  $ownerPidMatch=$ownerValid -and [PlanejaOwnedDialog]::Pid($owner) -eq $appPid
  $sameSession=$false
  try{$sameSession=(Get-Process -Id ([int]$appPid)).SessionId -eq (Get-Process -Id $PID).SessionId}catch{}
  $launchPidMatch=$appPid -eq [uint32]$env:PLANEJA_QA_MIC_LAUNCH_PID
  $dialog=$null;$dialogHandle=[IntPtr]::Zero;$button=$null;$exactTitleObserved=$false;$exactButtonObserved=$false
  $records=@();$ownedCount=0;$uiaAvailable=$false
  if($ownerPidMatch -and $sameSession){
   $deadline=[DateTime]::UtcNow.AddSeconds(35)
   do{
    $records=@();$ownedCount=0
    foreach($h in [PlanejaOwnedDialog]::SameProcessWindows($owner,$appPid)){
     $owned=[PlanejaOwnedDialog]::Owns($h,$owner,$appPid)
     if($owned){$ownedCount++}
     $visible=[PlanejaOwnedDialog]::IsWindowVisible($h)
     $title=[PlanejaOwnedDialog]::Title($h)
     $controls=@();$uiaTitle='';$candidate=$null;$exact=@()
     # Never inspect unrelated app windows or renderer descendants. Only an
     # actual popup in the verified BrowserWindow ownership chain is eligible.
     if($owned -and $visible){
      try{
       $candidate=[System.Windows.Automation.AutomationElement]::FromHandle($h)
       if($candidate.Current.ProcessId -eq $appPid){
        $uiaAvailable=$true;$uiaTitle=$candidate.Current.Name
        foreach($control in $candidate.FindAll([System.Windows.Automation.TreeScope]::Descendants,$sameProcessButton)){
         if($controls.Count -ge 40){break};$controls+=(Safe-Title $control.Current.Name)
        }
        if($title -ceq 'Microfone do PlanejaTech' -or $uiaTitle -ceq 'Microfone do PlanejaTech'){
         $exactTitleObserved=$true;$dialog=$candidate;$dialogHandle=$h
         foreach($control in $candidate.FindAll([System.Windows.Automation.TreeScope]::Descendants,$buttonFilter)){
          if($control.Current.IsEnabled -and !$control.Current.IsOffscreen){$exact+=,$control}
         }
         if($exact.Count -eq 1){$button=$exact[0];$exactButtonObserved=$true}
        }
       }
      }catch{}
     }
     if($records.Count -lt 20){$records+=@{title=(Safe-Title $title);uiaTitle=(Safe-Title $uiaTitle);owned=$owned;visible=$visible;enabled=[PlanejaOwnedDialog]::IsWindowEnabled($h);buttons=$controls}}
     if($exactButtonObserved){break}
    }
    if($exactButtonObserved){break}
    Start-Sleep -Milliseconds 300
   }while([DateTime]::UtcNow -lt $deadline)
  }
  $diagnostic=@{ownerValid=$ownerValid;ownerPidMatch=$ownerPidMatch;sameSession=$sameSession;launchPidMatch=$launchPidMatch;ownerEnabled=($ownerPidMatch -and [PlanejaOwnedDialog]::IsWindowEnabled($owner));uiaAvailable=$uiaAvailable;ownedPopupCount=$ownedCount;nativeWindows=$records;targetMainWindow=$(if($ownerPidMatch){Safe-Title ([PlanejaOwnedDialog]::Title($owner))}else{''});exactTitleObserved=$exactTitleObserved;exactButtonObserved=$exactButtonObserved}
  $diagnostic | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $env:PLANEJA_QA_MIC_DIAGNOSTIC
  if($dialog -and [PlanejaOwnedDialog]::Owns($dialogHandle,$owner,$appPid) -and [PlanejaOwnedDialog]::IsWindowVisible($dialogHandle)){
   $rect=$dialog.Current.BoundingRectangle
   if($rect.Width -gt 0 -and $rect.Height -gt 0){
    $bitmap=[System.Drawing.Bitmap]::new([int]$rect.Width,[int]$rect.Height);$graphics=[System.Drawing.Graphics]::FromImage($bitmap)
    try{$graphics.CopyFromScreen([int]$rect.X,[int]$rect.Y,0,0,$bitmap.Size);$bitmap.Save($env:PLANEJA_QA_MIC_IMAGE,[System.Drawing.Imaging.ImageFormat]::Png)}finally{$graphics.Dispose();$bitmap.Dispose()}
   }
  }
  if(!$ownerPidMatch -or !$sameSession -or !$exactTitleObserved -or !$exactButtonObserved -or !$button -or ![PlanejaOwnedDialog]::Owns($dialogHandle,$owner,$appPid) -or ![PlanejaOwnedDialog]::IsWindowVisible($dialogHandle) -or $button.Current.ProcessId -ne $appPid -or $button.Current.Name -cne $env:PLANEJA_QA_MIC_BUTTON -or !$button.Current.IsEnabled -or $button.Current.IsOffscreen){throw 'Verified native microphone dialog/button not observed'}
  if(!$rect -or $rect.Width -lt 1 -or $rect.Height -lt 1){throw 'Native microphone dialog not visible'}
  $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  Write-Output 'native-dialog-observed-and-invoked'
  `;
  // Installed QA deliberately strips PATH; this is the OS-provided UI
  // Automation host, not a PATH restoration or a product dependency.
  assert.ok(process.env.SystemRoot,'Windows SystemRoot required for native dialog QA');
  const systemPowerShell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  try{
   const output=execFileSync(systemPowerShell,['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:50000,env:{...process.env,PLANEJA_QA_MIC_PID:String(identity.pid),PLANEJA_QA_MIC_LAUNCH_PID:String(desktop.process().pid),PLANEJA_QA_MIC_HWND:identity.hwnd,PLANEJA_QA_MIC_BUTTON:buttonName,PLANEJA_QA_MIC_IMAGE:join(out,imageName),PLANEJA_QA_MIC_DIAGNOSTIC:join(out,imageName.replace(/\.png$/,'-native-diagnostic.json'))}});
   assert.match(output,/native-dialog-observed-and-invoked/);
  }catch(error){
   try{await collectMicDiagnostic(imageName,error);}catch{microphoneFailure={state:'diagnostic_unavailable'};console.log('DESKTOP_MIC_DIAGNOSTIC '+JSON.stringify(microphoneFailure));}
   throw error;
  }
 }
 // Verify actual denial, then a fresh native grant and actual media track.
 await audioClick('Gravar minha voz');await audioClick('Cancelar');assert.deepEqual(await assetList(),[]);
 await audioClick('Gravar minha voz');await audioClick('Autorizar e iniciar');await nativeMicrophoneButton('Cancelar','desktop-ec03-native-deny.png');await expect(audioPanel().getByRole('alert')).toContainText(/microfone.*(?:negad|indisponível)/i);assert.deepEqual(await assetList(),[]);
 await audioClick('Gravar minha voz');await audioClick('Autorizar e iniciar');await nativeMicrophoneButton('Autorizar gravação','desktop-ec03-native-authorize.png');await expect(audioPanel().getByRole('status').filter({hasText:/Gravando/})).toBeVisible({timeout:30000});
 await expect.poll(()=>page.evaluate(()=>window.qaObservedStreams.at(-1)?.getAudioTracks().length)).toBe(1);assert.equal(await page.evaluate(()=>window.qaObservedStreams.at(-1).getVideoTracks().length),0);
 await audioClick('Cancelar gravação');await expect.poll(()=>page.evaluate(()=>window.qaObservedStreams.every(s=>s.getTracks().every(t=>t.readyState==='ended')))).toBe(true);assert.deepEqual(await assetList(),[]);assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:audioProject.id}),audioBefore);
 async function observedAudio(){
  const a=audioPanel().locator('audio');await expect(a).toBeVisible();await expect.poll(()=>a.evaluate(el=>el.readyState)).toBeGreaterThanOrEqual(2);
  return a.evaluate(async el=>{const bytes=await(await fetch(el.currentSrc||el.src)).arrayBuffer(),byteLength=bytes.byteLength;if(!byteLength)throw Error('Empty audio source');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join(''),ctx=new AudioContext();try{const pcm=await ctx.decodeAudioData(bytes),v=pcm.getChannelData(0);return {byteLength,hash,duration:pcm.duration,rms:Math.sqrt(v.reduce((n,s)=>n+s*s,0)/v.length),peak:v.reduce((n,s)=>Math.max(n,Math.abs(s)),0)}}finally{await ctx.close()}});
 }
 await audioClick('Gravar minha voz');await audioClick('Autorizar e iniciar');await nativeMicrophoneButton('Autorizar gravação','desktop-ec03-native-record.png');await expect(audioPanel().getByText(/00:01/)).toBeVisible({timeout:20000});await audioClick('Parar gravação');await expect(audioPanel().getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();const recordingProof=await observedAudio();assert.ok(recordingProof.duration>.5&&recordingProof.rms>0);assert.equal(await page.evaluate(()=>window.qaObservedStreams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true);
 // Real WAV file chosen via Chromium's actual installed filechooser.
 // Use a nonmusical calibration square wave with an auxiliary JUNK chunk.
 const calibration=Buffer.alloc(96056);calibration.write('RIFF');calibration.writeUInt32LE(calibration.length-8,4);calibration.write('WAVEfmt ',8);calibration.writeUInt32LE(16,16);calibration.writeUInt16LE(1,20);calibration.writeUInt16LE(1,22);calibration.writeUInt32LE(48000,24);calibration.writeUInt32LE(96000,28);calibration.writeUInt16LE(2,32);calibration.writeUInt16LE(16,34);calibration.write('JUNK',36);calibration.writeUInt32LE(4,40);calibration.write('QA!!',44);calibration.write('data',48);calibration.writeUInt32LE(96000,52);for(let i=0;i<48000;i++)calibration.writeInt16LE(i%32<16?5000:-5000,56+i*2);
 const calibrationPath=join(out,'ec03-calibracao.wav'),calibrationHash=createHash('sha256').update(calibration).digest('hex');await writeFile(calibrationPath,calibration);
 await uiLabel('Autorização do áudio').selectOption('authorized');await uiLabel('Proveniência do áudio').fill('Sinal próprio autorizado QA');
 const audioChooserPromise=page.waitForEvent('filechooser');await uiLabel('Importar WAV autorizado').click();const audioChooser=await audioChooserPromise;await audioChooser.setFiles(calibrationPath);await expect(audioPanel().getByText('Áudio pronto para revisão',{exact:true})).toBeVisible();
 const allAudio=await assetList(),audioOriginal=allAudio.find(x=>x.sha256===calibrationHash),audioDerived=allAudio.find(x=>x.originalAssetId===audioOriginal?.id&&x.canonical);assert.ok(audioOriginal&&audioDerived);assert.notEqual(audioOriginal.id,audioDerived.id);
 const audioRead=await studioApi('/api/studio2/assets',{action:'read',assetId:audioOriginal.id,offset:0,length:calibration.length});assert.deepEqual(Buffer.from(audioRead.data,'base64'),calibration);
 const previewProof=await observedAudio();assert.equal(previewProof.byteLength,audioDerived.bytes);assert.equal(previewProof.hash,audioDerived.sha256);assert.ok(Math.abs(previewProof.duration-1)<.02&&previewProof.rms>.03);
 await audioClick('Usar áudio');await uiLabel('Volume da trilha 1').fill('40');await uiLabel('Entrada gradual da trilha 1 (ms)').fill('100');await uiLabel('Saída gradual da trilha 1 (ms)').fill('100');await audioClick('Ouvir mistura local');
 await expect(audioPanel().getByText(/Mistura de prévia pronta para ouvir/)).toBeVisible();const mixProof=await observedAudio();assert.ok(Math.abs(mixProof.duration-1)<.02&&mixProof.rms>.001&&mixProof.rms<previewProof.rms&&mixProof.peak<1);assert.notEqual(mixProof.hash,previewProof.hash);
 await uiClick('Guardar rascunho');await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();const savedAudio=await studioApi('/api/studio2',{action:'get',projectId:audioProject.id});assert.equal(savedAudio.draft.tracks.length,1);assert.equal(savedAudio.draft.tracks[0].assetId,audioDerived.id);assert.equal(savedAudio.draft.tracks[0].volume,40);
 await page.screenshot({path:join(out,'desktop-ec03-mix.png')});await desktop.close();desktop=null;page=await openDesktop();await ensureProfile(page);await uiClick('Estúdio Criativo');await uiClick('Estúdio Criativo 2.2');await uiClick('Biblioteca de projetos');await uiClick('Abrir Áudio EC03 Desktop QA');await uiClick('Áudio');await expect(uiLabel('Volume da trilha 1')).toHaveValue('40');assert.deepEqual(await studioApi('/api/studio2',{action:'get',projectId:audioProject.id}),savedAudio);
 const audioRestored=await studioApi('/api/studio2/assets',{action:'read',assetId:audioOriginal.id,offset:0,length:calibration.length});assert.deepEqual(Buffer.from(audioRestored.data,'base64'),calibration);
 await page.screenshot({path:join(out,'desktop-ec03-reopened.png')});await writeFile(join(out,'desktop-ec03-audio.json'),JSON.stringify({microphoneSource:'Chromium synthetic QA device, no physical microphone or human voice',nativeDialogsObserved:true,nativeDenialObserved:true,cancelledTracksReleased:true,mainPermissionCategories:micMainCategories,recordingProof,original:{id:audioOriginal.id,sha256:calibrationHash,bytes:calibration.length},derived:{id:audioDerived.id,sha256:audioDerived.sha256},previewProof,mixProof,reopened:true},null,2));mark('Estúdio 2.2 installed Electron native microphone deny/grant with synthetic QA source, WAV original/derived, observed PCM mix and reopened draft');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Alunos',exact:true}).click();
 await page.getByLabel('Nome do aluno').fill('Estudante Portfólio Desktop QA');await page.getByLabel('Ingresso na turma').fill('2027-02-01');await page.getByRole('button',{name:/Salvar aluno/}).click();
 await page.getByRole('button',{name:'Ver ficha de Estudante Portfólio Desktop QA'}).click();await page.getByRole('button',{name:'Portfólio',exact:true}).click();await page.getByLabel('Data da experiência').fill('2027-03-05');await page.getByLabel('Tipo de registro').selectOption({label:'Produção e criação'});await page.getByLabel('Descrição observada').fill('Produção Desktop QA');await page.getByRole('button',{name:'Guardar no portfólio'}).click();await expect(page.getByText('Produção Desktop QA',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Preparar portfólio'}).click();await page.getByRole('button',{name:'Atualizar prévia'}).click();await expect(page.locator('.report-paper')).toContainText('Produção Desktop QA');await page.getByLabel('Conferi o conteúdo do relatório').check();await page.getByRole('button',{name:'Confirmar revisão'}).click();await expect(page.getByRole('button',{name:'Baixar DOCX'})).toBeEnabled();mark('portfolio, local evidence and reviewed report');
 await page.getByRole('navigation',{name:'Menu principal'}).getByRole('button',{name:'Meus planos',exact:true}).click();
 await expect(page.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 // A canceled native navigation can leave Playwright's pending-document
 // bookkeeping waiting for a commit that never occurs. Observe the actual
 // Electron webContents instead, and use a different loopback origin with
 // a request counter so we never contact an external service in this test.
 let requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.end('QA forbidden origin')});
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve)});
 try{
  const target='http://127.0.0.1:'+sentinel.address().port+'/forbidden';
  const before=await desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getURL());
  await desktop.evaluate(({BrowserWindow},target)=>{
   const wc=BrowserWindow.getAllWindows()[0].webContents;
   globalThis.__planejaNav={requested:0,committed:0};
   for(const name of ['will-frame-navigate','will-navigate'])wc.on(name,(event,value)=>{if((event.url??value)===target)globalThis.__planejaNav.requested++});
   wc.on('did-navigate',(_event,value)=>{if(value===target)globalThis.__planejaNav.committed++});
  },target);
  assert.equal(await page.evaluate(target=>window.open(target,'_blank')===null,target),true);
  assert.equal(desktop.windows().length,1);
  await page.evaluate(target=>{location.href=target},target);
  await expect.poll(()=>desktop.evaluate(()=>globalThis.__planejaNav.requested),{timeout:15000}).toBeGreaterThan(0);
  await expect.poll(()=>desktop.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.isLoadingMainFrame()),{timeout:15000}).toBe(false);
  const observed=await desktop.evaluate(async({BrowserWindow})=>{
   const wc=BrowserWindow.getAllWindows()[0].webContents;
   return {...globalThis.__planejaNav,url:wc.getURL(),content:await wc.executeJavaScript("document.body.innerText.includes('Aula Desktop QA')"),windows:BrowserWindow.getAllWindows().length};
  });
  assert.equal(observed.url,before);assert.equal(observed.content,true);assert.equal(observed.committed,0);assert.equal(observed.windows,1);assert.equal(requests,0);
  mark('unauthorized navigation observed and denied; original content, one window, zero requests to distinct loopback origin');
 }finally{await new Promise(resolve=>{sentinel.close(resolve);sentinel.closeAllConnections()})}
 await desktop.close();desktop=null;
 // Same domain and same local database: reopen using actual web server and Chromium.
 lease=acquireFrontendLease(base.dir);web=await startHomologation(base.dir);browser=await chromium.launch({headless:true});
 const bp=await browser.newPage();await bp.goto(web.launchUrl);await ensureProfile(bp);
 await bp.getByRole('button',{name:'Meus planos'}).click();await expect(bp.getByText('Aula Desktop QA',{exact:false})).toBeVisible();
 await bp.screenshot({path:join(out,'web-mesma-base.png')});await browser.close();browser=null;await web.close();web=null;lease.close();lease=null;
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(db.prepare('SELECT count(*) n FROM lessons').get().n,1);assert.equal(db.prepare('PRAGMA user_version').get().user_version,studioMigrations.at(-1).version);assert.equal(db.prepare('SELECT count(*) n FROM creative_kits').get().n,2);assert.equal(db.prepare('SELECT count(*) n FROM animation_projects').get().n,1)}finally{db.close()}
 mark('web reads the same data; SQLite intact and one lesson');
 await writeFile(join(out,'desktop-e2e.json'),JSON.stringify({status:'passed',checks:evidence,clientWindows10_11:'not_run',nativePrintDialog:'not_run',nativeSaveDialogClick:'not_run',realProvider:'not_run',release:'blocked'},null,2));
}catch(error){await writeFile(join(out,'desktop-failure.json'),JSON.stringify({status:'failed',checks:evidence,error:microphoneFailure?'Native microphone dialog observation failed':String(error?.message??error).slice(0,2000),...(microphoneFailure?{microphoneDiagnostic:microphoneFailure}:{})},null,2));throw error}
finally{await desktop?.close();await browser?.close();await web?.close();lease?.close()}
