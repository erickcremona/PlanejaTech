import {sharedPresentationFixtureLab} from './c01-shared-slot-lab.mjs';
import {c01Lab,c01LabActions} from './c01-lab-intents.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {openDatabase,studioMigrations,storageProblem} from '../../runtime/database.mjs';
import {conflict,integer,invalid,readTx,shape,uuid} from '../acompanhamento/common.mjs';
import {assetRangeReader,canonicalAudio,verifyAssetReferences,MiB} from './validate.mjs';
import {studioMutation} from './operations.mjs';
import {pptx} from '../documentos/pptx.mjs';
export const presentationActions=new Set(['preparePresentation','readPresentation','cancelPresentation',...c01LabActions]);
const sha=b=>createHash('sha256').update(b).digest('hex');
export function openPresentationStore(dir,{prospectiveSharedPresentationFixture=false}={}){
 const db=openDatabase(dir,{migrations:studioMigrations}),mutate=studioMutation(db);
 // A previously opted-in fixture may not silently reopen through the default
 // independent silent authority, even if its shared table is missing but audio
 // fixture tables remain. No auto-initialization or repair.
 let intent;
 try{if(prospectiveSharedPresentationFixture!==true&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('lab_shared_presentation_authority','lab_audio_presentation_slot','lab_audio_presentation_intents','lab_audio_presentation_outputs') LIMIT 1").get())throw storageProblem();
 intent=prospectiveSharedPresentationFixture===true?sharedPresentationFixtureLab(db):c01Lab(db)}catch(error){db.close();throw error}
 const verified=new Set();
 const find=id=>{const r=db.prepare('SELECT id,project_id,revision,format,sha256,byte_count FROM studio_presentation_exports WHERE id=?').get(uuid(id,'exportId'));if(!r)invalid('exportId');return r;};
 const map=r=>({id:r.id,format:r.format,bytes:r.byte_count,sha256:r.sha256,status:'ready'});
 const run=(input,work,replay)=>mutate('studio2.presentation.'+input.action,input,work,replay);
 return {audioLab(input){if(prospectiveSharedPresentationFixture!==true)invalid('action');return intent.audioHandle(input)},handle(input){if(c01LabActions.has(input?.action))return intent.handle(input);if(input?.action==='preparePresentation')conflict();if(['readPresentation','cancelPresentation'].includes(input?.action)&&intent.bound(input.exportId))conflict();switch(input?.action){
 case 'preparePresentation':{
  shape(input,['action','operationId','projectId','expectedRevision','format','videoOmission','readerProfile','omitPerSlideAudioConfirmed']); const id=uuid(input.projectId,'projectId'),rev=integer(input.expectedRevision,'expectedRevision',1,Number.MAX_SAFE_INTEGER);
  if(input.format!=='pptx'||input.videoOmission!==undefined&&input.videoOmission!==true)invalid('format');
  // Prototype: only the silent compatible structure is in scope; no
  // default, standard or global audio capability inferred from old exports.
  if(!['libreoffice-compatible','standard'].includes(input.readerProfile))invalid('readerProfile');
  if(input.omitPerSlideAudioConfirmed!==undefined&&typeof input.omitPerSlideAudioConfirmed!=='boolean')invalid('omitPerSlideAudioConfirmed');
  // Known alternative values enter the existing idempotency check so a
  // changed payload conflicts with an existing operation, but cannot create
  // or replay any artifact under an unqualified selection.
  const requireQualifiedSelection=()=>{
   if(input.readerProfile!=='libreoffice-compatible')invalid('readerProfile');
   if(input.omitPerSlideAudioConfirmed===false)invalid('omitPerSlideAudioConfirmed');
  };
  return run(input,()=>{
   requireQualifiedSelection();
   const r=db.prepare('SELECT revision,checked_revision,payload_json FROM studio_projects WHERE id=?').get(id);
   if(!r||r.revision!==rev||r.checked_revision!==rev)conflict();
   const d=JSON.parse(r.payload_json);if(d.kind!=='slides'||!d.slides.length)invalid('slides');
   if(d.slides.some(s=>s.videoAssetId)&&input.videoOmission!==true)invalid('videoOmission');
   if(d.tracks.length&&d.slides.some(s=>s.audioAssetId)||d.tracks.length>1)invalid('slideAudioMode');
   if(d.tracks.length)invalid('unsupportedPresentationAudio');
   if(d.slides.some(s=>s.audioAssetId)&&input.omitPerSlideAudioConfirmed!==true)invalid('omitPerSlideAudioConfirmed');
   verifyAssetReferences(db,d,id);
   // The library deliberately shares immutable ready media across project
   // copies by reference. Restrict the exporter to the effective media of
   // this exact reviewed revision, not ownership of an upload or all assets
   // of the source project. The request cannot supply any asset IDs.
   const slides=d.slides.map(s=>({...s,image:s.imageAssetId??d.characters.find(c=>c.id===s.characterVersionId)?.approvedAssetId??null}));
   const allowed=new Map(),allow=(assetId,kind)=>{if(!assetId)return;if(allowed.has(assetId)&&allowed.get(assetId)!==kind)invalid('asset');allowed.set(assetId,kind);};
   for(const s of slides)allow(s.image,'image');
   const range=assetRangeReader(db),findAsset=db.prepare("SELECT * FROM studio_assets WHERE id=? AND status='ready'");
   const getAsset=assetId=>{const kind=allowed.get(assetId);if(!kind)invalid('asset');const row=findAsset.get(assetId);if(!row||row.kind!==kind||!['own','original','authorized'].includes(row.authorization))invalid('asset');return row;};
   let total=0;const cache=new Map();const read=assetId=>{
    if(cache.has(assetId))return cache.get(assetId);
    const row=getAsset(assetId);if(row.kind==='audio'&&!canonicalAudio(row,range))invalid('asset');
    total+=row.byte_count;if(total>60*MiB)invalid('presentationQuota');
    const b=range(assetId,0,row.byte_count);if(sha(b)!==row.sha256)invalid('asset');cache.set(assetId,b);return b;};
   // Validate original omitted assets without giving the exporter access.
   for(const s of slides)if(s.audioAssetId){const row=findAsset.get(s.audioAssetId);if(!row||row.kind!=='audio'||!['own','original','authorized'].includes(row.authorization))invalid('asset');}
   const bytes=pptx(slides,read,{readerProfile:input.readerProfile,omitPerSlideAudioConfirmed:input.omitPerSlideAudioConfirmed});if(!bytes.length||bytes.length>64*MiB)invalid('presentationQuota');
   const totals=db.prepare('SELECT count(*) n,coalesce(sum(byte_count),0) bytes FROM studio_presentation_exports').get();if(totals.n>=100||totals.bytes+bytes.length>250*MiB)invalid('presentationQuota');
   const exp=randomUUID(),hash=sha(bytes);db.prepare("INSERT INTO studio_presentation_exports VALUES(?,?,?,'pptx',?,?,?)").run(exp,id,rev,hash,bytes.length,bytes);
   return {value:map(find(exp)),receipt:{id:exp}};
  },receipt=>{requireQualifiedSelection();return map(find(receipt.id));});
 }
 case 'readPresentation':{
  shape(input,['action','exportId','offset','length']);return readTx(db,()=>{const r=find(input.exportId),off=integer(input.offset,'offset',0,r.byte_count-1),len=integer(input.length,'length',1,Math.min(256*1024,r.byte_count-off));if(!verified.has(r.id)){const h=createHash('sha256');for(let from=0;from<r.byte_count;from+=256*1024){const n=Math.min(256*1024,r.byte_count-from),b=Buffer.from(db.prepare('SELECT substr(data,?,?) AS data FROM studio_presentation_exports WHERE id=?').get(from+1,n,r.id).data);if(b.length!==n)invalid('media');h.update(b);}if(h.digest('hex')!==r.sha256)invalid('media');verified.add(r.id);}const b=Buffer.from(db.prepare('SELECT substr(data,?,?) AS data FROM studio_presentation_exports WHERE id=?').get(off+1,len,r.id).data);if(b.length!==len)invalid('media');return {offset:off,sha256:r.sha256,data:b.toString('base64')};});
 }
 case 'cancelPresentation':{
  shape(input,['action','operationId','exportId']);return run(input,()=>{const r=find(input.exportId);return {value:{id:r.id,saved:false},receipt:{id:r.id}}},r=>({id:find(r.id).id,saved:false}));
 }
 default:invalid('action');
 }},close(){db.close();}};
}
