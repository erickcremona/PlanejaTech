import {createHash,randomUUID} from 'node:crypto';
import {statfsSync} from 'node:fs';
import {openDatabase,studioMigrations,runTransaction} from '../../runtime/database.mjs';
import {conflict,integer,invalid,readTx,shape,uuid} from '../acompanhamento/common.mjs';
import {assetReferences,assetRangeReader,canonicalAudio,limits,MiB,verifyAssetReferences,inspectClip,inspectContainer} from './validate.mjs';
import {studioMutation} from './operations.mjs';
export {inspectClip} from './validate.mjs';
const cap=128*1024,formats=new Set(['mp4-avc-aac','webm-vp8-opus']),resolutions={'720p':[1280,720,64*MiB],'1080p':[1920,1080,128*MiB]};
const reasons=new Set(['encoder_failed','decoder_failed','storage_failed','unsupported','interrupted','encoder','decoder','storage','cancelled']);
export const compositionActions=new Set(['start','status','jobs','cancel','resume','beginOutput','appendOutput','completeOutput','readOutput','fail']);
const digest=b=>createHash('sha256').update(b).digest('hex');
const bad=()=>invalid('media');
const rights=new Set(['own','original','authorized']);
const snapshotLimit=384*1024;
function validHash(v){if(typeof v!=='string'||! /^[a-f0-9]{64}$/.test(v))invalid('sha256');return v}
function data(v){if(typeof v!=='string'||!v.length||v.length>4*Math.ceil(cap/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(v))invalid('data');const b=Buffer.from(v,'base64');if(!b.length||b.length>cap||b.toString('base64')!==v)invalid('data');return b}
function map(row,full=true){return {id:row.id,projectId:row.project_id,revision:row.revision,snapshotHash:row.snapshot_hash,resolution:row.resolution,format:row.format,attempt:row.attempt,status:row.status,progress:row.status==='completed'?1:row.byte_count?Math.min(.99,row.received/row.byte_count):0,result:row.result_json?JSON.parse(row.result_json):null,reason:row.reason,...(full?{snapshot:JSON.parse(row.snapshot_json)}:{})}}
export function openCompositionStore(dir,{diskStats=statfsSync}={}){
 const db=openDatabase(dir,{migrations:studioMigrations});let mutate;
 try{
  mutate=studioMutation(db);
  runTransaction(db,()=>{db.exec("DELETE FROM studio_composition_chunks WHERE job_id IN (SELECT id FROM studio_composition_jobs WHERE status IN('queued','running')); UPDATE studio_composition_jobs SET status='interrupted',received=0,byte_count=0,sha256=NULL,result_json=NULL,reason='interrupted' WHERE status IN('queued','running');")});
 }catch(e){db.close();throw e}
 const get=id=>{const r=db.prepare('SELECT * FROM studio_composition_jobs WHERE id=?').get(uuid(id,'jobId'));if(!r)invalid('jobId');return r};
 const findActive=()=>db.prepare("SELECT id FROM studio_composition_jobs WHERE status IN('queued','running')").get();
 const reply=id=>({value:map(get(id)),receipt:{id}});
 // Only one recently checked job may be cached. SQLite data_version changes
 // when another connection commits: any such change invalidates both byte
 // checks. Our connection cannot modify source rows; discard/complete clear
 // the output certificate. Always check the stored snapshot hash/identity.
 const version=db.prepare('PRAGMA data_version');
 let checkedSource=null,checkedOutput=null;
 const dataVersion=()=>version.get().data_version;
 const attempt=(input,row)=>{if(integer(input.attempt,'attempt',1,Number.MAX_SAFE_INTEGER)!==row.attempt)conflict();return row};
 const active=(row)=>{if(!['queued','running'].includes(row.status))conflict();return row};
 const chunks=db.prepare('SELECT offset,bytes FROM studio_composition_chunks WHERE job_id=? AND attempt=? AND offset<? AND offset+length(bytes)>? ORDER BY offset');
 function range(row,off,len){
  let next=off;const parts=[];
  for(const c of chunks.iterate(row.id,row.attempt,off+len,off)){const b=Buffer.from(c.bytes),from=Math.max(0,off-c.offset),to=Math.min(b.length,off+len-c.offset);if(c.offset+from!==next||to<=from)bad();parts.push(b.subarray(from,to));next=c.offset+to}
  if(next!==off+len)bad();return Buffer.concat(parts,len)
 }
 function verifyOutput(row){validHash(row.sha256);integer(row.byte_count,'bytes',1,resolutions[row.resolution][2]);if(row.received!==row.byte_count)bad();let offset=0;const hash=createHash('sha256');for(const c of db.prepare('SELECT offset,bytes FROM studio_composition_chunks WHERE job_id=? AND attempt=? ORDER BY offset').iterate(row.id,row.attempt)){if(c.offset!==offset)bad();hash.update(c.bytes);offset+=c.bytes.length}if(offset!==row.byte_count||hash.digest('hex')!==row.sha256)invalid('sha256')}
 function discard(row,status,reason=null){checkedOutput=null;db.prepare('DELETE FROM studio_composition_chunks WHERE job_id=?').run(row.id);db.prepare('UPDATE studio_composition_jobs SET status=?,reason=?,byte_count=0,received=0,sha256=NULL,result_json=NULL WHERE id=?').run(status,reason,row.id)}
 // Bound the complete referenced lineage, including derived-of-derived PCM.
 // Gallery assets may originate from another project in the same local
 // profile; each link must retain its actual parent project and rights.
 function sourceBudget(){return {seen:new Set(),bytes:0,links:0}}
 function checkSource(row,budget,verify){
  if(!row||!Object.hasOwn(limits,row.kind)||!rights.has(row.authorization)||!row.provenance||row.status!=='ready'||row.received!==row.byte_count)invalid('assetId');
  integer(row.byte_count,'bytes',1,limits[row.kind]);validHash(row.sha256);
  if(budget.seen.has(row.id))return;
  budget.seen.add(row.id);budget.bytes+=row.byte_count;
  if(budget.seen.size>limits.assetsPerProject||budget.bytes>limits.project)invalid('quota');
  if(verify){
   let offset=0;const hash=createHash('sha256');
   for(const c of db.prepare('SELECT offset,bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset').iterate(row.id)){
    if(c.offset!==offset||offset+c.bytes.length>row.byte_count)bad();hash.update(c.bytes);offset+=c.bytes.length;
   }
   if(offset!==row.byte_count||hash.digest('hex')!==row.sha256)bad();
  }
 }
 function sourceLineage(row,budget,verify){
  const trail=[],visited=new Set([row.id]),find=db.prepare('SELECT * FROM studio_assets WHERE id=?'),relation=db.prepare('SELECT original_asset_id,profile FROM studio_asset_derivations WHERE derived_asset_id=?');
  let child=row;
  for(let link=relation.get(child.id);link;link=relation.get(child.id)){
   if(++budget.links>limits.assetsPerProject||visited.has(link.original_asset_id))invalid('assetId');
   const original=find.get(link.original_asset_id);
   if(!original||child.kind!=='audio'||original.kind!==child.kind||!['audio/wav','audio/wave'].includes(original.mime)||original.project_id!==child.project_id||original.authorization!==child.authorization||original.provenance!==child.provenance)invalid('assetId');
   checkSource(original,budget,verify);
   trail.push({id:original.id,projectId:original.project_id,profile:link.profile,kind:original.kind,mime:original.mime,bytes:original.byte_count,sha256:original.sha256,authorization:original.authorization,provenance:original.provenance,status:original.status,durationMs:original.duration_ms});
   visited.add(original.id);child=original;
  }
  return trail
 }
 function snapshot(projectId,revision){
  const rec=db.prepare('SELECT payload_json,reviewed FROM studio_revisions WHERE project_id=? AND revision=?').get(projectId,revision);
  if(!rec?.reviewed||Buffer.byteLength(rec.payload_json)>limits.draftBytes)invalid('revision');
  const draft=JSON.parse(rec.payload_json);
  // Historical revisions can omit later optional scene fields; retain their
  // exact bytes rather than normalizing to the current draft schema.
  if(!draft||!Array.isArray(draft.scenes)||!Array.isArray(draft.tracks)||!Array.isArray(draft.slides)||!Array.isArray(draft.characters)||draft.scenes.length>24||draft.tracks.length>32||draft.slides.length>40||draft.characters.length>24)invalid('revision');
  verifyAssetReferences(db,draft,projectId);
  if(draft.kind!=='video'||draft.scenes.length<1||draft.scenes.length>24)invalid('scenes');
  const durationMs=draft.scenes.reduce((n,s)=>n+s.duration*1000,0);if(!Number.isSafeInteger(durationMs)||durationMs<1000||durationMs>180000)invalid('duration');
  if(draft.tracks.some(t=>t.startMs+t.durationMs>durationMs||t.slideId!==null))invalid('tracks');
  const rangeAsset=assetRangeReader(db),assets=[],budget=sourceBudget();
  for(const [id,kind] of [...assetReferences(draft)].sort((a,b)=>a[0].localeCompare(b[0]))){
   const row=db.prepare("SELECT * FROM studio_assets WHERE id=? AND status='ready'").get(id);
   if(!row||row.kind!==kind)invalid('assetId');
   checkSource(row,budget,true);
   const lineage=sourceLineage(row,budget,true);
   let clipMeta={};
   if(kind==='clip'){
    const saved=db.prepare('SELECT video_codec,audio_codec,frame_count,audio_duration_ms FROM studio_clip_metadata WHERE asset_id=?').get(id);
    const actual=inspectClip((off,len)=>rangeAsset(id,off,len),row.byte_count,row.mime);
    if(!saved||saved.video_codec!==actual.videoCodec||saved.audio_codec!==actual.audioCodec||saved.frame_count!==actual.frameCount||saved.audio_duration_ms!==actual.audioDurationMs||row.width!==actual.width||row.height!==actual.height||row.duration_ms!==actual.durationMs)bad();
    clipMeta={videoCodec:actual.videoCodec,audioCodec:actual.audioCodec,frameCount:actual.frameCount,audioDurationMs:actual.audioDurationMs,frameMapSha256:actual.frameMapSha256,firstPtsUs:actual.framePtsUs[0],endUs:actual.endUs};
   }
   assets.push({id,projectId:row.project_id,kind,mime:row.mime,bytes:row.byte_count,sha256:row.sha256,authorization:row.authorization,provenance:row.provenance,status:row.status,durationMs:row.duration_ms,width:row.width,height:row.height,...clipMeta,...(kind==='audio'?{canonical:canonicalAudio(row,rangeAsset)}:{}),...(lineage.length?{originalAssetId:lineage[0].id,profile:lineage[0].profile,sourceLineage:lineage}:{})});
  }
  return {draft,assets,durationMs}
 }
 function snapshotIdentity(row){
  if(!Object.hasOwn(resolutions,row.resolution)||!formats.has(row.format)||Buffer.byteLength(row.snapshot_json)>snapshotLimit)conflict();
  validHash(row.snapshot_hash);if(digest(row.snapshot_json)!==row.snapshot_hash)conflict();
 }
 function checkMetadata(row){
  snapshotIdentity(row);
  const value=JSON.parse(row.snapshot_json),rec=db.prepare('SELECT payload_json,reviewed FROM studio_revisions WHERE project_id=? AND revision=?').get(row.project_id,row.revision);
  if(!rec?.reviewed||Buffer.byteLength(rec.payload_json)>limits.draftBytes||JSON.stringify(value.draft)!==JSON.stringify(JSON.parse(rec.payload_json)))conflict();
  if(!Array.isArray(value.assets)||value.assets.length>limits.assetsPerProject)conflict();
  const refs=assetReferences(value.draft);
  if(refs.size!==value.assets.length)conflict();
  const seen=new Set(),find=db.prepare('SELECT * FROM studio_assets WHERE id=?'),budget=sourceBudget();
  for(const a of value.assets){
   const current=find.get(a.id);
   if(!current||seen.has(a.id)||refs.get(a.id)!==a.kind||current.project_id!==a.projectId||current.kind!==a.kind||current.status!=='ready'||a.status!=='ready'||current.mime!==a.mime||current.byte_count!==a.bytes||current.received!==a.bytes||current.sha256!==a.sha256||!rights.has(current.authorization)||current.authorization!==a.authorization||current.provenance!==a.provenance||current.duration_ms!==a.durationMs||current.width!==a.width||current.height!==a.height)conflict();
   checkSource(current,budget,false);
   const trail=sourceLineage(current,budget,false);
   // A job predating the complete lineage binding is preserved on disk but
   // may not be reopened or resumed as though the missing identity were proven.
   if(trail[0]?.id!==a.originalAssetId||trail[0]?.profile!==a.profile||
     JSON.stringify(trail.length?trail:undefined)!==JSON.stringify(a.sourceLineage))conflict();
   seen.add(a.id);
  }
  return value
 }
 function checkSnapshot(row,{fresh=false}={}){
  checkMetadata(row);
  const v=dataVersion(),key=JSON.stringify([row.id,row.project_id,row.revision,row.snapshot_hash]);
  // Rights/review/source metadata are on separate connections. A changed
  // data_version forces complete byte and metadata revalidation. Never memoize
  // a failed check or reuse a check across a different snapshot or job.
  if(!fresh&&checkedSource?.version===v&&checkedSource.key===key)return checkedSource.value;
  checkedSource=null;
  const value=snapshot(row.project_id,row.revision);
  if(JSON.stringify(value)!==row.snapshot_json)conflict();
  if(dataVersion()===v)checkedSource={version:v,key,value};
  return value
 }
 function checkCompleted(row,{metadataOnly=false}={}){
  const snap=metadataOnly?checkMetadata(row):checkSnapshot(row);
  if(!row.result_json||Buffer.byteLength(row.result_json)>16*1024)conflict();
  const result=JSON.parse(row.result_json);
  if(row.status!=='completed'||result.sha256!==row.sha256||result.bytes!==row.byte_count||row.received!==row.byte_count||result.format!==row.format||result.mime!==(row.format==='mp4-avc-aac'?'video/mp4':'video/webm'))conflict();
  if(metadataOnly)return; // Listings expose metadata only, not verified bytes.
  const v=dataVersion(),key=JSON.stringify([row.id,row.attempt,row.snapshot_hash,row.sha256,row.byte_count,row.result_json]);
  if(checkedOutput?.version!==v||checkedOutput.key!==key){
   checkedOutput=null;verifyOutput(row);
   // Verify the receipt's structural fields against the exact bytes. This
   // does not infer audible energy or replace independent decoding proofs.
   const actual=inspectContainer((off,len)=>range(row,off,len),row.byte_count,row.format,row.resolution,snap);
   for(const [field,value] of Object.entries(actual))if(result[field]!==value)conflict();
   if(dataVersion()===v)checkedOutput={version:v,key};
  }
 }
 function actionView(row,{allowCleanup=false,full=true}={}){
  // Invalid historical receipts cannot be opened or offered as valid. Keep
  // state-only cancellation/failure/status available so recovery never traps
  // an invalidated active job; no snapshot/result is released on that path.
  try{if(row.status==='completed')checkCompleted(row,{metadataOnly:!full});else if(full)checkSnapshot(row);else checkMetadata(row);return map(row,full)}
  catch(e){if(!allowCleanup||!['validation_error','operation_conflict'].includes(e?.code))throw e;return {...map({...row,result_json:null},false),reason:'invalidated'}}
 }
 function room(bytes){const q=db.prepare("SELECT (SELECT coalesce(sum(byte_count),0) FROM studio_assets)+(SELECT coalesce(sum(byte_count),0) FROM studio_composition_jobs) AS used,(SELECT coalesce(sum(CASE WHEN status='uploading' THEN byte_count-received ELSE 0 END),0) FROM studio_assets)+(SELECT coalesce(sum(CASE WHEN status='running' THEN byte_count-received ELSE 0 END),0) FROM studio_composition_jobs) AS pending").get();if(q.used+bytes>limits.libraryBytes)invalid('quota');let available;try{const s=diskStats(dir,{bigint:true});available=BigInt(s.bavail)*BigInt(s.bsize)}catch{invalid('storage')}if(available<BigInt(limits.storageReserve+q.pending+bytes))invalid('storage')}
 const run=(input,work)=>mutate('studio2.composition.'+input.action,input,work,receipt=>{const row=get(receipt.id);if(input.attempt!==undefined)attempt(input,row);return actionView(row,{allowCleanup:['cancel','fail'].includes(input.action)})});
 return {handle(input){switch(input?.action){
  case 'start':{
   shape(input,['action','operationId','projectId','expectedRevision','resolution','format']);
   const projectId=uuid(input.projectId,'projectId'),revision=integer(input.expectedRevision,'expectedRevision',1,Number.MAX_SAFE_INTEGER);
   if(typeof input.resolution!=='string'||!Object.hasOwn(resolutions,input.resolution)||!formats.has(input.format))invalid('format');
   return run(input,()=>{const current=db.prepare('SELECT revision,checked_revision FROM studio_projects WHERE id=?').get(projectId);if(!current||current.revision!==revision||current.checked_revision!==revision)conflict();if(findActive())conflict();
    const value=snapshot(projectId,revision),serialized=JSON.stringify(value),quota=db.prepare('SELECT count(*) n,coalesce(sum(length(CAST(snapshot_json AS BLOB))),0) bytes FROM studio_composition_jobs').get();
    if(quota.n>=500||quota.bytes+Buffer.byteLength(serialized)>64*MiB||Buffer.byteLength(serialized)>snapshotLimit)invalid('quota');
    const id=randomUUID();db.prepare("INSERT INTO studio_composition_jobs(id,project_id,revision,snapshot_json,snapshot_hash,resolution,format,attempt,status) VALUES(?,?,?,?,?,?,?,1,'queued')").run(id,projectId,revision,serialized,digest(serialized),input.resolution,input.format);return reply(id)});
  }
  case 'status':shape(input,['action','jobId']);return readTx(db,()=>actionView(get(input.jobId),{allowCleanup:true}));
  case 'jobs':shape(input,['action','projectId','limit']);return readTx(db,()=>db.prepare('SELECT * FROM studio_composition_jobs WHERE project_id=? ORDER BY rowid DESC LIMIT ?').all(uuid(input.projectId,'projectId'),integer(input.limit??50,'limit',1,50)).map(row=>actionView(row,{allowCleanup:true,full:false})));
  case 'cancel':shape(input,['action','jobId','operationId','attempt']);return run(input,()=>{const r=get(input.jobId);if(input.attempt!==undefined)attempt(input,r);if(r.status==='completed')conflict();discard(r,'cancelled');return {value:actionView(get(r.id),{allowCleanup:true}),receipt:{id:r.id}}});
  case 'resume':shape(input,['action','jobId','operationId']);return run(input,()=>{const r=get(input.jobId);if(!['cancelled','failed','interrupted'].includes(r.status)||findActive()||r.attempt>=1000)conflict();checkSnapshot(r,{fresh:true});discard(r,'queued');db.prepare('UPDATE studio_composition_jobs SET attempt=attempt+1 WHERE id=?').run(r.id);return reply(r.id)});
  case 'beginOutput':shape(input,['action','jobId','attempt','operationId','bytes','sha256']);validHash(input.sha256);return run(input,()=>{const r=active(attempt(input,get(input.jobId))),bytes=integer(input.bytes,'bytes',1,resolutions[r.resolution][2]);if(r.byte_count)conflict();checkSnapshot(r);room(bytes);db.prepare("UPDATE studio_composition_jobs SET status='running',byte_count=?,sha256=? WHERE id=?").run(bytes,input.sha256,r.id);return reply(r.id)});
  case 'appendOutput':shape(input,['action','jobId','attempt','offset','data']);return runTransaction(db,()=>{const r=active(attempt(input,get(input.jobId))),b=data(input.data),offset=integer(input.offset,'offset',0,r.byte_count);if(r.status!=='running'||!r.byte_count||offset+b.length>r.byte_count)conflict();checkSnapshot(r);if(offset<r.received){const c=db.prepare('SELECT bytes FROM studio_composition_chunks WHERE job_id=? AND attempt=? AND offset=?').get(r.id,r.attempt,offset);if(!c||!Buffer.from(c.bytes).equals(b))conflict();return map(r)}if(offset!==r.received)conflict();
   if(db.prepare('SELECT count(*) n FROM studio_composition_chunks WHERE job_id=?').get(r.id).n>=Math.ceil(r.byte_count/4096)+32)invalid('chunkQuota');
   room(0);db.prepare('INSERT INTO studio_composition_chunks VALUES(?,?,?,?)').run(r.id,r.attempt,offset,b);db.prepare('UPDATE studio_composition_jobs SET received=received+? WHERE id=?').run(b.length,r.id);return map(get(r.id))});
  case 'completeOutput':shape(input,['action','jobId','attempt','operationId']);return run(input,()=>{const r=active(attempt(input,get(input.jobId)));if(r.status!=='running'||!r.byte_count||r.received!==r.byte_count)conflict();checkedOutput=null;verifyOutput(r);const snap=checkSnapshot(r,{fresh:true}),actual=inspectContainer((off,len)=>range(r,off,len),r.byte_count,r.format,r.resolution,snap);const result={...actual,format:r.format,mime:r.format==='mp4-avc-aac'?'video/mp4':'video/webm',bytes:r.byte_count,sha256:r.sha256};db.prepare("UPDATE studio_composition_jobs SET status='completed',result_json=? WHERE id=?").run(JSON.stringify(result),r.id);return reply(r.id)});
  case 'readOutput':shape(input,['action','jobId','attempt','offset','length']);return readTx(db,()=>{const r=attempt(input,get(input.jobId));if(r.status!=='completed')conflict();checkCompleted(r);const off=integer(input.offset,'offset',0,r.byte_count-1),len=integer(input.length,'length',1,Math.min(cap,r.byte_count-off));return {id:r.id,jobId:r.id,offset:off,length:len,sha256:r.sha256,data:range(r,off,len).toString('base64')}});
  case 'fail':shape(input,['action','jobId','attempt','operationId','reason']);if(!reasons.has(input.reason))invalid('reason');return run(input,()=>{const r=attempt(input,get(input.jobId));if(r.status==='failed')return {value:actionView(r,{allowCleanup:true}),receipt:{id:r.id}};active(r);discard(r,'failed',input.reason);return {value:actionView(get(r.id),{allowCleanup:true}),receipt:{id:r.id}}});
  default:invalid('action')
 }},close(){db.close()}}
}

