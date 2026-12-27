import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {materializeExact} from './materialize-exact.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(t){
 const cwd=mkdtempSync(join(tmpdir(),'qa-blob-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',args,{cwd,stdio:['ignore','pipe','pipe']}).toString().trim();
 git('init');git('config','user.name','QA');git('config','user.email','qa@example.invalid');git('config','core.autocrlf','false');
 writeFileSync(join(cwd,'a'),'alpha\n');writeFileSync(join(cwd,'b'),Buffer.from([0,10,13,255]));git('add','a','b');git('commit','-m','fixture');
 writeFileSync(join(cwd,'a'),'alpha\r\n');
 return {cwd,head:git('rev-parse','HEAD'),entries:[{path:'a',sha256:sha('alpha\n')},{path:'b',sha256:sha(Buffer.from([0,10,13,255]))}]};
}
test('raw committed bytes restore CRLF drift, binary bytes intact',t=>{
 const f=fixture(t);const result=materializeExact(f);
 assert.equal(result.restored,1);assert.equal(readFileSync(join(f.cwd,'a'),'utf8'),'alpha\n');assert.equal(sha(readFileSync(join(f.cwd,'b'))),f.entries[1].sha256);
});
test('wrong later source hash fails before any write',t=>{
 const f=fixture(t);f.entries[1].sha256='0'.repeat(64);
 assert.throws(()=>materializeExact(f),/blob digest/);assert.equal(readFileSync(join(f.cwd,'a'),'utf8'),'alpha\r\n');
});
test('escape path, duplicate and unsafe links denied',t=>{
 const f=fixture(t);assert.throws(()=>materializeExact({...f,entries:[{path:'../escape',sha256:'0'.repeat(64)}]}),/path/);
 assert.throws(()=>materializeExact({...f,entries:[f.entries[0],f.entries[0]]}),/duplicate/);
 rmSync(join(f.cwd,'b'));symlinkSync(join(f.cwd,'a'),join(f.cwd,'b'));
 assert.throws(()=>materializeExact(f),/regular/);assert.equal(readFileSync(join(f.cwd,'a'),'utf8'),'alpha\r\n');
});
test('wrong commit denied, no changes',t=>{
 const f=fixture(t);assert.throws(()=>materializeExact({...f,head:'0'.repeat(40)}),/HEAD/);assert.equal(readFileSync(join(f.cwd,'a'),'utf8'),'alpha\r\n');
});
