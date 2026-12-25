import assert from 'node:assert/strict';
import {createHash,randomUUID as id} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const source=resolve(process.argv[2]??process.cwd());
const {startLocalApplication}=await import(pathToFileURL(join(source,'src/runtime/local-app.mjs')));
const log=(label,data={})=>console.log(JSON.stringify({label,...data}));
const hash=s=>createHash('sha256').update(s).digest('hex');
const dir=await mkdtemp(join(tmpdir(),'planeja-r8-raw-http-'));
const token='r8_raw_nested_placeholder_very_specific';
const nestedRaw='{"child":'.repeat(4000)+'1'+'}'.repeat(4000);
const marker=JSON.stringify(token);
const draft=(extra={})=>({title:'Floresta fictícia',age:'infantil-3',kind:'video',theme:'Animais',objectives:'Imaginação e interação',scenes:[{id:id(),text:'Uma amiga na floresta',duration:3,background:'forest',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],...extra});
const body=(p,extra={})=>({action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:p,...extra});
const receipts=db=>db.prepare("SELECT * FROM operations WHERE action >= 'studio2.' AND action < 'studio2/' ORDER BY action,operation_id").all();
let app,db;
try{
 log('runtime',{platform:process.platform,arch:process.arch,node:process.version,execArgv:process.execArgv,depth:4000,rawNestedBytes:Buffer.byteLength(nestedRaw)});
 app=await startLocalApplication({dataDirectory:dir});const base=app.address;
 const session=await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
 assert.equal(session.status,200);
 const {sessionToken,csrfToken}=await session.json();
 const transport=(path,raw)=>fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+sessionToken,Origin:base,'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:raw});
 const good=async(path,data,status=200)=>{const response=await transport(path,JSON.stringify(data)),value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;};
 await good('/api/profile',{operationId:id(),expectedRevision:0,fullName:'Docente QA Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false});
 const e='/api/studio2',original=body(draft()),saved=await good(e,original);
 db=new DatabaseSync(join(dir,'planejatech.sqlite3'));const snapshot=receipts(db);
 const bad=[
  ['save expectedRevision',{...body(draft()),expectedRevision:token}],
  ['approve expectedRevision',{action:'approve',operationId:id(),projectId:saved.id,expectedRevision:token}],
  ['duplicate sourceId',{action:'duplicate',operationId:id(),projectId:id(),sourceId:token,sourceRevision:1}],
  ['duplicate sourceRevision',{action:'duplicate',operationId:id(),projectId:id(),sourceId:saved.id,sourceRevision:token}],
  ['save unknown draft field',body(draft({unknown:token}))],
  ['save nested scene unknown field',body(draft({scenes:[{...draft().scenes[0],unknown:token}]}))]
 ];
 for(const [label,input] of bad){
  const shallow=JSON.stringify(input);assert.equal(shallow.split(marker).length,2);
  // Replace exactly one JSON string value in a bounded-depth template with
  // a 4000-level literal. The deep object is never stringified by the client.
  const raw=shallow.replace(marker,nestedRaw),response=await transport(e,raw),value=await response.json();
  log('response',{case:label,requestBytes:Buffer.byteLength(raw),sha256:hash(raw),status:response.status,error:value.error,field:value.field});
  assert.equal(response.status,422,label);assert.equal(value.error,'validation_error',label);
 }
 assert.deepEqual(receipts(db),snapshot);assert.equal(db.prepare('SELECT count(*) n FROM studio_revisions').get().n,1);
 assert.deepEqual(await good(e,{action:'get',projectId:saved.id}),saved);
 assert.deepEqual(await good(e,{...original,operationId:original.operationId.toUpperCase()}),saved);
 const conflict=await transport(e,JSON.stringify({...original,expectedRevision:2}));
 assert.equal(conflict.status,409);assert.equal((await conflict.json()).error,'operation_conflict');
 assert.deepEqual(receipts(db),snapshot);
 log('pass',{cases:bad.length,unchangedReceipts:true,unchangedRevisions:true,replay:true,conflict:true});
}finally{db?.close();await app?.close();await rm(dir,{recursive:true,force:true});}
