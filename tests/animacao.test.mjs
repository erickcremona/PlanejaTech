import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,id,good} from './acomp-fixture.mjs';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {appMigrations,openDatabase} from '../src/runtime/database.mjs';

const endpoint='/api/animation';
const scene=(extra={})=>({text:'A raposa encontrou uma amiga.',background:'forest',character:'fox',motion:'walk',duration:4,...extra});
const draft=(extra={})=>({title:'A amizade na floresta',age:'infantil-3',scenes:[scene(),scene({text:'',background:'garden',character:'turtle',motion:'still',duration:3})],...extra});
const payload=(d=draft(),extra={})=>({action:'save',operationId:id(),projectId:id(),expectedRevision:0,draft:d,confirmed:false,...extra});
const list={action:'list'};

test('biblioteca de animação exige sessão, perfil e CSRF',async t=>{
 const f=await setup(t);
 assert.equal((await f.r(endpoint,list,{Authorization:'Bearer invalid'})).status,401);
 assert.equal((await f.r(endpoint,list)).status,428);
 await f.profile();
 assert.equal((await f.r(endpoint,list,{'X-CSRF-Token':'wrong'})).status,403);
 assert.equal((await f.r(endpoint,list,{Origin:'https://example.invalid'})).status,403);
 assert.deepEqual(await good(f.r,endpoint,list),[]);
 const res=await f.r(endpoint,list,{'X-CSRF-Token':'wrong'});
 const csp=res.headers.get('content-security-policy');assert.match(csp,/(?:^|; )media-src blob:(?:;|$)/);
});

test('projeto editável preserva ordem, confirmação explícita, reinício e cópia independente',async t=>{
 const f=await setup(t);await f.profile();
 const initial=payload();
 const saved=await good(f.r,endpoint,initial);
 assert.deepEqual(saved,{id:initial.projectId,revision:1,reviewed:false,draft:initial.draft});
 assert.deepEqual(await good(f.r,endpoint,initial),saved);
 assert.deepEqual(await good(f.r,endpoint,{action:'get',projectId:saved.id}),saved);
 const reviewed=await good(f.r,endpoint,{...initial,operationId:id(),expectedRevision:1,confirmed:true});
 assert.equal(reviewed.reviewed,true);
 const edited={...initial.draft,scenes:[...initial.draft.scenes].reverse()};
 const next=await good(f.r,endpoint,{...initial,operationId:id(),expectedRevision:2,draft:edited});
 assert.deepEqual(next,{id:saved.id,revision:3,reviewed:false,draft:edited});
 const {r}=await f.restart();
 assert.deepEqual(await good(r,endpoint,list),[next]);
 const dup={action:'duplicate',operationId:id(),sourceId:saved.id,sourceRevision:3,projectId:id()};
 const copy=await good(r,endpoint,dup);
 assert.deepEqual(copy,{id:dup.projectId,revision:1,reviewed:false,draft:{...edited,title:edited.title+' — cópia'}});
 assert.deepEqual(await good(r,endpoint,dup),copy);
 const renamed=await good(r,endpoint,payload({...edited,title:'Outra história'},{projectId:copy.id,expectedRevision:1}));
 assert.equal(renamed.draft.title,'Outra história');
 assert.deepEqual(await good(r,endpoint,{action:'get',projectId:saved.id}),next);
 assert.equal((await good(r,endpoint,list)).length,2);
});

test('duplicar um projeto revisado não transfere o aceite do professor',async t=>{
 const f=await setup(t);await f.profile();
 const p=payload(draft(),{confirmed:true});
 const original=await good(f.r,endpoint,p);assert.equal(original.reviewed,true);
 const copy=await good(f.r,endpoint,{action:'duplicate',sourceId:original.id,sourceRevision:1,projectId:id(),operationId:id()});
 assert.equal(copy.reviewed,false);
 assert.deepEqual(copy.draft,{...original.draft,title:original.draft.title+' — cópia'});
 const another=await good(f.r,endpoint,{action:'duplicate',sourceId:original.id,sourceRevision:1,projectId:id(),operationId:id()});assert.equal(another.draft.title,original.draft.title+' — cópia 2');
 assert.deepEqual(await good(f.r,endpoint,{action:'get',projectId:original.id}),original);
});

test('operação com revisão obsoleta ou replay divergente não altera projeto',async t=>{
 const f=await setup(t);await f.profile();const p=payload();
 const first=await good(f.r,endpoint,p);
 assert.equal((await f.r(endpoint,{...p,draft:draft({title:'Outro título'})})).status,409);
 assert.equal((await f.r(endpoint,{...p,operationId:id(),expectedRevision:0})).status,409);
 const changed=await good(f.r,endpoint,{...p,operationId:id(),expectedRevision:1,draft:draft({title:'Título atualizado'})});
 assert.equal((await f.r(endpoint,p)).status,409);
 assert.equal((await f.r(endpoint,{action:'duplicate',operationId:id(),sourceId:first.id,sourceRevision:1,projectId:id()})).status,409);
 assert.equal((await f.r(endpoint,{action:'duplicate',operationId:id(),sourceId:first.id,sourceRevision:2,projectId:first.id})).status,409);
 assert.deepEqual(await good(f.r,endpoint,list),[changed]);
});

test('validação de cenas e texto impede conteúdo não permitido e limites excedidos',async t=>{
 const f=await setup(t);await f.profile();
 const invalidDrafts=[
   draft({title:''}),draft({title:'x'.repeat(121)}),draft({title:'https://example.invalid'}),
   draft({title:'<script>alert(1)</script>'}),draft({age:'fundamental-1'}),draft({scenes:[]}),
   draft({scenes:Array.from({length:13},()=>scene({duration:1}))}),draft({scenes:Array.from({length:5},()=>scene({duration:13}))}),
   ...[scene({duration:0}),scene({duration:16}),scene({duration:1.5}),scene({duration:'2'}),
       scene({background:'remote'}),scene({character:'unknown'}),scene({motion:'flash'}),
       scene({text:'x'.repeat(221)}),scene({text:'www.example.invalid'}),scene({text:'https://example.invalid'}),scene({text:'ipfs://unknown'}),scene({text:'file:///local.txt'}),
       scene({text:'<img src=x>'}),scene({text:'\u0000'}),scene({text:'\ud800'}),
       {...scene(),studentName:'Nome fictício'}, {...scene(),imageUrl:'local://x'}]
     .map(s=>draft({scenes:[s]})),
   {...draft(),classId:id()}
 ];
 for(const d of invalidDrafts)assert.equal((await f.r(endpoint,payload(d))).status,422,JSON.stringify(d));
 for(const extra of [{confirmed:'yes'},{operationId:'not-uuid'},{projectId:'not-uuid'},{expectedRevision:1.5},{unknown:true}])
  assert.equal((await f.r(endpoint,payload(draft(),extra))).status,422,JSON.stringify(extra));
 assert.equal((await f.r(endpoint,{action:'list',studentId:id()})).status,422);
 assert.equal((await f.r(endpoint,{action:'get',projectId:id()})).status,422);
 assert.deepEqual(await good(f.r,endpoint,list),[]);
 const max=draft({title:'x'.repeat(120),scenes:Array.from({length:12},()=>scene({text:'x'.repeat(220),duration:5}))});
 assert.deepEqual((await good(f.r,endpoint,payload(max))).draft,max);
 const mathematical=draft({scenes:[scene({text:'Data: 12/12/2026. 2 < 3 e 4 > 1.'})]});assert.deepEqual((await good(f.r,endpoint,payload(mathematical))).draft,mathematical);
});

test('migração v18 cria armazenamento aditivo e backup íntegro de v17',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'planeja-animation-migration-'));let db,copy;
 t.after(async()=>{copy?.close();db?.close();await rm(dir,{recursive:true,force:true})});
 db=openDatabase(dir,{migrations:appMigrations.slice(0,17)});
 const kit=id(),original=JSON.stringify({theme:'Histórico fictício'});
 db.prepare('INSERT INTO creative_kits VALUES(?,NULL,NULL,1,0,?)').run(kit,original);
 db.prepare('INSERT INTO teacher_profile VALUES(1,1,?,?,?,?,?)').run('Docente fictícia','QA','Docente','',0);
 db.close();db=null;
 db=openDatabase(dir,{migrations:appMigrations});
 assert.equal(db.prepare('PRAGMA user_version').get().user_version,18);
 assert.equal(db.prepare('SELECT payload_json FROM creative_kits WHERE id=?').get(kit).payload_json,original);
 assert.equal(db.prepare('SELECT display_name FROM teacher_profile').get().display_name,'QA');
 assert.equal(db.prepare('SELECT count(*) n FROM animation_projects').get().n,0);
 const backup=(await readdir(dir)).find(n=>/^planejatech-before-v18-.*\.sqlite3$/.test(n));assert.ok(backup);
 copy=new DatabaseSync(join(dir,backup),{readOnly:true});
 assert.equal(copy.prepare('PRAGMA user_version').get().user_version,17);
 assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');
 assert.equal(copy.prepare('SELECT payload_json FROM creative_kits WHERE id=?').get(kit).payload_json,original);
});
