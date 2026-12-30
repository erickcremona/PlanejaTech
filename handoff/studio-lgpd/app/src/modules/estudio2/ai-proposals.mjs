import {randomUUID,randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {openDatabase,studioMigrations,runTransaction} from '../../runtime/database.mjs';
import {invalid,shape,uuid,assertRevision,conflict,readTx,integer} from '../acompanhamento/common.mjs';
import {modelFor,quoteCost,usageCost,priceVersion,priceValidUntil} from '../assistente-externo/catalog.mjs';
import {validateDraft} from './validate.mjs';
import {studioMutation} from './operations.mjs';
import {saveStudioDraft} from './store.mjs';
import {openMediaStore} from './assets.mjs';
import {creativeCatalogFields,creativePrivacyPolicy,creativeFreeTextPolicy} from '../privacidade/creative-catalog.mjs';
import {screenCreativeFreeFields} from '../privacidade/creative-free-text.mjs';
const types=new Set(['character','scene','slide','ideas','materials','image','speech','music','video']);
const textTypes=new Set(['character','scene','slide','ideas','materials']);
const hash=x=>createHash('sha256').update(x).digest('hex');
const month=d=>d.toISOString().slice(0,7);
const text=(v,n,required=true)=>{if(typeof v!=='string'||!v.isWellFormed()||[...v].length>n||v!==v.trim().normalize('NFC')||required&&!v)invalid('description');return v};
function neutral(value,max=400){const s=text(value,max);if(/(?:@|https?:|data:|\b(?:cpf|rg|matr[ií]cula|telefone|e-mail|alun[oa]|student|enrollment)\b|\+?\d[\d(). -]{7,}\d)/iu.test(s))invalid('personal_data');return s;}
const caps=(state)=>Object.fromEntries(['text','image','speech','music','video'].map(x=>[x,{available:state.generationAvailable&&(x==='text'&&state.capabilities?.text===true||x==='image'&&state.imageFixture)}]));
const defaultTransport={async generate(model,input){return {kind:'text',description:input.description,alternative:input.variant===0?'Primeira perspectiva: observe as cores e imagine uma história.':'Perspectiva '+(input.variant+1)+': explore novas combinações de papel e compartilhe uma ideia.',input:200,output:100}}};
export function openCreativeAssistant(dir,{connection,transport=defaultTransport,clock=()=>new Date()}={}){
 const db=openDatabase(dir,{migrations:studioMigrations}),signer=randomBytes(32),mutate=studioMutation(db);
 let closed=false;
 const config=()=>db.prepare('SELECT revision,enabled,provider,model,budget_micros AS budgetMicros FROM external_config WHERE singleton=1').get()??{revision:0,enabled:0,provider:'',model:'',budgetMicros:0};
 function state(){
  const c=config(),now=clock(),m=month(now);
  const spentMicros=db.prepare("SELECT coalesce(sum(estimated_micros),0) n FROM external_ledger WHERE month=? AND status='completed'").get(m).n;
  const pendingMicros=db.prepare("SELECT coalesce(sum(reserve_micros),0) n FROM external_ledger WHERE status IN('pending','uncertain')").get().n;
  const selected=connection?connection():{mode:'contract_test',provider:c.provider,model:c.model,enabled:!!c.enabled,capabilities:{text:true},generationAvailable:!!c.enabled,lifecycle:'active'};
  // Host injection is a trusted diagnostic seam. No renderer action can select it.
  const safe={mode:selected.mode,provider:selected.provider,model:selected.model,enabled:selected.enabled===true,generationAvailable:selected.generationAvailable===true,lifecycle:selected.lifecycle,credits:selected.credits,capabilities:selected.capabilities,accountId:selected.accountId??null};
  const executable=safe.enabled&&safe.generationAvailable&&safe.lifecycle==='active'&&safe.capabilities?.text===true&&(safe.mode==='contract_test'||safe.mode==='plan'&&safe.credits==='available');
  const imageFixture=!!(connection&&transport!==defaultTransport&&safe.mode==='contract_test'&&safe.capabilities?.image===true);
  const planPending=db.prepare("SELECT count(*) n FROM studio_ai_proposals WHERE status IN('pending','uncertain')").get().n;
  return {...safe,imageFixture,planPending,generationAvailable:!!executable,revision:c.revision,month:m,budgetMicros:c.budgetMicros,spentMicros,pendingMicros,priceVersion,priceValidUntil};
 }
 function model(s){try{return modelFor(s.provider,s.model)}catch{invalid('model')}}
 function cost(s){if(!s.generationAvailable||s.pendingMicros>0||s.planPending>0)invalid('enabled');if(s.mode==='plan')return 0;
  let n;try{n=quoteCost(model(s),clock())}catch{invalid('price')}
  if(s.spentMicros+n>s.budgetMicros)invalid('budget');return n;
 }
 function identity(s){return hash(JSON.stringify([s.mode,s.provider,s.model,s.revision,s.month,s.lifecycle,s.credits??null,s.accountId,s.priceVersion,s.generationAvailable,s.imageFixture]));}
 function project(id){const r=db.prepare('SELECT * FROM studio_projects WHERE id=?').get(uuid(id,'projectId'));if(!r)invalid('projectId');return {id:r.id,revision:r.revision,reviewed:r.checked_revision===r.revision,draft:JSON.parse(r.payload_json)};}
 function proposal(id){const r=db.prepare('SELECT * FROM studio_ai_proposals WHERE id=?').get(uuid(id,'proposalId'));if(!r)invalid('proposalId');return r;}
 function present(r){const q=JSON.parse(r.request_json);return {id:r.id,revision:r.revision,status:r.status==='pending'?'uncertain':r.status,approvedCharacterId:q.approvedCharacterId,proposal:r.proposal_json?JSON.parse(r.proposal_json):null,projectId:r.project_id,projectRevision:r.project_revision}}
 function token(q){const body=Buffer.from(JSON.stringify(q)).toString('base64url');return body+'.'+createHmac('sha256',signer).update(body).digest('base64url')}
 function decode(v){if(typeof v!=='string'||v.length>4096||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]{43}$/.test(v))invalid('authorizationId');const [a,b]=v.split('.'),sig=createHmac('sha256',signer).update(a).digest();const raw=Buffer.from(b,'base64url');if(raw.toString('base64url')!==b||!timingSafeEqual(raw,sig))invalid('authorizationId');let q;try{q=JSON.parse(Buffer.from(a,'base64url'))}catch{invalid('authorizationId')}return q}
 function verifyCharacter(q,p){const c=q.approvedCharacterId===null?null:p.draft.characters.find(c=>c.id===q.approvedCharacterId);if(q.approvedCharacterId!==null&&(!c||c.revision!==q.characterRevision))conflict()}
 function safeOnlineFields(themeKey,styleKey){try{return creativeCatalogFields(themeKey,styleKey)}catch{invalid('privacy_catalog')}}
 function freeFields(description,style){try{return screenCreativeFreeFields(db,description,style)}catch{invalid('personal_data')}}
 function onlineFields(q){
  if(q.privacyPolicy===creativeFreeTextPolicy)return freeFields(q.description,q.style);
  if(q.privacyPolicy===creativePrivacyPolicy)return safeOnlineFields(q.themeKey,q.styleKey);
  invalid('privacy_confirmation');
 }
 function prepare(x){
  shape(x,['action','projectId','expectedRevision','type','description','style','approvedCharacterId','previousProposalId','inputMode']);
  const s=state();
  if(!types.has(x.type)||!textTypes.has(x.type)&&!(x.type==='image'&&s.imageFixture))invalid('capability');
  const online=s.mode==='plan',free=x.inputMode==='free';
  if(x.inputMode!==undefined&&!free||free&&!online)invalid('inputMode');
  const safe=online?(free?freeFields(x.description,x.style):safeOnlineFields(x.description,x.style)):null;
  const desc=online?safe.description:neutral(x.description),style=online?safe.style:neutral(x.style??'Estilo livre',120),p=project(x.projectId);
  assertRevision(p,x.expectedRevision);
  const approvedCharacterId=x.approvedCharacterId===null?null:uuid(x.approvedCharacterId,'characterId');
  const c=approvedCharacterId?p.draft.characters.find(c=>c.id===approvedCharacterId):null;if(approvedCharacterId&&!c)invalid('characterId');
  const old=x.previousProposalId===undefined?null:proposal(x.previousProposalId);if(old&&(old.project_id!==p.id||old.project_revision!==p.revision||old.status!=='proposed'||JSON.parse(old.request_json).type!==x.type))conflict();
  const reserveMicros=cost(s),q={projectId:p.id,projectRevision:p.revision,type:x.type,description:desc,style,approvedCharacterId,characterRevision:c?.revision??null,previousProposalId:old?.id??null,variant:old?JSON.parse(old.request_json).variant+1:0,identity:identity(s),mode:s.mode,reserveMicros,expiresAt:clock().getTime()+300000,nonce:randomUUID(),...(online?(free?{privacyPolicy:creativeFreeTextPolicy}:{privacyPolicy:creativePrivacyPolicy,themeKey:x.description,styleKey:x.style}):{})};
  return {authorizationId:token(q),mode:s.mode,provider:s.provider,model:s.model,reserveMicros,currency:'USD',prompt:JSON.stringify({type:q.type,description:desc,style,variant:q.variant}),expiresAt:q.expiresAt,credits:s.credits??null,...(online?{privacyPolicy:q.privacyPolicy}:{})};
 }
 async function request(x){
  shape(x,['action','operationId','authorizationId','confirmed','creditsConfirmed','privacyConfirmed']);if(x.confirmed!==true)invalid('confirmed');
  if(typeof x.authorizationId!=='string'||x.authorizationId.length>4096)invalid('authorizationId');
  const id=uuid(x.operationId,'operationId'),f=hash(x.authorizationId);
  const reserved=runTransaction(db,()=>{
   const old=db.prepare('SELECT * FROM studio_ai_proposals WHERE id=?').get(id);if(old){if(old.request_hash!==f||((JSON.parse(old.request_json).mode==='plan')!==(x.creditsConfirmed===true))||JSON.parse(old.request_json).mode==='plan'&&x.privacyConfirmed!==true)conflict();return {replay:present(old)}}
   const q=decode(x.authorizationId);const s=state();if(q.expiresAt<clock().getTime()||q.identity!==identity(s)||q.reserveMicros!==cost(s)||(s.mode==='plan')!==(x.creditsConfirmed===true))invalid('authorizationId');
   if(s.mode!=='contract_test'&&s.mode!=='plan')invalid('mode');
   if(s.mode==='plan'){
    if(x.privacyConfirmed!==true)invalid('privacy_confirmation');
    const safe=onlineFields(q);
    if(safe.description!==q.description||safe.style!==q.style)invalid('privacy_confirmation');
   }
   const p=project(q.projectId);assertRevision(p,q.projectRevision);verifyCharacter(q,p);
   if(db.prepare('SELECT 1 FROM studio_ai_proposals WHERE request_hash=?').get(f))invalid('authorizationId');
   if(db.prepare('SELECT count(*) n FROM studio_ai_proposals').get().n>=5000)invalid('proposalQuota');
   db.prepare('INSERT INTO studio_ai_proposals VALUES(?,?,?,1,\'pending\',?,NULL,?,?)').run(id,p.id,p.revision,f,JSON.stringify(q),clock().toISOString());
   if(s.mode==='contract_test')db.prepare("INSERT INTO external_ledger(operation_id,request_hash,provider,model,price_version,month,segment,kind,topic,created_at,reserve_micros,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')").run(id,f,s.provider,s.model,priceVersion,s.month,'estudio2',q.type,hash(q.description),clock().toISOString(),q.reserveMicros);
   return {q,s};
  });
  if(reserved.replay)return reserved.replay;
  const {q,s}=reserved;try{
   // Already validated against the exact current roster inside the synchronous reservation transaction.
   const fields={description:q.description,style:q.style};
   const input={type:q.type,...fields,variant:q.variant};
   const result=await transport.generate(s.mode==='contract_test'?model(s):{provider:s.provider,id:s.model},input);
   const estimated=s.mode==='contract_test'?usageCost(model(s),{input:result.input,output:result.output}):0;if(estimated>q.reserveMicros)invalid('cost');
   let data;
   if(q.type==='image'&&s.imageFixture){
    if(result?.kind!=='image'||result.mime!=='image/png'||typeof result.data!=='string'||result.data.length>12*1024*1024)invalid('media');
    const bytes=Buffer.from(result.data,'base64');if(!bytes.length||bytes.toString('base64')!==result.data||bytes.length>8*1024*1024)invalid('media');
    const media=openMediaStore(dir);let asset;try{
     asset=media.handle({action:'begin',operationId:randomUUID(),projectId:q.projectId,kind:'image',mime:'image/png',bytes:bytes.length,sha256:hash(bytes),authorization:'original',provenance:'Fixture visual simulada de contrato — não conteúdo de provedor real'});
     for(let offset=0;offset<bytes.length;offset+=262144)media.handle({action:'append',assetId:asset.id,offset,data:bytes.subarray(offset,offset+262144).toString('base64')});
     asset=media.handle({action:'complete',assetId:asset.id});
     data={name:[...q.description].slice(0,80).join(''),description:q.description,style:q.style,mime:'image/png',sha256:asset.sha256,assetId:asset.id};
    }catch(error){if(asset?.status==='uploading')try{media.handle({action:'abort',assetId:asset.id})}catch{}throw error;}finally{media.close()}
   }else{
    if(result?.kind!=='text'||q.type==='image')invalid('capability');
    const desc=text(result.description,400),alt=text(result.alternative??'',180,false);
    data={name:[...desc].slice(0,80).join(''),description:[...([desc,alt].filter(Boolean).join(' — '))].slice(0,600).join(''),style:q.style};
   }

   return runTransaction(db,()=>{
    db.prepare("UPDATE studio_ai_proposals SET status='proposed',proposal_json=? WHERE id=? AND status='pending'").run(JSON.stringify(data),id);
    if(s.mode==='contract_test')db.prepare("UPDATE external_ledger SET status='completed',estimated_micros=?,input_tokens=?,output_tokens=? WHERE operation_id=? AND status='pending'").run(estimated,result.input,result.output,id);
    return present(proposal(id));
   });
  }catch(e){return runTransaction(db,()=>{const terminal=s.mode==='plan'&&e?.code==='credits_exhausted'?'credits_exhausted':'uncertain';db.prepare("UPDATE studio_ai_proposals SET status=? WHERE id=? AND status='pending'").run(terminal,id);if(s.mode==='contract_test')db.prepare("UPDATE external_ledger SET status='uncertain' WHERE operation_id=? AND status='pending'").run(id);return present(proposal(id));})}
 }
 function review(x,accept){
  shape(x,accept?['action','operationId','proposalId','expectedRevision','expectedProjectRevision','proposal']:['action','operationId','proposalId','expectedRevision']);
  return mutate('studio2.ai.'+x.action,x,()=>{
   const r=proposal(x.proposalId),q=JSON.parse(r.request_json);assertRevision(r,x.expectedRevision);if(r.status!=='proposed')conflict();
   if(!accept){db.prepare("UPDATE studio_ai_proposals SET status='rejected',revision=revision+1 WHERE id=?").run(r.id);return {value:present(proposal(r.id)),receipt:{id:r.id,revision:r.revision+1}}}
   const p=project(r.project_id);assertRevision(p,x.expectedProjectRevision);assertRevision(p,r.project_revision);verifyCharacter(q,p);
   // Never resolve a historical mixed presentation by inference. The
   // teacher must explicitly choose a single audio mode, save, then request
   // a new proposal for that changed revision.
   if(p.draft.kind==='slides'&&p.draft.tracks.length&&p.draft.slides.some(s=>s.audioAssetId))invalid('slideAudioMode');
   shape(x.proposal,q.type==='image'?['name','description','style','mime','sha256','assetId']:['name','description','style']);const name=text(x.proposal.name,80),description=text(x.proposal.description,600),style=text(x.proposal.style,120,false),draft=structuredClone(p.draft),char=q.approvedCharacterId;
   if(q.type==='image'){
    const original=JSON.parse(r.proposal_json);
    if(x.proposal.assetId!==original.assetId||x.proposal.sha256!==original.sha256||x.proposal.mime!==original.mime)invalid('asset');
    const asset=db.prepare("SELECT * FROM studio_assets WHERE id=? AND project_id=? AND status='ready' AND kind='image'").get(original.assetId,p.id);
    if(!asset||asset.sha256!==original.sha256||asset.mime!=='image/png')invalid('asset');
    draft.characters.push({id:randomUUID(),revision:1,name,description,style,approvedAssetId:asset.id});
   }else if(q.type==='character')draft.characters.push({id:randomUUID(),revision:1,name,description,style,approvedAssetId:null});
   else if(q.type==='scene')draft.scenes.push({id:randomUUID(),text:description,duration:6,background:'plain',characterVersionId:char,imageAssetId:null,motion:'still'});
   else if(q.type==='slide')draft.slides.push({id:randomUUID(),title:name,text:description,characterVersionId:char,imageAssetId:null,videoAssetId:null,audioAssetId:null});
   else draft.materials=[...(draft.materials??[]),{id:randomUUID(),kind:'story',title:name,text:description}];
   const saved=saveStudioDraft(db,p.id,p.revision+1,validateDraft(draft));
   db.prepare("UPDATE studio_ai_proposals SET status='accepted',revision=revision+1 WHERE id=?").run(r.id);
   return {value:{...present(proposal(r.id)),project:saved},receipt:{id:r.id,revision:r.revision+1,projectId:p.id,projectRevision:saved.revision}};
  },receipt=>{const r=proposal(receipt.id);assertRevision(r,receipt.revision);const out=present(r);if(receipt.projectId){const p=project(receipt.projectId);assertRevision(p,receipt.projectRevision);out.project=p}return out});
 }
 return {async handle(x){if(closed)invalid('closed');switch(x?.action){
 case 'inspect':shape(x,['action']);return readTx(db,()=>{const s=state();return {enabled:s.enabled,mode:s.mode,provider:s.provider,model:s.model,generationAvailable:s.generationAvailable,capabilities:caps(s),credits:s.credits??null,pendingMicros:s.pendingMicros,spentMicros:s.spentMicros,priceValidUntil:s.priceValidUntil}});
 case 'prepare':return readTx(db,()=>prepare(x));
 case 'request':return request(x);
 case 'reject':return review(x,false);
 case 'accept':return review(x,true);
 default:invalid('action');
 }},close(){if(!closed){closed=true;signer.fill(0);db.close()}}};
}
