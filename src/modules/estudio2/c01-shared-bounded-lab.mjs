// OFF shared fixture projections only. Preserve exact field ordering of old
// source digest/intent rows, reject malformed nonnull optional text.
import {createHash} from 'node:crypto';
import {storageProblem} from '../../runtime/database.mjs';
import {invalid} from '../acompanhamento/common.mjs';
import {assetReferences,validateDraft,canonicalAudio,inspectClip,limits,MiB} from './validate.mjs';
import {boundedAudioProjectQuota, boundedAudioAssetReader} from './c01-audio-bearing-lab.mjs';
const PART=128*1024,MAX_JSON=192*1024,H=x=>createHash('sha256').update(x).digest('hex'),id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const btext=(c,n,alias=c)=>`CASE WHEN typeof(${c})='text' AND length(CAST(${c} AS BLOB))<=${n} THEN ${c} END AS ${alias}`;
export const optText=(c,n,a=c)=>`${btext(c,n,a)},${c} IS NULL AS ${a}_null,typeof(${c}) AS ${a}_type,length(CAST(${c} AS BLOB)) AS ${a}_bytes`;
export function optional(r,k,check){if(!r)return r;const v=r[k],n=r[k+'_null'],t=r[k+'_type'],b=r[k+'_bytes'];if(n===1){if(v!==null||t!=='null'||b!==null)throw storageProblem()}else if(n!==0||t!=='text'||typeof v!=='string'||Buffer.byteLength(v)!==b||!check(v))throw storageProblem();delete r[k+'_null'];delete r[k+'_type'];delete r[k+'_bytes'];return r}
export const boundedOptionalId=(r,k)=>optional(r,k,id);
const common=`${btext('id',36)},${btext('project_id',36)},revision,generation`;
const silentCols=`${common},${btext('format',8)},${btext('reader_profile',64)},video_omission,omit_per_slide_audio_confirmed,${btext('choice_sha256',64)},${btext('snapshot_sha256',64)},${btext('status',16)},${optText('export_id',36)}`;
const audioCols=`${common},${btext('choice_json',8192)},${btext('choice_sha256',64)},${btext('source_sha256',64)},${btext('status',16)},${optText('export_id',36)}`;
export const intentCols=kind=>kind==='silent'?silentCols:audioCols;
export function boundedIntent(r,kind){if(!r)return r;boundedOptionalId(r,'export_id');if(!id(r.id)||!id(r.project_id)||!Number.isSafeInteger(r.revision)||r.revision<1||!Number.isSafeInteger(r.generation)||r.generation<0||!hex(r.choice_sha256)||!['reserved','ready','closed'].includes(r.status)||r.status==='reserved'&&r.export_id!==null||r.status==='ready'&&r.export_id===null)throw storageProblem();
 if(kind==='silent'){if(r.format!=='pptx'||!['libreoffice-compatible','standard'].includes(r.reader_profile)||!hex(r.snapshot_sha256)||![null,0,1].includes(r.video_omission)||![null,0,1].includes(r.omit_per_slide_audio_confirmed))throw storageProblem()}else if(typeof r.choice_json!=='string'||!hex(r.source_sha256))throw storageProblem();return r}
export function silentSource(db,idValue,rev,{materialize=false}={}){
 const p=db.prepare(`SELECT revision,checked_revision,${btext('payload_json',MAX_JSON)} FROM studio_projects WHERE id=?`).get(idValue),r=db.prepare(`SELECT reviewed,${btext('payload_json',MAX_JSON)} FROM studio_revisions WHERE project_id=? AND revision=?`).get(idValue,rev);
 if(!p||p.revision!==rev||p.checked_revision!==rev||r?.reviewed!==1||typeof r.payload_json!=='string'||p.payload_json!==r.payload_json)return null;
 try{const raw=JSON.parse(r.payload_json),draft=validateDraft(raw,{preserveHistoricalSlideAudio:true});if(JSON.stringify(draft)!==r.payload_json)invalid('asset');boundedAudioProjectQuota(db,idValue,draft);
  const refs=assetReferences(draft),assets=[],seen=new Map(),bytes=new Map(),budget={chunks:0};let total=0;
  function asset(aid,kind){if(seen.has(aid)){const prev=seen.get(aid);if(prev.row.kind!==kind||prev.visiting)invalid('asset');return prev}if(!id(aid))invalid('asset');
   const row=db.prepare(`SELECT ${btext('id',36)},${btext('project_id',36)},${btext('kind',8)},${btext('mime',64)},byte_count,${btext('sha256',64)},${btext('authorization',16)},${btext('provenance',8192)},${btext('status',16)},received,duration_ms,width,height FROM studio_assets WHERE id=? AND status='ready'`).get(aid);
   if(!row||row.id!==aid||!id(row.project_id)||row.kind!==kind||!['image','audio','clip'].includes(kind)||!['own','original','authorized'].includes(row.authorization)||typeof row.provenance!=='string'||!row.provenance.trim()||typeof row.mime!=='string'||!Number.isSafeInteger(row.byte_count)||row.byte_count<1||row.byte_count>limits[kind]||row.received!==row.byte_count||!hex(row.sha256))invalid('asset');
   total+=row.byte_count;if(total>60*MiB)invalid('presentationQuota');const reader=boundedAudioAssetReader(db,aid,row.byte_count,budget);if(reader.hash()!==row.sha256)invalid('asset');
   const lineage=db.prepare(`SELECT ${btext('derived_asset_id',36)},${btext('original_asset_id',36)},${btext('profile',32)} FROM studio_asset_derivations WHERE derived_asset_id=?`).get(aid)??null;
   const clip=optional(db.prepare(`SELECT ${btext('asset_id',36)},${btext('video_codec',8)},${optText('audio_codec',8)},frame_count,audio_duration_ms FROM studio_clip_metadata WHERE asset_id=?`).get(aid),'audio_codec',x=>['aac','opus'].includes(x))??null;
   if(clip&&(clip.asset_id!==aid||!['h264','vp8'].includes(clip.video_codec)||!Number.isSafeInteger(clip.frame_count)||clip.frame_count<1||clip.frame_count>4321))invalid('asset');
   const item={row,lineage,clip,reader,visiting:true};seen.set(aid,item);assets.push({row,lineage,clip});if(lineage){if(kind!=='audio'||lineage.derived_asset_id!==aid||!id(lineage.original_asset_id)||!['speech-mono-48k','stereo-24k'].includes(lineage.profile))invalid('asset');const original=asset(lineage.original_asset_id,'audio').row;if(original.authorization!==row.authorization||original.provenance!==row.provenance)invalid('asset')}
   item.visiting=false;return item
  }
  for(const [aid,kind] of [...refs].sort(([a],[b])=>a.localeCompare(b)))asset(aid,kind);
  const range=(aid,off,n)=>{const v=seen.get(aid);if(!v||n>MiB||n<0)invalid('asset');const b=Buffer.alloc(n);for(let i=0;i<n;i+=PART)v.reader.range(off+i,Math.min(PART,n-i)).copy(b,i);return b};
  for(const [aid,kind] of refs){const item=seen.get(aid);if(kind==='audio'&&!canonicalAudio(item.row,range))invalid('asset');if(materialize&&kind==='image')bytes.set(aid,item.reader.materialize())}
  for(const t of draft.tracks){const v=seen.get(t.assetId)?.row;if(!v||v.duration_ms!==null&&t.durationMs>v.duration_ms)invalid('asset')}
  for(const scene of draft.scenes)if(scene.clipAssetId){const v=seen.get(scene.clipAssetId);if(!v?.clip||!Number.isSafeInteger(scene.clipStartMs)||scene.clipStartMs<0||!['mix','silent'].includes(scene.clipAudio)||scene.clipStartMs+scene.duration*1000>v.row.duration_ms||scene.clipAudio==='mix'&&!v.clip.audio_codec)invalid('asset');const map=inspectClip((off,len)=>range(v.row.id,off,len),v.row.byte_count,v.row.mime);if(scene.clipStartMs*1000<map.framePtsUs[0]||scene.clipStartMs+scene.duration*1000>Math.round(map.endUs/1000))invalid('asset')}
  return {draft,bytes,hash:H(JSON.stringify({id:idValue,rev,payload:r.payload_json,assets}))}
 }catch(e){if(['validation_error','operation_conflict'].includes(e.code)||e instanceof SyntaxError)return null;throw e}
}
export function silentOutput(db,idValue){const e=db.prepare(`SELECT ${btext('id',36)},${btext('project_id',36)},revision,${btext('format',8)},${btext('sha256',64)},byte_count,length(data) AS observedBytes,typeof(data) AS storageType FROM studio_presentation_exports WHERE id=?`).get(idValue);if(!e||e.id!==idValue||!id(e.id)||!id(e.project_id)||!hex(e.sha256)||e.format!=='pptx'||!Number.isSafeInteger(e.byte_count)||e.byte_count<1||e.byte_count>64*MiB||e.observedBytes!==e.byte_count||e.storageType!=='blob')throw storageProblem();return e}
export function silentOutputPart(db,e,o,n){if(!Number.isSafeInteger(o)||!Number.isSafeInteger(n)||o<0||n<1||n>256*1024||o+n>e.byte_count)throw storageProblem();const p=Buffer.alloc(n),get=db.prepare('SELECT substr(data,?,?) part FROM studio_presentation_exports WHERE id=?');for(let i=0;i<n;i+=PART){const k=Math.min(PART,n-i),b=get.get(o+i+1,k,e.id)?.part;if(!(b instanceof Uint8Array)||b.length!==k)throw storageProblem();Buffer.from(b).copy(p,i)}return p}
export function silentOutputHash(db,e){const h=createHash('sha256');for(let o=0;o<e.byte_count;o+=PART)h.update(silentOutputPart(db,e,o,Math.min(PART,e.byte_count-o)));return h.digest('hex')}
