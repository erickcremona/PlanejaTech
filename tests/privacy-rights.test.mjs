import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,good,id} from './acomp-fixture.mjs';
import {createHash} from 'node:crypto';
import {openDatabase,studioMigrations} from '../src/runtime/database.mjs';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
const endpoint='/api/privacy/rights',teacher='Docente Fictício LG04',student='MENOR_FICTICIO_PRIVADO_B91',other='MENOR_FICTICIO_TERCEIRO_C83';
const self={authority:'local_profile_owner',confirmed:true},institution={authority:'institution_authorized',confirmed:true};
const originalFetch=globalThis.fetch,external=[];
test.before(()=>{globalThis.fetch=(input,...args)=>{const u=new URL(input instanceof Request?input.url:input);if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)){external.push(u.origin);throw Error('forbidden_external_test');}return originalFetch(input,...args)}});
test.after(()=>{globalThis.fetch=originalFetch;assert.deepEqual(external,[])});
async function create(t,{legacy=true}={}){
 const f=await setup(t),legal=await good(f.r,'/api/privacy');
 await good(f.r,'/api/profile',{operationId:id(),expectedRevision:0,fullName:teacher,displayName:'QA',role:'Docente',registration:'=FICTICIO',includeRegistration:true,acceptance:{accepted:true,version:legal.terms.version,sha256:legal.terms.sha256}});
 const cls=await f.cls('Turma fictícia A','infantil'),otherCls=await f.cls('Turma fictícia B','infantil');
 const studentRow=await f.student({classId:cls.classId,subjectId:cls.subjectId},student);
 const otherRow=await f.student({classId:otherCls.classId,subjectId:otherCls.subjectId},other);
 const db=openDatabase(f.dir,{migrations:studioMigrations});try{if(legacy)db.prepare('UPDATE terms_acceptances SET document_version=?').run('0.0');}finally{db.close();}
 const dbRows=()=>{const d=openDatabase(f.dir,{migrations:studioMigrations});try{return {profile:d.prepare('SELECT * FROM teacher_profile').all(),terms:d.prepare('SELECT * FROM terms_acceptances').all(),students:d.prepare('SELECT * FROM students ORDER BY id').all(),enrollment:d.prepare('SELECT * FROM class_enrollment ORDER BY id').all()}}finally{d.close()}};
 return {...f,cls,otherCls,studentRow,otherRow,dbRows};
}
test('direito local antes de reaceite exige sessão, CSRF e confirmação; exporta apenas perfil e recibos',async t=>{
 const f=await create(t);assert.equal((await f.r('/api/profile')).status,428);
 assert.equal((await f.r(endpoint,{action:'readOwnProfile',...self},{Authorization:'Bearer bad'})).status,401);
 assert.equal((await f.r(endpoint,{action:'readOwnProfile',...self},{'X-CSRF-Token':'bad'})).status,403);
 assert.equal((await f.r(endpoint,{action:'readOwnProfile',...self,confirmed:false})).status,422);
 assert.equal((await f.r(endpoint,{action:'readOwnProfile',...self,studentId:f.studentRow.studentId})).status,422);
 const before=f.dbRows(),r=await good(f.r,endpoint,{action:'readOwnProfile',...self});
 assert.equal(r.profile.fullName,teacher);assert.equal(r.acceptances.length,1);
 const exp=await good(f.r,endpoint,{action:'exportOwnProfile',...self});
 assert.equal(exp.mime,'text/csv;charset=utf-8');assert.equal(exp.fileName,'planejatech-privacidade-perfil.csv');const bytes=Buffer.from(exp.base64,'base64');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),exp.sha256);
 const csv=bytes.toString('utf8');assert.match(csv,/Docente Fictício LG04/);assert.match(csv,/'=FICTICIO/);assert.doesNotMatch(csv,/MENOR_FICTICIO|Turma fictícia|access_token|credential/);
 assert.deepEqual(f.dbRows(),before);assert.equal((await good(f.r,'/api/privacy')).status,'acceptance_required');assert.equal((await f.r('/api/classes')).status,428);
});
test('correção própria preserva vínculo, histórico e bloqueio; concorrência não sobrescreve',async t=>{
 const f=await create(t),before=f.dbRows();
 const correction={action:'correctOwnProfile',...self,operationId:id(),expectedRevision:1,fullName:'Docente Fictício Corrigido',displayName:'QA',role:'Docente',registration:'',includeRegistration:false};
 assert.equal((await f.r(endpoint,{...correction,confirmed:false})).status,422);
 assert.equal((await f.r(endpoint,{...correction,acceptance:true})).status,422);
 const outcomes=await Promise.all([f.r(endpoint,correction),f.r(endpoint,{...correction,operationId:id(),fullName:'Outra correção fictícia'})]);
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
 const first=outcomes[0].status===200?correction:null;
 if(first)assert.equal((await f.r(endpoint,first)).status,200);
 const after=f.dbRows();assert.deepEqual(after.students,before.students);assert.deepEqual(after.enrollment,before.enrollment);assert.deepEqual(after.terms,before.terms);assert.equal(after.profile[0].revision,2);
 assert.equal((await f.r('/api/profile')).status,428);assert.equal((await f.r('/api/chatgptplan',{action:'inspect'})).status,428);
});
test('inventário restrito exige autoridade declarada e matrícula na turma/disciplina correta; sem dados de terceiros nem deleção',async t=>{
 const f=await create(t),before=f.dbRows(),a={action:'studentInventory',...institution,classId:f.cls.classId,subjectId:f.cls.subjectId,enrollmentId:f.studentRow.enrollmentId};
 assert.equal((await f.r(endpoint,{...a,authority:'local_profile_owner'})).status,422);
 assert.equal((await f.r(endpoint,{...a,enrollmentId:f.otherRow.enrollmentId})).status,422);
 const inventory=await good(f.r,endpoint,a);
 assert.equal(inventory.scopeVerified,true);assert.equal(inventory.identityVerified,false);assert.equal(inventory.counts.enrollments,1);assert.equal(inventory.retention.status,'institution_decision_pending');
 assert.doesNotMatch(JSON.stringify(inventory),/MENOR_FICTICIO|Turma fictícia/);
 for(const action of ['deleteStudent','purge','restoreActive','exportStudent'])assert.equal((await f.r(endpoint,{action,...institution,confirmed:true})).status,422);
 assert.deepEqual(f.dbRows(),before);
});
test('preservação privada exige confirmação, verifica bytes e restaura apenas cópia isolada sem tocar base ativa',async t=>{
 const f=await create(t),before=f.dbRows(),op=id(),backup={action:'createPreservation',...institution,operationId:op};
 assert.equal((await f.r(endpoint,{...backup,confirmed:false})).status,422);
 const p=await good(f.r,endpoint,backup);assert.equal(p.backupId,op);assert.equal(p.status,'verified_private_copy');
 const bytes=await readFile(join(f.dir,'planejatech-preservacao-'+op+'.sqlite3'));assert.equal(createHash('sha256').update(bytes).digest('hex'),p.sha256);
 assert.deepEqual(await good(f.r,endpoint,backup),p);
 assert.equal((await f.r(endpoint,{action:'verifyPreservation',...institution,backupId:'../../wrong',sha256:p.sha256})).status,422);
 assert.equal((await f.r(endpoint,{action:'verifyPreservation',...institution,backupId:op,sha256:'0'.repeat(64)})).status,422);
 const restored=await good(f.r,endpoint,{action:'restorePreservationCopy',...institution,backupId:op,sha256:p.sha256,operationId:id()});
 assert.equal(restored.status,'verified_isolated_copy');assert.equal(restored.activeReplaced,false);
 const copy=openDatabase(join(f.dir,'planejatech-restauracao-'+restored.copyId),{migrations:studioMigrations});
 try{assert.deepEqual(copy.prepare('SELECT * FROM teacher_profile').all(),before.profile);assert.deepEqual(copy.prepare('SELECT * FROM terms_acceptances').all(),before.terms);assert.deepEqual(copy.prepare('SELECT * FROM students ORDER BY id').all(),before.students);}finally{copy.close()}
 assert.deepEqual(f.dbRows(),before);assert.equal((await f.r('/api/profile')).status,428);
});
test('cópia de preservação alterada não é promovida como replay válido, mesmo se SQLite permanecer íntegro',async t=>{
 const f=await create(t),before=f.dbRows(),operationId=id(),payload={action:'createPreservation',...institution,operationId};
 const p=await good(f.r,endpoint,payload);
 const {DatabaseSync}=await import('node:sqlite');const altered=new DatabaseSync(join(f.dir,'planejatech-preservacao-'+operationId+'.sqlite3'));
 try{altered.prepare('UPDATE teacher_profile SET full_name=?').run('Cópia fictícia adulterada');assert.equal(altered.prepare('PRAGMA quick_check').get().quick_check,'ok');}finally{altered.close();}
 assert.equal((await f.r(endpoint,payload)).status,422);
 assert.equal((await f.r(endpoint,{action:'verifyPreservation',...institution,backupId:p.backupId,sha256:p.sha256})).status,422);
 const tamperedHash=createHash('sha256').update(await readFile(join(f.dir,'planejatech-preservacao-'+operationId+'.sqlite3'))).digest('hex');
 assert.equal((await f.r(endpoint,{action:'verifyPreservation',...institution,backupId:p.backupId,sha256:tamperedHash})).status,422);
 assert.equal((await f.r(endpoint,{action:'restorePreservationCopy',...institution,backupId:p.backupId,sha256:tamperedHash,operationId:id()})).status,422);

 assert.deepEqual(f.dbRows(),before);
});
test('sem perfil não há criação/correção por direitos nem cópia',async t=>{
 const f=await setup(t);
 for(const payload of [{action:'readOwnProfile',...self},{action:'correctOwnProfile',...self,operationId:id(),expectedRevision:0,fullName:'QA',displayName:'QA',role:'Docente',registration:'',includeRegistration:false},{action:'createPreservation',...institution,operationId:id()}])assert.equal((await f.r(endpoint,payload)).status,422);
 assert.equal((await good(f.r,endpoint,{action:'inspect'})).existingProfile,false);
});
test('criação concorrente idempotente e quota sem apagar cópias existentes',async t=>{
 const f=await create(t),op=id(),payload={action:'createPreservation',...institution,operationId:op};
 const [one,two]=await Promise.all([good(f.r,endpoint,payload),good(f.r,endpoint,payload)]);assert.deepEqual(one,two);
 await good(f.r,endpoint,{...payload,operationId:id()});
 const namesBefore=(await readdir(f.dir)).filter(n=>n.startsWith('planejatech-preservacao-')).sort();assert.equal(namesBefore.length,2);
 assert.equal((await f.r(endpoint,{...payload,operationId:id()})).status,422);
 assert.deepEqual((await readdir(f.dir)).filter(n=>n.startsWith('planejatech-preservacao-')).sort(),namesBefore);
});
test('referências de cópias ficam disponíveis em nova sessão, sem caminho, conteúdo ou promessa de integridade atual',async t=>{
 const f=await create(t),p=await good(f.r,endpoint,{action:'createPreservation',...institution,operationId:id()});
 const next=await f.restart();const list=await good(next.r,endpoint,{action:'listPreservation',...institution});
 assert.equal(list.length,1);assert.equal(list[0].backupId,p.backupId);assert.equal(list[0].sha256,p.sha256);assert.equal(list[0].status,'registered_not_reverified');
 assert.doesNotMatch(JSON.stringify(list),/sqlite3|\/tmp|MENOR_FICTICIO|Docente Fictício/);
});
test('falha de receipt não deixa cópia parcialmente publicada; processo não apaga arquivo alheio',async t=>{
 const f=await create(t),operationId=id(),payload={action:'createPreservation',...institution,operationId};
 const db=openDatabase(f.dir,{migrations:studioMigrations});
 try{db.exec("CREATE TRIGGER fixture_fail_privacy_receipt BEFORE INSERT ON operations WHEN NEW.action='privacyPreservationCreate' BEGIN SELECT RAISE(ABORT,'fixture receipt failure'); END");}finally{db.close()}
 assert.equal((await f.r(endpoint,payload)).status,503);
 assert.equal((await readdir(f.dir)).includes('planejatech-preservacao-'+operationId+'.sqlite3'),false);
 const d=openDatabase(f.dir,{migrations:studioMigrations});try{d.exec('DROP TRIGGER fixture_fail_privacy_receipt')}finally{d.close()}
 await good(f.r,endpoint,payload);
 if(process.platform!=='win32'){
  const {symlink}=await import('node:fs/promises');const wrong=id(),active=await readFile(join(f.dir,'planejatech.sqlite3'));
  await symlink(join(f.dir,'planejatech.sqlite3'),join(f.dir,'planejatech-preservacao-'+wrong+'.sqlite3'));
  assert.equal((await f.r(endpoint,{...payload,operationId:wrong})).status,422);
  assert.deepEqual(await readFile(join(f.dir,'planejatech.sqlite3')),active);
 }
});
test('modo exclusivo catálogo não abre direitos mesmo com sessão válida',async t=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{startLocalApplication}=await import('../src/runtime/local-app.mjs');
 const dir=await mkdtemp(join(tmpdir(),'planeja-rights-catalog-'));let app;t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 app=await startLocalApplication({dataDirectory:dir,catalogOnly:true});
 const s=await fetch(app.address+'/session',{method:'POST',headers:{Origin:app.address,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
 assert.equal(s.status,200);const {sessionToken,csrfToken}=await s.json();
 const r=await fetch(app.address+endpoint,{method:'POST',headers:{Authorization:'Bearer '+sessionToken,Origin:app.address,'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({action:'inspect'})});
 assert.equal(r.status,403);
});
