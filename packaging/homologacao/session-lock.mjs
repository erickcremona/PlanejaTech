// One local lease shared by the two launchers. SQLite releases the OS lock
// when the process exits. Never delete the lock file or overwrite a database.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,openSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {safeDataDirectory,storageProblem} from '../../src/runtime/database.mjs';
import {verifyWindowsStoragePermissions} from '../../src/runtime/windows-storage-permissions.mjs';
const meta=p=>{try{return lstatSync(p)}catch(e){if(e?.code==='ENOENT')return null;throw storageProblem()}};
function files(path){
 const found=[];
 for(const suffix of ['','-journal','-wal','-shm']){
  const p=path+suffix,s=meta(p);
  if(s){if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||(process.platform!=='win32'&&(s.uid!==process.getuid()||(s.mode&0o077)!==0)))throw storageProblem();found.push(p)}
 }
 return found;
}
export function acquireFrontendLease(privateBase){
 const dir=safeDataDirectory(privateBase),path=join(dir,'frontend-session.sqlite3');let db;
 try{
  verifyWindowsStoragePermissions([dir,...files(path)]);
  if(!meta(path)){try{closeSync(openSync(path,'wx',0o600))}catch(e){if(e?.code!=='EEXIST')throw e}}
  verifyWindowsStoragePermissions([dir,...files(path)]);
  db=new DatabaseSync(path);db.exec('PRAGMA busy_timeout=0');db.prepare('PRAGMA schema_version').get();
  db.exec('BEGIN IMMEDIATE');
  let closed=false;
  return {close(){if(closed)return;closed=true;try{db.exec('ROLLBACK')}finally{db.close()}}};
 }catch(e){try{db?.close()}catch{}if(e?.errcode===5||e?.errcode===6)throw storageProblem('session_in_use');throw storageProblem()}
}
