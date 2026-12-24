import {registerProfileFixture} from './profile-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { startLocalApplication } from '../src/runtime/local-app.mjs';
async function harness(t,opts={}){
 const dataDirectory=await mkdtemp(join(tmpdir(),'planeja-qa-'));
 let app;
 t.after(async()=>{try{await app?.close();}finally{await rm(dataDirectory,{force:true,recursive:true});}});
 app=await startLocalApplication({dataDirectory,port:0,...opts});
 const base=new URL(app.address); assert.equal(base.hostname,'127.0.0.1');
 const token=new URL(app.launchUrl).hash.slice(1);
 const boot=async(tok=token,origin=base.origin)=>fetch(new URL('/session',base),{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({token:tok})});
 const session=async()=>{const r=await boot();assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null,'a sessão não deve emitir cookie compartilhado por portas');assert.match(r.headers.get('cache-control'),/no-store/i);const {sessionToken,csrfToken}=await r.json();assert.match(sessionToken,/^[A-Za-z0-9_-]{43}$/);await registerProfileFixture(base.origin,'Bearer '+sessionToken,csrfToken);return {authorization:'Bearer '+sessionToken,csrfToken}};
 return {app,base,token,boot,session,dataDirectory}
}
test('sessão usa token descartável; replay concorrente não cria segunda sessão',async t=>{
 const {boot}=await harness(t);const results=await Promise.all([boot(),boot()]);assert.deepEqual(results.map(x=>x.status).sort(),[200,403]);
});
test('bootstrap rejeita Origin de outra porta e Origin null',async t=>{
 const {boot,base,token}=await harness(t); const other=new URL(base);other.port=String(Number(base.port)===65535?65534:Number(base.port)+1); assert.equal((await boot(token,other.origin)).status,403);assert.equal((await boot(token,'null')).status,403);assert.equal((await boot()).status,200);
});
test('api de dados sem sessão e mutação sem CSRF são negadas',async t=>{
 const {session,base}=await harness(t);
 assert.equal((await fetch(new URL('/api/classes',base))).status,401);
 const {authorization}=await session();
 const response=await fetch(new URL('/api/classes',base),{method:'POST',headers:{authorization,Origin:base.origin,'content-type':'application/json'},body:JSON.stringify({operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia',subjectName:'Matemática'})});
 assert.equal(response.status,403);
});
test('servidor não serve arquivos do diretório de dados e bloqueia enquadramento',async t=>{
 const {dataDirectory,base,session}=await harness(t);await writeFile(join(dataDirectory,'sentinela-ficticia.txt'),'SENTINELA-QA');
 const {authorization}=await session();for (const path of ['/sentinela-ficticia.txt','/data/sentinela-ficticia.txt','/api/../sentinela-ficticia.txt','/api/%2e%2e%2fsentinela-ficticia.txt']) {
  const r=await fetch(new URL(path,base),{headers:{authorization}});assert.doesNotMatch(await r.text(), /SENTINELA-QA/);
 }
 const index=await fetch(base);assert.match(index.headers.get('content-security-policy')||'',/frame-ancestors 'none'/); assert.equal(index.headers.get('referrer-policy'),'no-referrer');
});

test('bootstrap rejeita Host diferente mesmo com Origin local e token válido',async t=>{
 const {base,token,boot}=await harness(t);
 const body=JSON.stringify({token});
 const status=await new Promise((resolve,reject)=>{
  const req=request(base.origin+'/session',{method:'POST',headers:{host:'qa.invalid:'+base.port,origin:base.origin,'content-type':'application/json','content-length':Buffer.byteLength(body)}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode));});
  req.once('error',reject);req.end(body);
 });
 assert.ok([400,403,421].includes(status),'Host diferente precisa ser rejeitado antes de usar o token');
 assert.equal((await boot()).status,200,'a solicitação rejeitada não consome o token válido');
});
test('origem externa não pode gravar mesmo com token de sessão e CSRF válidos',async t=>{
 const {session,base}=await harness(t);const {authorization,csrfToken}=await session();
 const input={operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia',subjectName:'Matemática'};
 const send=origin=>fetch(new URL('/api/classes',base),{method:'POST',headers:{authorization,Origin:origin,'x-csrf-token':csrfToken,'content-type':'application/json'},body:JSON.stringify(input)});
 assert.equal((await send('https://qa.invalid')).status,403);
 assert.equal((await send('null')).status,403);
 const records=await fetch(new URL('/api/classes',base),{headers:{authorization}});
 assert.equal(records.status,200);assert.deepEqual(await records.json(),[]);
 const allowed=await send(base.origin);assert.ok([200,201].includes(allowed.status));
});
test('reabrir instância local invalida sessão e token de bootstrap anteriores',async t=>{
 const dataDirectory=await mkdtemp(join(tmpdir(),'planeja-restart-qa-'));
 let app;
 t.after(async()=>{try{await app?.close();}finally{await rm(dataDirectory,{recursive:true,force:true});}});
 app=await startLocalApplication({dataDirectory,port:0});
 const base=new URL(app.address),token=new URL(app.launchUrl).hash.slice(1);
 const old=await fetch(new URL('/session',base),{method:'POST',headers:{'Content-Type':'application/json',Origin:base.origin},body:JSON.stringify({token})});
 assert.equal(old.status,200);const {sessionToken:oldSession}=await old.json();const authorization='Bearer '+oldSession;
 await app.close();app=null;app=await startLocalApplication({dataDirectory,port:0});
 const next=new URL(app.address);
 const oldAuth=await fetch(new URL('/api/classes',next),{headers:{authorization}});assert.equal(oldAuth.status,401);
 const oldToken=await fetch(new URL('/session',next),{method:'POST',headers:{'Content-Type':'application/json',Origin:next.origin},body:JSON.stringify({token})});
 assert.equal(oldToken.status,403);
 const freshToken=new URL(app.launchUrl).hash.slice(1);assert.notEqual(freshToken,token);
});
test('token inicial expira aos cinco minutos e não cria sessão',async t=>{
 let time=1_000;
 const {boot,token}=await harness(t,{now:()=>time});
 assert.match(token,/^[A-Za-z0-9_-]{22,}$/);
 time+=5*60*1000+1;
 const response=await boot();
 assert.equal(response.status,403);
 assert.equal(response.headers.get('set-cookie'),null);
});
test('diretório de dados regular inválido impede inicializar sem sobrescrever',async t=>{
 const root=await mkdtemp(join(tmpdir(),'planeja-invalid-dir-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'dados');await writeFile(path,'fixture preservada');
 await assert.rejects(startLocalApplication({dataDirectory:path,port:0}));
 assert.equal(await readFile(path,'utf8'),'fixture preservada');
});
test('duas instâncias locais não compartilham autenticação nem aceitam cookies',async t=>{
 const a=await harness(t),b=await harness(t);
 const sa=await a.session(),sb=await b.session();
 assert.notEqual(sa.authorization,sb.authorization);
 for(const [own,other] of [[a,sb],[b,sa]])assert.equal((await fetch(new URL('/api/classes',own.base),{headers:{authorization:other.authorization}})).status,401);
 assert.equal((await fetch(new URL('/api/classes',a.base),{headers:{cookie:'planejatech_session='+sa.authorization.slice(7)}})).status,401);
 assert.equal((await fetch(new URL('/session',a.base),{headers:{authorization:sa.authorization}})).status,200);
 assert.equal((await fetch(new URL('/api/classes',a.base),{headers:{authorization:sa.authorization}})).status,200);
 assert.equal((await fetch(new URL('/api/classes',b.base),{headers:{authorization:sb.authorization}})).status,200);
});
test('perda de resposta após compromisso HTTP permite repetir operação sem duplicação',async t=>{
 const {base,session}=await harness(t);const {authorization,csrfToken}=await session();
 const payload={operationId:randomUUID(),schoolYear:2027,segment:'fundamental',grade:5,className:'Turma fictícia',subjectName:'Matemática'};
 const body=JSON.stringify(payload);
 const headers={authorization,Origin:base.origin,'X-CSRF-Token':csrfToken,'content-type':'application/json','content-length':Buffer.byteLength(body)};
 await new Promise((resolve,reject)=>{const req=request(base.origin+'/api/classes',{method:'POST',headers},res=>{assert.equal(res.statusCode,201);res.destroy();resolve()});req.once('error',reject);req.end(body)});
 const repeated=await fetch(new URL('/api/classes',base),{method:'POST',headers,body});assert.equal(repeated.status,201);
 const saved=await repeated.json(),records=await (await fetch(new URL('/api/classes',base),{headers:{authorization}})).json();
 assert.equal(records.length,1);assert.equal(records[0].classId,saved.classId);
});
test('a localização de dados não pode sobrepor a árvore de ativos',async()=>{
 const {assertDataOutsideAssets}=await import('../src/runtime/local-app.mjs');
 assert.equal(typeof assertDataOutsideAssets,'function');
 const {resolve}=await import('node:path');
 const assets=resolve('frontend/dist');
 assert.throws(()=>assertDataOutsideAssets(assets,assets));
 assert.throws(()=>assertDataOutsideAssets(resolve(assets,'dados'),assets));
 assert.throws(()=>assertDataOutsideAssets(resolve('frontend'),assets));
});
