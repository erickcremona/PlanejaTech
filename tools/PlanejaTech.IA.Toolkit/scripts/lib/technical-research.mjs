import { readFileSync, lstatSync, existsSync, openSync, readSync, fstatSync, closeSync, constants } from 'node:fs';
import { digest, contextHash, inspectPreparation, meaningful } from './domain-specialist.mjs';
import { validateContract } from './contracts.mjs';
import { assertSanitized, contained, assertNoLinks } from './paths.mjs';
import { publicHttps, consult, httpsRequest, inspectReceipts } from './domain-research.mjs';

const maxDocument=128*1024;
const mode='supplemental-v1';
const transportFingerprint=()=>hash(['domain-research.mjs','secret-patterns.mjs','technical-research.mjs'].map(name=>digest(readFileSync(new URL(name,import.meta.url)))));
const hash=value=>digest(JSON.stringify(value));
const goodHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const dateValid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value&&value<=new Date().toISOString().slice(0,10);
export const technicalResearchHash=hash;
export const technicalResearchPath=packet=>'references/technical-research/'+hash(packet)+'.json';
export const technologyBodyHash=({approval,...body})=>hash(body);
const encode=packet=>JSON.stringify(packet,null,2)+'\n';
export const technicalResearchText=encode;
function demand(condition,message){if(!condition)throw new Error('Pesquisa técnica: '+message);}
function canonicalTechnicalUrl(value){
 demand(typeof value==='string'&&!value.includes('\\'),'URL de fonte ambígua');
 const u=publicHttps(value);
 // RFC 3986: percent-encoded unreserved characters name the same resource.
 // Ambiguous encoded separators, controls and nested encoding fail closed.
 const raw=u.pathname+u.search;
 demand(!/%(?![a-f0-9]{2})/i.test(raw)&&!/%(?:0[0-9a-f]|1[0-9a-f]|7f|25|2f|5c|3f|23|26|3d|3b|2b)/i.test(raw),'URL de fonte com codificação ambígua');
 const normalized=raw.replace(/%([a-f0-9]{2})/gi,(_,h)=>{const c=String.fromCharCode(parseInt(h,16));return /[A-Za-z0-9._~-]/.test(c)?c:'%'+h.toUpperCase();});
 return u.origin+normalized;
}
function selectedUrls(decision){
 const selected=decision.options.find(o=>o.id===decision.selected_option);
 demand(selected,'seleção ausente');
 const urls=selected.source_urls.map(u=>canonicalTechnicalUrl(u));
 demand(new Set(urls).size===urls.length,'URL selecionada duplicada');
 const statuses=new Map();
 for(const source of decision.research){const u=canonicalTechnicalUrl(source.url);demand(!statuses.has(u),'URL de pesquisa duplicada');statuses.set(u,source.status);}
 demand(urls.every(u=>statuses.get(u)==='consulted'),'fonte selecionada não consultada');
 demand((selected.interface?.source_urls??[]).every(u=>urls.includes(canonicalTechnicalUrl(u))),'fonte de interface fora da seleção');
 return urls;
}
function precheck({context,preparation,decision,technicalResearch},requireReceipts=false){
 demand(technicalResearch,'comprovante de pesquisa técnica obrigatório');
 demand(decision?.research_mode===mode,'modo suplementar explícito obrigatório');
 demand(Buffer.byteLength(JSON.stringify(decision))<=maxDocument,'decisão acima de 128 KiB');
 validateContract('technology-decision',decision);
 assertSanitized(JSON.stringify(decision));
 demand(contextHash(context)===decision.context_sha256,'contexto da decisão divergente');
 inspectPreparation({context,preparation});
 inspectReceipts(preparation);
 demand(preparation.sources.length<=12,'preparação de domínio excede 12 fontes');
 demand(technicalResearch&&Buffer.byteLength(encode(technicalResearch))<=maxDocument,'comprovante obrigatório ou acima de 128 KiB');
 validateContract('technical-research',technicalResearch);
 meaningful(technicalResearch);assertSanitized(JSON.stringify(technicalResearch));
 demand(technicalResearch.context_sha256===decision.context_sha256&&technicalResearch.technology_sha256===technologyBodyHash(decision),'contexto ou decisão alterados; reavalie a preparação');
 const selected=selectedUrls(decision);
 const ids=new Set(), urls=new Map(), destinations=new Map();
 for(const [origin,packet] of [['domain',preparation],['technical',technicalResearch]]){
  for(const source of packet.sources){
   const u=canonicalTechnicalUrl(source.url);
   demand(!ids.has(source.id)&&!urls.has(u),'fonte ambígua ou duplicada entre preparações');
   ids.add(source.id);urls.set(u,{source,origin,packet});
   for(const destination of new Set([u,...(source.receipt?[canonicalTechnicalUrl(source.receipt.final_url)]:[])])){
    demand(!destinations.has(destination)||destinations.get(destination)===source.id,'fonte final ou inicial ambígua/duplicada');
    destinations.set(destination,source.id);
   }
   if(origin==='technical')demand(selected.includes(u)&&source.required,'fonte técnica extra ou não obrigatória');
  }
 }
 const own=new Set(technicalResearch.sources.map(s=>s.id));
 for(const item of [...technicalResearch.coverage,...technicalResearch.synthesis])demand(item.source_ids.every(id=>own.has(id))&&new Set(item.source_ids).size===item.source_ids.length,'cobertura ou síntese referencia fonte técnica inválida');
 for(const u of selected){
  const entry=urls.get(u);
  demand(entry?.source.required&&entry.packet.coverage.some(c=>c.source_ids.includes(entry.source.id)),'fonte selecionada sem cobertura obrigatória');
  if(entry.origin==='domain')demand(entry.source.receipt,'fonte do domínio sem comprovante');
 }
 if(requireReceipts)inspectReceipts(technicalResearch);
 return selected.map(u=>{const {source,origin}=urls.get(u);return {id:source.id,url:u,origin,receipt_sha256:source.receipt?hash(source.receipt):null};});
}
// Pure validation is usable with synthetic fixtures; it does not attest network or approval.
export function inspectTechnicalResearchDraft(args,{requireReceipts=false}={}){
 return {status:'structure_only',source_map:precheck(args,requireReceipts),business_authorized:false,network:'not_checked'};
}
// Snapshot caller-owned inputs before any asynchronous research. No mutable
// alias to a receipt, selected source, context or decision survives the boundary.
export function captureTechnicalResearchInputs({context,preparation,decision,technicalResearch}){
 return structuredClone({context,preparation,decision,technicalResearch});
}
function requireGuardedTransport(request){demand(request===undefined,'transporte técnico protegido obrigatório; injeção de request não permitida');}
export async function collectTechnicalResearch({context,preparation,decision,technicalResearch,request}){
 requireGuardedTransport(request);
 demand(decision?.approval?.status==='proposed','coleção requer decisão proposta');
 const args=captureTechnicalResearchInputs({context,preparation,decision,technicalResearch});
 precheck(args);
 const result=structuredClone(args.technicalResearch);delete result.verification;
 for(const source of result.sources){delete source.receipt;source.receipt=await consult(source,httpsRequest);}
 precheck({...args,technicalResearch:result},true);
 return result;
}
export async function revalidateTechnicalResearch({context,preparation,decision,technicalResearch,request}){
 requireGuardedTransport(request);
 demand(decision?.approval?.status==='proposed','revalidação para aceite requer decisão proposta');
 const args=captureTechnicalResearchInputs({context,preparation,decision,technicalResearch});
 const source_map=precheck(args,true);
 const collected=structuredClone(args.technicalResearch);delete collected.verification;
 const observations=[];
 for(const source of collected.sources){
  const receipt=await consult(source,httpsRequest);
  assertTechnicalReceiptMatch(source,receipt);
  observations.push({id:source.id,receipt});
 }
 const result={...collected,verification:{preparation_sha256:hash(collected),transport:'guarded-https-v1',transport_sha256:transportFingerprint(),revalidated_at:new Date().toISOString().slice(0,10),source_map,observations}};
 inspectTechnicalResearch({...args,technicalResearch:result});
 return result;
}
// Compare evidence bytes/target without asserting their provenance.
export function assertTechnicalReceiptMatch(source,receipt){
 inspectReceipts({sources:[{...source,receipt}],coverage:[],synthesis:[]});
 demand(receipt.final_url===source.receipt.final_url&&receipt.content_sha256===source.receipt.content_sha256&&receipt.bytes===source.receipt.bytes,'fonte '+source.id+' mudou; colete de novo e revise achados antes de pedir aceite');
}
export function inspectTechnicalResearchStructure(args){
 const {decision,technicalResearch}=args;
 demand(technicalResearch?.verification,'comprovante de revalidação obrigatório');
 const map=precheck(args,true);
 const {verification,...collected}=technicalResearch;
 demand(verification&&verification.preparation_sha256===hash(collected)&&goodHash(verification.transport_sha256)&&dateValid(verification.revalidated_at),'comprovante de revalidação ausente ou divergente');
 demand(JSON.stringify(verification.source_map)===JSON.stringify(map),'mapa de fontes e comprovantes alterados');
 demand(verification.observations.length===collected.sources.length,'revalidação incompleta');
 // Validate observation receipts with the same bounds and public-URL policy as collection.
 for(let i=0;i<collected.sources.length;i++){
  const source=collected.sources[i],observation=verification.observations[i];
  demand(observation.id===source.id,'identidade de revalidação divergente');
  inspectReceipts({sources:[{...source,receipt:observation.receipt}],coverage:[],synthesis:[]});
  const r=observation.receipt, prior=source.receipt;
  demand(r.final_url===prior.final_url&&r.content_sha256===prior.content_sha256&&r.bytes===prior.bytes&&r.accessed_at>=prior.accessed_at&&r.accessed_at<=verification.revalidated_at,'comprovante de revalidação divergente');
 }
 return {status:'structure_only',technical_research_sha256:hash(technicalResearch),technology_sha256:technicalResearch.technology_sha256,context_sha256:technicalResearch.context_sha256,source_map:map,transport:verification.transport,network:'not_checked_this_inspection',business_authorized:false};
}
export function inspectTechnicalResearch(args){
 const {decision,technicalResearch}=args;
 demand(technicalResearch?.verification,'comprovante de revalidação obrigatório');
 demand(technicalResearch.verification.transport==='guarded-https-v1'&&technicalResearch.verification.transport_sha256===transportFingerprint(),'transporte de pesquisa técnica não produtivo ou alterado');
 const checked=inspectTechnicalResearchStructure(args);
 if(decision.approval.status==='approved')demand(goodHash(decision.approval.technical_research_sha256)&&decision.approval.technical_research_sha256===checked.technical_research_sha256,'aceite não vincula o pacote técnico exato');
 return {...checked,status:'verified_record',authenticity:'local_record_not_authenticated'};
}
// Only canonical content-addressed records selected by active state may satisfy a persisted gate.
export function readActiveTechnicalResearch(repo,{state,watches=[]}={}){
 const read=(path,max=maxDocument)=>{const {bytes:b,value}=readTechnicalJson(contained(repo,path),max);watches.push([path,digest(b)]);return {b,value};};
 state??=read('references/project-state.json',256*1024).value;
 demand(goodHash(state.technical_research_sha256)&&state.technical_research_path==='references/technical-research/'+state.technical_research_sha256+'.json','vínculo de pesquisa técnica ativo ausente ou divergente');
 const {b,value}=read(state.technical_research_path);
 demand(hash(value)===state.technical_research_sha256&&b.equals(Buffer.from(encode(value))),'arquivo técnico ativo alterado');
 const specialist=read('references/domain-specialist.json').value;
 demand(specialist.preparation_path==='references/domain-preparation.json','preparação de domínio ativa divergente');
 const preparation=read(specialist.preparation_path).value;
 demand(hash(preparation)===specialist.preparation_sha256,'preparação de domínio ativa alterada');
 return {technicalResearch:value,preparation};
}
export function rejectStaleTechnicalState(repo,state){
 if(state===undefined){
  const path=contained(repo,'references/project-state.json');
  if(!existsSync(path))return;
  state=readTechnicalJson(path,256*1024).value;
 }
 demand(!Object.hasOwn(state,'technical_research_path')&&!Object.hasOwn(state,'technical_research_sha256'),'estado suplementar exige reconciliação explícita; não usar fluxo legado');
}

export async function verifyTechnicalResearchOnline({context,preparation,decision,technicalResearch,request}){
 requireGuardedTransport(request);
 const args=captureTechnicalResearchInputs({context,preparation,decision,technicalResearch});
 const checked=inspectTechnicalResearch(args);
 for(const source of args.technicalResearch.sources){
  const receipt=await consult(source,httpsRequest);
  assertTechnicalReceiptMatch(source,receipt);
 }
 return {status:'verified_online',technical_research_sha256:checked.technical_research_sha256};
}

export function readTechnicalFileSnapshot(path,max=maxDocument){
 if(typeof path!=='string'||!path)throw new Error('Pesquisa técnica: documento obrigatório');
 assertNoLinks(path);
 demand(existsSync(path),'arquivo de pesquisa técnica ausente');
 const old=lstatSync(path),same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
 demand(old.isFile()&&old.nlink===1&&old.size>0&&old.size<=max,'arquivo inválido ou acima do limite');
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
   const opened=fstatSync(fd);demand(opened.isFile()&&same(old,opened),'arquivo alterado');
   const bytes=Buffer.alloc(opened.size);for(let pos=0;pos<bytes.length;){const count=readSync(fd,bytes,pos,bytes.length-pos,pos);demand(count>0,'arquivo truncado');pos+=count;}
   demand(readSync(fd,Buffer.alloc(1),0,1,bytes.length)===0&&same(opened,fstatSync(fd)),'arquivo alterado');
   assertNoLinks(path);demand(same(opened,lstatSync(path)),'arquivo alterado');
   return {bytes,identity:{dev:opened.dev,ino:opened.ino,nlink:opened.nlink,size:opened.size,mtimeMs:opened.mtimeMs,ctimeMs:opened.ctimeMs}};
 }finally{closeSync(fd);}
}

export function readTechnicalFile(path,max=maxDocument){return readTechnicalFileSnapshot(path,max).bytes;}
export function readTechnicalJson(path,max=maxDocument){const bytes=readTechnicalFile(path,max);return {bytes,value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};}
