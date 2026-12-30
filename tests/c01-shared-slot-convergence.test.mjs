import test from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import {DatabaseSync} from 'node:sqlite';import {join} from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {tmpdir} from 'node:os';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {good,id} from './acomp-fixture.mjs';
const e='/api/studio2',a=e+'/assets',ep=e+'/audio-presentation-lab',sha=b=>createHash('sha256').update(b).digest('hex'),profile='libreoffice-compatible-audio-structural-lab';
const ddl=`
CREATE TABLE lab_audio_presentation_slot(singleton INTEGER PRIMARY KEY CHECK(singleton=1),generation INTEGER NOT NULL,active_id TEXT);
INSERT INTO lab_audio_presentation_slot VALUES(1,0,NULL);
CREATE TABLE lab_audio_presentation_intents(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,revision INTEGER NOT NULL,generation INTEGER UNIQUE NOT NULL,choice_json TEXT NOT NULL,choice_sha256 TEXT NOT NULL,source_sha256 TEXT NOT NULL,status TEXT NOT NULL,export_id TEXT UNIQUE);
CREATE UNIQUE INDEX lab_audio_one_active ON lab_audio_presentation_intents((1)) WHERE status!='closed';
CREATE TABLE lab_audio_presentation_outputs(id TEXT PRIMARY KEY,intent_id TEXT UNIQUE NOT NULL REFERENCES lab_audio_presentation_intents(id),project_id TEXT NOT NULL,revision INTEGER NOT NULL,bytes INTEGER NOT NULL,sha256 TEXT NOT NULL,data BLOB NOT NULL);
`;
const sharedDDL=`CREATE TABLE lab_shared_presentation_authority(singleton INTEGER PRIMARY KEY CHECK(singleton=1),generation INTEGER NOT NULL CHECK(generation>=0),active_profile TEXT CHECK(active_profile IN ('silent','audio')),active_id TEXT,CHECK((active_profile IS NULL)=(active_id IS NULL)));
INSERT INTO lab_shared_presentation_authority VALUES(1,0,NULL,NULL);`;
async function setupShared(t,{shared=true}={}){
 const dir=await mkdtemp(join(tmpdir(),'shared-studio-'));let app;const db=openDatabase(dir,{migrations:studioMigrations});try{db.exec(ddl+sharedDDL)}finally{db.close()}
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 async function start(mode=shared){app=await startLocalApplication({dataDirectory:dir,prospectiveSharedPresentationFixture:mode});const base=app.address;
 const session=await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(session.status,200);const {sessionToken,csrfToken}=await session.json();
 return (path,data)=>fetch(base+path,{method:data===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(data===undefined?{}:{Origin:base,'Content-Type':'application/json','X-CSRF-Token':csrfToken})},...(data===undefined?{}:{body:JSON.stringify(data)})});}
 const h={dir,r:await start(),async restart(mode=shared){await app?.close();app=null;h.r=await start(mode);return h.r}};
 const legal=await good(h.r,'/api/privacy');await good(h.r,'/api/profile',{operationId:id(),expectedRevision:0,fullName:'Docente QA Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}});
 return h;
}
function wav(seconds,code=1,rate=16000){const frames=rate*seconds,b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);for(let i=0;i<frames;i++)b.writeInt16LE(i%(code*37)<code*18?3000:-3000,44+i*2);return b}
function db(h,fn){const d=new DatabaseSync(join(h.dir,'planejatech.sqlite3'));try{d.exec('PRAGMA foreign_keys=ON');return fn(d)}finally{d.close()}}
function snapshot(h){return db(h,d=>Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({name})=>[name,d.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()])))}
async function seed(h,mode,overrides={},rate=16000){const p=await good(h.r,e,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Apresentação fictícia',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[],tracks:[],characters:[],materials:[]}});
 const audio=mode==='silent'?[]:mode==='global'?[wav(4,1,rate)]:[wav(2,1,rate),wav(2,2,rate)],assets=[];for(const b of audio){const begin=await good(h.r,a,{action:'begin',operationId:id(),projectId:p.id,kind:'audio',mime:'audio/wav',bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Sinal próprio não musical QA'});await good(h.r,a,{action:'append',assetId:begin.id,offset:0,data:b.toString('base64')});assets.push(await good(h.r,a,{action:'complete',assetId:begin.id}))}
 const slides=Array.from({length:2},(_,i)=>({id:id(),title:'Quadro '+(i+1),text:'Texto fictício',duration:2,transition:i?'fade':'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:mode==='perSlide'?assets[i].id:null,question:''}));
 const tracks=mode==='global'?[{id:id(),assetId:assets[0].id,kind:'effect',startMs:0,durationMs:4000,volume:100,fadeInMs:0,fadeOutMs:0,slideId:null,ducking:false,...overrides}]:[];
 const saved=await good(h.r,e,{action:'save',operationId:id(),projectId:p.id,expectedRevision:p.revision,draft:{...p.draft,slides,tracks}}),approved=await good(h.r,e,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:saved.revision});
 const q={action:'reserve',intentId:id(),expectedGeneration:0,projectId:p.id,expectedRevision:approved.revision,format:'pptx',readerProfile:profile,audioMode:mode,confirmed:true};
 return {h,p:approved,q,audio,assets}
}
async function deny(f,q,status=422){const before=snapshot(f.h),r=await f.h.r(ep,q);assert.equal(r.status,status,await r.text());assert.deepEqual(snapshot(f.h),before)}
const prepare=q=>({action:'prepare',intentId:q.intentId,expectedGeneration:q.expectedGeneration}),close=q=>({action:'close',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});
async function read(r,q,m){let parts=[];for(let offset=0;offset<m.bytes;offset+=128*1024){const length=Math.min(128*1024,m.bytes-offset),v=await good(r,ep,{action:'read',intentId:q.intentId,expectedGeneration:q.expectedGeneration,exportId:m.id,offset,length});assert.equal(v.offset,offset);assert.equal(v.length,length);assert.equal(v.sha256,m.sha256);parts.push(Buffer.from(v.data,'base64'))}const b=Buffer.concat(parts);assert.equal(b.length,m.bytes);assert.equal(sha(b),m.sha256);return b}


const silentReserve=(p,gen)=>({action:'reservePresentationIntent',intentId:id(),expectedGeneration:gen,projectId:p.id,expectedRevision:p.revision,format:'pptx',readerProfile:'libreoffice-compatible'});
const silentPrepare=q=>({action:'prepareReservedPresentation',intentId:q.intentId,expectedGeneration:q.expectedGeneration});
const silentClose=q=>({action:'closePresentationIntent',intentId:q.intentId,expectedGeneration:q.expectedGeneration,confirmed:true});
async function refused(h,path,q,code){const before=snapshot(h),r=await h.r(path,q);assert.equal(r.status,code,await r.text());assert.deepEqual(snapshot(h),before)}
function outputs(h){return db(h,d=>({silent:d.prepare('SELECT id,sha256,byte_count AS bytes,data FROM studio_presentation_exports ORDER BY id').all(),audio:d.prepare('SELECT id,sha256,bytes,data FROM lab_audio_presentation_outputs ORDER BY id').all()}))}
async function sharedStatus(h){return good(h.r,e,{action:'presentationIntentStatus'})}
function recordAudio(mode,fixture,bytes){const dir=process.env.SHARED_STUDIO_EVIDENCE;if(!dir)return;writeFileSync(join(dir,mode+'.pptx'),bytes,{mode:0o600});writeFileSync(join(dir,mode+'.json'),JSON.stringify({pptxSha256:sha(bytes),soundHashes:fixture.audio.map(sha),soundBytes:fixture.audio.map(x=>x.length),readerPlaybackVerified:false}),{mode:0o600})}
test('shared silent active denies concurrent audio even after restart, then explicit close preserves artifact and permits exact next audio',async t=>{
 const h=await setupShared(t),silent=await seed(h,'silent'),audio=await seed(h,'global'),s=silentReserve(silent.p,0);await good(h.r,e,s);await h.restart();
 await refused(h,ep,audio.q,409);const ready=await good(h.r,e,silentPrepare(s));assert.equal(ready.status,'ready');const saved=outputs(h);assert.equal(saved.silent.length,1);assert.equal(saved.audio.length,0);assert.equal(sha(saved.silent[0].data),ready.manifest.sha256);const old=process.env.SHARED_R23_APP;if(old){const {pptx}=await import(pathToFileURL(join(old,'src/modules/documentos/pptx.mjs')).href);const expected=pptx(silent.p.draft.slides.map(x=>({...x,image:null})),()=>{throw Error('unexpected asset')},{readerProfile:'libreoffice-compatible',format:'pptx'});assert.deepEqual(Buffer.from(saved.silent[0].data),expected);if(process.env.SHARED_STUDIO_EVIDENCE)writeFileSync(join(process.env.SHARED_STUDIO_EVIDENCE,'silent.pptx'),expected,{mode:0o600})}
 await refused(h,ep,prepare(audio.q),409);assert.equal((await good(h.r,e,silentClose(s))).generation,1);assert.deepEqual(outputs(h),saved);
 const aq={...audio.q,expectedGeneration:1};await good(h.r,ep,aq);await h.restart();await refused(h,e,silentReserve(silent.p,1),409);await refused(h,e,silentPrepare(s),409);
 const r=await good(h.r,ep,prepare(aq));assert.equal(r.manifest.readerPlaybackVerified,false);assert.equal(r.manifest.structuralOnly,true);const artifact=await read(h.r,aq,r.manifest);assert.equal(sha(artifact),r.manifest.sha256);recordAudio('global',audio,artifact);
 const out=outputs(h);assert.equal(out.audio.length,1);assert.deepEqual(out.silent,saved.silent);await refused(h,e,{action:'readPresentation',exportId:r.manifest.id,offset:0,length:1},409);await good(h.r,ep,close(aq));assert.deepEqual(outputs(h),out);assert.equal((await sharedStatus(h)).generation,2);
});
test('shared audio reservation denies silent reserve/fence and altered profile/consent; close and replay do not disturb next current intent',async t=>{
 const h=await setupShared(t),audio=await seed(h,'perSlide'),silent=await seed(h,'silent');await refused(h,ep,{...audio.q,confirmed:false},422);await good(h.r,ep,audio.q);
 await refused(h,e,silentReserve(silent.p,0),409);await refused(h,e,{action:'fenceEmptyPresentationIntent',expectedGeneration:0,confirmed:true},409);
 await refused(h,ep,{...audio.q,audioMode:'global'},409);const ready=await good(h.r,ep,prepare(audio.q));recordAudio('perSlide',audio,await read(h.r,audio.q,ready.manifest));const out=outputs(h);await good(h.r,ep,close(audio.q));
 const s=silentReserve(silent.p,1);await good(h.r,e,s);const before=snapshot(h);const closed=await good(h.r,ep,close(audio.q));assert.equal(closed.status,'closed');assert.deepEqual(snapshot(h),before);await refused(h,ep,prepare(audio.q),409);assert.deepEqual(outputs(h),out);
});
test('joint quota checks actual retained audio+silent count without second budget',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global'),silent=await seed(h,'silent');await good(h.r,ep,audio.q);const r=await good(h.r,ep,prepare(audio.q));await good(h.r,ep,close(audio.q));const actual=outputs(h);
 db(h,d=>{const insert=d.prepare("INSERT INTO studio_presentation_exports VALUES(?,?,?,'pptx',?,?,?)");for(let i=0;i<99;i++){const b=Buffer.from('fixture retained '+i);insert.run(id(),silent.p.id,silent.p.revision,sha(b),b.length,b)}});
 const s=silentReserve(silent.p,1);await good(h.r,e,s);await refused(h,e,silentPrepare(s),422);assert.equal(outputs(h).audio[0].sha256,r.manifest.sha256);assert.deepEqual(outputs(h).audio,actual.audio);
});
test('shared audio source stale after edit rejects prepare and read but explicit close preserves prior bytes',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global');await good(h.r,ep,audio.q);const r=await good(h.r,ep,prepare(audio.q)),out=outputs(h);
 await good(h.r,e,{action:'save',operationId:id(),projectId:audio.p.id,expectedRevision:audio.p.revision,draft:{...audio.p.draft,title:'Revisão fictícia'}});
 await refused(h,ep,prepare(audio.q),409);await refused(h,ep,{action:'read',intentId:audio.q.intentId,expectedGeneration:0,exportId:r.manifest.id,offset:0,length:1},409);await good(h.r,ep,close(audio.q));assert.deepEqual(outputs(h),out);
});

test('shared cannot reopen as uncoordinated default while any shared fixture state exists',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global');await good(h.r,ep,audio.q);const before=snapshot(h);await assert.rejects(h.restart(false));assert.deepEqual(snapshot(h),before);await h.restart(true);assert.equal((await good(h.r,ep,{action:'status'})).intentId,audio.q.intentId);
});
test('two actual concurrent requests on same generation produce only one shared reservation',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global'),silent=await seed(h,'silent'),s=silentReserve(silent.p,0);
 const rs=await Promise.all([h.r(e,s),h.r(ep,audio.q)]);assert.deepEqual(rs.map(r=>r.status).sort(),[200,409]);
 const state=db(h,d=>d.prepare('SELECT * FROM lab_shared_presentation_authority').get());
 assert.ok([s.intentId,audio.q.intentId].includes(state.active_id));assert.equal(state.generation,0);assert.equal(db(h,d=>d.prepare("SELECT (SELECT count(*) FROM studio_presentation_intents WHERE status!='closed')+(SELECT count(*) FROM lab_audio_presentation_intents WHERE status!='closed') n").get().n),1);
});
test('final shared authority trigger cannot alter newly selected source after underlying engine success',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global');db(h,d=>d.exec("CREATE TRIGGER corrupt_source AFTER UPDATE ON lab_shared_presentation_authority BEGIN UPDATE studio_projects SET checked_revision=NULL WHERE id='"+audio.p.id+"'; END"));
 await refused(h,ep,audio.q,409);db(h,d=>d.exec('DROP TRIGGER corrupt_source'));assert.equal((await good(h.r,ep,audio.q)).current,true);
});
test('shared actual retained byte budget combines profiles, not declared lengths',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global'),silent=await seed(h,'silent');await good(h.r,ep,audio.q);const ready=await good(h.r,ep,prepare(audio.q));await good(h.r,ep,close(audio.q));
 const M=1024*1024,remaining=250*M-ready.manifest.bytes-1,blocks=[64*M,64*M,64*M,remaining-192*M],zero=Buffer.alloc(M);
 db(h,d=>{for(const n of blocks){const hash=createHash('sha256');for(let o=0;o<n;o+=M)hash.update(zero.subarray(0,Math.min(M,n-o)));d.prepare("INSERT INTO studio_presentation_exports VALUES(?,?,?,'pptx',?,?,zeroblob(?))").run(id(),silent.p.id,silent.p.revision,hash.digest('hex'),n,n)}});
 const s=silentReserve(silent.p,1);await good(h.r,e,s);const state=()=>db(h,d=>({retained:d.prepare('SELECT count(*) n,sum(length(data)) bytes FROM studio_presentation_exports').get(),audio:d.prepare('SELECT count(*) n,sum(length(data)) bytes FROM lab_audio_presentation_outputs').get(),slot:d.prepare('SELECT * FROM lab_shared_presentation_authority').get(),intents:d.prepare('SELECT id,status,export_id FROM studio_presentation_intents').all()}));const before=state();assert.equal(before.retained.bytes+before.audio.bytes,250*M-1);
 const r=await h.r(e,silentPrepare(s));assert.equal(r.status,422,await r.text());assert.deepEqual(state(),before);
});
test('shared authority malformed metadata is rejected before unbounded SQLite hydration',async t=>{
 const h=await setupShared(t),large='x'.repeat(1024*1024);
 const {sharedPresentationFixtureLab}=await import('../src/modules/estudio2/c01-shared-slot-lab.mjs');
 db(h,real=>{real.prepare("UPDATE lab_shared_presentation_authority SET active_profile='audio',active_id=? WHERE singleton=1").run(large);
 const seen=[];const inspect=o=>{if(typeof o==='string'&&Buffer.byteLength(o)>192*1024)seen.push(o.length);else if(o&&typeof o==='object'&&!(o instanceof Uint8Array))Object.values(o).forEach(inspect);return o};const wrapped={exec:real.exec.bind(real),prepare(sql){const a=real.prepare(sql);return {get(...args){return inspect(a.get(...args))},all(...args){return inspect(a.all(...args))},*iterate(...args){for(const r of a.iterate(...args))yield inspect(r)},run:a.run.bind(a)}}};
 assert.throws(()=>sharedPresentationFixtureLab(wrapped));assert.deepEqual(seen,[],'shared authority hydrated malformed large ID');
 });
});
test('shared active audio malformed choice never hydrates huge text in manager prior to own engine validation',async t=>{
 const h=await setupShared(t),audio=await seed(h,'global');await good(h.r,ep,audio.q);
 const {sharedPresentationFixtureLab}=await import('../src/modules/estudio2/c01-shared-slot-lab.mjs');
 db(h,real=>{real.prepare('UPDATE lab_audio_presentation_intents SET choice_json=? WHERE id=?').run('x'.repeat(1024*1024),audio.q.intentId);
 const seen=[];const inspect=o=>{if(typeof o==='string'&&Buffer.byteLength(o)>192*1024)seen.push(o.length);else if(o&&typeof o==='object'&&!(o instanceof Uint8Array))Object.values(o).forEach(inspect);return o};const wrapped={exec:real.exec.bind(real),prepare(sql){const a=real.prepare(sql);return {get(...args){return inspect(a.get(...args))},all(...args){return inspect(a.all(...args))},*iterate(...args){for(const r of a.iterate(...args))yield inspect(r)},run:a.run.bind(a)}}};
 assert.throws(()=>sharedPresentationFixtureLab(wrapped).audioHandle({action:'status'}));assert.deepEqual(seen,[],'shared manager hydrated malformed large choice');
 });
});

import {deflateSync,crc32} from 'node:zlib';
function noiseImage(){
 const w=512,h=512,raw=Buffer.alloc(h*(1+w*3));let n=0x12345678;
 for(let y=0;y<h;y++)for(let x=1;x<=w*3;x++){n^=n<<13;n^=n>>>17;n^=n<<5;raw[y*(1+w*3)+x]=n&255;}
 const box=(name,data)=>{const tag=Buffer.from(name),b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);tag.copy(b,4);data.copy(b,8);b.writeUInt32BE(crc32(Buffer.concat([tag,data])),8+data.length);return b;};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),box('IHDR',ihdr),box('IDAT',deflateSync(raw)),box('IEND',Buffer.alloc(0))]);
}

test('shared silent real image and PPTX status/read never hydrate full SQLite BLOB',async t=>{
 const h=await setupShared(t),f=await seed(h,'silent'),b=noiseImage();assert.ok(b.length>128*1024);
 const up=await good(h.r,a,{action:'begin',operationId:id(),projectId:f.p.id,kind:'image',mime:'image/png',bytes:b.length,sha256:sha(b),authorization:'own',provenance:'Imagem fictícia QA própria'});
 await good(h.r,a,{action:'append',assetId:up.id,offset:0,data:b.toString('base64')});const readyAsset=await good(h.r,a,{action:'complete',assetId:up.id});
 const saved=await good(h.r,e,{action:'save',operationId:id(),projectId:f.p.id,expectedRevision:f.p.revision,draft:{...f.p.draft,slides:f.p.draft.slides.map(x=>({...x,imageAssetId:readyAsset.id}))}}),p=await good(h.r,e,{action:'approve',operationId:id(),projectId:f.p.id,expectedRevision:saved.revision});
 const q=silentReserve(p,0);await good(h.r,e,q);const manifest=(await good(h.r,e,silentPrepare(q))).manifest;assert.ok(manifest.bytes>128*1024);
 const {sharedPresentationFixtureLab}=await import('../src/modules/estudio2/c01-shared-slot-lab.mjs');
 db(h,real=>{const seen=[];const inspect=o=>{if(o instanceof Uint8Array&&o.byteLength>128*1024)seen.push(o.byteLength);else if(typeof o==='string'&&Buffer.byteLength(o)>192*1024)seen.push(o.length);else if(o&&typeof o==='object'&&!(o instanceof Uint8Array))Object.values(o).forEach(inspect);return o};const wrapped={exec:real.exec.bind(real),prepare(sql){const a=real.prepare(sql);return {get(...args){return inspect(a.get(...args))},all(...args){return inspect(a.all(...args))},*iterate(...args){for(const r of a.iterate(...args))yield inspect(r)},run:a.run.bind(a)}}};
 const lab=sharedPresentationFixtureLab(wrapped);assert.equal(lab.handle({action:'presentationIntentStatus'}).manifest.sha256,manifest.sha256);
 const parts=[];for(let offset=0;offset<manifest.bytes;offset+=256*1024){const length=Math.min(256*1024,manifest.bytes-offset),x=lab.handle({action:'readReservedPresentation',intentId:q.intentId,expectedGeneration:0,exportId:manifest.id,offset,length});assert.equal(x.length,length);parts.push(Buffer.from(x.data,'base64'))};assert.equal(sha(Buffer.concat(parts)),manifest.sha256);assert.deepEqual(seen,[],'shared silent status/read hydrated full BLOB');
 });
});
test('shared malformed nonnull identity types cannot impersonate empty and invalid retained metadata blocks both profiles',async t=>{
 const h=await setupShared(t);for(const bad of ['x'.repeat(37),'é'.repeat(36),Buffer.from('a'.repeat(36)),42,'BAD']){
 db(h,d=>d.prepare("UPDATE lab_shared_presentation_authority SET active_profile='audio',active_id=? WHERE singleton=1").run(bad));await refused(h,e,{action:'presentationIntentStatus'},503);await refused(h,ep,{action:'status'},503)}
 db(h,d=>d.exec('UPDATE lab_shared_presentation_authority SET active_profile=NULL,active_id=NULL'));const f=await seed(h,'global');await good(h.r,ep,f.q);const r=await good(h.r,ep,prepare(f.q));await good(h.r,ep,close(f.q));db(h,d=>d.prepare('UPDATE lab_audio_presentation_outputs SET bytes=bytes+1 WHERE id=?').run(r.manifest.id));await refused(h,e,{action:'presentationIntentStatus'},503);await refused(h,ep,{action:'status'},503);
});
test('shared combined 1001 retained intents reject before any reservation',async t=>{
 const h=await setupShared(t),f=await seed(h,'global');db(h,d=>{const insert=d.prepare("INSERT INTO lab_audio_presentation_intents VALUES(?,?,?,?,?,?,?,'closed',NULL)");for(let i=0;i<1001;i++)insert.run(id(),f.p.id,f.p.revision,i,'{}','a'.repeat(64),'b'.repeat(64));d.exec('UPDATE lab_shared_presentation_authority SET generation=1001; UPDATE lab_audio_presentation_slot SET generation=1001; UPDATE studio_presentation_slot SET generation=1001;')});
 await refused(h,e,{action:'presentationIntentStatus'},503);await refused(h,ep,{...f.q,expectedGeneration:1001},503);
});
