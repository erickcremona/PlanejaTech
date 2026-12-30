import {openChoice,chooseProfile,setConsent,prepareChoice} from './ec05-export-choice.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX=192*1024,MAX_NODES=20000;
function canonicalDraft(value){
 let nodes=0,units=0;const visiting=new Set();const add=s=>{units+=s.length;if(units>MAX)throw Error();return s;};
 function encode(v,depth){
  if(++nodes>MAX_NODES||depth>30)throw Error();
  if(v===null)return add('null');if(typeof v==='boolean')return add(String(v));
  if(typeof v==='number'&&Number.isFinite(v))return add(JSON.stringify(v));
  if(typeof v==='string'){if(!v.isWellFormed()||v.length>MAX)throw Error();return add(JSON.stringify(v));}
  if(!v||typeof v!=='object'||visiting.has(v))throw Error();
  const proto=Object.getPrototypeOf(v),ds=Object.getOwnPropertyDescriptors(v),keys=Reflect.ownKeys(ds);
  if(keys.some(k=>typeof k!=='string'))throw Error();visiting.add(v);
  let out;
  if(Array.isArray(v)){
   if(proto!==Array.prototype||v.length>MAX_NODES||keys.length!==v.length+1)throw Error();
   const parts=[];for(let i=0;i<v.length;i++){const d=ds[String(i)];if(!d||!('value'in d)||!d.enumerable)throw Error();parts.push(encode(d.value,depth+1));}
   out=add('[')+parts.join(add(','))+add(']');
  }else{
   if(proto!==Object.prototype&&proto!==null)throw Error();const parts=[];
   for(const k of keys.sort()){const d=ds[k];if(!('value'in d)||!d.enumerable||!k.isWellFormed()||k.length>MAX)throw Error();parts.push(add(JSON.stringify(k))+add(':')+encode(d.value,depth+1));}
   out=add('{')+parts.join(add(','))+add('}');
  }
  visiting.delete(v);return out;
 }
 const out=encode(value,0);if(new TextEncoder().encode(out).length>MAX)throw Error();return out;
}
function fingerprint(c){try{
 const p=c?.saved;if(typeof p?.id!=='string'||!UUID.test(p.id)||!openChoice(c))return null;
 const d=p.draft;
 if((Object.hasOwn(d,'notes')&&typeof d.notes!=='string')||(Object.hasOwn(d,'materials')&&!Array.isArray(d.materials)))return null;
 const exact=canonicalDraft(d);
 // StudioPage adds only these two editor defaults to historical DTOs.
 const expectedEditor={...d,materials:d.materials??[],notes:d.notes??''};
 if(canonicalDraft(expectedEditor)!==canonicalDraft(c.draft))return null;
 return JSON.stringify([p.id,p.revision,exact]);
}catch{return null;}}
function exactManifest(v){try{
 if(!v||typeof v!=='object'||Object.getPrototypeOf(v)!==Object.prototype)return null;
 const ds=Object.getOwnPropertyDescriptors(v),keys=Reflect.ownKeys(ds);
 if(keys.length!==5||keys.some(k=>typeof k!=='string'||!['id','format','bytes','sha256','status'].includes(k)||!('value'in ds[k])||!ds[k].enumerable))return null;
 const m=Object.fromEntries(keys.map(k=>[k,ds[k].value]));
 if(typeof m.id!=='string'||!UUID.test(m.id)||m.format!=='pptx'||m.status!=='ready'||!Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>64*1024*1024||typeof m.sha256!=='string'||!/^[0-9a-f]{64}$/.test(m.sha256))return null;
 return Object.freeze(m);
}catch{return null;}}
const response=status=>Object.freeze({status});
export function createPreparationController({nextId,send}){
 if(typeof nextId!=='function'||typeof send!=='function')throw Error('adapter required');
 let phase='idle',modal=null,state=null,initial=null,manifest=null,preparedContext=null,preparedOwnerId=null,pendingOperationId=null;const used=new Set(),listeners=new Set();
 function setPhase(next){if(phase===next)return;phase=next;for(const cb of [...listeners]){try{cb();}catch{}}}
 function active(ref){return phase==='choosing'&&ref===modal&&modal!==null;}
 function forget(){modal=null;state=null;initial=null;}
 function clear(){forget();setPhase('idle');}
 return Object.freeze({
  status:()=>phase,
  subscribe(cb){if(typeof cb!=='function')throw Error('listener required');listeners.add(cb);return ()=>listeners.delete(cb);},
  canConfirm(ref,c){return active(ref)&&fingerprint(c)===initial&&Boolean(prepareChoice(state,c,'local-preflight'));},
  preparedFor(c){return phase==='prepared'&&preparedContext===fingerprint(c)?manifest:null;},
  ownsPrepared(c){return phase==='prepared'&&typeof c?.saved?.id==='string'&&c.saved.id===preparedOwnerId;},
  dismissOwner(c){if(phase!=='prepared'||c?.saved?.id!==preparedOwnerId)return false;manifest=null;preparedContext=null;preparedOwnerId=null;clear();return true;},
  uncertainOperationId:()=>phase==='uncertain'?pendingOperationId:null,
  open(c){if(phase!=='idle'&&phase!=='choosing')return null;clear();const fp=fingerprint(c),s=openChoice(c);if(!fp||!s)return null;modal=Object.freeze({});state=s;initial=fp;setPhase('choosing');return modal;},
  choose(ref,p){if(!active(ref))return null;state=chooseProfile(state,p);return state;},
  consent(ref,k,v){if(!active(ref))return null;state=setConsent(state,k,v);return state;},
  cancel(ref){if(!active(ref))return false;clear();return true;},
  async confirm(ref,c){
   if(!active(ref))return response('blocked');const fp=fingerprint(c);
   if(!fp||fp!==initial){clear();return response('blocked');}
   const selected=state;if(!prepareChoice(selected,c,'local-preflight'))return response('blocked');
   // Synchronous before ID allocation, adapter invocation, or any await.
   forget();setPhase('preparing');let operationId;
   try{if(used.size>=1000){clear();return response('blocked');}operationId=nextId();}catch{clear();return response('blocked');}
   if(typeof operationId!=='string'||!UUID.test(operationId)||used.has(operationId)||fingerprint(c)!==fp){clear();return response('blocked');}
   const payload=prepareChoice(selected,c,operationId);if(!payload){clear();return response('blocked');}used.add(operationId);pendingOperationId=operationId;
   try{const m=exactManifest(await send(payload));if(!m){setPhase('uncertain');return response('uncertain');}manifest=m;preparedContext=fp;preparedOwnerId=payload.projectId;pendingOperationId=null;setPhase('prepared');return Object.freeze({status:'prepared',manifest:m});}
   catch{setPhase('uncertain');return response('uncertain');}
  },
  dismissPrepared(ref){if(phase!=='prepared'||!manifest||ref!==manifest)return false;manifest=null;preparedContext=null;preparedOwnerId=null;clear();return true;}
 });
}

// Disposable durable-intent UI lab only. The existing legacy prototype and its
// tests remain unchanged above. No external reader/native qualification.
function durableSlot(value){
 try{
  const object=value&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype;
  if(!object||!Number.isSafeInteger(value.generation)||value.generation<0)return null;
  const keys=Object.keys(value).sort().join(',');
  if(value.status==='empty')return keys==='generation,status'?Object.freeze({...value}):null;
  if(!['reserved','ready'].includes(value.status)||typeof value.intentId!=='string'||!UUID.test(value.intentId)||typeof value.projectId!=='string'||!UUID.test(value.projectId)||!Number.isSafeInteger(value.revision)||value.revision<1||typeof value.current!=='boolean')return null;
  if(!value.current){if(keys!=='choice,current,generation,intentId,projectId,revision,status')return null;return Object.freeze({status:value.status,generation:value.generation,intentId:value.intentId,projectId:value.projectId,revision:value.revision,current:false});}
  const ch=value.choice;
  if(!ch||Object.getPrototypeOf(ch)!==Object.prototype||ch.format!=='pptx'||ch.readerProfile!=='libreoffice-compatible'||Object.keys(ch).some(k=>!['format','readerProfile','videoOmission','omitPerSlideAudioConfirmed'].includes(k))||['videoOmission','omitPerSlideAudioConfirmed'].some(k=>Object.hasOwn(ch,k)&&ch[k]!==true))return null;
  const wanted=['choice','current','generation','intentId','projectId','revision','status'];if(value.status==='ready'&&value.current)wanted.push('manifest');
  if(keys!==wanted.sort().join(','))return null;
  const m=value.status==='ready'&&value.current?exactManifest(value.manifest):null;if(value.status==='ready'&&value.current&&!m)return null;
  return Object.freeze({...value,choice:Object.freeze({...ch}),...(m?{manifest:m}:{})});
 }catch{return null;}
}
export function createDurablePreparationController({nextId,advisory}){
 if(typeof nextId!=='function'||!advisory||!['read','mark','clear'].every(k=>typeof advisory[k]==='function'))throw Error('adapter required');
 let slot=null,modal=null,choice=null,initial=null,running=false,uncertain=false,epoch=0,clearedGeneration=null,lifecycle=0;
 let view=Object.freeze({phase:'loading',slot:null});const listeners=new Set();
 function emit(phase){view=Object.freeze({phase,slot});for(const cb of [...listeners])try{cb()}catch{}}
 function clearChoice(){modal=null;choice=null;initial=null;}
 function owner(c){return slot&&slot.status!=='empty'&&c?.saved?.id===slot.projectId}
 function current(c){return owner(c)&&slot.current&&c.saved.revision===slot.revision&&Boolean(fingerprint(c));}
 function phaseFor(s){return s.status==='empty'?(uncertain||clearedGeneration!==s.generation?'fence-needed':'idle'):s.status==='ready'?'prepared':'reserved';}
 function accept(s){slot=s;if(s.status!=='empty'){clearedGeneration=null;uncertain=false;advisory.clear();}emit(phaseFor(s));}
 function bind(s,q,wanted){return s&&s.status===wanted&&s.intentId===q.intentId&&s.generation===q.expectedGeneration&&s.projectId===q.projectId&&s.revision===q.expectedRevision&&s.current;}
 function choiceMatches(s,q){return s.choice.format===q.format&&s.choice.readerProfile===q.readerProfile&&['videoOmission','omitPerSlideAudioConfirmed'].every(k=>Object.hasOwn(s.choice,k)===Object.hasOwn(q,k)&&s.choice[k]===q[k]);}
 function identity(s){return {intentId:s.intentId,expectedGeneration:s.generation};}
 async function refresh(send){if(running||view.phase==='choosing')return;const n=++epoch;emit('loading');try{const hint=advisory.read();const s=durableSlot(await send({action:'presentationIntentStatus'}));if(n!==epoch)return;if(!s)throw Error();uncertain=uncertain||hint;accept(s);}catch{if(n===epoch){slot=null;emit('status-blocked');}}}
 async function run(send,phase,fn,guard=()=>true){if(running||!guard())return response('blocked');const l=lifecycle;const valid=()=>l===lifecycle&&guard();running=true;++epoch;emit(phase);try{advisory.mark();const s=await fn(valid);if(!s||!valid())throw Error();advisory.clear();uncertain=false;if(s.status==='empty')clearedGeneration=s.generation;accept(s);return response(s.status==='ready'?'prepared':s.status);}catch{uncertain=true;slot=null;emit('uncertain');return response('uncertain');}finally{running=false;}}
 return Object.freeze({
  snapshot:()=>view,revoke(){++lifecycle;++epoch;clearedGeneration=null;slot=null;clearChoice();emit('status-blocked');},subscribe(cb){listeners.add(cb);return ()=>listeners.delete(cb);},refresh,
  canConfirm(ref,c){return view.phase==='choosing'&&ref===modal&&fingerprint(c)===initial&&Boolean(prepareChoice(choice,c,'local-preflight'));},
  open(c){if(view.phase!=='idle'||slot?.status!=='empty')return null;const fp=fingerprint(c),s=openChoice(c);if(!fp||!s)return null;modal=Object.freeze({});choice=s;initial=fp;emit('choosing');return modal;},
  choose(ref,p){if(view.phase!=='choosing'||ref!==modal)return null;choice=chooseProfile(choice,p);return choice;},
  consent(ref,k,v){if(view.phase!=='choosing'||ref!==modal)return null;choice=setConsent(choice,k,v);return choice;},
  cancel(ref){if(view.phase!=='choosing'||ref!==modal)return false;clearChoice();emit('idle');return true;},
  async confirm(ref,c,send,guard=()=>true){
   if(view.phase!=='choosing'||ref!==modal||fingerprint(c)!==initial)return response('blocked');
   const op=nextId(),p=prepareChoice(choice,c,op);if(!p||!UUID.test(op)||slot?.status!=='empty')return response('blocked');
   const {action,operationId,...fields}=p,q={action:'reservePresentationIntent',intentId:operationId,expectedGeneration:slot.generation,...fields};clearChoice();
   return run(send,'preparing',async valid=>{const r=durableSlot(await send(q));if(!valid()||!bind(r,q,'reserved')||!choiceMatches(r,q))throw Error();const s=durableSlot(await send({action:'prepareReservedPresentation',...identity(r)}));if(!bind(s,q,'ready')||!choiceMatches(s,q))throw Error();return s;},guard);
  },
  preparedFor(c){return view.phase==='prepared'&&current(c)?Object.freeze({manifest:slot.manifest,transportIntent:Object.freeze({...identity(slot),projectId:slot.projectId,expectedRevision:slot.revision,...slot.choice})}):null;},
  owns(c){return Boolean(owner(c));},
  canContinue(c){return view.phase==='reserved'&&Boolean(current(c));},
  async continue(c,send,guard=()=>true){if(view.phase!=='reserved'||!current(c))return response('blocked');const old=slot,q={intentId:old.intentId,expectedGeneration:old.generation,projectId:old.projectId,expectedRevision:old.revision,...old.choice};
   return run(send,'preparing',async()=>{const s=durableSlot(await send({action:'prepareReservedPresentation',...identity(old)}));if(!bind(s,q,'ready')||!choiceMatches(s,q))throw Error();return s;},guard);},
  async close(c,send,guard=()=>true){if(!['reserved','prepared'].includes(view.phase)||!owner(c))return response('blocked');const old=slot;return run(send,'preparing',async()=>{const s=durableSlot(await send({action:'closePresentationIntent',...identity(old),confirmed:true}));if(!s||s.status!=='empty'||s.generation!==old.generation+1)throw Error();return s;},guard);},
  async fence(send,guard=()=>true){if(view.phase!=='fence-needed'||slot?.status!=='empty')return response('blocked');const old=slot;return run(send,'preparing',async()=>{const s=durableSlot(await send({action:'fenceEmptyPresentationIntent',expectedGeneration:old.generation,confirmed:true}));if(!s||s.status!=='empty'||s.generation!==old.generation+1)throw Error();return s;},guard);}
 });
}
