// DRAFT RED only. Reconcile these new EC03 interfaces with checkpoint EC02 and
// approve the precise contract before freezing. No existing oracle is changed.
// Contract proposal: assets action deriveAudio(originalAssetId,profile,operationId)
// -> ready canonical audio with originalAssetId, canonical=true, sha256 and id.
// profile "speech-mono-48k" means PCM16 mono 48000 Hz, fmt/data only.
// Proposed additional profile "stereo-24k": PCM16 stereo 24000 Hz <=20MiB.
// Structural canonicality (validated RIFF PCM fmt/data only, no ancillary chunks)
// is NOT synonymous with needing a derived ID. Preserve EC01's canonical 8k
// mono original track/review/duplicate behavior. For playback/export use only
// independently validated canonical bytes; normalize/resample to applicable
// profile when necessary. Metadata-bearing original bytes remain readable for
// preservation/audit/derivation, never directly previewed as audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setup,good} from './acomp-fixture.mjs';

const e='/api/studio2',a=e+'/assets',id=()=>randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
const profile='speech-mono-48k';
function chunk(type,bytes){const b=Buffer.alloc(8+bytes.length+(bytes.length%2));b.write(type,0,'ascii');b.writeUInt32LE(bytes.length,4);bytes.copy(b,8);return b;}
function wav({rate=48000,channels=1,frames=rate,metadata=true}={}){
 const fmt=Buffer.alloc(16);fmt.writeUInt16LE(1,0);fmt.writeUInt16LE(channels,2);fmt.writeUInt32LE(rate,4);fmt.writeUInt32LE(rate*channels*2,8);fmt.writeUInt16LE(channels*2,12);fmt.writeUInt16LE(16,14);
 const pcm=Buffer.alloc(frames*channels*2);
 // Deterministic alternating calibration signal, not music, no human voice.
 for(let n=0;n<frames;n++)for(let c=0;c<channels;c++)pcm.writeInt16LE((n%32<16?4000:-4000)*(c===0?1:-.5),(n*channels+c)*2);
 const body=Buffer.concat([Buffer.from('WAVE'),chunk('fmt ',fmt),...(metadata?[chunk('JUNK',Buffer.from('fixture annotation'))]:[]),chunk('data',pcm)]);
 const header=Buffer.alloc(8);header.write('RIFF');header.writeUInt32LE(body.length,4);return Buffer.concat([header,body]);
}
function canonicalPcm(b,{rate=48000,channels=1}={}){
 assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.readUInt32LE(4),b.length-8);
 assert.equal(b.toString('ascii',8,16),'WAVEfmt ');assert.equal(b.readUInt32LE(16),16);
 assert.equal(b.readUInt16LE(20),1);assert.equal(b.readUInt16LE(22),channels);assert.equal(b.readUInt32LE(24),rate);
 assert.equal(b.readUInt32LE(28),rate*channels*2);assert.equal(b.readUInt16LE(32),channels*2);assert.equal(b.readUInt16LE(34),16);
 assert.equal(b.toString('ascii',36,40),'data');assert.equal(b.readUInt32LE(40),b.length-44);
 assert.equal((b.length-44)%(2*channels),0);return b.subarray(44);
}
async function context(t){
 const f=await setup(t);await f.profile();
 const project=await good(f.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Áudio fictício QA',age:'infantil-3',kind:'video',theme:'Experiência fictícia',objectives:'Experimentar a escuta',scenes:[{id:id(),text:'Teste',duration:2,background:'plain',characterVersionId:null,imageAssetId:null,motion:'still'}],slides:[],tracks:[],characters:[],materials:[]}});
 return {f,p:project};
}
async function upload(r,p,b,extra={}){
 const meta={action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:b.length,sha256:sha(b),authorization:'authorized',provenance:'Sinal de calibração próprio autorizado',...extra};
 const original=await good(r,a,meta);
 for(let offset=0;offset<b.length;offset+=256*1024)await good(r,a,{action:'append',assetId:original.id,offset,data:b.subarray(offset,offset+256*1024).toString('base64')});
 return good(r,a,{action:'complete',assetId:original.id});
}
async function read(r,asset){
 const chunks=[];for(let offset=0;offset<asset.bytes;offset+=256*1024){const length=Math.min(256*1024,asset.bytes-offset),v=await good(r,a,{action:'read',assetId:asset.id,offset,length});assert.equal(v.offset,offset);assert.equal(v.sha256,asset.sha256);const chunk=Buffer.from(v.data,'base64');assert.equal(chunk.length,length);chunks.push(chunk);}const b=Buffer.concat(chunks);assert.equal(sha(b),asset.sha256);return b;
}
const derive=(original,operationId=id(),selectedProfile=profile)=>({action:'deriveAudio',originalAssetId:original.id,profile:selectedProfile,operationId});
const track=(asset,extra={})=>({id:id(),assetId:asset.id,kind:'narration',startMs:0,durationMs:1000,volume:80,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false,...extra});
test('WAV original com metadados preservado; derivado PCM canônico distinto e idempotente sobre a API real',async t=>{
 const {f,p}=await context(t),source=wav(),original=await upload(f.r,p,source),request=derive(original);
 assert.equal(original.sha256,sha(source));const d=await good(f.r,a,request);
 assert.equal(d.status,'ready');assert.equal(d.canonical,true);assert.equal(d.originalAssetId,original.id);assert.notEqual(d.id,original.id);assert.notEqual(d.sha256,original.sha256);
 assert.equal(d.authorization,original.authorization);assert.equal(d.provenance,original.provenance);
 const bytes=await read(f.r,d);assert.deepEqual(canonicalPcm(bytes),canonicalPcm(wav({metadata:false})));assert.equal(d.durationMs,1000);
 assert.deepEqual(await read(f.r,original),source);
 assert.deepEqual(await good(f.r,a,request),d);
 const all=await good(f.r,a,{action:'list',projectId:p.id});assert.deepEqual(new Set(all.map(x=>x.id)),new Set([original.id,d.id]));
 assert.equal(all.reduce((n,x)=>n+x.bytes,0),source.length+bytes.length);
 const {r}=await f.restart();assert.deepEqual(await good(r,a,request),d);assert.deepEqual(await read(r,original),source);assert.deepEqual(await read(r,d),bytes);
 const backup=join(f.dir,'audio-qa-backup.sqlite3'),db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));
 try{db.prepare('VACUUM INTO ?').run(backup)}finally{db.close()}
 const copy=new DatabaseSync(backup,{readOnly:true});
 try{assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');
  for(const item of [original,d]){const chunks=copy.prepare('SELECT bytes FROM studio_asset_chunks WHERE asset_id=? ORDER BY offset').all(item.id);assert.equal(sha(Buffer.concat(chunks.map(c=>Buffer.from(c.bytes)))),item.sha256);}
  assert.equal(copy.prepare('SELECT original_asset_id FROM studio_asset_derivations WHERE derived_asset_id=?').get(d.id).original_asset_id,original.id);
 }finally{copy.close()}
});
test('original WAV com JUNK não entra em trilha nova até derivação, sem alterar revisão quando recusado',async t=>{
 const {f,p}=await context(t),source=wav({metadata:true}),original=await upload(f.r,p,source);
 assert.equal(source.toString('ascii',36,40),'JUNK');
 const save=asset=>({action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,tracks:[track(asset)]}});
 assert.equal((await f.r(e,save(original))).status,422);
 assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),p);
 const d=await good(f.r,a,derive(original));
 assert.equal((await f.r(e,{...save(d),draft:{...p.draft,tracks:[track(d,{durationMs:1001})]}})).status,422);
 assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),p);
 const next=await good(f.r,e,save(d));assert.equal(next.draft.tracks[0].assetId,d.id);assert.equal(next.reviewed,false);
});
test('compatibilidade EC01: referência original PCM16 mono 8k sem metadados permanece válida; normalização conserva revisão',async t=>{
 const {f,p}=await context(t),source=wav({rate:8000,metadata:false}),original=await upload(f.r,p,source);
 assert.equal(canonicalPcm(await read(f.r,original),{rate:8000,channels:1}).length/2,8000);
 // EC01 already approved this structurally canonical PCM original; EC03 must
 // not reject it merely because it is not a derived asset or not 48 kHz.
 const saved=await good(f.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,tracks:[track(original)]}});
 const approved=await good(f.r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:saved.revision});
 assert.equal(approved.reviewed,true);assert.equal(approved.draft.tracks[0].assetId,original.id);
 const duplicate=await good(f.r,e,{action:'duplicate',operationId:id(),projectId:id(),sourceId:p.id,sourceRevision:approved.revision});
 assert.equal(duplicate.reviewed,false);assert.equal(duplicate.draft.tracks[0].assetId,original.id);
 // The playback/export adapter may use canonical original bytes with proper
 // rate conversion, or obtain a normalized derivative to meet 48 kHz profile;
 // this explicitly requested derivation must produce actual resampled PCM.
 const normalized=await good(f.r,a,derive(original));assert.equal(normalized.originalAssetId,original.id);assert.notEqual(normalized.id,original.id);
 assert.equal(normalized.durationMs,1000);assert.equal(canonicalPcm(await read(f.r,normalized)).length/2,48000);
 assert.deepEqual(await read(f.r,original),source);assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),approved);
 assert.deepEqual(await good(f.r,e,{action:'get',projectId:duplicate.id}),duplicate);
});
test('derivação recusa ativo não ready, perfil desconhecido, caminho e replay divergente sem criar saída',async t=>{
 const {f,p}=await context(t),source=wav(),original=await upload(f.r,p,source);
 const pending=await good(f.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:source.length,sha256:sha(source),authorization:'own',provenance:'Fixture'});
 const before=await good(f.r,a,{action:'list',projectId:p.id});
 for(const req of [derive(pending),{...derive(original),profile:'arbitrary-external-codec'},{...derive(original),originalAssetId:'../planejatech.sqlite3'},{...derive(original),path:'arbitrary.wav'}])assert.equal((await f.r(a,req)).status,422);
 assert.deepEqual(await good(f.r,a,{action:'list',projectId:p.id}),before);
 const d=await good(f.r,a,derive(original));const op=id();await good(f.r,a,derive(original,op));
 const other=await upload(f.r,p,wav({frames:24000}));
 assert.equal((await f.r(a,derive(other,op))).status,409);
 assert.equal((await f.r(a,{...derive(original,op),profile:'arbitrary-external-codec'})).status,422);
 assert.equal((await good(f.r,a,{action:'inspect',assetId:d.id})).sha256,d.sha256);
});
test('quota da biblioteca conta original e derivado, falha de normalização não altera revisão nem bytes',async t=>{
 const {f,p}=await context(t),source=wav(),original=await upload(f.r,p,source);
 const {openMediaStore}=await import('../src/modules/estudio2/assets.mjs');
 const before=await good(f.r,a,{action:'list',projectId:p.id});
 const store=openMediaStore(f.dir,{libraryLimitBytes:source.length+100});
 try {assert.throws(()=>store.handle(derive(original)),error=>error.code==='validation_error'&&error.field==='quota');}
 finally {store.close();}
 assert.deepEqual(await good(f.r,a,{action:'list',projectId:p.id}),before);
 assert.deepEqual(await read(f.r,original),source);assert.deepEqual(await good(f.r,e,{action:'get',projectId:p.id}),p);
});
test('PCM canônico limite 180s e 20MiB: não corta 181s nem disfarça WAV comprimido',async t=>{
 const {f,p}=await context(t),source=wav({frames:180*48000,metadata:false});
 const original=await upload(f.r,p,source),d=await good(f.r,a,derive(original));
 assert.equal(d.durationMs,180000);assert.equal(d.bytes,44+180*48000*2);assert.equal(canonicalPcm(await read(f.r,d)).length/2,8640000);
 const tooLong=wav({frames:181*48000,metadata:false});
 const pending=await good(f.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:tooLong.length,sha256:sha(tooLong),authorization:'own',provenance:'Fixture'});
 for(let offset=0;offset<tooLong.length;offset+=1024*1024)await good(f.r,a,{action:'append',assetId:pending.id,offset,data:tooLong.subarray(offset,offset+1024*1024).toString('base64')});
 assert.equal((await f.r(a,{action:'complete',assetId:pending.id})).status,422);await good(f.r,a,{action:'abort',assetId:pending.id});
 const fake=Buffer.from('OggSfake compressed nonmusical fixture');
 const b=await good(f.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:fake.length,sha256:sha(fake),authorization:'own',provenance:'Fixture'});
 await good(f.r,a,{action:'append',assetId:b.id,offset:0,data:fake.toString('base64')});
 assert.equal((await f.r(a,{action:'complete',assetId:b.id})).status,422);
});

test('perfil estéreo 24k PCM16 conserva os dois canais e 180s sob 20MiB sem redução silenciosa',async t=>{
 const {f,p}=await context(t),source=wav({rate:24000,channels:2,frames:180*24000,metadata:true});
 const original=await upload(f.r,p,source),d=await good(f.r,a,derive(original,id(),'stereo-24k'));
 assert.equal(d.originalAssetId,original.id);assert.notEqual(d.id,original.id);assert.equal(d.durationMs,180000);
 assert.equal(d.bytes,44+180*24000*2*2);assert.ok(d.bytes<20*1024*1024);
 const pcm=canonicalPcm(await read(f.r,d),{rate:24000,channels:2});
 assert.equal(pcm.length/4,4320000);assert.equal(pcm.readInt16LE(0),4000);assert.equal(pcm.readInt16LE(2),-2000);
 assert.deepEqual(await read(f.r,original),source);
 const oversized48kStereo=44+180*48000*2*2;
 // Reject a declared input outside the existing per-asset quota before upload.
 assert.equal((await f.r(a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:oversized48kStereo,sha256:'0'.repeat(64),authorization:'own',provenance:'Sinal QA'})).status,422);
});

// Proposed mixer contract: bounded block, output planar Float32Array channels;
// timeline entries use assetId/kind/startMs/durationMs/volume/fadeInMs/fadeOutMs/ducking,
// sourceBlocks maps asset id -> [{startFrame,channels:[Float32Array]}] at sampleRate.
// Normalization is whole-timeline deterministic (not per-block); caller plans headroom.
const SR=48000,frames=SR,calibration=(amp,n=frames)=>Float32Array.from({length:n},(_,i)=>i%32<16?amp:-amp);
const rms=(v,from,to)=>Math.sqrt(v.subarray(from,to).reduce((n,x)=>n+x*x,0)/(to-from));
test('mixer respeita volume, atraso, silêncio, fade linear e queda de fundo marcada ao narrar',async()=>{
 const {mixBlock}=await import('../frontend/src/studio2/audio-mix.mjs');
 const srcA=id(),srcB=id(),sourceBlocks=new Map([[srcA,[{startFrame:0,channels:[calibration(.2)]}]],[srcB,[{startFrame:0,channels:[calibration(.1)]}]]]);
 const base={id:id(),assetId:srcA,kind:'music',startMs:0,durationMs:1000,volume:50,fadeInMs:100,fadeOutMs:100,ducking:true};
 const voice={id:id(),assetId:srcB,kind:'narration',startMs:300,durationMs:400,volume:100,fadeInMs:0,fadeOutMs:0,ducking:false};
 const render=timeline=>mixBlock({timeline,positionFrames:0,frameCount:frames,sourceBlocks,sampleRate:SR,headroom:1}).channels[0];
 const alone=render([base]),mixed=render([base,voice]),v=render([voice]);assert.equal(alone.length,frames);
 assert.equal(alone[0],0);assert.ok(Math.abs(alone.at(-1))<.001);
 assert.ok(rms(alone,6000,12000)>.095&&rms(alone,6000,12000)<.105);
 assert.equal(rms(v,0,12000),0);assert.equal(rms(v,38000,42000),0);
 const residual=Float32Array.from(mixed,(x,i)=>x-v[i]);
 assert.ok(rms(residual,20000,28000)<rms(alone,20000,28000)*.4);assert.ok(rms(residual,6000,12000)>.095);
 const unmarked=render([{...base,ducking:false},voice]);const residual2=Float32Array.from(unmarked,(x,i)=>x-v[i]);assert.ok(rms(residual2,20000,28000)>.095);
 assert.ok(mixed.every(Number.isFinite));assert.ok(mixed.every(n=>Math.abs(n)<=1));
});
test('mixer aplica headroom por timeline, resultado contínuo entre blocos e não corta pico em soma',async()=>{
 const {mixBlock,planHeadroom}=await import('../frontend/src/studio2/audio-mix.mjs');
 const assetId=id(),sourceBlocks=new Map([[assetId,[{startFrame:0,channels:[calibration(.8)]}]]]);
 const timeline=[0,1].map(()=>({id:id(),assetId,kind:'effect',startMs:0,durationMs:1000,volume:100,fadeInMs:0,fadeOutMs:0,ducking:false}));
 const headroom=planHeadroom({timeline});assert.ok(headroom>0&&headroom<=.625); // conservative bound may be .5
 const render=(positionFrames,frameCount)=>mixBlock({timeline,positionFrames,frameCount,sourceBlocks,sampleRate:SR,headroom}).channels[0];
 const whole=render(0,frames),first=render(0,12345),second=render(12345,frames-12345);
 assert.deepEqual(whole.subarray(0,12345),first);assert.deepEqual(whole.subarray(12345),second);
 assert.ok(whole.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));assert.ok(rms(whole,0,frames)>.1);
});

// B5 proposed migration regression: genuine staged historical migration, not
// a fabricated v20 DB. The same production openDatabase chain applies all
// historical SQL plus its real data hook. Require v20 registry BEFORE staging
// v21; the C2 implementation's array-identity check skips this backfill for a
// migration prefix, so the assertion is intentionally RED until corrected.
// Never INSERT the v20 registry by hand, change user_version, or use the full
// latest list to represent v20 after v21 has been introduced.
test('migração real v19→v20→v21, backup privado v20 restaurável e upgrade direto preservam PNG, WAV, registros e recibos',async t=>{
 const {mkdtemp,rm,readdir,copyFile,chmod,lstat,readFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {openDatabase,studioMigrations,appMigrations}=await import('../src/runtime/database.mjs');
 const {openStudioStore}=await import('../src/modules/estudio2/store.mjs');
 const {openMediaStore}=await import('../src/modules/estudio2/assets.mjs');
 const {studioMutation}=await import('../src/modules/estudio2/operations.mjs');
 const {verifyWindowsStoragePermissions}=await import('../src/runtime/windows-storage-permissions.mjs');
 const folders=[];
 t.after(async()=>{for(const folder of folders)await rm(folder,{recursive:true,force:true})});
 const folder=async()=>{const dir=await mkdtemp(join(tmpdir(),'studio-audio-upgrade-'));folders.push(dir);return dir};
 const original=await folder(),direct=await folder(),restored=await folder();
 const dbPath=dir=>join(dir,'planejatech.sqlite3');
 const migrationPrefix=version=>{const list=studioMigrations.filter(m=>m.version<=version);assert.equal(list.at(-1)?.version,version,'missing actual migration '+version);return list;};
 const version=db=>db.prepare('PRAGMA user_version').get().user_version;
 const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082','hex');
 const source=wav({rate:8000,metadata:false}),projectId=id(),pngId=id(),audioId=id();
 const character={id:id(),revision:1,name:'Personagem QA histórico',description:'Raposa fictícia',style:'Aquarela',approvedAssetId:pngId};
 const first={title:'Acervo histórico fictício',age:'infantil-3',kind:'video',theme:'Teste fictício',objectives:'Experimentar a escuta',scenes:[],slides:[],tracks:[],characters:[]};
 const second={...first,title:'Acervo histórico revisado',characters:[character],scenes:[{id:id(),text:'Cena QA',duration:2,background:'plain',characterVersionId:character.id,imageAssetId:null,motion:'still'}],tracks:[track({id:audioId})]};
 const approval={action:'approve',operationId:id(),projectId,expectedRevision:2};
 const expectedRegistry={id:character.id,revision:1,payload_hash:sha(Buffer.from(JSON.stringify([character.id,character.revision,character.name,character.description,character.style,pngId,sha(png)]))),asset_id:pngId,asset_sha256:sha(png)};
 function snapshot(db){
  return {
   projects:db.prepare('SELECT id,revision,checked_revision,payload_json FROM studio_projects ORDER BY id').all(),
   revisions:db.prepare('SELECT project_id,revision,reviewed,payload_json FROM studio_revisions ORDER BY project_id,revision').all(),
   assets:db.prepare('SELECT id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received,duration_ms,width,height FROM studio_assets ORDER BY id').all(),
   chunks:db.prepare('SELECT asset_id,offset,bytes FROM studio_asset_chunks ORDER BY asset_id,offset').all().map(r=>({...r,bytes:Buffer.from(r.bytes)})),
   receipts:db.prepare('SELECT action,operation_id,payload_hash,result_json FROM operations ORDER BY action,operation_id').all(),
  };
 }
 function verifyOld(db,expectedVersion,expected){
  assert.equal(version(db),expectedVersion);assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);assert.deepEqual(snapshot(db),expected);
 }
 function verifyRegistry(db){
  assert.deepEqual({...db.prepare('SELECT id,revision,payload_hash,asset_id,asset_sha256 FROM studio_character_versions WHERE id=?').get(character.id)},expectedRegistry);
  assert.equal(db.prepare('SELECT count(*) n FROM studio_character_versions').get().n,1);
 }
 async function backup(dir,target,prior,expected,{registry=false}={}){
  const matches=(await readdir(dir)).filter(n=>new RegExp('^planejatech-before-v'+target+'-.*\\.sqlite3$').test(n));
  assert.equal(matches.length,1,'one distinct backup before migration into v'+target);
  const path=join(dir,matches[0]),stat=await lstat(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal(stat.nlink,1);
  if(process.platform==='win32')assert.doesNotThrow(()=>verifyWindowsStoragePermissions([dir,path]));
  else{assert.equal(stat.mode&0o777,0o600);assert.equal(stat.uid,process.getuid());}
  const digest=sha(await readFile(path)),db=new DatabaseSync(path,{readOnly:true});
  try{verifyOld(db,prior,expected);if(registry)verifyRegistry(db);}finally{db.close();}
  assert.equal(sha(await readFile(path)),digest,'read-only verification must not modify backup bytes');
  return {path,digest};
 }
 // Seed the genuine v19 schema with two historical revisions, approved
 // snapshot, original PNG and WAV, and authentic transaction-generated
 // operation receipts. The subsequent v20 registry is NEVER seeded manually.
 const v19=openDatabase(original,{migrations:migrationPrefix(19)});
 let expected;
 try{
  assert.equal(version(v19),19);
  const mutate=studioMutation(v19),save1={action:'save',operationId:id(),projectId,expectedRevision:0,draft:first};
  mutate('studio2.save',save1,()=>{
   const raw=JSON.stringify(first);
   v19.prepare('INSERT INTO studio_projects(id,revision,checked_revision,payload_json) VALUES(?,1,NULL,?)').run(projectId,raw);
   v19.prepare('INSERT INTO studio_revisions(project_id,revision,reviewed,payload_json) VALUES(?,1,0,?)').run(projectId,raw);
   return {value:null,receipt:{id:projectId,revision:1,reviewed:false}};
  },()=>{throw Error('unexpected replay')});
  for(const [assetId,kind,mime,bytes,duration,width,height] of [[pngId,'image','image/png',png,null,1,1],[audioId,'audio','audio/wav',source,1000,null,null]]){
   const request={action:'begin',operationId:id(),projectId,kind,mime,bytes:bytes.length,sha256:sha(bytes),authorization:'authorized',provenance:'Original QA fictício autorizado'};
   mutate('studio2.upload.begin',request,()=>{
    v19.prepare("INSERT INTO studio_assets(id,project_id,kind,mime,byte_count,sha256,authorization,provenance,status,received,duration_ms,width,height) VALUES(?,?,?,?,?,?,?,?,'ready',?,?,?,?)").run(assetId,projectId,kind,mime,bytes.length,sha(bytes),request.authorization,request.provenance,bytes.length,duration,width,height);
    v19.prepare('INSERT INTO studio_asset_chunks VALUES(?,?,?)').run(assetId,0,bytes.subarray(0,20));
    v19.prepare('INSERT INTO studio_asset_chunks VALUES(?,?,?)').run(assetId,20,bytes.subarray(20));
    return {value:null,receipt:{id:assetId}};
   },()=>{throw Error('unexpected replay')});
  }
  const save2={action:'save',operationId:id(),projectId,expectedRevision:1,draft:second};
  mutate('studio2.save',save2,()=>{
   const raw=JSON.stringify(second);
   v19.prepare('UPDATE studio_projects SET revision=2,checked_revision=NULL,payload_json=? WHERE id=?').run(raw,projectId);
   v19.prepare('INSERT INTO studio_revisions(project_id,revision,reviewed,payload_json) VALUES(?,2,0,?)').run(projectId,raw);
   return {value:null,receipt:{id:projectId,revision:2,reviewed:false}};
  },()=>{throw Error('unexpected replay')});
  mutate('studio2.approve',approval,()=>{
   v19.prepare('UPDATE studio_projects SET checked_revision=2 WHERE id=?').run(projectId);
   v19.prepare('UPDATE studio_revisions SET reviewed=1 WHERE project_id=? AND revision=2').run(projectId);
   return {value:null,receipt:{id:projectId,revision:2,reviewed:true}};
  },()=>{throw Error('unexpected replay')});
  expected=snapshot(v19);assert.equal(expected.receipts.length,5);
 }finally{v19.close();}
 await copyFile(dbPath(original),dbPath(direct));if(process.platform!=='win32')await chmod(dbPath(direct),0o600);
 // Actual production v19→v20 migration, explicitly through 20. The registry
 // assertion below fails if the implementation only applies SQL and skips
 // the essential data hook; no test fallback/manual registration is allowed.
 const v20=openDatabase(original,{migrations:migrationPrefix(20)});
 try{verifyOld(v20,20,expected);verifyRegistry(v20);}finally{v20.close();}
 const before20=await backup(original,20,19,expected);
 // Actual v20→v21 migration. Its exact backup remains v20 even as future
 // released versions add v22/v23. Active-store assertions follow the actual
 // latest migration version, while historical boundary assertions stay exact.
 const v21=openDatabase(original,{migrations:migrationPrefix(21)});
 try{
  verifyOld(v21,21,expected);verifyRegistry(v21);
  assert.equal(v21.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='studio_asset_derivations'").get().n,1);
 }finally{v21.close();}
 const before21=await backup(original,21,20,expected,{registry:true});
 assert.notEqual(before20.path,before21.path);assert.equal(sha(await readFile(before20.path)),before20.digest);
 await copyFile(before21.path,dbPath(restored));if(process.platform!=='win32')await chmod(dbPath(restored),0o600);
 assert.equal(sha(await readFile(dbPath(restored))),before21.digest);
 const latest=studioMigrations.at(-1).version;assert.ok(latest>=21);
 async function verifyActive(dir){
  const store=openStudioStore(dir),media=openMediaStore(dir),db=new DatabaseSync(dbPath(dir),{readOnly:true});
  try{
   verifyOld(db,latest,expected);verifyRegistry(db);
   assert.deepEqual(store.handle({action:'get',projectId}),{id:projectId,revision:2,reviewed:true,draft:second});
   assert.deepEqual(store.handle({action:'getRevision',projectId,revision:1}),{id:projectId,revision:1,reviewed:false,draft:first});
   assert.deepEqual(store.handle(approval),store.handle({action:'get',projectId})); // receipt replay: no new state
   assert.deepEqual(snapshot(db),expected);
   for(const [assetId,bytes] of [[pngId,png],[audioId,source]]){
    assert.deepEqual(Buffer.from(media.read(assetId,0,bytes.length).data,'base64'),bytes);
    const inspected=media.handle({action:'inspect',assetId});
    assert.equal(inspected.sha256,sha(bytes));assert.equal(inspected.authorization,'authorized');assert.equal(inspected.provenance,'Original QA fictício autorizado');
   }
   const divergent={...second,characters:[{...character,description:'Tentativa conflitante'}]};
   assert.throws(()=>store.handle({action:'save',operationId:id(),projectId,expectedRevision:2,draft:divergent}),{code:'operation_conflict'});
   assert.deepEqual(snapshot(db),expected);
  }finally{db.close();media.close();store.close();}
  // Historical app modules still open a database at the active studio schema
  // without attempting destructive downgrade or losing the v20 registry.
  const app=openDatabase(dir,{migrations:appMigrations});
  try{verifyOld(app,latest,expected);verifyRegistry(app);}finally{app.close();}
 }
 await verifyActive(original);await verifyActive(restored);await verifyActive(direct);
 // Direct v19→latest must run v20 backfill and preserve original, with backup
 // of the actual incoming v19 state; the phased restore must also create its
 // own v20 backup identical in content, never alter the original checkpoint.
 await backup(direct,latest,19,expected);
 await backup(restored,latest,20,expected,{registry:true});
 assert.equal(sha(await readFile(before21.path)),before21.digest);
 assert.equal(sha(await readFile(before20.path)),before20.digest);
});

test('nova operação e pedidos equivalentes simultâneos reutilizam derivado pronto sem consumir quota; replay e perfil distinto permanecem válidos',async t=>{
 const {f,p}=await context(t),source=wav(),original=await upload(f.r,p,source);
 const firstRequest=derive(original),first=await good(f.r,a,firstRequest),before=await good(f.r,a,{action:'list',projectId:p.id});
 const requests=[derive(original),derive(original)];
 const results=await Promise.all(requests.map(request=>good(f.r,a,request)));
 for(const result of results)assert.deepEqual(result,first);
 assert.deepEqual(await good(f.r,a,{action:'list',projectId:p.id}),before);
 const {openMediaStore}=await import('../src/modules/estudio2/assets.mjs');
 const limited=openMediaStore(f.dir,{libraryLimitBytes:source.length+first.bytes});
 try{assert.deepEqual(limited.handle(derive(original)),first)}finally{limited.close();}
 for(const request of [firstRequest,...requests])assert.deepEqual(await good(f.r,a,request),first);
 const stereo=await good(f.r,a,derive(original,id(),'stereo-24k'));
 assert.notEqual(stereo.id,first.id);assert.equal(stereo.originalAssetId,original.id);assert.equal(stereo.profile,'stereo-24k');
 assert.equal((await f.r(a,{...requests[0],profile:'stereo-24k'})).status,409);
 assert.equal((await good(f.r,a,{action:'list',projectId:p.id})).length,3);
 const {r}=await f.restart();assert.deepEqual(await good(r,a,derive(original)),first);
 assert.deepEqual(await good(r,a,requests[0]),first);
 assert.deepEqual(await read(r,original),source);assert.equal(sha(await read(r,first)),first.sha256);
});

test('derivado existente com bytes adulterados não é reutilizado nem duplicado; original e recibos intactos',async t=>{
 const {f,p}=await context(t),source=wav(),original=await upload(f.r,p,source),request=derive(original),ready=await good(f.r,a,request);
 const db=new DatabaseSync(join(f.dir,'planejatech.sqlite3'));
 try{
  const prior=db.prepare('SELECT bytes FROM studio_asset_chunks WHERE asset_id=? AND offset=0').get(ready.id).bytes;
  const bad=Buffer.from(prior);bad[bad.length-1]^=1;
  db.prepare('UPDATE studio_asset_chunks SET bytes=? WHERE asset_id=? AND offset=0').run(bad,ready.id);
  const before=db.prepare('SELECT count(*) n FROM studio_assets').get().n,receipts=db.prepare('SELECT count(*) n FROM operations').get().n;
  assert.equal((await f.r(a,derive(original))).status,422);
  assert.equal((await f.r(a,request)).status,422);
  assert.equal(db.prepare('SELECT count(*) n FROM studio_assets').get().n,before);
  assert.equal(db.prepare('SELECT count(*) n FROM operations').get().n,receipts);
  db.prepare('UPDATE studio_asset_chunks SET bytes=? WHERE asset_id=? AND offset=0').run(prior,ready.id);
  assert.deepEqual(await good(f.r,a,request),ready);
  assert.deepEqual(await good(f.r,a,derive(original)),ready);
  assert.deepEqual(await read(f.r,original),source);
 }finally{db.close()}
});
