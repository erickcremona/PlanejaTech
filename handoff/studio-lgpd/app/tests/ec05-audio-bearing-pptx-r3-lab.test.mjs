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

const malformed=['a'.repeat(37),'é'.repeat(36),Buffer.from('a'.repeat(36)),42,'BAD','00000000-0000-4000-8000-00000000000G'];
test('R3 nonnull malformed empty slot identity never projects as empty',async t=>{
 const f=await seed(t,'global');
 for(const bad of malformed){db(f.h,d=>d.prepare('UPDATE lab_audio_presentation_slot SET active_id=? WHERE singleton=1').run(bad));await deny(f,{action:'status'},503);await deny(f,f.q,503);}
});
test('R3 malformed reserved export never projects as legitimate NULL, no close/prepare or replay',async t=>{
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);
 for(const bad of malformed){db(f.h,d=>d.prepare('UPDATE lab_audio_presentation_intents SET export_id=? WHERE id=?').run(bad,f.q.intentId));await deny(f,{action:'status'},503);await deny(f,prepare(f.q),503);await deny(f,close(f.q),503);await deny(f,f.q,503);}
});
test('R3 malformed closed identity never replays close as valid historical receipt',async t=>{
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);await good(f.h.r,ep,close(f.q));
 for(const bad of malformed){db(f.h,d=>d.prepare('UPDATE lab_audio_presentation_intents SET export_id=? WHERE id=?').run(bad,f.q.intentId));await deny(f,close(f.q),503);}
});
test('R3 ready corrupt nonnull export never discloses old manifest or bytes',async t=>{
 const f=await seed(t,'global');await good(f.h.r,ep,f.q);const result=await good(f.h.r,ep,prepare(f.q));
 for(const bad of malformed){db(f.h,d=>d.prepare('UPDATE lab_audio_presentation_intents SET export_id=? WHERE id=?').run(bad,f.q.intentId));await deny(f,{action:'status'},503);await deny(f,{action:'read',intentId:f.q.intentId,expectedGeneration:0,exportId:result.manifest.id,offset:0,length:1},503);await deny(f,close(f.q),503);}
});
