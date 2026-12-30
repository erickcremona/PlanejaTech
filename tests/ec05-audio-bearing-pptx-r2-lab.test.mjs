import test from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';import {writeFileSync,mkdirSync} from 'node:fs';
import {setup,good,id} from './acomp-fixture.mjs';
const e='/api/studio2',a=e+'/assets',ep=e+'/audio-presentation-lab',sha=b=>createHash('sha256').update(b).digest('hex'),profile='libreoffice-compatible-audio-structural-lab';
const ddl=`
CREATE TABLE lab_audio_presentation_slot(singleton INTEGER PRIMARY KEY CHECK(singleton=1),generation INTEGER NOT NULL,active_id TEXT);
INSERT INTO lab_audio_presentation_slot VALUES(1,0,NULL);
CREATE TABLE lab_audio_presentation_intents(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,revision INTEGER NOT NULL,generation INTEGER UNIQUE NOT NULL,choice_json TEXT NOT NULL,choice_sha256 TEXT NOT NULL,source_sha256 TEXT NOT NULL,status TEXT NOT NULL,export_id TEXT UNIQUE);
CREATE UNIQUE INDEX lab_audio_one_active ON lab_audio_presentation_intents((1)) WHERE status!='closed';
CREATE TABLE lab_audio_presentation_outputs(id TEXT PRIMARY KEY,intent_id TEXT UNIQUE NOT NULL REFERENCES lab_audio_presentation_intents(id),project_id TEXT NOT NULL,revision INTEGER NOT NULL,bytes INTEGER NOT NULL,sha256 TEXT NOT NULL,data BLOB NOT NULL);
`;
function wav(seconds,code=1,rate=16000){const frames=rate*seconds,b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);for(let i=0;i<frames;i++)b.writeInt16LE(i%(code*37)<code*18?3000:-3000,44+i*2);return b}
function db(h,fn){const d=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{d.exec('PRAGMA foreign_keys=ON');return fn(d)}finally{d.close()}}
function snapshot(h){return db(h,d=>Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()])))}
async function seed(t,mode,overrides={},rate=16000){const h=await setup(t);await h.profile();db(h,d=>d.exec(ddl));const p=await good(h.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação fictícia',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const audio=mode==='global'?[wav(4,1,rate)]:[wav(2,1,rate),wav(2,2,rate)],assets=[];for(const b of audio){const begin=await good(h.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Sinal próprio não musical QA'});await good(h.r,a,{action:'append',assetId:begin.id,offset:0,data:b.toString('base64')});assets.push(await good(h.r,a,{action:'complete',assetId:begin.id}))}
 const slides=Array.from({length:2},(_,i)=>({id:id(),title:'Quadro '+(i+1),text:'Texto fictício',duration:2,transition:i?'fade':'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:mode==='perSlide'?assets[i].id:null,question:''}));
 const tracks=mode==='global'?[{id:id(),assetId:assets[0].id,kind:'effect',startMs:0,durationMs:4000,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false,...overrides}]:[];
 const saved=await good(h.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides,tracks}}),approved=await good(h.r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:saved.revision});
 const q={action:'reserve',intentId:id(),expectedGeneration:0,projectId:p.id,expectedRevision:approved.revision,format:'pptx',readerProfile:profile,audioMode:mode,confirmed:true};
 return {h,p:approved,q,audio,assets}
}
async function deny(f,q,status=422){const before=snapshot(f.h),r=await f.h.r(ep,q);assert.equal(r.status,status,await r.text());assert.deepEqual(snapshot(f.h),before)}
const prepare=q=>({action:'prepare',intentId:q.intentId,expectedGeneration:q.expectedGeneration}),close=q=>({action:'close',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});
async function read(r,q,m){let parts=[];for(let offset=0;offset<m.bytes;offset+=128*1024){const length=Math.min(128*1024,m.bytes-offset),v=await good(r,ep,{action:'read',intentId:q.intentId,expectedGeneration:q.expectedGeneration,exportId:m.id,offset,length});assert.equal(v.offset,offset);assert.equal(v.length,length);assert.equal(v.sha256,m.sha256);parts.push(Buffer.from(v.data,'base64'))}const b=Buffer.concat(parts);assert.equal(b.length,m.bytes);assert.equal(sha(b),m.sha256);return b}
for(const mode of ['global','perSlide'])test('actual reviewed '+mode+' audio bearing reserve prepare read restart close, exact bytes and no legacy bypass',async t=>{
 const f=await seed(t,mode),before=snapshot(f.h);await deny(f,{...f.q,confirmed:false});await deny(f,{...f.q,omitPerSlideAudioConfirmed:true});await deny(f,{...f.q,audioMode:mode==='global'?'perSlide':'global'});
 const reserved=await good(f.h.r,ep,f.q);assert.equal(reserved.status,'reserved');assert.equal(reserved.qualification,'not_established');assert.equal(reserved.audioMode,mode);assert.deepEqual(await good(f.h.r,ep,f.q),reserved);
 const ready=await good(f.h.r,ep,prepare(f.q));assert.equal(ready.status,'ready_structural_only');assert.equal(ready.readerPlaybackVerified,false);assert.equal(ready.manifest.audioMode,mode);const b=await read(f.h.r,f.q,ready.manifest);
 assert.ok(b.subarray(0,4).equals(Buffer.from('PK\x03\x04')));for(const bytes of f.audio)assert.ok(b.includes(bytes));const next=await f.h.restart();assert.deepEqual(await good(next.r,ep,{action:'status'}),ready);assert.deepEqual(await read(next.r,f.q,ready.manifest),b);
 const legacy=await next.r(e,{action:'readPresentation',exportId:ready.manifest.id,offset:0,length:1});assert.ok([409,422].includes(legacy.status));const old=await next.r(e,{action:'reservePresentationIntent',intentId:id(),expectedGeneration:0,projectId:f.p.id,expectedRevision:f.p.revision,format:'pptx',readerProfile:'libreoffice-compatible'});assert.ok([409,422].includes(old.status));
 await good(next.r,ep,close(f.q));assert.equal((await good(next.r,ep,{action:'status'})).status,'empty');assert.equal((await next.r(ep,prepare(f.q))).status,409);assert.equal((await next.r(ep,{action:'read',intentId:f.q.intentId,expectedGeneration:0,exportId:ready.manifest.id,offset:0,length:1})).status,409);
 const after=snapshot(f.h);for(const [k,v] of Object.entries(before))if(!k.startsWith('lab_audio_'))assert.deepEqual(after[k],v,k);
 if(process.env.PLANEJA_AUDIO_LAB_EVIDENCE){mkdirSync(process.env.PLANEJA_AUDIO_LAB_EVIDENCE,{recursive:true});writeFileSync(join(process.env.PLANEJA_AUDIO_LAB_EVIDENCE,mode+'.pptx'),b);writeFileSync(join(process.env.PLANEJA_AUDIO_LAB_EVIDENCE,mode+'.json'),JSON.stringify({pptxSha256:sha(b),soundHashes:f.audio.map(sha),soundBytes:f.audio.map(x=>x.length),mode})+'\n')}
});
test('unsupported global mixer settings are never silently omitted',async t=>{const f=await seed(t,'global',{volume:70});await deny(f,f.q);});
test('stale review, damaged audio and output fail closed; after-write corruption rolls back',async t=>{const f=await seed(t,'global');for(const headers of [{Authorization:'Bearer wrong'},{'X-CSRF-Token':'bad'},{Origin:'https://example.invalid'}])assert.ok([401,403].includes((await f.h.r(ep,f.q,headers)).status));await good(f.h.r,ep,f.q);
 db(f.h,d=>d.exec("CREATE TRIGGER corrupt_audio_intent AFTER INSERT ON lab_audio_presentation_outputs BEGIN UPDATE lab_audio_presentation_outputs SET data=zeroblob(bytes) WHERE id=NEW.id; END"));await deny(f,prepare(f.q),503);db(f.h,d=>d.exec('DROP TRIGGER corrupt_audio_intent'));const ready=await good(f.h.r,ep,prepare(f.q));
 db(f.h,d=>d.prepare('UPDATE lab_audio_presentation_outputs SET data=zeroblob(bytes) WHERE id=?').run(ready.manifest.id));await deny(f,{action:'read',intentId:f.q.intentId,expectedGeneration:0,exportId:ready.manifest.id,offset:0,length:1},503);
});
test('late prepare after new project revision, wrong mode and corrupted source bytes denied',async t=>{const f=await seed(t,'perSlide');await good(f.h.r,ep,f.q);const old=snapshot(f.h);await good(f.h.r,e,{action:'save',operationId:id(),projectId:f.p.id,expectedRevision:f.p.revision,draft:{...f.p.draft,title:'Revisão não aprovada'}});await deny(f,prepare(f.q),409);await good(f.h.r,ep,close(f.q));
 const f2=await seed(t,'global');db(f2.h,d=>d.prepare('UPDATE studio_asset_chunks SET bytes=zeroblob(length(bytes)) WHERE asset_id=?').run(f2.assets[0].id));await deny(f2,f2.q,409);assert.ok(old.lab_audio_presentation_intents.length===1);
});
test('exact audio duration mismatch and changed reviewed authorization/provenance cannot export',async t=>{
 const short=await seed(t,'global',{durationMs:3000});await deny(short,short.q);
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);db(f.h,d=>d.prepare("UPDATE studio_assets SET authorization='authorized',provenance='Revisado depois' WHERE id=?").run(f.assets[0].id));await deny(f,prepare(f.q),409);const status=await good(f.h.r,ep,{action:'status'});assert.equal(status.current,false);assert.equal(status.manifest,undefined);await good(f.h.r,ep,close(f.q));
});
test('R2 real SQLite source/output status/read never hydrate BLOB larger than 128KiB',async t=>{
 const f=await seed(t,'global',{},48000);await good(f.h.r,ep,f.q);const ready=await good(f.h.r,ep,prepare(f.q));const {audioPresentationLab}=await import('../src/modules/estudio2/c01-audio-bearing-lab.mjs');
 db(f.h,real=>{const hydrated=[];const inspect=(o)=>{if(o&&typeof o==='object'){if(o instanceof Uint8Array&&o.byteLength>128*1024)hydrated.push(o.byteLength);else if(Array.isArray(o))o.forEach(inspect);else if(!(o instanceof Uint8Array))Object.values(o).forEach(inspect)}return o};const wrapped={exec:real.exec.bind(real),prepare(sql){const s=real.prepare(sql);return {get(...args){return inspect(s.get(...args))},all(...args){return inspect(s.all(...args))},*iterate(...args){for(const row of s.iterate(...args))yield inspect(row)},run:s.run.bind(s)}}};
  const lab=audioPresentationLab(wrapped),status=lab.handle({action:'status'});assert.equal(status.manifest.sha256,ready.manifest.sha256);const data=lab.handle({action:'read',intentId:f.q.intentId,expectedGeneration:0,exportId:ready.manifest.id,offset:0,length:1024});assert.equal(Buffer.from(data.data,'base64').length,1024);assert.deepEqual(hydrated,[],'actual SQLite returned full BLOB instead of bounded range');
 });
});
test('R2 oversized tampered export BLOB rejected before hydration, no false quota/manifest',async t=>{
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);const ready=await good(f.h.r,ep,prepare(f.q));const {audioPresentationLab}=await import('../src/modules/estudio2/c01-audio-bearing-lab.mjs');
 db(f.h,real=>{real.prepare('UPDATE lab_audio_presentation_outputs SET data=zeroblob(?) WHERE id=?').run(65*1024*1024,ready.manifest.id);const hydrated=[];const inspect=o=>{if(o&&typeof o==='object'){if(o instanceof Uint8Array&&o.byteLength>128*1024)hydrated.push(o.byteLength);else if(Array.isArray(o))o.forEach(inspect);else if(!(o instanceof Uint8Array))Object.values(o).forEach(inspect)}return o};const wrapped={exec:real.exec.bind(real),prepare(sql){const s=real.prepare(sql);return {get(...args){return inspect(s.get(...args))},all(...args){return inspect(s.all(...args))},*iterate(...args){for(const row of s.iterate(...args))yield inspect(row)},run:s.run.bind(s)}}};
  assert.throws(()=>audioPresentationLab(wrapped).handle({action:'status'}));assert.deepEqual(hydrated,[],'oversized actual SQLite BLOB was hydrated before bound');
 });
});
test('R2 oversized approved payload metadata rejected at SQL projection, no text hydration',async t=>{
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);const {audioPresentationLab}=await import('../src/modules/estudio2/c01-audio-bearing-lab.mjs');
 db(f.h,real=>{const huge='x'.repeat(1024*1024);real.prepare('UPDATE studio_projects SET payload_json=? WHERE id=?').run(huge,f.p.id);real.prepare('UPDATE studio_revisions SET payload_json=? WHERE project_id=? AND revision=?').run(huge,f.p.id,f.p.revision);const hydrated=[];const inspect=o=>{if(typeof o==='string'&&Buffer.byteLength(o)>192*1024)hydrated.push(o.length);else if(o&&typeof o==='object'&&!(o instanceof Uint8Array))Object.values(o).forEach(inspect);return o};const wrapped={exec:real.exec.bind(real),prepare(sql){const s=real.prepare(sql);return {get(...args){return inspect(s.get(...args))},all(...args){return inspect(s.all(...args))},*iterate(...args){for(const row of s.iterate(...args))yield inspect(row)},run:s.run.bind(s)}}};
  const status=audioPresentationLab(wrapped).handle({action:'status'});assert.equal(status.current,false);assert.equal(status.manifest,undefined);assert.deepEqual(hydrated,[]);
 });
});
test('R2 retained output length mismatch blocks new export, no quota based only on claimed bytes',async t=>{
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);const ready=await good(f.h.r,ep,prepare(f.q));await good(f.h.r,ep,close(f.q));db(f.h,d=>d.prepare('UPDATE lab_audio_presentation_outputs SET data=zeroblob(bytes+1) WHERE id=?').run(ready.manifest.id));
 const next={...f.q,intentId:id(),expectedGeneration:1};await good(f.h.r,ep,next);await deny(f,prepare(next),503);
});
