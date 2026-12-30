import {C01_LAB_SCHEMA} from '../modules/estudio2/c01-lab-schema.mjs';
import {RELEASE_TERMS_SCHEMA} from '../modules/privacidade/release-terms-store.mjs';
import { DatabaseSync } from 'node:sqlite';
import { lstatSync,mkdirSync,realpathSync,openSync,closeSync,chmodSync,unlinkSync } from 'node:fs';
import { randomUUID,createHash } from 'node:crypto';
import { isAbsolute,normalize,dirname,join,parse } from 'node:path';
import {externalMigration,modelCatalogMigration,creativeProposalMigration} from '../modules/assistente-externo/migrations.mjs';
import {chatGPTPlanMigration,chatGPTContextMigration} from '../modules/assistente-chatgpt/migrations.mjs';
import {assistantMigration} from '../modules/assistente/migrations.mjs';
import {accompanimentMigrations} from '../modules/acompanhamento/migrations.mjs';
import {seedSql} from '../modules/curriculo/essential-catalogs.mjs';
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
 CREATE INDEX periods_class_subject ON periods(class_id,subject_id); CREATE INDEX lessons_period ON lessons(period_id);`}),Object.freeze({version:3,sql:`
 CREATE TABLE teacher_profile(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL CHECK(revision>=1),full_name TEXT NOT NULL,display_name TEXT NOT NULL,role TEXT NOT NULL,registration TEXT NOT NULL,include_registration INTEGER NOT NULL CHECK(include_registration IN (0,1)));
 `}),Object.freeze({version:4,sql:`
 CREATE TABLE essential_options(id TEXT PRIMARY KEY,group_id TEXT NOT NULL,label TEXT NOT NULL,label_key TEXT NOT NULL,area TEXT NOT NULL,kind TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN (0,1)),revision INTEGER NOT NULL CHECK(revision>=1),seed INTEGER NOT NULL CHECK(seed IN (0,1)),seed_version INTEGER CHECK((seed=1 AND seed_version IS NOT NULL AND seed_version>=1) OR (seed=0 AND seed_version IS NULL)),UNIQUE(group_id,label_key));
 ALTER TABLE class_subjects ADD COLUMN catalog_id TEXT REFERENCES essential_options(id);
 CREATE INDEX class_catalog_lookup ON class_subjects(class_id,catalog_id) WHERE catalog_id IS NOT NULL;
 ${seedSql()}
 UPDATE class_subjects SET catalog_id=(SELECT o.id FROM essential_options o JOIN classes c ON c.id=class_subjects.class_id JOIN subjects s ON s.id=class_subjects.subject_id WHERE o.group_id=c.segment AND o.label_key=s.name_key);
 `}),...accompanimentMigrations,assistantMigration,externalMigration,modelCatalogMigration,chatGPTPlanMigration,chatGPTContextMigration,Object.freeze({version:15,sql:`
 ALTER TABLE classes ADD COLUMN school_id TEXT REFERENCES essential_options(id);
 ALTER TABLE classes ADD COLUMN shift_id TEXT REFERENCES essential_options(id);
 ALTER TABLE classes ADD COLUMN school_name TEXT;
 ALTER TABLE classes ADD COLUMN shift_name TEXT;
 ALTER TABLE classes ADD COLUMN details_revision INTEGER NOT NULL DEFAULT 0 CHECK(details_revision>=0);
 CREATE TABLE ui_preferences(singleton INTEGER PRIMARY KEY CHECK(singleton=1),reduce_motion INTEGER NOT NULL CHECK(reduce_motion IN (0,1)),comfort INTEGER NOT NULL CHECK(comfort IN (0,1)));
 INSERT INTO ui_preferences VALUES(1,0,0);
 `}),Object.freeze({version:16,sql:`
 CREATE TABLE creative_kits(id TEXT PRIMARY KEY,class_id TEXT,subject_id TEXT,revision INTEGER NOT NULL CHECK(revision>=1),reviewed INTEGER NOT NULL CHECK(reviewed IN (0,1)),payload_json TEXT NOT NULL,CHECK((class_id IS NULL)=(subject_id IS NULL)),FOREIGN KEY(class_id,subject_id) REFERENCES class_subjects(class_id,subject_id));
 `}),Object.freeze({version:17,sql:`
 INSERT OR IGNORE INTO essential_options(id,group_id,label,label_key,area,kind,active,revision,seed,seed_version) VALUES
 ('seed-observationkinds-producao-e-criacao','observationKinds','Produção e criação','produção e criação','','',1,1,1,2),
 ('seed-observationkinds-escuta-e-expressao','observationKinds','Escuta e expressão','escuta e expressão','','',1,1,1,2),
 ('seed-observationkinds-vivencia-e-descoberta','observationKinds','Vivência e descoberta','vivência e descoberta','','',1,1,1,2);
 `}),Object.freeze({version:18,sql:`
 CREATE TABLE animation_projects(id TEXT PRIMARY KEY,revision INTEGER NOT NULL CHECK(revision>=1),reviewed INTEGER NOT NULL CHECK(reviewed IN (0,1)),payload_json TEXT NOT NULL);
 `})]);
// Keep the v18 migration set as an explicit historical oracle. The application
// opens the v19 store before legacy modules, and accepts the known additive
// schema only for the exact legacy application migration set (not arbitrary
// older snapshots). This preserves v18 rollback/test fixtures.
export const studioMigrations=Object.freeze([...appMigrations,Object.freeze({version:19,sql:`
 CREATE TABLE studio_projects(id TEXT PRIMARY KEY,revision INTEGER NOT NULL CHECK(revision>=1),checked_revision INTEGER CHECK(checked_revision=revision),payload_json TEXT NOT NULL);
 CREATE TABLE studio_revisions(project_id TEXT NOT NULL REFERENCES studio_projects(id),revision INTEGER NOT NULL CHECK(revision>=1),reviewed INTEGER NOT NULL CHECK(reviewed IN(0,1)),payload_json TEXT NOT NULL,PRIMARY KEY(project_id,revision));
 CREATE TABLE studio_assets(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES studio_projects(id),kind TEXT NOT NULL CHECK(kind IN('image','audio','clip')),mime TEXT NOT NULL,byte_count INTEGER NOT NULL CHECK(byte_count>0),sha256 TEXT NOT NULL CHECK(length(sha256)=64),authorization TEXT NOT NULL CHECK(authorization IN('own','original','authorized')),provenance TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN('uploading','ready')),received INTEGER NOT NULL CHECK(received>=0 AND received<=byte_count),duration_ms INTEGER,width INTEGER,height INTEGER);
 CREATE TABLE studio_asset_chunks(asset_id TEXT NOT NULL REFERENCES studio_assets(id) ON DELETE CASCADE,offset INTEGER NOT NULL CHECK(offset>=0),bytes BLOB NOT NULL CHECK(length(bytes)>0 AND length(bytes)<=1048576),PRIMARY KEY(asset_id,offset));
 CREATE INDEX studio_assets_project ON studio_assets(project_id,status);
 `}),Object.freeze({version:20,sql:`
 CREATE TABLE studio_character_versions(id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision>=1), payload_hash TEXT NOT NULL CHECK(length(payload_hash)=64), asset_id TEXT REFERENCES studio_assets(id), asset_sha256 TEXT CHECK(asset_sha256 IS NULL OR length(asset_sha256)=64), CHECK((asset_id IS NULL)=(asset_sha256 IS NULL)));
 `}),Object.freeze({version:21,sql:`
 CREATE TABLE studio_asset_derivations(derived_asset_id TEXT PRIMARY KEY REFERENCES studio_assets(id), original_asset_id TEXT NOT NULL REFERENCES studio_assets(id), profile TEXT NOT NULL CHECK(profile IN('speech-mono-48k','stereo-24k')), CHECK(derived_asset_id<>original_asset_id));
 CREATE INDEX studio_asset_derivations_source ON studio_asset_derivations(original_asset_id);
 `}),Object.freeze({version:22,sql:`
 CREATE TABLE studio_composition_jobs(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES studio_projects(id), revision INTEGER NOT NULL, snapshot_json TEXT NOT NULL, snapshot_hash TEXT NOT NULL CHECK(length(snapshot_hash)=64), resolution TEXT NOT NULL CHECK(resolution IN('720p','1080p')), format TEXT NOT NULL CHECK(format IN('mp4-avc-aac','webm-vp8-opus')), attempt INTEGER NOT NULL CHECK(attempt>0), status TEXT NOT NULL CHECK(status IN('queued','running','cancelled','failed','interrupted','completed')), byte_count INTEGER NOT NULL DEFAULT 0, received INTEGER NOT NULL DEFAULT 0, sha256 TEXT, result_json TEXT, reason TEXT, CHECK(received>=0 AND received<=byte_count), FOREIGN KEY(project_id,revision) REFERENCES studio_revisions(project_id,revision));
 CREATE UNIQUE INDEX studio_composition_active ON studio_composition_jobs((1)) WHERE status IN('queued','running');
 CREATE TABLE studio_composition_chunks(job_id TEXT NOT NULL REFERENCES studio_composition_jobs(id) ON DELETE CASCADE, attempt INTEGER NOT NULL, offset INTEGER NOT NULL CHECK(offset>=0), bytes BLOB NOT NULL CHECK(length(bytes)>0 AND length(bytes)<=131072), PRIMARY KEY(job_id,attempt,offset));
 CREATE INDEX studio_composition_project ON studio_composition_jobs(project_id);
 `}),Object.freeze({version:23,sql:`
 CREATE TABLE studio_clip_metadata(asset_id TEXT PRIMARY KEY REFERENCES studio_assets(id),video_codec TEXT NOT NULL CHECK(video_codec IN('h264','vp8')),audio_codec TEXT CHECK(audio_codec IN('aac','opus')),frame_count INTEGER NOT NULL CHECK(frame_count>0 AND frame_count<=4321),audio_duration_ms INTEGER, CHECK((audio_codec IS NULL)=(audio_duration_ms IS NULL)));
 `}),Object.freeze({version:24,sql:`
 CREATE TABLE studio_presentation_exports(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES studio_projects(id),revision INTEGER NOT NULL,format TEXT NOT NULL CHECK(format='pptx'),sha256 TEXT NOT NULL CHECK(length(sha256)=64),byte_count INTEGER NOT NULL CHECK(byte_count>0 AND byte_count<=67108864),data BLOB NOT NULL CHECK(length(data)=byte_count),FOREIGN KEY(project_id,revision) REFERENCES studio_revisions(project_id,revision));
 CREATE INDEX studio_presentation_project ON studio_presentation_exports(project_id,revision);
 `}),creativeProposalMigration,Object.freeze({version:26,sql:`
 CREATE TABLE terms_acceptances(
  profile_singleton INTEGER NOT NULL REFERENCES teacher_profile(singleton) CHECK(profile_singleton=1),
  document_version TEXT NOT NULL CHECK(length(document_version) BETWEEN 1 AND 32),
  document_sha256 TEXT NOT NULL CHECK(length(document_sha256)=64 AND document_sha256 NOT GLOB '*[^a-f0-9]*'),
  accepted_at TEXT NOT NULL CHECK(length(accepted_at)=24 AND substr(accepted_at,24,1)='Z'),
  PRIMARY KEY(profile_singleton,document_version,document_sha256)
 );
 `}),Object.freeze({version:27,sql:RELEASE_TERMS_SCHEMA}),Object.freeze({version:28,sql:C01_LAB_SCHEMA})]);
// Both backfill and normal writes use the same ordered identity digest. A
// snapshot retains its original image ID and hash; no conflicting registration
// can overwrite it. All callers run inside the existing SQLite transaction.
export function registerStudioCharacter(db,c){
 const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
 const validText=(v,max,required)=>typeof v==='string'&&v.isWellFormed()&&v===v.trim().normalize('NFC')&&(!required||v.length>0)&&[...v].length<=max;
 if(!c||!uid.test(typeof c.id==='string'?c.id:'')||!Number.isSafeInteger(c.revision)||c.revision<1||c.revision>100000||!validText(c.name,80,true)||!validText(c.description,600,true)||!validText(c.style,120,false)||!(c.approvedAssetId===null||typeof c.approvedAssetId==='string'&&uid.test(c.approvedAssetId)))throw storageProblem('validation_error','character');
 const asset=c.approvedAssetId===null?null:db.prepare("SELECT sha256 FROM studio_assets WHERE id=? AND kind='image' AND status='ready'").get(c.approvedAssetId);
 if(c.approvedAssetId!==null&&(!asset||!(/^[a-f0-9]{64}$/).test(asset.sha256)))throw storageProblem('validation_error','character.asset');
 const assetHash=asset?.sha256??null;
 const digest=createHash('sha256').update(JSON.stringify([c.id,c.revision,c.name,c.description,c.style,c.approvedAssetId,assetHash])).digest('hex');
 const old=db.prepare('SELECT revision,payload_hash,asset_id,asset_sha256 FROM studio_character_versions WHERE id=?').get(c.id);
 if(old){if(old.revision!==c.revision||old.payload_hash!==digest||old.asset_id!==c.approvedAssetId||old.asset_sha256!==assetHash)throw storageProblem('operation_conflict');return;}
 db.prepare('INSERT INTO studio_character_versions(id,revision,payload_hash,asset_id,asset_sha256) VALUES(?,?,?,?,?)').run(c.id,c.revision,digest,c.approvedAssetId,assetHash);
}
function backfillStudioCharacters(db){
 for(const row of db.prepare('SELECT payload_json FROM studio_revisions').iterate()){
  const value=JSON.parse(row.payload_json);if(!Array.isArray(value.characters)||value.characters.length>24)throw storageProblem();
  for(const character of value.characters)registerStudioCharacter(db,character);
 }
 // Include current snapshots, verifying consistency even if a restored legacy
 // database contains a current row not represented in the immutable history.
 for(const row of db.prepare('SELECT payload_json FROM studio_projects').iterate()){
  const value=JSON.parse(row.payload_json);if(!Array.isArray(value.characters)||value.characters.length>24)throw storageProblem();
  for(const character of value.characters)registerStudioCharacter(db,character);
 }
}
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
  // Preserve the exact earlier schema in a private, consistent SQLite snapshot
  // before a new additive schema migration; never overwrite a previous backup.
  const before=db.prepare('PRAGMA user_version').get().user_version;
  if(before>appMigrations.length&&before<=studioMigrations.at(-1).version&&migrations===appMigrations)migrations=studioMigrations.slice(0,before);
  if(before>0&&before<migrations.length&&migrations.length>=15){
   const backup=join(folder,'planejatech-before-v'+(before<15?15:migrations.length)+'-'+randomUUID()+'.sqlite3');
   let owned=false,copy;
   try{
    const fd=openSync(backup,'wx',0o600);owned=true;closeSync(fd);
    db.prepare('VACUUM INTO ?').run(backup);
    if(process.platform!=='win32')chmodSync(backup,0o600);
    const stat=metadata(backup);if(!stat?.isFile()||stat.isSymbolicLink()||stat.nlink!==1||!privateOwner(stat))throw storageProblem();
    verifyWindowsStoragePermissions([folder,backup]);
    copy=new DatabaseSync(backup,{readOnly:true});if(copy.prepare('PRAGMA user_version').get().user_version!==before||copy.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw storageProblem();
    copy.close();copy=null;
   }catch(e){try{copy?.close()}catch{}if(owned)try{unlinkSync(backup)}catch{}throw storageProblem();}
  }
  runTransaction(db,()=>{
   const version=db.prepare('PRAGMA user_version').get().user_version;
   if(!Number.isInteger(version)||version<0||version>migrations.length)throw storageProblem();
   for(const migration of migrations.slice(version)){
    db.exec(migration.sql);
    // A prefix of the authentic migration chain must execute its data hook,
    // not just the DDL. Match migration contents, not array identity.
    if(migration.version===20&&migrations.slice(0,20).every((m,i)=>m.version===studioMigrations[i].version&&m.sql===studioMigrations[i].sql))backfillStudioCharacters(db);
    db.exec('PRAGMA user_version='+migration.version);
   }
  });
  const after=verifyDatabaseFiles(path);
  if(after.some(file=>!verifiedFiles.includes(file)))verifyWindowsStoragePermissions([folder,...after]);
  return db;
 }catch{try{db?.close()}catch{}throw storageProblem();}
}
