import { DatabaseSync } from 'node:sqlite';
import { lstatSync,mkdirSync,realpathSync,openSync,closeSync } from 'node:fs';
import { isAbsolute,normalize,dirname,join,parse } from 'node:path';
import {verifyWindowsStoragePermissions} from './windows-storage-permissions.mjs';

export function storageProblem(code='storage_error',field) {
 const error=new Error(code);error.code=code;if(field)error.field=field;return error;
}
function metadata(path){
 try{return lstatSync(path)}catch(error){if(error?.code==='ENOENT')return null;throw storageProblem()}
}
function verifyAncestors(path){
 let current=path;
 for(;;){
  const stat=metadata(current);
  if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()))throw storageProblem();
  const parent=dirname(current);if(parent===current)break;current=parent;
 }
}
function privateOwner(stat){
 return process.platform==='win32'||stat.uid===process.getuid()&&(stat.mode&0o077)===0;
}
export function safeDataDirectory(path){
 if(typeof path!=='string'||!isAbsolute(path)||path.includes('\0')||normalize(path)!==path||/^\\\\|^\/\//.test(path)||path===parse(path).root)throw storageProblem();
 verifyAncestors(path);
 try{mkdirSync(path,{recursive:true,mode:0o700});}catch{throw storageProblem()}
 verifyAncestors(path);
 const stat=metadata(path);
 if(!stat||!privateOwner(stat))throw storageProblem();
 const resolved=realpathSync(path);
 if(process.platform==='win32'?resolved.toLowerCase()!==path.toLowerCase():resolved!==path)throw storageProblem();
 return path;
}
function verifyDatabaseFiles(path){
 const files=[];
 for(const suffix of ['','-journal','-wal','-shm']){
  const stat=metadata(path+suffix);
  if(stat&&(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||!privateOwner(stat)))throw storageProblem();
  if(stat)files.push(path+suffix);
 }
 return files;
}
export function runTransaction(db,work){
 let begun=false;
 try{db.exec('BEGIN IMMEDIATE');begun=true;const result=work();db.exec('COMMIT');begun=false;return result;}
 catch(error){if(begun)try{db.exec('ROLLBACK')}catch{}if(error?.code==='operation_conflict'||error?.code==='validation_error')throw error;throw storageProblem();}
}
// Only the local composition layer extends the migration list in a future
// approved stage. Module repositories consume the opened database and do not
// decide the application's global user_version.
export const curriculumMigrations=Object.freeze([Object.freeze({version:1,sql:`
 CREATE TABLE classes(id TEXT PRIMARY KEY, school_year INTEGER NOT NULL, segment TEXT NOT NULL, grade INTEGER NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, UNIQUE(school_year,segment,grade,name_key));
 CREATE TABLE subjects(id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE);
 CREATE TABLE class_subjects(class_id TEXT NOT NULL REFERENCES classes(id), subject_id TEXT NOT NULL REFERENCES subjects(id), PRIMARY KEY(class_id,subject_id));
 CREATE TABLE operations(action TEXT NOT NULL, operation_id TEXT NOT NULL, payload_hash TEXT NOT NULL, result_json TEXT NOT NULL, PRIMARY KEY(action,operation_id));`})]);
export const appMigrations=Object.freeze([...curriculumMigrations,Object.freeze({version:2,sql:`
 CREATE TABLE periods(id TEXT PRIMARY KEY,class_id TEXT NOT NULL,subject_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=1),status TEXT NOT NULL CHECK(status IN ('draft','saved')),payload_json TEXT NOT NULL,FOREIGN KEY(class_id,subject_id) REFERENCES class_subjects(class_id,subject_id));
 CREATE TABLE lessons(id TEXT PRIMARY KEY,period_id TEXT NOT NULL REFERENCES periods(id),revision INTEGER NOT NULL CHECK(revision>=1),status TEXT NOT NULL CHECK(status IN ('draft','saved')),payload_json TEXT NOT NULL);
 CREATE INDEX periods_class_subject ON periods(class_id,subject_id); CREATE INDEX lessons_period ON lessons(period_id);`})]);
export function openDatabase(dataDirectory,{migrations=curriculumMigrations}={}){
 if(!Array.isArray(migrations)||!migrations.length||migrations.some((m,i)=>m.version!==i+1||typeof m.sql!=='string'||!m.sql.trim()))throw storageProblem();
 const folder=safeDataDirectory(dataDirectory);
 const path=join(folder,'planejatech.sqlite3');let db;
 try{
  let verifiedFiles=verifyDatabaseFiles(path);
  verifyWindowsStoragePermissions([folder,...verifiedFiles]);
  if(!metadata(path)){
   const fd=openSync(path,'wx',0o600);closeSync(fd);
   verifiedFiles=verifyDatabaseFiles(path);
   verifyWindowsStoragePermissions([folder,...verifiedFiles]);
  }
  db=new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0;');
  if(db.prepare('PRAGMA foreign_keys').get().foreign_keys!==1)throw storageProblem();
  runTransaction(db,()=>{
   const version=db.prepare('PRAGMA user_version').get().user_version;
   if(!Number.isInteger(version)||version<0||version>migrations.length)throw storageProblem();
   for(const migration of migrations.slice(version)){
    db.exec(migration.sql);
    db.exec('PRAGMA user_version='+migration.version);
   }
  });
  const after=verifyDatabaseFiles(path);
  if(after.some(file=>!verifiedFiles.includes(file)))verifyWindowsStoragePermissions([folder,...after]);
  return db;
 }catch{try{db?.close()}catch{}throw storageProblem();}
}
