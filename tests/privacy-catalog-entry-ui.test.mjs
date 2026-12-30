import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogEntryState} from '../frontend/src/privacidade/catalog-entry.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';

test('exclusive catalog renderer remains blocked with a current receipt but an invalid teacher profile',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-catalog-entry-ui-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 const launch=async catalogOnly=>{
  await app?.close();
  app=await startLocalApplication({dataDirectory:dir,catalogOnly});
  const h={Origin:app.address,'Content-Type':'application/json'};
  const s=await fetch(app.address+'/session',{method:'POST',headers:h,body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  assert.equal(s.status,200);const {sessionToken,csrfToken}=await s.json();
  const get=async path=>{const x=await fetch(app.address+path,{headers:{Authorization:'Bearer '+sessionToken}});assert.equal(x.status,200);return x.json()};
  const post=(path,body)=>fetch(app.address+path,{method:'POST',headers:{...h,Authorization:'Bearer '+sessionToken,'X-CSRF-Token':csrfToken},body:JSON.stringify(body)});
  return {get,post,csrf:csrfToken,catalogOnly}
 };
 let f=await launch(false),legal=await f.get('/api/privacy');
 assert.equal(catalogEntryState({catalogOnly:true,csrf:f.csrf,privacy:legal}),'normal');
 const create=extra=>({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,...extra});
 assert.equal((await f.post('/api/profile',create({acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}}))).status,200);
 f=await launch(true);legal=await f.get('/api/privacy');
 assert.equal(catalogEntryState({...f,privacy:legal}),'open');
 assert.equal(catalogEntryState({...f,csrf:null,privacy:legal}),'normal');
 assert.equal(catalogEntryState({...f,catalogOnly:false,privacy:legal}),'normal');
 const db=openDatabase(dir,{migrations:studioMigrations});
 try{db.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run()}finally{db.close()}
 legal=await f.get('/api/privacy');
 assert.equal(legal.status,'accepted');
 assert.equal(legal.invalidProfileRevision,1);
 assert.equal(catalogEntryState({...f,privacy:legal}),'profile_blocked');
 assert.equal(catalogEntryState({...f,privacy:{...legal,existingProfile:false}}),'profile_blocked');
 assert.equal(catalogEntryState({...f,privacy:null}),'normal');
 assert.equal((await f.post('/api/modelcatalog',{action:'inspect',provider:'openai'})).status,428);
 assert.equal((await f.post('/api/chatgptplan',{action:'inspect'})).status,428);
 f=await launch(false);
 assert.equal((await f.post('/api/profile',create({expectedRevision:1}))).status,200);
 f=await launch(true);legal=await f.get('/api/privacy');
 assert.equal(catalogEntryState({...f,privacy:legal}),'open');
});
