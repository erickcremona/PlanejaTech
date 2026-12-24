import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,symlinkSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {acquireFrontendLease} from './session-lock.mjs';
test('web e desktop disputam a mesma base; fechamento libera sem apagar o arquivo',t=>{
 const dir=mkdtempSync(join(tmpdir(),'planeja-lease-'));let a,b;
 t.after(()=>{try{a?.close();b?.close()}finally{rmSync(dir,{recursive:true,force:true})}});
 a=acquireFrontendLease(dir);assert.throws(()=>acquireFrontendLease(dir),/session_in_use/);
 a.close();a=null;b=acquireFrontendLease(dir);assert.ok(b);b.close();b=null;
});
test('falha de preparação não altera arquivo regular com conteúdo alheio',t=>{
 const dir=mkdtempSync(join(tmpdir(),'planeja-lease-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'frontend-session.sqlite3');writeFileSync(path,'sentinela');
 assert.throws(()=>acquireFrontendLease(dir),/storage_error/);
 assert.equal(readFileSync(path,'utf8'),'sentinela');
});
test('link pendente no lease é rejeitado sem criar alvo',t=>{
 if(process.platform==='win32')return; // links reais requerem privilégio específico no runner.
 const dir=mkdtempSync(join(tmpdir(),'planeja-lease-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const target=join(dir,'outside');symlinkSync(target,join(dir,'frontend-session.sqlite3'));
 assert.throws(()=>acquireFrontendLease(dir),/storage_error/);assert.throws(()=>readFileSync(target),/ENOENT/);
});
