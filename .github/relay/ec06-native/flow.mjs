// Focused EC06 diagnostic only; no provider transport override or mock HTTP.
// No raw tokens/response bodies or URLs are persisted; all data is fictional.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
const ai='/api/studio2/ai',studio='/api/studio2',external='/api/assistant-external';
export const title='IA EC06 R2 QA fictícia';
export function requestCounter(page){
 const counts={generation:0,reject:0,accept:0,outbound:0,unreadable:0};
 const origin=new URL(page.url()).origin;
 const listener=r=>{try{const u=new URL(r.url());if(['http:','https:','ws:','wss:'].includes(u.protocol)&&u.origin!==origin){counts.outbound++;return}
 if(u.origin!==origin||u.pathname!==ai||r.method()!=='POST')return;
 const a=r.postDataJSON()?.action;if(a==='request')counts.generation++;else if(a==='reject')counts.reject++;else if(a==='accept')counts.accept++;
 }catch{counts.unreadable++}};
 page.on('request',listener);
 return {counts,detach:()=>page.off('request',listener)};
}
async function api(page,path,body,variant='valid'){
 // Session and CSRF stay in actual renderer boundary and are never returned.
 const r=await page.evaluate(async({path,body,variant})=>{
  const token=sessionStorage.getItem('planejatech.session.v2');
  if(!token)throw Error('native session unavailable');
  const session=await fetch('/session',{headers:{Authorization:'Bearer '+token},credentials:'omit'});
  if(!session.ok)throw Error('native session invalid');
  const s=await session.json();
  if(s.planOnline||s.catalogOnly)throw Error('offline fixture mode unavailable');
  const headers={'Content-Type':'application/json',...(variant==='unauthenticated'?{}:{Authorization:'Bearer '+token}),...(variant==='valid'?{'X-CSRF-Token':s.csrfToken}:{})};
  const res=await fetch(path,{method:'POST',headers,body:JSON.stringify(body),credentials:'omit'});
  return {status:res.status,value:await res.json()};
 },{path,body,variant});
 if(variant==='valid'){assert.equal(r.status,200,'valid native API status');return r.value}
 return {status:r.status,error:r.value.error};
}
async function statusGuard(page,path,variant,status,error){
 const r=await api(page,path,{action:'inspect'},variant);assert.deepEqual(r,{status,error});
}
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
async function nav(p){
 const main=p.getByRole('navigation',{name:'Menu principal'});if(!await main.isVisible())await btn(p,'Menu de navegação').click();
 await btn(main,'Estúdio Criativo').click();await btn(p,'Estúdio Criativo 2.2').click();
}
async function existing(p){await nav(p);await btn(p,'Biblioteca de projetos').click();await p.getByRole('button',{name:'Abrir '+title,exact:true}).click()}
export async function runNativeFlow({page,expect,reopen,mark,capture,boundary}){
 let tracker=requestCounter(page),applied,projectId,spent;
 try{
  await boundary('before-profile');
  const heading=page.getByRole('heading',{name:'Cadastre seu perfil'});
  await expect(heading).toBeVisible(); // Require isolated, fresh application data.
  // Session/CSRF access proof before profile. Valid-but-unprofiled request 428.
  await statusGuard(page,ai,'unauthenticated',401,'session_required');
  await statusGuard(page,ai,'missing-csrf',403,'forbidden');
  const pre=await page.evaluate(async()=>{
   const t=sessionStorage.getItem('planejatech.session.v2'),h={Authorization:'Bearer '+t};
   const s=await(await fetch('/session',{headers:h})).json();
   if(s.planOnline||s.catalogOnly)throw Error('fixture required');
   const r=await fetch('/api/studio2/ai',{method:'POST',headers:{...h,'Content-Type':'application/json','X-CSRF-Token':s.csrfToken},body:JSON.stringify({action:'inspect'})});
   return {status:r.status,error:(await r.json()).error};
  });
  assert.deepEqual(pre,{status:428,error:'profile_required'});mark('native-session-csrf-profile-guards');
  await page.getByLabel('Nome completo para os documentos').fill('Docente QA Fictício');
  await page.getByLabel('Como prefere ser chamado(a)').fill('Docente QA');
  await btn(page,'Salvar perfil').click();await expect(btn(page,'Começar planejamento')).toBeEnabled();
  await nav(page);await btn(page,'Criação rápida').click();
  await page.getByLabel('Título do projeto',{exact:true}).fill(title);await page.getByLabel('Tema',{exact:true}).fill('Papel e cores');await btn(page,'Guardar rascunho').click();
  await expect(page.getByText('Rascunho guardado.',{exact:true})).toBeVisible();
  const row=(await api(page,studio,{action:'list'})).find(p=>p.title===title);assert.ok(row);projectId=row.id;
  const before=await api(page,studio,{action:'get',projectId});
  const panel=()=>page.getByRole('region',{name:'Assistente criativo',exact:true}),proposal=()=>panel().getByRole('region',{name:'Proposta de IA'}),consent=()=>page.getByRole('dialog',{name:'Autorizar consulta de IA'});
  const inspect=()=>api(page,ai,{action:'inspect'});
  const disabled=await inspect();assert.equal(disabled.mode,'contract_test');assert.equal(disabled.enabled,false);assert.equal(disabled.generationAvailable,false);assert.equal(disabled.pendingMicros,0);
  await expect(panel().getByText(/IA desativada/i)).toBeVisible();await expect(btn(panel(),'Preparar consulta')).toBeDisabled();assert.equal(tracker.counts.generation,0);
  const cfg=await api(page,external,{action:'inspect'});assert.equal(cfg.mode,'contract_test');
  await api(page,external,{action:'save',operationId:randomUUID(),revision:cfg.revision,provider:'openai',model:'gpt-6.1-terra',enabled:true,budgetMicros:1000000000});
  // Same normal reload and UI bootstrap as passing R2 web test.
  await page.reload();
  await nav(page);await btn(page,'Biblioteca de projetos').click();await page.getByRole('button',{name:'Abrir '+title,exact:true}).click();
  const active=await inspect();assert.equal(active.mode,'contract_test');assert.equal(active.enabled,true);assert.equal(active.generationAvailable,true);assert.equal(active.capabilities.text.available,true);
  for(const k of ['image','speech','music','video'])assert.equal(active.capabilities[k].available,false);
  const startSpent=active.spentMicros;assert.equal(startSpent,0);
  await expect(panel().getByText(/Demonstração simulada, sem chamada paga/)).toBeVisible();
  await panel().getByLabel('Tipo de proposta').selectOption('character');
  await panel().getByLabel('Descreva sua ideia').fill('Capivara de papel turquesa com mochila laranja chamada Mira');
  await btn(panel(),'Preparar consulta').click();await expect(consent()).toBeVisible();
  await expect(consent().getByText(/Simulação local sem cobrança/)).toBeVisible();await expect(consent().getByText(/Limite de reserva simulada/)).toBeVisible();
  assert.equal(tracker.counts.generation,0);await btn(consent(),'Cancelar').click();assert.equal(tracker.counts.generation,0);assert.equal((await inspect()).spentMicros,startSpent);
  assert.deepEqual(await api(page,studio,{action:'get',projectId}),before);mark('disabled-cancel-consent-no-dispatch-or-mutation');
  async function request(){await btn(panel(),'Preparar consulta').click();await expect(consent()).toBeVisible();await btn(consent(),'Autorizar consulta').click();await expect(proposal()).toBeVisible()}
  await request();assert.equal(tracker.counts.generation,1);assert.deepEqual(await api(page,studio,{action:'get',projectId}),before);
  const first=await proposal().getByLabel('Descrição da proposta').inputValue();assert.match(first,/capivara|Mira/i);
  await btn(proposal(),'Outra proposta').click();await expect(consent()).toBeVisible();assert.equal(tracker.counts.generation,1);
  await btn(consent(),'Autorizar consulta').click();await expect(proposal().getByLabel('Descrição da proposta')).not.toHaveValue(first);assert.equal(tracker.counts.generation,2);
  await btn(proposal(),'Recusar proposta').click();await expect(proposal()).toHaveCount(0);assert.equal(tracker.counts.reject,1);
  assert.deepEqual(await api(page,studio,{action:'get',projectId}),before);mark('alternative-new-consent-reject-preserves-project');
  await request();assert.equal(tracker.counts.generation,3);
  await proposal().getByLabel('Descrição da proposta').fill('Mira, capivara turquesa e mochila verde, revisão docente fictícia');
  await btn(proposal(),'Usar proposta').click();await expect(proposal()).toHaveCount(0);assert.equal(tracker.counts.accept,1);
  applied=await api(page,studio,{action:'get',projectId});
  assert.equal(applied.revision,before.revision+1);assert.equal(applied.reviewed,false);
  assert.equal(applied.draft.characters.length,before.draft.characters.length+1);
  const character=applied.draft.characters.at(-1);assert.equal(character.revision,1);assert.equal(character.approvedAssetId,null);assert.equal(character.description,'Mira, capivara turquesa e mochila verde, revisão docente fictícia');
  assert.deepEqual(applied.draft.characters.slice(0,-1),before.draft.characters);
  const fin=await inspect();assert.equal(fin.mode,'contract_test');assert.equal(fin.pendingMicros,0);assert.ok(fin.spentMicros>startSpent);spent=fin.spentMicros;
  assert.equal(tracker.counts.outbound,0);assert.equal(tracker.counts.unreadable,0);
  await capture(page,'applied');mark('new-character-explicit-edit-accept-simulated-ledger');
 }finally{tracker.detach()}
 const counts={...tracker.counts};
 page=await reopen();tracker=requestCounter(page);
 try{
  await boundary('after-reopen');await expect(btn(page,'Começar planejamento')).toBeVisible();
  await statusGuard(page,ai,'unauthenticated',401,'session_required');await statusGuard(page,ai,'missing-csrf',403,'forbidden');
  await existing(page);assert.deepEqual(await api(page,studio,{action:'get',projectId}),applied);
  const after=await api(page,ai,{action:'inspect'});assert.equal(after.enabled,true);assert.equal(after.mode,'contract_test');assert.equal(after.spentMicros,spent);assert.equal(after.pendingMicros,0);
  assert.deepEqual(tracker.counts,{generation:0,reject:0,accept:0,outbound:0,unreadable:0});
  await capture(page,'reopened');mark('native-restart-persistence-no-resend');
  return {counts,afterRestart:{...tracker.counts},projectSha256:createHash('sha256').update(JSON.stringify(applied)).digest('hex'),status:'observed-pass'};
 }finally{tracker.detach()}
}

// Retain only fixed step IDs and allowlisted classifications, never an
// exception message, stack, actual/expected value, path, URL or credential.
export function createBoundaryRecorder(emit){
 let failed=null;
 const safeCode=new Set(['ERR_ASSERTION','EPERM','EACCES','ENOENT','ETIMEDOUT','ECONNREFUSED','EPIPE','ECONNRESET']);
 const safeClass=new Set(['AssertionError','Error','TimeoutError','TypeError']);
 function classify(e){
  const errorClass=safeClass.has(e?.name)?e.name:'unknown';
  const errorCode=safeCode.has(e?.code)?e.code:null;
  const m=String(e?.message??'');
  const errorKind=errorClass==='AssertionError'?'assertion':
   errorClass==='TimeoutError'||errorCode==='ETIMEDOUT'||/timed out|timeout .* exceeded/i.test(m)?'timeout':
   errorCode==='EPERM'||errorCode==='EACCES'||/spawn .* (EPERM|EACCES)/i.test(m)?'process-permission':
   errorCode==='ENOENT'||/executable doesn't exist|executable not found/i.test(m)?'missing-executable':
   /process failed to launch|failed to launch|process did exit|process exited/i.test(m)?'launch-failed':
   /target.*closed|browser.*closed|connection.*closed/i.test(m)?'connection-closed':
   errorCode==='ECONNREFUSED'?'connection-refused':'unclassified';
  return {errorClass,errorCode,errorKind};
 }
 return {async check(stage,fn){
  if(!/^[a-z0-9-]{1,80}$/.test(stage))throw Error('invalid static evidence stage');
  emit({stage,status:'started'});
  try {const value=await fn();emit({stage,status:'passed'});return value}
  catch(e){failed=stage;emit({stage,status:'failed',...classify(e)});throw e}
 },lastFailed:()=>failed};
}

// Aggregate settings without exporting subscription IDs or unrelated settings.
export function mobileDataWitness(globalValue, settingsList) {
 const category=v=>v==='0'?'disabled':v==='1'?'enabled':v==='null'||v===''?'unset':'other';
 const result={global:category(globalValue),subscriptionDisabled:0,subscriptionEnabled:0,subscriptionOther:0};
 for(const line of String(settingsList).split(/\r?\n/)){
  const m=/^mobile_data\d+=(.*)$/.exec(line);
  if(!m)continue;
  const state=category(m[1]);
  result[state==='disabled'?'subscriptionDisabled':state==='enabled'?'subscriptionEnabled':'subscriptionOther']++;
 }
 return result;
}
// Playwright may include browser/process diagnostics in its exception. Never
// persist raw strings, paths, PID, endpoints, stack, or arbitrary exit data.
export function launchFailureWitness(error) {
 const m=String(error?.message??'');
 const exit=/<process did exit: exitCode=(-?\d{1,11}|null), signal=[^>\r\n]+>/.exec(m);
 const n=exit&&/^\d+$|^-\d+$/.test(exit[1])?Number(exit[1]):null;
 return {attempted:/<launching>/.test(m),started:/<launched> pid=\d+/.test(m),
  nodeInspector:/Debugger listening on ws:\/\//.test(m),chromiumInspector:/DevTools listening on ws:\/\//.test(m),
  processExit:!!exit,exitCode:Number.isSafeInteger(n)?n:null,
  executableMissing:/not recognized as an internal or external command|cannot find the file specified|executable doesn't exist/i.test(m),
  inspectorConnectionRefused:/ECONNREFUSED|ERR_CONNECTION_REFUSED/i.test(m),
  accessDenied:/access is denied|EPERM|EACCES/i.test(m),
  nativeCrashMarker:/0xc0000005|STATUS_ACCESS_VIOLATION/i.test(m)};
}

// Additional system-path group explicitly forwarded by the product's own
// Windows ACL/storage helper. Keep the fictional profile and restricted PATH.
export function nativeWindowsEnvironment(host,temp,local) {
 const path=value=>typeof value==='string'&&/^[A-Za-z]:\\[^\r\n;]*$/.test(value)&&!value.includes('..');
 for(const value of [host.SystemRoot,temp,local])if(!path(value))throw Error('invalid native environment path');
 if(!/^[A-Za-z]:$/.test(host.SystemDrive??''))throw Error('missing system volume');
 const sys={};
 for(const key of ['ProgramData','ProgramFiles','CommonProgramFiles','COMSPEC']){
  const value=host[key];
  if(!path(value)||value.slice(0,2).toLowerCase()!==host.SystemDrive.toLowerCase())throw Error('required OS path unavailable');
  sys[key]=value;
 }
 if(sys.COMSPEC.toLowerCase()!==(host.SystemRoot+'\\System32\\cmd.exe').toLowerCase())throw Error('unexpected command interpreter');
 return {SystemRoot:host.SystemRoot,WINDIR:host.SystemRoot,PATH:host.SystemRoot+'\\System32;'+host.SystemRoot,TEMP:temp,TMP:temp,USERPROFILE:local,APPDATA:local,LOCALAPPDATA:local,ELECTRON_RUN_AS_NODE:'1',SystemDrive:host.SystemDrive,...sys};
}

export function ordinaryWindowsEnvironment(host,temp,local){
 const env=nativeWindowsEnvironment(host,temp,local);
 delete env.ELECTRON_RUN_AS_NODE;
 return env;
}
// Qualification only: these are bounded host observations, not WebContents,
// policy, fixture, session, CSRF, content or product E2E assertions.
export function ordinaryQualification(v){
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 const expected={processMatch:true,visible:true,titleMatch:true,foreground:true,profileHeadingCount:1,loopbackListeners:1,otherListeners:0,nonLoopbackConnections:0};
 return Object.keys(v).length===Object.keys(expected).length&&Object.entries(expected).every(([k,x])=>v[k]===x);
}
