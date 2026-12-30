// PROSPECTIVE Linux host lab only. New storage ownership requires approval.
// Append-only records, no persistent authorization, no deletion/repair.
import {constants as C,openSync,closeSync,fsyncSync,writeSync,readSync,lstatSync,fstatSync,mkdirSync,opendirSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const MAX_ATTEMPTS=128,MAX_BYTES=1024;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const SHA=/^[a-f0-9]{64}$/;
const name=/^([a-f0-9-]{36})\.(attempt|terminal)\.json$/;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const digest=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
const uid=()=>process.getuid();
const owner=(s,mode)=>s.uid===uid()&&(s.mode&0o777)===mode;
const utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const invalid=()=>{throw Error('native_journal_unavailable')};
const shapeAttempt=a=>exact(a,['schema','kind','operationId','scopeSha256','payloadSha256'])&&a.schema===1&&a.kind==='attempt'&&UUID.test(a.operationId)&&SHA.test(a.scopeSha256)&&SHA.test(a.payloadSha256);
const shapeTerminal=t=>exact(t,t?.state==='committed'?['schema','kind','operationId','attemptSha256','state','acceptedAt']:['schema','kind','operationId','attemptSha256','state'])&&t.schema===1&&t.kind==='terminal'&&UUID.test(t.operationId)&&SHA.test(t.attemptSha256)&&['committed','not_started','rolled_back'].includes(t.state)&&(t.state!=='committed'||utc(t.acceptedAt));
const verifyDir=p=>{const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||!owner(s,0o700)||realpathSync(p)!==p)invalid()};
const syncDir=p=>{verifyDir(p);const fd=openSync(p,C.O_RDONLY|C.O_DIRECTORY|C.O_NOFOLLOW);try{fsyncSync(fd)}finally{closeSync(fd)}};
export function openNativeAttemptJournal(dataDirectory,{binding=null,createBound=false,lockValid=null}={}){
 const dir=join(dataDirectory,'native-legal-attempts');let disabled=false;
 const manifest=binding===null?null:{schema:1,kind:'native-legal-journal-instance',instanceId:binding.instanceId,anchorSha256:binding.anchorSha256};
 const checkLock=()=>{if(binding!==null&&(typeof lockValid!=='function'||!lockValid()))invalid()};
 // Actual data path ownership was established before this composition.
 try{
  verifyDir(dataDirectory);checkLock();
  if(binding===null){
   try{mkdirSync(dir,{mode:0o700});syncDir(dir);syncDir(dataDirectory)}catch(e){if(e.code!=='EEXIST')throw e;verifyDir(dir)}
  }else{
   if(!UUID.test(binding.instanceId)||!SHA.test(binding.anchorSha256))invalid();
   if(createBound){mkdirSync(dir,{mode:0o700});syncDir(dir);syncDir(dataDirectory);persist('instance.json',manifest);}
   else verifyDir(dir);
   if(JSON.stringify(read(join(dir,'instance.json')))!==JSON.stringify(manifest))invalid();
  }
 }catch{disabled=true}
 function read(p){
  const fd=openSync(p,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
  try{const s=fstatSync(fd);if(!s.isFile()||s.nlink!==1||!owner(s,0o600)||s.size<2||s.size>MAX_BYTES)invalid();
   const buffer=Buffer.alloc(MAX_BYTES+1);let total=0;
   while(total<buffer.length){const n=readSync(fd,buffer,total,buffer.length-total,null);if(n===0)break;total+=n}
   if(total!==s.size||total>MAX_BYTES)invalid();
   const bytes=buffer.subarray(0,total),x=JSON.parse(bytes.toString('utf8'));if(!bytes.equals(Buffer.from(JSON.stringify(x)+'\n','utf8')))invalid();return x;
  }finally{closeSync(fd)}
 }
 function scan(){
  if(disabled)invalid();verifyDir(dir);checkLock();
  if(manifest&&JSON.stringify(read(join(dir,'instance.json')))!==JSON.stringify(manifest))invalid();
  const entries=[],d=opendirSync(dir,{bufferSize:16});
  try{for(let e;(e=d.readSync())!==null;){if(entries.length>=MAX_ATTEMPTS*2+(manifest?1:0))invalid();entries.push(e.name)}}finally{d.closeSync()}
  const attempts=new Map(),terminals=new Map();
  for(const n of entries){if(manifest&&n==='instance.json')continue;const m=name.exec(n);if(!m||!UUID.test(m[1]))invalid();const value=read(join(dir,n));
   if(m[2]==='attempt'){if(!shapeAttempt(value)||value.operationId!==m[1]||attempts.has(m[1]))invalid();attempts.set(m[1],value);}
   else{if(!shapeTerminal(value)||value.operationId!==m[1]||terminals.has(m[1]))invalid();terminals.set(m[1],value);}
  }
  if(attempts.size>MAX_ATTEMPTS)invalid();
  for(const [op,t] of terminals)if(!attempts.has(op)||t.attemptSha256!==digest(attempts.get(op)))invalid();
  const pending=[...attempts.values()].filter(a=>!terminals.has(a.operationId));if(pending.length>1)invalid();
  return {attempts,terminals,pending:pending[0]??null};
 }
 function persist(filename,value){
  verifyDir(dir);checkLock();const bytes=Buffer.from(JSON.stringify(value)+'\n','utf8');if(bytes.length>MAX_BYTES)invalid();
  const fd=openSync(join(dir,filename),C.O_WRONLY|C.O_CREAT|C.O_EXCL|C.O_NOFOLLOW,0o600);
  try{const s=fstatSync(fd);if(!s.isFile()||s.nlink!==1||!owner(s,0o600))invalid();let i=0;while(i<bytes.length){const n=writeSync(fd,bytes,i,bytes.length-i);if(n<1)invalid();i+=n}fsyncSync(fd)}finally{closeSync(fd)}
  syncDir(dir);
 }
 function status(){try{const x=scan();return {valid:true,pending:x.pending,full:x.attempts.size>=MAX_ATTEMPTS,closed:[...x.terminals].map(([op,terminal])=>({attempt:x.attempts.get(op),terminal}))}}catch{return {valid:false,pending:null,full:true}}}
 function admit(binding){
  const a={schema:1,kind:'attempt',operationId:binding.operation,scopeSha256:binding.releaseScope,payloadSha256:binding.payload};
  const x=scan();if(!shapeAttempt(a)||x.pending||x.attempts.has(a.operationId)||x.attempts.size>=MAX_ATTEMPTS)invalid();
  persist(a.operationId+'.attempt.json',a);
  const seen=scan();if(!seen.pending||digest(seen.pending)!==digest(a))invalid();
  return a;
 }
 function terminal(attempt,state,acceptedAt){
  const x=scan();if(!x.pending||digest(x.pending)!==digest(attempt))invalid();
  const t={schema:1,kind:'terminal',operationId:attempt.operationId,attemptSha256:digest(attempt),state,...(state==='committed'?{acceptedAt}:{})};
  if(!shapeTerminal(t))invalid();
  persist(attempt.operationId+'.terminal.json',t);
  const seen=scan();if(seen.pending||digest(seen.terminals.get(attempt.operationId))!==digest(t))invalid();
 }
 function identitiesOf(x){return [...x.attempts].map(([op,attempt])=>({operationId:op,attemptSha256:digest(attempt),terminalSha256:x.terminals.has(op)?digest(x.terminals.get(op)):null})).sort((a,b)=>a.operationId.localeCompare(b.operationId));}
 function corpus(){if(!manifest)invalid();return identitiesOf(scan());}
 function inventory(){
  try{
   if(!manifest)invalid();const x=scan();
   const identities=identitiesOf(x);
   return {valid:true,instanceId:manifest.instanceId,anchorSha256:manifest.anchorSha256,manifestSha256:digest(manifest),inventorySha256:digest(identities),attempts:x.attempts.size,closed:x.terminals.size,pending:x.pending?1:0,requiredBackupParts:['sqlite_database','bound_journal_manifest','attempt_terminal_records'],restoreVerified:false};
  }catch{return {valid:false}}
 }
 return Object.freeze({status,admit,terminal,inventory,corpus});
}
