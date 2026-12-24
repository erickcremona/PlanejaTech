import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {appMigrations,openDatabase} from '../src/runtime/database.mjs';
import {openCurriculumStore} from '../src/modules/curriculo/store.mjs';
import {openEssentialStore} from '../src/modules/curriculo/essential-store.mjs';
const root=t=>{const d=mkdtempSync(join(tmpdir(),'planeja-final-'));return d};
const fresh=(label,group='schools')=>({id:randomUUID(),operationId:randomUUID(),group,label,expectedRevision:0,active:true,area:''});
const base={schoolYear:2027,segment:'fundamental',grade:5,className:'5 A QA',subjectName:'Matemática'};
test('turmas de mesmo nome em escolas/turnos diferentes não compartilham dados e mantêm rótulos históricos',t=>{
 const dir=root(t),s=openCurriculumStore(dir,{migrations:appMigrations,enforceCatalog:true}),cat=openEssentialStore(dir);t.after(()=>{cat.close();s.close();rmSync(dir,{recursive:true,force:true})});
 const a=cat.save(fresh('Escola A QA')),b=cat.save(fresh('Escola B QA')),shift=cat.list().find(o=>o.group==='shifts'&&o.label==='Manhã');
 const input={...base,operationId:randomUUID(),schoolId:a.id,shiftId:shift.id};const x=s.saveClassAndSubject(input);assert.deepEqual(s.saveClassAndSubject(input),x);
 const y=s.saveClassAndSubject({...input,schoolId:b.id,operationId:randomUUID()});assert.notEqual(x.classId,y.classId);
 const z=s.saveClassAndSubject({...input,shiftId:null,operationId:randomUUID()});assert.notEqual(z.classId,x.classId);
 let row=s.listClassesAndSubjects().find(r=>r.classId===x.classId);assert.equal(row.schoolName,'Escola A QA');assert.equal(row.shiftName,'Manhã');
 cat.save({operationId:randomUUID(),expectedRevision:a.revision,label:'Escola A renomeada',active:false,area:'',id:a.id,group:a.group});
 assert.equal(s.listClassesAndSubjects().find(r=>r.classId===x.classId).schoolName,'Escola A QA');assert.throws(()=>s.saveClassAndSubject({...input,operationId:randomUUID()}),{code:'validation_error'});assert.throws(()=>s.saveClassAndSubject({...input,operationId:randomUUID(),schoolId:shift.id}),{code:'validation_error'});
});
test('migração v14 mantém turma legada, produz backup consistente e permite editar vínculos opcionais sem trocar ID',t=>{
 const dir=root(t),old=openDatabase(dir,{migrations:appMigrations.slice(0,14)}),id=randomUUID(),sub=randomUUID();old.prepare('INSERT INTO classes(id,school_year,segment,grade,name,name_key) VALUES(?,?,?,?,?,?)').run(id,2027,'fundamental',5,'Legada QA','legada qa');old.prepare('INSERT INTO subjects(id,name,name_key) VALUES(?,?,?)').run(sub,'Matemática','matemática');old.prepare('INSERT INTO class_subjects(class_id,subject_id) VALUES(?,?)').run(id,sub);old.close();
 const store=openCurriculumStore(dir,{migrations:appMigrations,enforceCatalog:true}),cat=openEssentialStore(dir);t.after(()=>{cat.close();store.close();rmSync(dir,{recursive:true,force:true})});
 const school=cat.save(fresh('Escola QA')),shift=cat.list().find(o=>o.group==='shifts'&&o.label==='Tarde');let row=store.listClassesAndSubjects().find(r=>r.classId===id);assert.equal(row.schoolId,null);
 const request={operationId:randomUUID(),classId:id,expectedRevision:row.detailsRevision,schoolId:school.id,shiftId:shift.id};
 const changed=store.saveClassDetails(request);assert.equal(changed.classId,id);assert.deepEqual(store.saveClassDetails(request),changed);
 row=store.listClassesAndSubjects().find(r=>r.classId===id);assert.equal(row.subjectId,sub);assert.equal(row.schoolName,'Escola QA');assert.equal(row.shiftName,'Tarde');
 assert.throws(()=>store.saveClassDetails({...request,operationId:randomUUID()}),{code:'operation_conflict'});
 const backup=readdirSync(dir).find(n=>/^planejatech-before-v15-.*\.sqlite3$/.test(n));assert.ok(backup);const copy=new DatabaseSync(join(dir,backup),{readOnly:true});try{assert.equal(copy.prepare('PRAGMA user_version').get().user_version,14);assert.equal(copy.prepare('SELECT id FROM classes').get().id,id)}finally{copy.close()}
});
