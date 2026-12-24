import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {openDatabase,appMigrations,runTransaction} from '../../runtime/database.mjs';
import {shape,integer,uuid,invalid,mutate,assertRevision,readTx,conflict} from '../acompanhamento/common.mjs';
import {modelFor,models,priceVersion,priceValidUntil,promptFor,quoteCost,usageCost,kinds} from './catalog.mjs';
import {makeFixtureTransport,fixtureKey} from './fixture-transport.mjs';
import {probeWindowsVault} from './vault.mjs';
const mode='contract_test',MAX_BUDGET=1000000000;
const hash=x=>createHash('sha256').update(x).digest('hex');
const monthOf=d=>d.toISOString().slice(0,7);
const select=x=>({segment:x.segment,kind:x.kind,topic:x.topic});
function model(p,m){try{return modelFor(p,m)}catch{invalid('model')}}
function prompt(x){try{return promptFor(select(x))}catch{invalid('topic')}}
export function openExternalStore(directory,{transport=makeFixtureTransport(),clock=()=>new Date()}={}){
 const db=openDatabase(directory,{migrations:appMigrations}),signer=randomBytes(32);
 function config(){const row=db.prepare('SELECT revision,enabled,provider,model,budget_micros AS budgetMicros FROM external_config WHERE singleton=1').get();return row?{...row,enabled:!!row.enabled}:{revision:0,enabled:false,provider:'',model:'',budgetMicros:0}}
 function state(){const cfg=config(),month=monthOf(clock());const spentMicros=db.prepare("SELECT COALESCE(SUM(estimated_micros),0) AS n FROM external_ledger WHERE month=? AND status='completed'").get(month).n;const pending=db.prepare("SELECT COALESCE(SUM(reserve_micros),0) AS n,COUNT(*) AS c FROM external_ledger WHERE status IN('pending','uncertain')").get();return {...cfg,month,spentMicros,pendingMicros:pending.n,blockedPending:pending.c>0,mode,externalAvailable:false,priceVersion,priceValidUntil}}
 function checkQuote(cfg,x,now){assertRevision(cfg,x.revision);if(!cfg.enabled||cfg.blockedPending)invalid('enabled');const m=model(cfg.provider,cfg.model),p=prompt(x);let reserveMicros;try{reserveMicros=quoteCost(m,now)}catch{invalid('price')};if(cfg.spentMicros+reserveMicros>cfg.budgetMicros)invalid('budgetMicros');return {m,p,reserveMicros}}
 function makeToken(payload){const body=Buffer.from(JSON.stringify(payload)).toString('base64url'),sig=createHmac('sha256',signer).update(body).digest('base64url');return body+'.'+sig}
 function decodeToken(token){if(typeof token!=='string'||token.length>2048||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]{43}$/.test(token))invalid('quoteToken');const [body,sig]=token.split('.'),expected=createHmac('sha256',signer).update(body).digest();let got;try{got=Buffer.from(sig,'base64url')}catch{invalid('quoteToken')};if(got.toString('base64url')!==sig||got.length!==expected.length||!timingSafeEqual(got,expected))invalid('quoteToken');try{return JSON.parse(Buffer.from(body,'base64url').toString('utf8'))}catch{invalid('quoteToken')}}
 function receipt(row){return {mode,status:row.status==='pending'?'uncertain':row.status,reserveMicros:row.reserve_micros,estimatedMicros:row.estimated_micros??null,text:row.status==='completed'?row.result_text:null,field:kinds[row.kind]?.field??null,operationId:row.operation_id}}
 function getRow(id){return db.prepare('SELECT * FROM external_ledger WHERE operation_id=?').get(id)}
 async function handle(x){
  if(x?.action==='inspect'){shape(x,['action']);return readTx(db,state)}
  if(x?.action==='vaultProbe'){shape(x,['action']);return probeWindowsVault()}
  if(x?.action==='save'){shape(x,['action','operationId','revision','provider','model','enabled','budgetMicros']);if(typeof x.enabled!=='boolean')invalid('enabled');model(x.provider,x.model);integer(x.budgetMicros,'budgetMicros',0,MAX_BUDGET);return mutate(db,'external-save',x,()=>{const old=config();assertRevision(old,x.revision);db.prepare('INSERT INTO external_config VALUES(1,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,enabled=excluded.enabled,provider=excluded.provider,model=excluded.model,budget_micros=excluded.budget_micros').run(old.revision+1,x.enabled?1:0,x.provider,x.model,x.budgetMicros);const value=state();return {value,receipt:value}},v=>v)}
  if(x?.action==='quote'){shape(x,['action','revision','segment','kind','topic']);const now=clock();return readTx(db,()=>{const cfg=state(),{m,p,reserveMicros}=checkQuote(cfg,x,now),payload={revision:cfg.revision,provider:m.provider,model:m.id,month:cfg.month,priceVersion,reserveMicros,...select(x),nonce:randomBytes(16).toString('hex'),expiresAt:now.getTime()+300000};return {...payload,prompt:p,quoteToken:makeToken(payload),mode,source:m.source,currency:'USD'}})}
  if(x?.action==='generate'){
   shape(x,['action','operationId','quoteToken','confirmed','segment','kind','topic']);if(x.confirmed!==true)invalid('confirmed');prompt(x);const id=uuid(x.operationId,'operationId');if(typeof x.quoteToken!=='string'||x.quoteToken.length>2048)invalid('quoteToken');
   const fingerprint=hash(JSON.stringify({quoteToken:x.quoteToken,confirmed:true,...select(x)}));
   const reserved=runTransaction(db,()=>{const prior=getRow(id);if(prior){if(prior.request_hash!==fingerprint)conflict();return {replay:receipt(prior)}}
    if(db.prepare('SELECT 1 FROM external_ledger WHERE request_hash=?').get(fingerprint))invalid('quoteToken');
    const q=decodeToken(x.quoteToken),now=clock(),cfg=state();if(q.expiresAt<now.getTime()||q.month!==cfg.month||q.provider!==cfg.provider||q.model!==cfg.model||q.priceVersion!==priceVersion||JSON.stringify(select(q))!==JSON.stringify(select(x)))invalid('quoteToken');
    const {m,reserveMicros}=checkQuote(cfg,{...x,revision:q.revision},now);if(reserveMicros!==q.reserveMicros)invalid('quoteToken');db.prepare("INSERT INTO external_ledger(operation_id,request_hash,provider,model,price_version,month,segment,kind,topic,created_at,reserve_micros,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')").run(id,fingerprint,m.provider,m.id,priceVersion,cfg.month,x.segment,x.kind,x.topic,now.toISOString(),reserveMicros);
    return {m,reserveMicros}});
   if(reserved.replay)return reserved.replay;
   // A reservation is committed before any invocation. The bundled application has
   // only the contract fixture transport and a synthetic key, never network or vault credentials.
   try{const out=await transport.generate(reserved.m,select(x),fixtureKey),estimated=usageCost(reserved.m,{input:out.input,output:out.output});if(typeof out.text!=='string'||!out.text.trim()||out.text.length>1400||out.text.includes(fixtureKey)||estimated>reserved.reserveMicros)throw Error('provider_uncertain');
    return runTransaction(db,()=>{const result=db.prepare("UPDATE external_ledger SET status='completed',estimated_micros=?,input_tokens=?,output_tokens=?,result_text=? WHERE operation_id=? AND status='pending'").run(estimated,out.input,out.output,out.text,id);if(result.changes!==1)conflict();return receipt(getRow(id))});
   }catch{try{return runTransaction(db,()=>{db.prepare("UPDATE external_ledger SET status='uncertain' WHERE operation_id=? AND status='pending'").run(id);return receipt(getRow(id))})}catch{throw Error('storage_unavailable')}}
  }
  invalid('action')
 }
 return {handle,close(){signer.fill(0);db.close()}}
}
