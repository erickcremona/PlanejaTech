import {openDatabase,appMigrations} from '../../runtime/database.mjs';
import {shape,integer,uuid,invalid,mutate,assertRevision,readTx} from '../acompanhamento/common.mjs';
import {providers,suggestion} from './catalog.mjs';
const MAX_LIMIT=10000000;
export function openAssistantStore(directory){
 const db=openDatabase(directory,{migrations:appMigrations});
 function state(){const r=db.prepare('SELECT revision,enabled,provider,model,limit_cents AS limitCents,connected FROM assistant_config WHERE singleton=1').get();const spentCents=db.prepare('SELECT COALESCE(SUM(charge_cents),0) AS spent FROM assistant_ledger').get().spent;return {...(r?{...r,enabled:!!r.enabled,connected:!!r.connected}:{revision:0,enabled:false,provider:'',model:'',limitCents:0,connected:false}),spentCents,simulation:true}}
 function choice(provider,model,enabled){if(!enabled&&provider===''&&model==='')return null;const p=providers.find(x=>x.id===provider);if(!p||!p.models.some(m=>m.id===model))invalid('model');return p}
 function handle(x){
  if(x?.action==='inspect'){shape(x,['action']);return readTx(db,state)}
  if(x?.action==='save'){shape(x,['action','operationId','expectedRevision','enabled','provider','model','limitCents']);if(typeof x.enabled!=='boolean')invalid('enabled');choice(x.provider,x.model,x.enabled);integer(x.limitCents,'limitCents',0,MAX_LIMIT);return mutate(db,'assistant-save',x,()=>{const old=state();assertRevision(old,x.expectedRevision);const connected=x.enabled&&old.enabled&&old.connected&&old.provider===x.provider&&old.model===x.model;db.prepare('INSERT INTO assistant_config VALUES(1,?,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,enabled=excluded.enabled,provider=excluded.provider,model=excluded.model,limit_cents=excluded.limit_cents,connected=excluded.connected').run(old.revision+1,x.enabled?1:0,x.provider,x.model,x.limitCents,connected?1:0);const value=state();return {value,receipt:value}},v=>v)}
  if(x?.action==='test'){shape(x,['action','operationId','expectedRevision']);return mutate(db,'assistant-test',x,()=>{const old=state();assertRevision(old,x.expectedRevision);if(!old.enabled||!choice(old.provider,old.model,true))invalid('enabled');db.prepare('UPDATE assistant_config SET connected=1,revision=revision+1 WHERE singleton=1').run();const value=state();return {value,receipt:value}},v=>v)}
  if(x?.action==='generate'){shape(x,['action','operationId','expectedRevision','segment','kind']);const generated=suggestion(x.segment,x.kind);if(!generated)invalid('kind');return mutate(db,'assistant-generate',x,()=>{const old=state();assertRevision(old,x.expectedRevision);if(!old.enabled||!old.connected)invalid('enabled');const p=choice(old.provider,old.model,true);if(old.spentCents+p.fee>old.limitCents)invalid('limitCents');const id=uuid(x.operationId,'operationId');db.prepare('INSERT INTO assistant_ledger VALUES(?,?,?,?,?,?)').run(id,old.provider,old.model,x.segment,x.kind,p.fee);const value={...generated,simulation:true,chargeCents:p.fee,spentCents:old.spentCents+p.fee,revision:old.revision};return {value,receipt:value}},v=>v)}
  invalid('action')
 }
 return {handle,close(){db.close()}}
}
