import {openDatabase,appMigrations,runTransaction} from '../../runtime/database.mjs';
import {shape,invalid,conflict} from '../acompanhamento/common.mjs';
import {createModelDiscovery,modelWarning,lifecycleSources} from './model-discovery.mjs';
import {createWindowsProtector,probeWindowsVault,putCredential,getCredential,deleteCredential} from './vault.mjs';
const fixtureKey='fixture-catalog-key';
const validProvider=p=>{if(!Object.hasOwn(lifecycleSources,p))invalid('provider');return p};
const fixtureDiscovery=createModelDiscovery({fetchImpl:async(url)=>{
 const p=url.hostname==='api.openai.com'?'openai':url.hostname==='api.anthropic.com'?'anthropic':'google';
 if(url.hostname==='aistudio.google.com')return new Response('| Model | Release date | Shutdown date | Recommended replacement |\n|---|---|---|---|\n| `gemini-qa-legacy` | 2026-01-01 | January 31, 2027 | `gemini-qa-current` |');
 if(p==='openai')return new Response(JSON.stringify({data:[{id:'gpt-qa-current',shutdown_date:null},{id:'gpt-qa-legacy',shutdown_date:'2027-01-31'},{id:'embedding-qa',shutdown_date:null}],has_more:false}));
 if(p==='anthropic')return new Response(JSON.stringify({data:[{id:'claude-qa-current',lifecycle:'active'},{id:'claude-qa-legacy',lifecycle:'deprecated',retires_at:'2027-01-31T00:00:00Z'}],has_more:false}));
 return new Response(JSON.stringify({models:[{name:'models/gemini-qa-current',supportedGenerationMethods:['generateContent']},{name:'models/gemini-qa-legacy',supportedGenerationMethods:['generateContent']},{name:'models/embedding-qa',supportedGenerationMethods:['embedContent']}]}))
}});
export function openModelCatalog(dir,{clock=()=>new Date(),discovery,mode='fixture',authorizeLive,protector,nativeProtector=null}={}){
 if(!['fixture','live'].includes(mode)||mode==='live'&&(typeof authorizeLive!=='function'||authorizeLive()!==true||(nativeProtector?process.platform!=='android':probeWindowsVault().status!=='verified')))throw Error('external_not_authorized');
 const db=openDatabase(dir,{migrations:appMigrations}),live=mode==='live',transport=discovery??(live?createModelDiscovery({authorized:true}):fixtureDiscovery),vault=live?(nativeProtector??protector??createWindowsProtector()):null;
 const row=p=>db.prepare('SELECT * FROM model_catalog_accounts WHERE provider=?').get(p);
 const state=p=>{const r=row(p),models=r?JSON.parse(r.snapshot_json):[],selectedModel=r?.selected_model??'',stale=!!r?.updated_at&&(clock().getTime()-Date.parse(r.updated_at)>=86400000||r.status==='stale');return {mode,provider:p,configured:!!r?.configured,selectedModel,models,updatedAt:r?.updated_at??null,status:stale?'stale':r?.status??'empty',warning:selectedModel&&r?.updated_at?modelWarning(models.find(m=>m.id===selectedModel)):'',generationAvailable:false,source:lifecycleSources[p]}};
 const active=new Set();
 async function handle(x){const p=validProvider(x?.provider);
  if(x.action==='inspect'){shape(x,['action','provider']);return state(p)}
  if(x.action==='configure'){if(live&&authorizeLive()!==true)invalid('provider');shape(x,['action','provider','key','consent']);if(x.consent!==true||typeof x.key!=='string'||!(/^[!-~]{1,1024}$/.test(x.key))||!live&&x.key!==fixtureKey)invalid('key');
   return runTransaction(db,()=>{if(live)putCredential(db,p,x.key,vault);db.prepare("INSERT INTO model_catalog_accounts(provider,revision,configured) VALUES(?,1,1) ON CONFLICT(provider) DO UPDATE SET revision=revision+1,configured=1,snapshot_json='[]',updated_at=NULL,status='empty'").run(p);return state(p)})}
  if(x.action==='remove'){shape(x,['action','provider']);return runTransaction(db,()=>{if(live)deleteCredential(db,p);db.prepare("INSERT INTO model_catalog_accounts(provider,revision,configured) VALUES(?,1,0) ON CONFLICT(provider) DO UPDATE SET revision=revision+1,configured=0,selected_model='',snapshot_json='[]',updated_at=NULL,status='empty'").run(p);return state(p)})}
  if(x.action==='select'){shape(x,['action','provider','model']);return runTransaction(db,()=>{const s=state(p);if(!s.configured||s.status!=='ready'||!s.models.some(m=>m.id===x.model&&m.compatible!==false&&m.lifecycle!=='retired'))invalid('model');db.prepare('UPDATE model_catalog_accounts SET selected_model=? WHERE provider=?').run(x.model,p);return state(p)})}
  if(x.action==='refresh'){shape(x,['action','provider']);const old=row(p);if(!old?.configured||active.has(p)||live&&authorizeLive()!==true)invalid('provider');active.add(p);let key;
   try{key=live?getCredential(db,p,vault):fixtureKey;if(!key)invalid('key');let models,reason=null;
    try{models=await transport.list(p,key);if(!Array.isArray(models)||models.length>10000||JSON.stringify(models).includes(key))throw Error('catalog_unavailable')}catch(error){models=null;reason=['catalog_auth','catalog_rate'].includes(error?.code)?error.code:'catalog_unavailable'}
    return runTransaction(db,()=>{if(row(p)?.revision!==old.revision)conflict();if(models===null)db.prepare("UPDATE model_catalog_accounts SET status=CASE WHEN updated_at IS NULL THEN 'error' ELSE 'stale' END WHERE provider=?").run(p);else db.prepare("UPDATE model_catalog_accounts SET snapshot_json=?,updated_at=?,status='ready' WHERE provider=?").run(JSON.stringify(models),clock().toISOString(),p);return {...state(p),reason}})
   }finally{key=null;active.delete(p)}
  }invalid('action')
 }
 return {handle,close:()=>db.close()}
}
