// New prospective successor oracle: historical exact v27 from R16 runtime;
// do not silently bind C01 to >24 now that common schema is v27.
// NEXT remains unassigned until single writer/owner and LGPD gates.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm,copyFile,chmod,readFile,readdir,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {DatabaseSync} from 'node:sqlite';import {createHash} from 'node:crypto';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),fixture=new URL('./fixtures/c01-migration/v27-generated.sqlite3',import.meta.url),p=JSON.parse(await readFile(new URL('./fixtures/c01-migration/v27-provenance.json',import.meta.url),'utf8'));
function healthy(db,v){assert.equal(db.prepare('PRAGMA user_version').get().user_version,v);assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);}
function history(db){const objects=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();const rows={};for(const x of objects.filter(x=>x.type==='table')){assert.match(x.name,/^[a-zA-Z0-9_]+$/);rows[x.name]=db.prepare('SELECT * FROM "'+x.name+'" ORDER BY rowid').all();}return {objects,rows};}
function unchanged(db,old){const now=history(db),objects=new Map(now.objects.map(x=>[x.type+'|'+x.name,x]));for(const x of old.objects)assert.deepEqual(objects.get(x.type+'|'+x.name),x);for(const [k,v] of Object.entries(old.rows))assert.deepEqual(now.rows[k],v);}
async function copy(t){assert.equal(sha(await readFile(fixture)),p.fixtureSha256);assert.equal(p.version,27);const dir=await mkdtemp(join(tmpdir(),'planeja-c01-v27-historical-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'planejatech.sqlite3');await copyFile(fixture,file);await chmod(file,0o600);const d=new DatabaseSync(file,{readOnly:true});let old;
 try{healthy(d,27);old=history(d);const exp=d.prepare('SELECT sha256,byte_count,data FROM studio_presentation_exports WHERE id=?').get(p.originalExport.id);assert.equal(exp.sha256,p.originalExport.sha256);assert.equal(sha(exp.data),exp.sha256);assert.equal(exp.byte_count,p.originalExport.bytes);assert.deepEqual(d.prepare('SELECT version_code FROM release_terms_acceptances ORDER BY seq').all().map(x=>x.version_code),[p.releaseVersion]);assert.equal(d.prepare('SELECT count(*) n FROM operations').get().n,p.receiptCount);assert.equal(d.prepare('SELECT count(*) n FROM teacher_profile').get().n,1);}finally{d.close();}
 return {dir,file,old};}
test('actual historical R16 v27 profile/terms receipt and v24 PPTX BLOB survive exact prefix reopen',async t=>{
 const f=await copy(t),db=openDatabase(f.dir,{migrations:studioMigrations.slice(0,27)});
 try{healthy(db,27);assert.deepEqual(history(db),f.old);}finally{db.close();}
 assert.deepEqual((await readdir(f.dir)).filter(x=>x.startsWith('planejatech-before-v')),[]);assert.equal(sha(await readFile(fixture)),p.fixtureSha256);
});
test('C01 future NEXT strictly after v27, preserves all old schema objects/rows and snapshot, no active intent',async t=>{
 const f=await copy(t),latest=studioMigrations.at(-1).version,db=openDatabase(f.dir,{migrations:studioMigrations});
 try{healthy(db,latest);unchanged(db,f.old);assert.ok(latest>27,'C01 successor schema still unassigned');assert.equal(db.prepare('SELECT count(*) n FROM studio_presentation_intents').get().n,0);assert.deepEqual(db.prepare('SELECT singleton,generation,active_intent_id FROM studio_presentation_slot').all().map(x=>({...x})),[{singleton:1,generation:0,active_intent_id:null}]);}finally{db.close();}
 const files=(await readdir(f.dir)).filter(x=>x.startsWith('planejatech-before-v'));assert.equal(files.length,1);assert.ok(files[0].startsWith('planejatech-before-v'+latest+'-'));
 const backup=join(f.dir,files[0]),stat=await lstat(backup),digest=sha(await readFile(backup)),old=new DatabaseSync(backup,{readOnly:true});
 assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal(stat.nlink,1);if(process.platform!=='win32'){assert.equal(stat.uid,process.getuid());assert.equal(stat.mode&0o777,0o600);}
 try{healthy(old,27);assert.deepEqual(history(old),f.old);}finally{old.close();}
 const restored=await mkdtemp(join(tmpdir(),'planeja-c01-v27-restore-'));t.after(()=>rm(restored,{recursive:true,force:true}));await copyFile(backup,join(restored,'planejatech.sqlite3'));await chmod(join(restored,'planejatech.sqlite3'),0o600);
 const oldDB=openDatabase(restored,{migrations:studioMigrations.slice(0,27)});try{healthy(oldDB,27);assert.deepEqual(history(oldDB),f.old);}finally{oldDB.close();}
 assert.equal(sha(await readFile(backup)),digest);assert.equal(sha(await readFile(fixture)),p.fixtureSha256);
});
