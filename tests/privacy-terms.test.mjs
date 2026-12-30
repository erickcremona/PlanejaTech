import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {startLocalApplication} from '../src/runtime/local-app.mjs';

const profile=(extra={})=>({operationId:randomUUID(),expectedRevision:0,fullName:'Docente Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,...extra});
async function harness(t,{legacy=false,catalogOnly=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'planeja-lg02-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
 if(legacy){const db=openDatabase(dir,{migrations:studioMigrations.slice(0,25)});db.exec("INSERT INTO teacher_profile(singleton,revision,full_name,display_name,role,registration,include_registration) VALUES(1,1,'Docente Fictício','QA','Docente','',0)");db.close();}
 async function start(){app=await startLocalApplication({dataDirectory:dir,catalogOnly});
 const raw=await fetch(app.address+'/session',{method:'POST',headers:{Origin:app.address,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});assert.equal(raw.status,200);
 const {sessionToken,csrfToken}=await raw.json();
 return (path,body,extra={})=>fetch(app.address+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+sessionToken,...(body===undefined?{}:{Origin:app.address,'X-CSRF-Token':csrfToken,'Content-Type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});}
 return {dir,r:await start(),async restart(){await app.close();return start()},db(){return openDatabase(dir,{migrations:studioMigrations})}};
}
async function documents(r){const response=await r('/api/privacy');assert.equal(response.status,200);return response.json();}
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
const consent=d=>({accepted:true,version:d.terms.version,sha256:d.terms.sha256});
test('documentos disponíveis em sessão antes de perfil, sem dados pessoais e hash observado',async t=>{
 const h=await harness(t);const d=await documents(h.r);
 assert.equal(d.status,'acceptance_required');assert.equal(d.existingProfile,false);
 for(const doc of [d.terms,d.notice]){assert.equal(hash(doc.text),doc.sha256);assert.match(doc.text,/MINUTA/);}
 assert.equal((await h.r('/api/profile')).status,428);assert.equal((await h.r('/api/classes')).status,428);
 for(const path of ['/api/chatgptplan','/api/modelcatalog','/api/studio2/ai','/api/assistant'])assert.equal((await h.r(path,{action:'inspect'})).status,428);
});
test('recusa/ausência e versão/hash errados não persistem dados nem receipt; sessão e CSRF obrigatórios',async t=>{
 const h=await harness(t);const d=await documents(h.r);const p=profile();
 for(const acceptance of [undefined,{...consent(d),accepted:false},{...consent(d),version:'old'},{...consent(d),sha256:'0'.repeat(64)}]){
  const res=await h.r('/api/profile',{...p,acceptance});assert.equal(res.status,422);
 }
 assert.equal((await h.r('/api/profile',{...p,acceptance:consent(d)},{'X-CSRF-Token':'bad'})).status,403);
 assert.equal((await h.r('/api/privacy',undefined,{Authorization:'Bearer bad'})).status,401);
 const db=h.db();try{assert.equal(db.prepare('SELECT count(*) AS n FROM teacher_profile').get().n,0);assert.equal(db.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,0);}finally{db.close();}
});
test('aceite explícito e perfil inicial atômicos, idempotentes; retoma sem novo aceite',async t=>{
 const h=await harness(t);const d=await documents(h.r);const p=profile({acceptance:consent(d)});
 assert.equal((await h.r('/api/profile',{...p,fullName:''})).status,422);
 let db=h.db();try{assert.equal(db.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,0);db.exec("CREATE TRIGGER test_block_receipt BEFORE INSERT ON terms_acceptances BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");}finally{db.close();}
 assert.equal((await h.r('/api/profile',p)).status,503);
 db=h.db();try{assert.equal(db.prepare('SELECT count(*) AS n FROM teacher_profile').get().n,0);db.exec('DROP TRIGGER test_block_receipt');}finally{db.close();}
 const response=await h.r('/api/profile',p);assert.equal(response.status,200);const saved=await response.json();
 assert.deepEqual(await (await h.r('/api/profile',p)).json(),saved);
 db=h.db();try{const receipts=db.prepare('SELECT * FROM terms_acceptances').all();assert.equal(receipts.length,1);assert.equal(receipts[0].document_sha256,d.terms.sha256);assert.equal(receipts[0].profile_singleton,1);assert.match(receipts[0].accepted_at,/^\d{4}-\d{2}-\d{2}T.*Z$/);assert.equal(db.prepare('PRAGMA user_version').get().user_version,studioMigrations.at(-1).version);}finally{db.close();}
 const r=await h.restart();assert.equal((await documents(r)).status,'accepted');assert.equal((await r('/api/classes')).status,200);assert.equal((await r('/api/profile')).status,200);
});
test('migração v25 exige reaceite sem expor perfil, preserva registro e backup; reaceite separado idempotente',async t=>{
 const h=await harness(t,{legacy:true});const d=await documents(h.r);assert.equal(d.status,'acceptance_required');assert.equal(d.existingProfile,true);
 assert.equal(JSON.stringify(d).includes('Docente Fictício'),false);
 assert.equal((await h.r('/api/profile')).status,428);assert.equal((await h.r('/api/plans')).status,428);
 assert.equal((await h.r('/api/privacy/accept',{...consent(d),accepted:false})).status,422);
 const before=h.db();let profileBefore;try{profileBefore=before.prepare('SELECT * FROM teacher_profile').get();}finally{before.close();}
 const latest=studioMigrations.at(-1).version;assert.ok((await readdir(h.dir)).some(n=>n.startsWith(`planejatech-before-v${latest}-`)));
 for(let i=0;i<2;i++) assert.equal((await h.r('/api/privacy/accept',consent(d))).status,200);
 const after=h.db();try{assert.deepEqual(after.prepare('SELECT * FROM teacher_profile').get(),profileBefore);assert.equal(after.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,1);}finally{after.close();}
 const r=await h.restart();assert.equal((await documents(r)).status,'accepted');assert.equal((await r('/api/profile')).status,200);
});
test('modo exclusivo de catálogo não contorna o gate de termos',async t=>{
 const h=await harness(t,{catalogOnly:true});assert.equal((await documents(h.r)).status,'acceptance_required');
 assert.equal((await h.r('/api/modelcatalog',{action:'inspect',provider:'openai'})).status,428);
 assert.equal((await h.r('/api/chatgptplan',{action:'inspect'})).status,428);
 assert.equal((await h.r('/api/profile',profile())).status,403);
});
test('documento anterior não libera funções; novo aceite preserva histórico e não modifica perfil',async t=>{
 const h=await harness(t,{legacy:true});const db=h.db();
 try{db.prepare('INSERT INTO terms_acceptances VALUES(1,?,?,?)').run('0.0','1'.repeat(64),'2026-01-01T01:02:03.000Z');}finally{db.close();}
 const d=await documents(h.r);assert.equal(d.status,'acceptance_required');assert.equal((await h.r('/api/studio2',{action:'list'})).status,428);
 assert.equal((await h.r('/api/privacy/accept',{...consent(d),version:'0.0'})).status,422);
 assert.equal((await h.r('/api/privacy/accept',consent(d))).status,200);
 const after=h.db();try{assert.deepEqual(after.prepare('SELECT document_version FROM terms_acceptances ORDER BY document_version').all().map(x=>x.document_version),['0.0','0.1']);}finally{after.close();}
});
test('aceite isolado sem perfil não persiste; disputa de cadastro inicial não duplica aceite',async t=>{
 const h=await harness(t);const d=await documents(h.r);assert.equal((await h.r('/api/privacy/accept',consent(d))).status,422);
 const responses=await Promise.all([h.r('/api/profile',profile({acceptance:consent(d)})),h.r('/api/profile',profile({acceptance:consent(d),displayName:'Outro QA'}))]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
 const db=h.db();try{assert.equal(db.prepare('SELECT count(*) AS n FROM teacher_profile').get().n,1);assert.equal(db.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n,1);}finally{db.close();}
});
test('recibo vigente corrompido não libera o produto nem é sobrescrito automaticamente',async t=>{
 const h=await harness(t,{legacy:true});const d=await documents(h.r);const db=h.db();
 try{db.prepare('INSERT INTO terms_acceptances VALUES(1,?,?,?)').run(d.terms.version,d.terms.sha256,'x'.repeat(23)+'Z');}finally{db.close();}
 assert.equal((await h.r('/api/privacy')).status,503);
 assert.equal((await h.r('/api/classes')).status,503);
 assert.equal((await h.r('/api/privacy/accept',consent(d))).status,503);
 const after=h.db();try{assert.equal(after.prepare('SELECT accepted_at FROM terms_acceptances').get().accepted_at,'x'.repeat(23)+'Z');}finally{after.close();}
});
