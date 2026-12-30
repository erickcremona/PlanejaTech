// OFF distinct structural-only C01 candidate. Tables created by fictional test
// fixture only; no route/profile promotion, migration, reader/playback or rights
// claim. Existing silent C01 and legacy export table untouched.
import {createHash,randomUUID} from 'node:crypto';
import {runTransaction,storageProblem} from '../../runtime/database.mjs';
import {shape,integer,uuid,invalid,conflict} from '../acompanhamento/common.mjs';
import {assetReferences,validateDraft,inspectPcmWav,limits,MiB} from './validate.mjs';
import {pptxAudioLab} from '../documentos/pptx-audio-lab.mjs';
const profile='libreoffice-compatible-audio-structural-lab',MAX=Number.MAX_SAFE_INTEGER,sha=b=>createHash('sha256').update(b).digest('hex'),hash=x=>sha(JSON.stringify(x)),uid=(x,f)=>{if(uuid(x,f)!==x)invalid(f);return x},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const flags={qualification:'not_established',readerPlaybackVerified:false,structuralOnly:true,gateEffect:'none'};
const PART=128*1024,MAX_JSON=192*1024;
function select(d,q,metadata){
 if(q.readerProfile!==profile||q.format!=='pptx'||q.confirmed!==true||!['global','perSlide'].includes(q.audioMode))invalid('audioProfile');
 if(d.kind!=='slides'||!d.slides.length||d.slides.some(s=>s.videoAssetId)||d.scenes.length)invalid('unsupportedAudioPresentation');
 const duration=d.slides.reduce((n,s)=>n+s.duration,0)*1000;if(duration>180000)invalid('audioDuration');
 function exactDuration(id,ms){const info=metadata.get(id)?.pcm;if(!info||!info.canonical||info.bits!==16||info.frames*1000!==ms*info.sampleRate)invalid('audioDuration')}
 if(q.audioMode==='global'){
  if(d.tracks.length!==1||d.slides.some(s=>s.audioAssetId))invalid('audioMode');
  const t=d.tracks[0];if(t.startMs!==0||t.durationMs!==duration||t.volume!==100||t.fadeInMs!==0||t.fadeOutMs!==0||t.slideId!==null||t.ducking!==false)invalid('unsupportedAudioMix');exactDuration(t.assetId,duration);return {audioMode:'global',globalAudio:t.assetId}
 }
 if(d.tracks.length||!d.slides.some(s=>s.audioAssetId))invalid('audioMode');for(const s of d.slides)if(s.audioAssetId)exactDuration(s.audioAssetId,s.duration*1000);return {audioMode:'perSlide',globalAudio:null};
}
// Bounded SQL projections: large or malformed metadata rejected before
// materialization. Blob reads are SQL substr ranges <=PART, not whole rows.
const btext=(column,n,alias=column)=>`CASE WHEN typeof(${column})='text' AND length(CAST(${column} AS BLOB))<=${n} THEN ${column} END AS ${alias}`;
// Preserve the SQL null/type/byte-length observation separately from bounded text.
// A rejected nonnull projection must never impersonate an absent optional ID.
const optionalIdCols=column=>`${btext(column,36)},${column} IS NULL AS ${column}_is_null,typeof(${column}) AS ${column}_type,length(CAST(${column} AS BLOB)) AS ${column}_bytes`;
function optionalId(row,column){
 if(!row)return row;
 const value=row[column],absent=row[column+'_is_null'],type=row[column+'_type'],size=row[column+'_bytes'];
 if(absent===1){if(value!==null||type!=='null'||size!==null)throw storageProblem()}
 else if(absent!==0||type!=='text'||size!==36||typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value))throw storageProblem();
 delete row[column+'_is_null'];delete row[column+'_type'];delete row[column+'_bytes'];
 return row;
}
function projectQuota(db,id,draft){
 const ids=new Set(),add=v=>{ids.add(uid(v,'asset'));if(ids.size>limits.assetsPerProject)invalid('presentationQuota')};let historyBytes=0;
 for(const r of db.prepare(`SELECT ${btext('id',36)} FROM studio_assets WHERE project_id=? LIMIT 513`).iterate(id))add(r.id);
 let count=0;for(const r of db.prepare(`SELECT ${btext('payload_json',MAX_JSON)} FROM studio_revisions WHERE project_id=? LIMIT 501`).iterate(id)){if(++count>limits.historyRevisions||typeof r.payload_json!=='string')invalid('presentationQuota');historyBytes+=Buffer.byteLength(r.payload_json);if(historyBytes>limits.historyBytes)invalid('presentationQuota');let old;try{old=JSON.parse(r.payload_json);validateDraft(old,{preserveHistoricalSlideAudio:true})}catch{invalid('asset')}for(const ref of assetReferences(old).keys())add(ref)}
 for(const ref of assetReferences(draft).keys())add(ref);
 let bytes=0;for(const aid of ids){const a=db.prepare(`SELECT ${btext('kind',8)},byte_count FROM studio_assets WHERE id=?`).get(aid);if(!a||!Object.hasOwn(limits,a.kind)||!['image','audio','clip'].includes(a.kind)||!Number.isSafeInteger(a.byte_count)||a.byte_count<1||a.byte_count>limits[a.kind])invalid('asset');bytes+=a.byte_count;if(bytes>limits.project)invalid('presentationQuota')}
}
function assetReader(db,aid,size,budget){
 const rows=[];let cursor=0;
 for(const r of db.prepare("SELECT offset,length(bytes) AS size,typeof(bytes) AS storage_type FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset LIMIT 8193").iterate(aid)){
  if(++budget.chunks>8192||r.storage_type!=='blob'||r.offset!==cursor||!Number.isSafeInteger(r.size)||r.size<1||r.size>limits.chunk||cursor+r.size>size)invalid('asset');rows.push({offset:r.offset,size:r.size});cursor+=r.size;
 }
 if(cursor!==size)invalid('asset');
 const get=db.prepare('SELECT substr(bytes,?,?) AS part FROM studio_asset_chunks WHERE asset_id=? AND offset=?');
 const pieces=(offset,length,write)=>{if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(length)||offset<0||length<0||offset+length>size)invalid('asset');let at=offset;for(const r of rows){if(at>=offset+length)break;if(r.offset+r.size<=at)continue;if(r.offset>at)invalid('asset');let inner=at-r.offset,left=Math.min(r.size-inner,offset+length-at);while(left){const n=Math.min(left,PART),part=get.get(inner+1,n,aid,r.offset)?.part;if(!(part instanceof Uint8Array)||part.length!==n)invalid('asset');write(Buffer.from(part),at-offset);at+=n;inner+=n;left-=n;}}
  if(at!==offset+length)invalid('asset');
 };
 return {hash(){const h=createHash('sha256');pieces(0,size,b=>h.update(b));return h.digest('hex')},range(offset,length){if(length>PART)invalid('asset');const b=Buffer.alloc(length);pieces(offset,length,(x,o)=>x.copy(b,o));return b},materialize(){const b=Buffer.alloc(size);pieces(0,size,(x,o)=>x.copy(b,o));return b}};
}
function snapshot(db,id,revision,{materialize=false}={}){
 const p=db.prepare(`SELECT revision,checked_revision,${btext('payload_json',MAX_JSON)} FROM studio_projects WHERE id=?`).get(id),r=db.prepare(`SELECT reviewed,${btext('payload_json',MAX_JSON)} FROM studio_revisions WHERE project_id=? AND revision=?`).get(id,revision);
 if(!p||p.revision!==revision||p.checked_revision!==revision||r?.reviewed!==1||typeof r.payload_json!=='string'||p.payload_json!==r.payload_json)return null;
 try{const raw=JSON.parse(r.payload_json),d=validateDraft(raw);if(JSON.stringify(d)!==r.payload_json||d.kind!=='slides'||d.scenes.length||d.slides.some(s=>s.videoAssetId))invalid('asset');projectQuota(db,id,d);
  const refs=assetReferences(d),assets=[],seen=new Map(),metadata=new Map(),bytes=new Map(),budget={chunks:0};let total=0;
  function asset(aid,kind){if(seen.has(aid)){const old=seen.get(aid);if(old.a.kind!==kind||old.visiting)invalid('asset');return old}uid(aid,'asset');
   const a=db.prepare(`SELECT ${btext('id',36)},${btext('project_id',36)},${btext('kind',8)},${btext('mime',64)},byte_count,${btext('sha256',64)},${btext('authorization',16)},${btext('provenance',8192)},${btext('status',16)},received,duration_ms,width,height FROM studio_assets WHERE id=? AND status='ready'`).get(aid);
   if(!a||a.kind!==kind||!['own','original','authorized'].includes(a.authorization)||typeof a.provenance!=='string'||!a.provenance.trim()||!Number.isSafeInteger(a.byte_count)||a.byte_count<1||a.byte_count>limits[kind]||a.received!==a.byte_count||!hex(a.sha256)||a.id!==aid||kind==='image'&&a.mime!=='image/png'||kind==='audio'&&!['audio/wav','audio/wave'].includes(a.mime))invalid('asset');
   uid(a.project_id,'asset');total+=a.byte_count;if(total>60*MiB)invalid('presentationQuota');const reader=assetReader(db,aid,a.byte_count,budget);if(reader.hash()!==a.sha256)invalid('asset');
   const lineage=db.prepare(`SELECT ${btext('derived_asset_id',36)},${btext('original_asset_id',36)},${btext('profile',32)} FROM studio_asset_derivations WHERE derived_asset_id=?`).get(aid)??null;
   const item={a,lineage,reader,visiting:true};seen.set(aid,item);assets.push({a,lineage});
   if(lineage){if(kind!=='audio'||lineage.derived_asset_id!==aid||!['speech-mono-48k','stereo-24k'].includes(lineage.profile))invalid('asset');const original=asset(lineage.original_asset_id,'audio').a;if(original.authorization!==a.authorization||original.provenance!==a.provenance)invalid('asset')}
   item.visiting=false;return item;
  }
  for(const [aid,kind] of [...refs].sort(([a],[b])=>a.localeCompare(b)))asset(aid,kind);
  for(const [aid,kind] of refs){const item=seen.get(aid);if(kind==='audio'){const info=inspectPcmWav(item.reader.range,item.a.byte_count);if(!info.canonical||info.durationMs!==item.a.duration_ms)invalid('asset');metadata.set(aid,{pcm:info})}if(materialize)bytes.set(aid,item.reader.materialize())}
  return {draft:d,metadata,bytes,hash:hash({id,revision,payload:r.payload_json,assets})}
 }catch(e){if(e.code==='validation_error'||e.code==='operation_conflict'||e instanceof SyntaxError)return null;throw e}
}
export function audioPresentationLab(db,{transaction=fn=>runTransaction(db,fn),beforeExport=()=>{},beforeReserve=()=>{}}={}){
 const intentCols=`${btext('id',36)},${btext('project_id',36)},revision,generation,${btext('choice_json',8192)},${btext('choice_sha256',64)},${btext('source_sha256',64)},${btext('status',16)},${optionalIdCols('export_id')}`;
 const get=id=>optionalId(db.prepare('SELECT '+intentCols+' FROM lab_audio_presentation_intents WHERE id=?').get(id),'export_id');
 const out=id=>db.prepare(`SELECT ${btext('id',36)},${btext('intent_id',36)},${btext('project_id',36)},revision,bytes,${btext('sha256',64)},length(data) AS observedBytes,typeof(data) AS storageType FROM lab_audio_presentation_outputs WHERE id=?`).get(id);
 function boundedOutput(r){const e=out(r.export_id);if(!e||e.id!==r.export_id||e.intent_id!==r.id||e.project_id!==r.project_id||e.revision!==r.revision||!Number.isSafeInteger(e.bytes)||e.bytes<1||e.bytes>64*MiB||e.observedBytes!==e.bytes||e.storageType!=='blob'||!hex(e.sha256))throw storageProblem();return e}
 const outputPart=(e,offset,n)=>{if(!Number.isSafeInteger(n)||n<1||n>PART||offset<0||offset+n>e.bytes)throw storageProblem();const v=db.prepare('SELECT substr(data,?,?) AS part FROM lab_audio_presentation_outputs WHERE id=?').get(offset+1,n,e.id)?.part;if(!(v instanceof Uint8Array)||v.length!==n)throw storageProblem();return Buffer.from(v)};
 function outputHash(e){const h=createHash('sha256');for(let o=0;o<e.bytes;o+=PART)h.update(outputPart(e,o,Math.min(PART,e.bytes-o)));return h.digest('hex')}
 const outputIdentity=r=>{if(!r.export_id)return null;const e=boundedOutput(r);return hash({e,observedSha256:outputHash(e)})};

 function choice(r){let c;try{c=JSON.parse(r.choice_json)}catch{throw storageProblem()}if(JSON.stringify(c)!==r.choice_json||hash(c)!==r.choice_sha256||c.projectId!==r.project_id||c.expectedRevision!==r.revision||c.readerProfile!==profile||c.format!=='pptx'||c.confirmed!==true||!['global','perSlide'].includes(c.audioMode)||Object.keys(c).length!==6)throw storageProblem();return c}
 function coherent(){const slots=db.prepare(`SELECT singleton,generation,${optionalIdCols('active_id')} FROM lab_audio_presentation_slot LIMIT 2`).all().map(r=>optionalId(r,'active_id')),active=db.prepare("SELECT "+intentCols+" FROM lab_audio_presentation_intents WHERE status!='closed' LIMIT 2").all().map(r=>optionalId(r,'export_id'));if(slots.length!==1||slots[0].singleton!==1||!Number.isSafeInteger(slots[0].generation)||slots[0].generation<0||active.length!==Number(slots[0].active_id!==null)||active.length>1)throw storageProblem();const s=slots[0],r=active[0],max=db.prepare("SELECT max(generation) n FROM lab_audio_presentation_intents WHERE status='closed'").get().n;if(max!==null&&max>=s.generation)throw storageProblem();if(r){choice(r);if(r.id!==s.active_id||r.generation!==s.generation||!hex(r.source_sha256)||!['reserved','ready'].includes(r.status)||r.status==='reserved'&&r.export_id!==null)throw storageProblem();if(r.status==='ready')boundedOutput(r)}return s}
 function source(r,{materialize=false}={}){const snap=snapshot(db,r.project_id,r.revision,{materialize});if(!snap||snap.hash!==r.source_sha256)return null;try{return {...snap,selected:select(snap.draft,choice(r),snap.metadata)}}catch(e){if(e.code==='validation_error'||e.code==='operation_conflict')return null;throw e}}
 function verifyExport(r){const e=boundedOutput(r);if(outputHash(e)!==e.sha256)throw storageProblem();return e}
 function status(s){if(!s.active_id)return {status:'empty',generation:s.generation,...flags};const r=get(s.active_id),c=choice(r),fresh=source(r),res={status:r.status==='ready'?'ready_structural_only':'reserved',intentId:r.id,generation:r.generation,projectId:r.project_id,revision:r.revision,audioMode:c.audioMode,current:!!fresh,...flags};if(fresh&&r.status==='ready'){const e=verifyExport(r);res.manifest={id:e.id,format:'pptx',bytes:e.bytes,sha256:e.sha256,audioMode:c.audioMode,...flags}}return res}
 const tx=fn=>transaction(()=>{const r=fn(coherent());coherent();return r});
 function bind(s,q){uid(q.intentId,'intentId');integer(q.expectedGeneration,'expectedGeneration',0,MAX);if(s.active_id!==q.intentId||s.generation!==q.expectedGeneration)conflict();return get(q.intentId)}
 function normalized(q){uid(q.intentId,'intentId');uid(q.projectId,'projectId');integer(q.expectedGeneration,'expectedGeneration',0,MAX);integer(q.expectedRevision,'expectedRevision',1,MAX);if(q.readerProfile!==profile||q.format!=='pptx'||q.confirmed!==true||!['global','perSlide'].includes(q.audioMode))invalid('audioProfile');return {projectId:q.projectId,expectedRevision:q.expectedRevision,format:q.format,readerProfile:q.readerProfile,audioMode:q.audioMode,confirmed:q.confirmed}}
 return {handle(q){switch(q?.action){
 case'status':shape(q,['action']);return tx(status);
 case'reserve':shape(q,['action','intentId','expectedGeneration','projectId','expectedRevision','format','readerProfile','audioMode','confirmed']);return tx(s=>{const c=normalized(q),old=get(q.intentId);if(old){if(old.choice_sha256!==hash(c)||old.generation!==q.expectedGeneration||old.status==='closed'||s.active_id!==old.id)conflict();return status(s)}if(s.active_id!==null||s.generation!==q.expectedGeneration||s.generation>=MAX)conflict();beforeReserve();if(db.prepare('SELECT count(*) n FROM lab_audio_presentation_intents').get().n>=1000)invalid('presentationQuota');const snap=snapshot(db,q.projectId,q.expectedRevision);if(!snap)conflict();select(snap.draft,c,snap.metadata);db.prepare("INSERT INTO lab_audio_presentation_intents VALUES(?,?,?,?,?,?,?,'reserved',NULL)").run(q.intentId,q.projectId,q.expectedRevision,s.generation,JSON.stringify(c),hash(c),snap.hash);if(db.prepare('UPDATE lab_audio_presentation_slot SET active_id=? WHERE singleton=1 AND generation=? AND active_id IS NULL').run(q.intentId,s.generation).changes!==1)conflict();const actual=get(q.intentId),res=status(coherent());if(!res.current||res.status!=='reserved'||res.intentId!==q.intentId||res.generation!==s.generation||actual.choice_sha256!==hash(c)||actual.source_sha256!==snap.hash)conflict();return res});
 case'prepare':shape(q,['action','intentId','expectedGeneration']);return tx(s=>{const r=bind(s,q);if(r.status==='ready'){if(!source(r))conflict();return status(s)}const snap=source(r,{materialize:true});if(!snap)conflict();const d=snap.draft,slides=d.slides.map(x=>({...x,image:x.imageAssetId??d.characters.find(v=>v.id===x.characterVersionId)?.approvedAssetId??null})),allowed=new Set([...slides.map(x=>x.image),...slides.map(x=>x.audioAssetId),snap.selected.globalAudio].filter(Boolean));const data=pptxAudioLab(slides,id=>{if(!allowed.has(id)||!snap.bytes.has(id))invalid('asset');return snap.bytes.get(id)},snap.selected);
  if(data.length<1||data.length>64*MiB)invalid('presentationQuota');const stats=db.prepare("SELECT count(*) n,coalesce(sum(length(data)),0) bytes,coalesce(sum(CASE WHEN typeof(data)!='blob' OR length(data)!=bytes OR bytes<1 OR bytes>67108864 THEN 1 ELSE 0 END),0) invalid FROM lab_audio_presentation_outputs").get();if(stats.invalid)throw storageProblem();if(stats.n>=100||stats.bytes+data.length>250*MiB)invalid('presentationQuota');beforeExport(data.length);if(!source(r))conflict();const id=randomUUID(),digest=sha(data);db.prepare('INSERT INTO lab_audio_presentation_outputs VALUES(?,?,?,?,?,?,?)').run(id,r.id,r.project_id,r.revision,data.length,digest,data);if(db.prepare("UPDATE lab_audio_presentation_intents SET status='ready',export_id=? WHERE id=? AND status='reserved'").run(id,r.id).changes!==1)conflict();const res=status(coherent()),actual=get(r.id);if(!res.current||res.status!=='ready_structural_only'||res.intentId!==r.id||res.generation!==r.generation||res.projectId!==r.project_id||res.revision!==r.revision||actual.choice_sha256!==r.choice_sha256||actual.source_sha256!==r.source_sha256||res.manifest.id!==id||res.manifest.sha256!==digest||res.manifest.bytes!==data.length)conflict();return res});
 case'read':shape(q,['action','intentId','expectedGeneration','exportId','offset','length']);return tx(s=>{const r=bind(s,q);if(r.status!=='ready'||!source(r)||r.export_id!==q.exportId)conflict();const e=verifyExport(r),o=integer(q.offset,'offset',0,e.bytes-1),n=integer(q.length,'length',1,Math.min(128*1024,e.bytes-o));return {offset:o,length:n,sha256:e.sha256,data:outputPart(e,o,n).toString('base64'),...flags}});
 case'close':shape(q,['action','intentId','expectedGeneration','confirmed']);return tx(s=>{uid(q.intentId,'intentId');integer(q.expectedGeneration,'expectedGeneration',0,MAX);if(q.confirmed!==true)invalid('confirmed');const old=get(q.intentId);if(old?.status==='closed'&&old.generation===q.expectedGeneration)return {status:'closed',intentId:old.id,generation:old.generation,...flags};const r=bind(s,q);if(s.generation>=MAX)conflict();const expected=hash({...r,status:'closed'}),exportHash=outputIdentity(r);db.prepare("UPDATE lab_audio_presentation_intents SET status='closed' WHERE id=?").run(r.id);if(db.prepare('UPDATE lab_audio_presentation_slot SET generation=generation+1,active_id=NULL WHERE singleton=1 AND generation=? AND active_id=?').run(s.generation,r.id).changes!==1)conflict();const next=coherent(),closed=get(r.id);if(next.generation!==s.generation+1||next.active_id!==null||hash(closed)!==expected||outputIdentity(r)!==exportHash)conflict();return status(next)});
 default:invalid('action')
 }}}
}

// Shared OFF fixture reuses the exact reviewed resource primitives.
export {projectQuota as boundedAudioProjectQuota,assetReader as boundedAudioAssetReader};
