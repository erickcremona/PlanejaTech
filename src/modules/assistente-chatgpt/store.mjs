import {randomUUID} from 'node:crypto';
import {openDatabase,appMigrations,runTransaction} from '../../runtime/database.mjs';
import {shape,uuid,invalid,conflict} from '../acompanhamento/common.mjs';
import {createWindowsProtector,probeWindowsVault} from '../assistente-externo/vault.mjs';
import {createContextAssistance} from './context.mjs';
import {createPlanSample} from './sample.mjs';
import {createPlanTransport,startCallback,authorizationUrl,verifyIdentity,permissions,validClient,USAGE} from './protocol.mjs';
const fail=code=>{const e=Error(code);e.code=code;throw e};
const messages=new Set(['cancelled','consent_declined','authorization_timeout','callback_invalid','invalid_identity','invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired','refresh_token_invalidated','refresh_token_reused','invalid_client','subscription_sharing_user_not_eligible','subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','auth_required','not_eligible','usage_limit','provider_unavailable','invalid_catalog','storage_unavailable','remote_revocation_unconfirmed','consent_required','reconnect_required']);
const message=e=>messages.has(e?.code)?e.code:'provider_unavailable';
const terminal=new Set(['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired','refresh_token_invalidated','refresh_token_reused','auth_required','subscription_sharing_invalid_user']);
const tokenOk=t=>typeof t==='string'&&t.length>0&&t.length<=20000&&/^[!-~]+$/.test(t);
export function openChatGPTPlan(dir,{mode='fixture',authorizeLive,authorizeGeneration,contextual=false,clock=()=>Date.now(),transport:custom,nativeProtector=null}={}){
 const live=mode==='live';if(!['fixture','live'].includes(mode)||live&&(typeof authorizeLive!=='function'||authorizeLive()!==true||(nativeProtector?process.platform!=='android':probeWindowsVault().status!=='verified')))fail('external_not_authorized');
 const db=openDatabase(dir,{migrations:appMigrations}),protector=live?(nativeProtector??createWindowsProtector()):null,transport=live?(custom??createPlanTransport({authorized:true})):null;
 db.prepare('INSERT OR IGNORE INTO chatgpt_hosts(mode,host_id) VALUES(?,?)').run(mode,'urn:uuid:'+randomUUID());
 const host=()=>db.prepare('SELECT * FROM chatgpt_hosts WHERE mode=?').get(mode),rows=()=>db.prepare('SELECT * FROM chatgpt_profiles WHERE mode=? ORDER BY rowid').all(mode),row=id=>db.prepare('SELECT * FROM chatgpt_profiles WHERE mode=? AND id=?').get(mode,id),active=()=>row(host().active_id);
 let pending=null,closed=false,notice=null,working=false;const cache=new Map(),catalogs=new Map();
 const guard=()=>{if(closed||live&&authorizeLive()!==true)fail('external_not_authorized')};
 function pack(id,client,data){let plain=Buffer.from('PlanejaTech/SIWC/v1\0'+id+'\0'+client+'\0'+JSON.stringify(data));try{if(plain.length>29000)fail('storage_unavailable');if(!live)return Buffer.from(plain);const enc=Buffer.from(protector.protect(plain));if(!enc.length||enc.length>32768||enc.includes(plain)||[data.access,data.refresh,data.idToken].filter(Boolean).some(t=>enc.includes(Buffer.from(t))))fail('storage_unavailable');return enc}finally{plain.fill(0)}}
 function unpack(r){if(!r)return null;const saved=cache.get(r.id);if(saved?.revision===r.revision)return saved.data;let buf;try{buf=live?Buffer.from(protector.unprotect(Buffer.from(r.record))):Buffer.from(r.record);const prefix='PlanejaTech/SIWC/v1\0'+r.id+'\0'+r.client_id+'\0';const t=buf.toString('utf8');if(!t.startsWith(prefix))fail('storage_unavailable');const data=JSON.parse(t.slice(prefix.length));cache.set(r.id,{revision:r.revision,data});return data}finally{buf?.fill(0)}}
 const generationEnabled=()=>!closed&&typeof authorizeGeneration==='function'&&authorizeGeneration()===true&&(!live||authorizeLive()===true);
 const selection=()=>{const a=active(),data=unpack(a);return a?.status==='connected'&&data?.sharing===true&&catalogs.get(a.id)?.some(m=>m.id===a.selected_model)?{account:a.id,model:a.selected_model}:null};
 const contextAuthorized=()=>contextual===true&&!closed&&(!live||authorizeLive()===true);
 async function dispatch(work,enabled){guard();const a=active();if(!a||a.id!==work.account||a.selected_model!==work.model||!enabled())fail('consent_required');const access=await accessFor(a);guard();if(!enabled()||active()?.id!==work.account||active()?.selected_model!==work.model)fail('consent_required');if(!live)return 'Demonstração de ajuda pedagógica: proponha uma atividade curta, com objetivo claro e revisão do professor.';const result=await transport.infer(access,work.model,work.prompt);if(result.includes(access))fail('incomplete_response');return result}
 const sample=createPlanSample({enabled:generationEnabled,clock,selection,dispatch:work=>dispatch(work,generationEnabled)});
 const context=createContextAssistance(db,mode,{clock,authorized:contextAuthorized,selection,dispatch:work=>dispatch(work,()=>contextAuthorized()&&context.state().contextEnabled)});
 function state(){const list=rows(),a=active(),d=unpack(a),catalog=a?catalogs.get(a.id)||[]:[];return {mode,profiles:list.map(r=>({id:r.id,label:r.label,status:r.status})),activeId:a?.id||null,account:d?.identity?.email||null,connected:!!d?.access&&a?.status==='connected',sharing:!!d?.access&&a?.status==='connected'&&d.sharing===true,selectedModel:a?.selected_model||'',models:catalog,pending:!!pending,notice,generationAvailable:sample.available(),sampleEnabled:generationEnabled(),sampleAttempted:sample.attempted(),...context.state(),usageUrl:USAGE}}
 function insert(id,client,data,status){if(!validClient(client))fail('invalid_client');const label='Conexão '+(rows().length+1),record=pack(id,client,data);db.prepare('INSERT INTO chatgpt_profiles(mode,id,client_id,label,status,record) VALUES(?,?,?,?,?,?)').run(mode,id,client,label,status,record);cache.delete(id);return row(id)}
 function change(r,data,status){const record=pack(r.id,r.client_id,data);const result=db.prepare('UPDATE chatgpt_profiles SET revision=revision+1,status=?,record=? WHERE mode=? AND id=? AND revision=?').run(status,record,mode,r.id,r.revision);if(result.changes!==1)conflict();cache.delete(r.id);return row(r.id)}
 function activate(id){db.prepare('UPDATE chatgpt_hosts SET active_id=? WHERE mode=?').run(id,mode)}
 function parseTokens(r,identity,old=null){const grant=permissions(r.scope??(old?.scopes||[]).join(' '));if(!tokenOk(r.access_token)||grant.sharing&&!tokenOk(r.refresh_token)||!Number.isSafeInteger(r.expires_in)||r.expires_in<1||r.expires_in>86400||String(r.token_type).toLowerCase()!=='bearer')fail('invalid_identity');return {identity,access:r.access_token,refresh:tokenOk(r.refresh_token)?r.refresh_token:null,idToken:r.id_token??old?.idToken??null,expiresAt:clock()+r.expires_in*1000,...grant}}
 function clearTokens(data){return {identity:data?.identity??null,access:null,refresh:null,idToken:null,expiresAt:0,scopes:[],sharing:false}}
 async function receive(p,c){if(closed||pending!==p)return;try{guard();let original=p.existing?row(p.id):null;const old=unpack(original);let reg=original;
   if(!reg)reg=runTransaction(db,()=>insert(p.id,c.clientId,clearTokens(null),'registration_pending'));
   if(closed||pending!==p)return;
   const tokens=await transport.exchange(p.listener.attempt,c);guard();if(pending!==p)return;const identity=verifyIdentity(tokens.id_token,await transport.jwks(),{clientId:c.clientId,nonce:p.listener.attempt.nonce,subject:old?.identity?.sub});guard();if(pending!==p)return;
   const data=parseTokens(tokens,identity);runTransaction(db,()=>{change(reg,data,'connected');activate(reg.id)});catalogs.delete(reg.id);notice=data.sharing?'connected':'consent_required';
  }catch(e){if(!closed&&pending===p)notice=message(e)}finally{if(!closed&&pending===p)pending=null}}
 async function accessFor(r){guard();let data=unpack(r);if(r.status!=='connected'||!data?.access||data.sharing!==true)fail('consent_required');if(data.expiresAt>clock()+120000)return data.access;
  if(!live)fail('reconnect_required');
  // Transactionally claim a rotating refresh token. A crash or uncertain exchange
  // requires reauthorization; it never resends a possibly consumed refresh token.
  const claimed=runTransaction(db,()=>change(r,data,'refresh_pending'));try{const fresh=await transport.refresh(r.client_id,data.refresh);guard();let identity=data.identity;if(fresh.id_token)identity=verifyIdentity(fresh.id_token,await transport.jwks(),{clientId:r.client_id,subject:identity.sub});guard();const next=parseTokens(fresh,identity,data);runTransaction(db,()=>change(claimed,next,'connected'));if(!next.sharing)fail('consent_required');return next.access}catch(e){try{const current=row(r.id);if(current?.status==='refresh_pending')runTransaction(db,()=>change(current,terminal.has(e?.code)?clearTokens(data):data,'reconnect_required'))}catch{}throw e}}
 async function refreshModels(a){try{const access=await accessFor(a);guard();const list=live?await transport.models(access):[{id:'fixture-plan-a',label:'Modelo QA A'},{id:'fixture-plan-b',label:'Modelo QA B'}];guard();catalogs.set(a.id,list)}catch(e){catalogs.delete(a.id);notice=message(e);if(terminal.has(e?.code)){try{const current=row(a.id);if(current&&current.status==='connected')runTransaction(db,()=>change(current,clearTokens(unpack(current)),'reconnect_required'))}catch{}}}}
 async function handle(x){guard();
  if(x?.action==='inspect'){shape(x,['action']);return state()}
  if(x?.action==='cancel'){shape(x,['action']);if(pending){const p=pending;pending=null;p.listener?.cancel();notice='cancelled'}return state()}
  if(working||pending)invalid('busy');working=true;notice=null;try{
   if(x?.action==='prepareSample'){shape(x,['action','kind','segment','topic']);const {kind,segment,topic}=x;return sample.prepare({kind,segment,topic})}
   if(x?.action==='generateSample'){shape(x,['action','quoteToken','confirmed','creditsConfirmed']);return await sample.generate({quoteToken:x.quoteToken,confirmed:x.confirmed,creditsConfirmed:x.creditsConfirmed})}
   if(x?.action==='setContextEnabled'){shape(x,['action','enabled']);if(!contextAuthorized())invalid('context_unavailable');context.setEnabled(x.enabled);return state()}
   if(x?.action==='prepareContext'){shape(x,['action','kind','segment','topic']);if(!contextAuthorized()||!context.state().contextEnabled||context.state().contextBlocked)invalid('context_unavailable');const a=active();if(a&&!catalogs.has(a.id)&&a.selected_model){await refreshModels(a)}const {kind,segment,topic}=x;return context.prepare({kind,segment,topic})}
   if(x?.action==='generateContext'){shape(x,['action','quoteToken','confirmed','creditsConfirmed']);return await context.generate({quoteToken:x.quoteToken,confirmed:x.confirmed,creditsConfirmed:x.creditsConfirmed})}
   if(x?.action==='recoverContext'){shape(x,['action','confirmed','creditsConfirmed']);context.recover(x.confirmed,x.creditsConfirmed);return state()}
   sample.invalidate();context.invalidate();
   if(x?.action==='start'){shape(x,['action','newProfile','id']);if((x.newProfile===true)===(typeof x.id==='string'))invalid('profile');const existing=x.id?row(uuid(x.id,'id')):null;if(x.id&&!existing)invalid('profile');const id=existing?.id||randomUUID();if(context.state().contextEnabled&&id!==active()?.id)context.setEnabled(false);
    if(!live){const data={identity:{iss:'fixture',sub:'qa-'+id,email:'professor.qa@example.invalid'},access:'fixture-access-token',refresh:'fixture-refresh-token',idToken:'fixture-id-token',expiresAt:clock()+3600000,sharing:true,scopes:['chatgpt.tokens.use.direct','resource.invoke']};runTransaction(db,()=>{if(existing)change(existing,data,'connected');else insert(id,'oaiapp_fixture_'+id.replaceAll('-',''),data,'connected');activate(id)});catalogs.delete(id);return state()}
    const listener=await startCallback({host:host().host_id,clientId:existing?.client_id||null});const p={listener,id,existing:!!existing};pending=p;listener.result.then(c=>receive(p,c),e=>{if(!closed&&pending===p){notice=message(e);pending=null}});return {...state(),authorizationUrl:authorizationUrl(listener.attempt,{reconsent:existing?.status==='connected'&&unpack(existing)?.sharing===false}).href}
   }
   if(x?.action==='select'){shape(x,['action','id']);const r=row(uuid(x.id,'id'));if(!r)invalid('profile');if(context.state().contextEnabled&&r.id!==active()?.id)context.setEnabled(false);runTransaction(db,()=>activate(r.id));return state()}
   const a=active();if(!a)invalid('profile');
   if(x?.action==='models'){shape(x,['action']);await refreshModels(a);return state()}
   if(x?.action==='selectModel'){shape(x,['action','model']);if(!catalogs.get(a.id)?.some(m=>m.id===x.model))invalid('model');if(context.state().contextEnabled&&x.model!==a.selected_model)context.setEnabled(false);runTransaction(db,()=>db.prepare('UPDATE chatgpt_profiles SET selected_model=? WHERE mode=? AND id=?').run(x.model,mode,a.id));return state()}
   if(x?.action==='logout'){shape(x,['action']);if(a.status==='refresh_pending')invalid('busy');if(context.state().contextEnabled)context.setEnabled(false);const data=unpack(a);if(live&&data?.refresh){try{await transport.revoke(a.client_id,data.refresh)}catch{notice='remote_revocation_unconfirmed'}}guard();runTransaction(db,()=>change(a,clearTokens(data),'disconnected'));catalogs.delete(a.id);return state()}
   invalid('action');
  }finally{working=false}}
 return {handle,close(){closed=true;pending?.listener.cancel();pending=null;cache.clear();catalogs.clear();db.close()}}
}
