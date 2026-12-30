// Disposable common979 + R3 hypothetical NEXT only; no active migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setup,good,id} from './acomp-fixture.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {preservationStore} from '../src/modules/privacidade/backup.mjs';
import * as r4 from '../../R4/src/runtime/database.mjs';
import {preservationStore as r4Store} from '../../R4/src/modules/privacidade/backup.mjs';
import * as current from '../../common-qa-candidate-0356/src/runtime/database.mjs';
import {preservationStore as currentStore} from '../../common-qa-candidate-0356/src/modules/privacidade/backup.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex'),ep='/api/studio2',rights='/api/privacy/rights',institution={authority:'institution_authorized',confirmed:true},self={authority:'local_profile_owner',confirmed:true};
function readDb(file,fn){const db=new DatabaseSync(file,{readOnly:true});try{return fn(db)}finally{db.close()}}
const snapshot=db=>Object.fromEntries(['studio_presentation_intents','studio_presentation_slot','studio_presentation_exports','studio_revisions'].map(n=>[n,db.prepare('SELECT * FROM '+n+' ORDER BY rowid').all()]));
test('real v28 ready export, rights inventory/profile export and isolated backup restore preserve C01 slot, intent, actual PPTX bytes and receipts',async t=>{
 const h=await setup(t);await h.profile();
 const cls=await h.cls('Turma fictícia'),student=await h.student({classId:cls.classId,subjectId:cls.subjectId},'Estudante fictício QA');
 const p=await good(h.r,ep,{action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:{title:'Projeto fictício',kind:'slides',age:'infantil-3',theme:'Imaginação',objectives:'Escuta',scenes:[],slides:[{id:id(),title:'Quadro fictício',text:'Texto QA',duration:2,transition:'none',imageAssetId:null,videoAssetId:null,characterVersionId:null,audioAssetId:null,question:''}],tracks:[],characters:[],materials:[]}});
 const approved=await good(h.r,ep,{action:'approve',operationId:id(),projectId:p.id,expectedRevision:p.revision}),intentId=id();
 await good(h.r,ep,{action:'reservePresentationIntent',intentId,expectedGeneration:0,projectId:approved.id,expectedRevision:approved.revision,format:'pptx',readerProfile:'libreoffice-compatible'});
 const {manifest}=await good(h.r,ep,{action:'prepareReservedPresentation',intentId,expectedGeneration:0});
 const read={action:'readReservedPresentation',intentId,expectedGeneration:0,exportId:manifest.id,offset:0,length:1};
 const first=await good(h.r,ep,read),active=join(h.dir,'planejatech.sqlite3'),before=readDb(active,snapshot),output=Buffer.from(before.studio_presentation_exports[0].data);
 assert.equal(hash(output),manifest.sha256);assert.equal(output.subarray(0,2).toString(),'PK');assert.equal(Buffer.from(first.data,'base64')[0],output[0]);
 const inventory=await good(h.r,rights,{action:'studentInventory',...institution,classId:cls.classId,subjectId:cls.subjectId,enrollmentId:student.enrollmentId});
 assert.equal(inventory.counts.enrollments,1);assert.equal(inventory.complete,false);assert.equal(inventory.identityVerified,false);
 const csv=await good(h.r,rights,{action:'exportOwnProfile',...self});assert.equal(hash(Buffer.from(csv.base64,'base64')),csv.sha256);assert.doesNotMatch(Buffer.from(csv.base64,'base64').toString(),/Estudante fictício QA/);
 const operationId=id(),b=await good(h.r,rights,{action:'createPreservation',...institution,operationId});assert.equal(b.schema,28);
 const backup=join(h.dir,'planejatech-preservacao-'+b.backupId+'.sqlite3');assert.equal(hash(readFileSync(backup)),b.sha256);
 assert.deepEqual(await good(h.r,rights,{action:'verifyPreservation',...institution,backupId:b.backupId,sha256:b.sha256}),b);
 const restoreId=id(),restored=await good(h.r,rights,{action:'restorePreservationCopy',...institution,backupId:b.backupId,sha256:b.sha256,operationId:restoreId});
 assert.equal(restored.schema,28);assert.equal(restored.activeReplaced,false);const path=join(h.dir,'planejatech-restauracao-'+restoreId,'planejatech.sqlite3');
 assert.equal(hash(readFileSync(path)),b.sha256);assert.deepEqual(readDb(path,snapshot),before);assert.deepEqual(readDb(active,snapshot),before);
 assert.deepEqual(await good(h.r,ep,read),first);
 const r=await h.restart();assert.deepEqual(await good(r.r,ep,read),first);assert.deepEqual(await good(r.r,rights,{action:'createPreservation',...institution,operationId}),b);
});
for(const [version,old,oldStore] of [[26,r4,r4Store],[27,current,currentStore]])test('genuine historical v'+version+' backup survives hypothetical v28 migration, exact receipt and isolated bytes',t=>{
 const dir=mkdtempSync(join(tmpdir(),'c01-history-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let db=old.openDatabase(dir,{migrations:old.studioMigrations});let rec;
 try{rec=oldStore(dir,db).create(id());assert.equal(rec.schema,version)}finally{db.close()}
 const file=join(dir,'planejatech-preservacao-'+rec.backupId+'.sqlite3'),bytes=readFileSync(file);assert.equal(hash(bytes),rec.sha256);
 db=openDatabase(dir,{migrations:studioMigrations});
 try{
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,28);
  const store=preservationStore(dir,db);assert.deepEqual(store.verify(rec.backupId,rec.sha256),rec);assert.deepEqual(store.create(rec.backupId),rec);
  assert.equal(store.list()[0].status,'registered_not_reverified');const restored=store.restoreCopy(rec.backupId,rec.sha256,id());assert.equal(restored.schema,version);assert.equal(restored.activeReplaced,false);
  assert.deepEqual(readFileSync(join(dir,'planejatech-restauracao-'+restored.copyId,'planejatech.sqlite3')),bytes);assert.deepEqual(readFileSync(file),bytes);
  assert.equal(db.prepare('SELECT generation FROM studio_presentation_slot').get().generation,0);
 }finally{db.close()}
});
test('hypothetical v28 creation rejects unknown DDL, no receipt or backup published',t=>{
 const dir=mkdtempSync(join(tmpdir(),'c01-invalid-schema-')),db=openDatabase(dir,{migrations:studioMigrations});t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
 db.exec('CREATE TABLE unknown_lab_ddl(id TEXT)');const op=id();assert.throws(()=>preservationStore(dir,db).create(op),{code:'storage_error'});
 assert.equal(db.prepare('SELECT count(*) AS n FROM operations WHERE operation_id=?').get(op).n,0);
});
