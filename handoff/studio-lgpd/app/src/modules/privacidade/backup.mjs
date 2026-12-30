import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {lstatSync,readdirSync,openSync,closeSync,readSync,fstatSync,fsyncSync,chmodSync,unlinkSync,mkdirSync,rmdirSync,copyFileSync,constants} from 'node:fs';
import {join} from 'node:path';
import {safeDataDirectory,studioMigrations,runTransaction,storageProblem as problem} from '../../runtime/database.mjs';
import {verifyWindowsStoragePermissions} from '../../runtime/windows-storage-permissions.mjs';
import {invalid,uuid} from '../acompanhamento/common.mjs';

// Homologation-only bounded copies. No external export, retention inference,
// purge or replacement of the active database. Local copies are NOT a
// device-loss/disaster recovery guarantee.
const LIMIT=512*1024*1024,MAX_COPIES=2;
// Explicit historical policy; never infer a supported receipt from the latest
// migration or caller-supplied number. Future schema adoption needs review.
// HYPOTHETICAL C01 R3 LAB ONLY: never an active migration reservation.
const CURRENT_SCHEMA=28,knownSchemas=new Map([
 [26,'9677ac4024520fde988bd73e614e00ecb48dab90871a1e6037ba897059120b17'],
 [27,'e63afe25a1c8037e3114d511ba3362801de59a635239d4033f613f6d3b9218a1'],
 [28,'612552dbdd8f9c5eb39768bff09e2bfce31872eb1141c526a3819e3150701f44']
]);
function schemaInventory(db){
 const rows=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name LIMIT 257').all();
 if(rows.length>256||rows.some(row=>typeof row.name!=='string'||row.name.length>256||typeof row.tbl_name!=='string'||row.tbl_name.length>256||row.sql!==null&&(typeof row.sql!=='string'||row.sql.length>32768)))throw problem();
 return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
const backupName=id=>'planejatech-preservacao-'+id+'.sqlite3';
const restoreName=id=>'planejatech-restauracao-'+id;
const exists=path=>{try{return lstatSync(path)}catch(e){if(e?.code==='ENOENT')return null;throw problem()}};
function metadata(file,{active=false}={}){
 const s=exists(file);
 if(!s||!s.isFile()||s.isSymbolicLink()||s.nlink!==1||(!active&&s.size>LIMIT)||s.size<=0||process.platform!=='win32'&&(s.uid!==process.getuid()||(s.mode&0o077)!==0))throw problem();
 return s;
}
function fingerprint(file){
 const before=metadata(file);let fd;
 try{
  fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const opened=fstatSync(fd);
  if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)throw problem();
  const hash=createHash('sha256'),buf=Buffer.alloc(128*1024);let n,total=0;
  while((n=readSync(fd,buf,0,buf.length,null))>0){total+=n;if(total>LIMIT)throw problem();hash.update(buf.subarray(0,n));}
  buf.fill(0);const after=fstatSync(fd),pathAfter=metadata(file);
  if(total!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||pathAfter.ino!==before.ino||pathAfter.dev!==before.dev)throw problem();
  return {sha256:hash.digest('hex'),bytes:total};
 }finally{if(fd!==undefined)closeSync(fd)}
}
function noSidecars(file){for(const suffix of ['-journal','-wal','-shm'])if(exists(file+suffix))throw problem();}
function verify(folder,file,expectedSchema,expected){
 if(!knownSchemas.has(expectedSchema))throw problem();
 noSidecars(file);
 verifyWindowsStoragePermissions([folder,file]);const first=fingerprint(file);
 if(expected!==undefined&&first.sha256!==expected)invalid('sha256');
 let read;
 try{read=new DatabaseSync(file,{readOnly:true});read.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
  if(read.prepare('PRAGMA user_version').get().user_version!==expectedSchema||schemaInventory(read)!==knownSchemas.get(expectedSchema)||read.prepare('PRAGMA integrity_check(1)').get().integrity_check!=='ok'||read.prepare('PRAGMA foreign_key_check').get())throw problem();
 }finally{read?.close()}
 noSidecars(file);const last=fingerprint(file);if(last.sha256!==first.sha256||last.bytes!==first.bytes)throw problem();return {...last,schema:expectedSchema};
}
function forceSync(file){const fd=openSync(file,'r+');try{fsyncSync(fd)}finally{closeSync(fd)}}
function syncParent(folder){
 // Node does not expose a portable Windows directory flush. Keep its
 // existing file sync/SQLite/ACL route; do not claim power-loss durability.
 if(process.platform==='win32')return;
 let fd;
 try{
  const before=lstatSync(folder);
  if(!before.isDirectory()||before.isSymbolicLink())throw problem();
  fd=openSync(folder,constants.O_RDONLY|(constants.O_DIRECTORY??0)|(constants.O_NOFOLLOW??0));
  const opened=fstatSync(fd);
  if(!opened.isDirectory()||opened.dev!==before.dev||opened.ino!==before.ino)throw problem();
  fsyncSync(fd);
 }catch{throw problem()}finally{if(fd!==undefined)closeSync(fd)}
}
function digest(value){if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))invalid('sha256');return value;}
export function preservationStore(dataDirectory,db){
 const dir=safeDataDirectory(dataDirectory);
 const path=id=>join(dir,backupName(uuid(id,'backupId')));
 const action='privacyPreservationCreate';
 const fingerprintId=id=>createHash('sha256').update(JSON.stringify([action,id])).digest('hex');
 function receipt(id){
  const row=db.prepare('SELECT payload_hash,result_json FROM operations WHERE action=? AND operation_id=?').get(action,id);
  if(!row)return null;
  let r;try{r=JSON.parse(row.result_json)}catch{throw problem()}
  if(row.payload_hash!==fingerprintId(id)||r?.backupId!==id||r.status!=='verified_private_copy'||!knownSchemas.has(r.schema)||!Number.isFinite(Date.parse(r.createdAt))||new Date(r.createdAt).toISOString()!==r.createdAt||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>LIMIT||typeof r.sha256!=='string'||!(/^[a-f0-9]{64}$/).test(r.sha256))throw problem();
  if(row.result_json!==JSON.stringify({backupId:r.backupId,status:r.status,createdAt:r.createdAt,sha256:r.sha256,bytes:r.bytes,schema:r.schema}))throw problem();
  return r;
 }
 function recordedVerify(id,expected){
  const r=receipt(id);if(!r)invalid('backupId');
  if(expected!==undefined&&r.sha256!==expected)invalid('sha256');
  const verified=verify(dir,path(id),r.schema,r.sha256);
  if(verified.bytes!==r.bytes||verified.schema!==r.schema)throw problem();
  return r;
 }
 function count(prefix){return readdirSync(dir).filter(name=>name.startsWith(prefix)).length;}
 function checkLimit(prefix){if(count(prefix)>=MAX_COPIES)invalid('preservation_quota');}
 return {
  list(){return db.prepare('SELECT operation_id FROM operations WHERE action=? ORDER BY operation_id LIMIT 3').all(action).map(row=>{const r=receipt(row.operation_id);return {backupId:r.backupId,sha256:r.sha256,bytes:r.bytes,schema:r.schema,createdAt:r.createdAt,status:'registered_not_reverified'}})},
  create(operationId){
   const backupId=uuid(operationId,'operationId'),file=path(backupId);
   if(receipt(backupId))return recordedVerify(backupId);
   if(studioMigrations.at(-1).version!==CURRENT_SCHEMA||db.prepare('PRAGMA user_version').get().user_version!==CURRENT_SCHEMA)throw problem();
   if(exists(file))invalid('backup_uncommitted');
   checkLimit('planejatech-preservacao-');
   if(metadata(join(dir,'planejatech.sqlite3'),{active:true}).size>LIMIT)invalid('preservation_quota');
   let owned=false;
   try{
    const fd=openSync(file,'wx',0o600);owned=true;closeSync(fd);
    verifyWindowsStoragePermissions([dir,file]);db.prepare('VACUUM INTO ?').run(file);
    if(process.platform!=='win32')chmodSync(file,0o600);forceSync(file);
    const result={backupId,status:'verified_private_copy',createdAt:new Date().toISOString(),...verify(dir,file,CURRENT_SCHEMA)};
    syncParent(dir);
    runTransaction(db,()=>db.prepare('INSERT INTO operations(action,operation_id,payload_hash,result_json) VALUES(?,?,?,?)').run(action,backupId,fingerprintId(backupId),JSON.stringify(result)));
    return result;
   }catch(error){if(owned)try{unlinkSync(file)}catch{}throw error;}
  },
  verify(backupId,sha256){const id=uuid(backupId,'backupId');return recordedVerify(id,digest(sha256))},
  restoreCopy(backupId,sha256,operationId){
   const source=path(backupId),expected=digest(sha256),copyId=uuid(operationId,'operationId');
   const folder=join(dir,restoreName(copyId)),file=join(folder,'planejatech.sqlite3');
   const record=recordedVerify(uuid(backupId,'backupId'),expected);
   if(exists(folder)){safeDataDirectory(folder);const entries=readdirSync(folder);if(entries.length!==1||entries[0]!=='planejatech.sqlite3')throw problem();return {copyId,status:'verified_isolated_copy',activeReplaced:false,...verify(folder,file,record.schema,expected)};}
   checkLimit('planejatech-restauracao-');let owned=false;
   try{
    mkdirSync(folder,{mode:0o700});owned=true;safeDataDirectory(folder);verifyWindowsStoragePermissions([folder]);
    copyFileSync(source,file,constants.COPYFILE_EXCL);if(process.platform!=='win32')chmodSync(file,0o600);forceSync(file);
    return {copyId,status:'verified_isolated_copy',activeReplaced:false,...verify(folder,file,record.schema,expected)};
   }catch(error){if(owned){try{unlinkSync(file)}catch{}try{rmdirSync(folder)}catch{}}throw error;}
  }
 };
}
