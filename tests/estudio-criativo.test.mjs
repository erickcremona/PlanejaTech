import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,id,good} from './acomp-fixture.mjs';
const endpoint='/api/creative';
const request=(extra={})=>({action:'compose',segment:'infantil',age:'infantil-3',theme:'Animais da floresta',duration:'week',kinds:['story','art','cards','routine','play','poster'],...extra});
const payload=(draft,extra={})=>({action:'save',operationId:id(),kitId:id(),expectedRevision:0,scope:null,draft,confirmed:false,...extra});
test('Estúdio offline protegido por sessão, perfil e CSRF',async t=>{
 const f=await setup(t);
 let r=await f.r(endpoint,request());assert.equal(r.status,428);
 await f.profile();
 r=await f.r(endpoint,request(),{'X-CSRF-Token':'bad'});assert.equal(r.status,403);
 r=await f.r(endpoint,request());assert.equal(r.status,200);
 const draft=await r.json();assert.equal(draft.origin,'offline');assert.equal(draft.items.length,6);
 assert.ok(draft.items.every(x=>x.title&&x.text&&!x.text.includes('undefined')));
 assert.equal(draft.theme,'Animais da floresta');
});
test('modelo por idade, sem notas ou códigos inventados e sem envio de cadastro',async t=>{
 const f=await setup(t);await f.profile();
 const baby=await good(f.r,endpoint,request({age:'infantil-1'}));
 const older=await good(f.r,endpoint,request({age:'infantil-3'}));
 assert.notEqual(baby.items[1].text,older.items[1].text);
 assert.match(older.items[0].text,/raposinha/i);assert.match(older.items[0].text,/coruja/i);assert.notEqual(older.items[0].text,baby.items[0].text);
 assert.match(baby.items[1].text,/adulto|supervisão/i);
 for(const extra of [{age:'fundamental-1'},{kinds:['story','story']},{kinds:[]},{studentName:'Pessoa QA'},{theme:'x'.repeat(161)},{duration:'unknown'}]){
  const r=await f.r(endpoint,request(extra));assert.equal(r.status,422,JSON.stringify(extra));
 }
});
test('salvar, revisar, editar, retomar e duplicar sem alterar original',async t=>{
 const f=await setup(t);await f.profile();const cl=await f.cls('Pré QA','infantil');
 const scope={classId:cl.classId,subjectId:cl.subjectId};
 const draft=await good(f.r,endpoint,request());const p=payload(draft,{scope});
 const first=await good(f.r,endpoint,p);assert.equal(first.revision,1);assert.equal(first.reviewed,false);
 assert.deepEqual(await good(f.r,endpoint,p),first);
 const saved=await good(f.r,endpoint,{...p,operationId:id(),expectedRevision:1,confirmed:true});assert.equal(saved.reviewed,true);
 const newDraft={...draft,items:draft.items.map((r,i)=>i===0?{...r,text:r.text+'\nPergunta revista.',illustration:3}:r)};
 const changed=await good(f.r,endpoint,{...p,operationId:id(),expectedRevision:2,draft:newDraft});assert.equal(changed.reviewed,false);assert.equal(changed.revision,3);assert.equal(changed.draft.items[0].illustration,3);
 const stale=await f.r(endpoint,{...p,operationId:id(),expectedRevision:2});assert.equal(stale.status,409);
 const {r}=await f.restart();const all=await good(r,endpoint,{action:'list'});assert.equal(all.length,1);assert.deepEqual(all[0],changed);
 const copied=await good(r,endpoint,{action:'duplicate',operationId:id(),sourceId:first.id,sourceRevision:3,kitId:id()});
 assert.equal(copied.revision,1);assert.equal(copied.reviewed,false);assert.notEqual(copied.id,first.id);
 assert.equal((await good(r,endpoint,{action:'list'})).length,2);
});
test('bloqueia vínculo fora de escopo, criação com payload adulterado e revisão obsoleta',async t=>{
 const f=await setup(t);await f.profile();
 const draft=await good(f.r,endpoint,request());
 for(const x of [{scope:{classId:id(),subjectId:id()}},{draft:{...draft,origin:'ai'}},{draft:{...draft,items:[{kind:'story',title:'a',text:'x',html:'<script>'}]}},{confirmed:'sim'}]){
  const r=await f.r(endpoint,payload(draft,x));assert.equal(r.status,422);
 }
 assert.deepEqual(await good(f.r,endpoint,{action:'list'}),[]);
});
test('kits de Fundamental e Médio têm instruções e faixa pertinentes',async t=>{
 const f=await setup(t);await f.profile();
 for(const [segment,age] of [['fundamental','fundamental-1'],['fundamental','fundamental-2'],['medio','medio']]){
  const d=await good(f.r,endpoint,request({segment,age,kinds:['activity','presentation','assessment']}));
  assert.equal(d.segment,segment);assert.equal(d.items.length,3);
 }
});

test('migração v15 guarda banco íntegro e mantém os dados de perfil',async t=>{
 const {mkdtemp,readdir,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {openDatabase,appMigrations}=await import('../src/runtime/database.mjs');const {DatabaseSync}=await import('node:sqlite');
 const dir=await mkdtemp(join(tmpdir(),'planeja-creative-migration-'));let old,db,copy;
 t.after(async()=>{copy?.close();db?.close();old?.close();await rm(dir,{recursive:true,force:true})});
 old=openDatabase(dir,{migrations:appMigrations.slice(0,15)});
 old.prepare('INSERT INTO teacher_profile VALUES(1,1,?,?,?,?,?)').run('QA Fictício','QA','Docente','',0);old.close();old=null;
 db=openDatabase(dir,{migrations:appMigrations.slice(0,17)});assert.equal(db.prepare('PRAGMA user_version').get().user_version,17);
 assert.equal(db.prepare('SELECT display_name FROM teacher_profile').get().display_name,'QA');
 const backup=(await readdir(dir)).find(x=>/^planejatech-before-v17-.*\.sqlite3$/.test(x));assert.ok(backup);
 copy=new DatabaseSync(join(dir,backup),{readOnly:true});
 assert.equal(copy.prepare('PRAGMA user_version').get().user_version,15);assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');
 assert.equal(copy.prepare('SELECT display_name FROM teacher_profile').get().display_name,'QA');
});
test('impressão criativa reexibe a seção e isola o formato de outras páginas',async()=>{
 const {readFile}=await import('node:fs/promises');
 const css=await readFile(new URL('../frontend/src/creative.css',import.meta.url),'utf8');
 assert.match(css,/main>section\.creative-editor:not\(\.report-panel\)\{display:block!important/);
 assert.match(css,/\.creative-print\{display:block!important;page:creative-a4\}/);
 assert.match(css,/@page creative-a4\{size:A4 portrait/);
});
test('rotina visual preserva sequência editada, permite personalizar e exige revisão novamente',async t=>{
 const f=await setup(t);await f.profile();const draft=await good(f.r,endpoint,request({kinds:['routine']}));
 assert.equal(draft.items[0].routineItems.length,8);
 const original=draft.items[0].routineItems;
 const edited={...draft,items:[{...draft.items[0],routineItems:[original[2],{icon:3,label:'Higiene antes do lanche'},original[4]]}]};
 const first=await good(f.r,endpoint,payload(edited,{confirmed:true}));assert.deepEqual(first.draft.items[0].routineItems,edited.items[0].routineItems);
 const {r}=await f.restart();assert.deepEqual((await good(r,endpoint,{action:'list'}))[0],first);
 const bad={...edited,items:[{...edited.items[0],routineItems:[{icon:9,label:'Inexistente'}]}]};
 assert.equal((await r(endpoint,payload(bad))).status,422);
});
test('migração v17 preserva kit v16 e opção personalizada equivalente',async t=>{
 const {mkdtemp,readdir,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const {openDatabase,appMigrations}=await import('../src/runtime/database.mjs');
 const dir=await mkdtemp(join(tmpdir(),'planeja-portfolio-migration-'));let db;
 t.after(async()=>{db?.close();await rm(dir,{recursive:true,force:true})});
 db=openDatabase(dir,{migrations:appMigrations.slice(0,16)});
 const kit=id(),option=id(),draft=JSON.stringify({theme:'Kit histórico QA'});
 db.prepare('INSERT INTO creative_kits VALUES(?,NULL,NULL,1,0,?)').run(kit,draft);
 db.prepare('INSERT INTO essential_options VALUES(?,?,?,?,?,?,0,1,0,NULL)').run(option,'observationKinds','Produção e criação','produção e criação','','');db.close();db=null;
 db=openDatabase(dir,{migrations:appMigrations.slice(0,17)});assert.equal(db.prepare('PRAGMA user_version').get().user_version,17);
 assert.equal(db.prepare('SELECT payload_json FROM creative_kits WHERE id=?').get(kit).payload_json,draft);
 const opts=db.prepare('SELECT id,active FROM essential_options WHERE group_id=? AND label_key=?').all('observationKinds','produção e criação');assert.equal(opts.length,1);assert.equal(opts[0].id,option);assert.equal(opts[0].active,0);
 assert.ok((await readdir(dir)).some(n=>/^planejatech-before-v17-.*\.sqlite3$/.test(n)));
});
test('arte externa é guardada somente como raster RGB limitado e revisável, sem nomes ou metadados',async t=>{
 const f=await setup(t);await f.profile();
 const draft=await good(f.r,endpoint,request({kinds:['story','art']}));
 const pixels=Buffer.from([255,0,0,0,255,0,0,0,255,255,255,255]).toString('base64');
 const edited={...draft,items:[{...draft.items[0],artwork:{width:2,height:2,pixels}},draft.items[1]]};
 const first=await good(f.r,endpoint,payload(edited));assert.equal(first.reviewed,false);
 assert.deepEqual(first.draft.items[0].artwork,edited.items[0].artwork);
 const {r}=await f.restart();
 const list=await good(r,endpoint,{action:'list'});assert.equal(list[0].draft.items[0].artwork,undefined);
 const reopened=await good(r,endpoint,{action:'get',kitId:first.id});assert.deepEqual(reopened,first);
 const duplicate=await good(r,endpoint,{action:'duplicate',operationId:id(),sourceId:first.id,sourceRevision:1,kitId:id()});
 assert.deepEqual(duplicate.draft.items[0].artwork,edited.items[0].artwork);assert.equal(duplicate.reviewed,false);
 for(const invalidArt of [{width:321,height:1,pixels},{width:2,height:2,pixels:'<svg>'},{width:2,height:2,pixels,filename:'private.png'},{width:2,height:2,pixels:pixels+'='},{width:2,height:3,pixels}]){
  const bad={...draft,items:[{...draft.items[0],artwork:invalidArt},draft.items[1]]};assert.equal((await r(endpoint,payload(bad))).status,422);
 }
 const secondArt={...edited,items:[edited.items[0],{...draft.items[1],artwork:edited.items[0].artwork}]};
 assert.equal((await r(endpoint,payload(secondArt))).status,422);
});

test('limite de raster grande permanece restrito ao Estúdio Criativo',async t=>{
 const f=await setup(t);await f.profile();const draft=await good(f.r,endpoint,request({kinds:['art']}));
 const image={width:320,height:320,pixels:Buffer.alloc(320*320*3,96).toString('base64')};
 const d={...draft,items:[{...draft.items[0],artwork:image}]};const saved=await good(f.r,endpoint,payload(d));assert.equal(saved.draft.items[0].artwork.pixels.length,409600);
 assert.equal((await f.r(endpoint,{action:'compose',padding:'x'.repeat(800000)})).status,413);
 assert.equal((await f.r('/api/classes',{padding:'x'.repeat(70000)})).status,413);
});
