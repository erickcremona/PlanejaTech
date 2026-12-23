import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,linkSync,symlinkSync,rmSync,truncateSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanRepository} from '../scripts/lib/secret-scan.mjs';

function archive(t){
  const repo=mkdtempSync(join(tmpdir(),'toolkit-archive-scan-'));
  t.after(()=>rmSync(repo,{recursive:true,force:true}));
  return repo;
}
test('secret scanner handles archive without Git while actually scanning its source',t=>{
  const repo=archive(t);
  writeFileSync(join(repo,'README.md'),'fictitious product');
  mkdirSync(join(repo,'.scratch'));
  writeFileSync(join(repo,'.scratch','toolkit-verification.json'),'{"example":true}');
  const initial=scanRepository(repo);
  assert.equal(initial.status,'passed');
  assert.equal(initial.scanned,1);
  assert.equal(initial.scope,'archive_worktree_patterns_only');
  writeFileSync(join(repo,'app.js'),'// '+'ghp_'+'a'.repeat(36));
  const report=scanRepository(repo);
  assert.equal(report.status,'blocked');
  assert.deepEqual(report.findings,[{path:'app.js',rule:'github_token'}]);
});
test('archive scanner blocks hardlinks and oversize before reading',t=>{
  const repo=archive(t);
  const linked=join(repo,'hardlink.txt'),original=join(repo,'original.txt');
  writeFileSync(original,'synthetic');
  linkSync(original,linked);
  const large=join(repo,'large.txt');
  writeFileSync(large,'');
  truncateSync(large,2*1024*1024+1);
  const result=scanRepository(repo);
  assert.equal(result.status,'blocked');
  assert.equal(result.scanned,0);
  assert.equal(result.findings.filter(f=>f.rule==='unsafe_file_link').length,2);
  assert.ok(result.findings.some(f=>f.rule==='file_exceeds_scan_limit'));
});
test('archive scanner never opens symlinks to outside the archive',{skip:process.platform==='win32'},t=>{
  const repo=archive(t),outside=archive(t);
  const data=join(outside,'outside.txt');
  writeFileSync(data,'// '+'ghp_'+'a'.repeat(36));
  symlinkSync(data,join(repo,'outside.txt'));
  const result=scanRepository(repo);
  assert.equal(result.status,'blocked');
  assert.equal(result.scanned,0);
  assert.deepEqual(result.findings,[{path:'outside.txt',rule:'unsafe_file_link'}]);
});

test('private attachment and credential directories are blocked without opening binary contents in ZIP or tracked scans',t=>{
  const repo=archive(t);
  const privateDirs=['.codex-attachments','.codex-remote-attachments','.ssh','.aws'];
  const tracked=[];
  for(const dir of privateDirs){
    mkdirSync(join(repo,dir));
    const filename=dir+'/picture.jpg';
    writeFileSync(join(repo,filename),Buffer.from([0xff,0xd8,0xff,0xd9]));
    tracked.push(filename);
  }
  for(const [result,paths] of [[scanRepository(repo),privateDirs],[scanRepository(repo,{listFiles:()=>tracked}),tracked]]){
    assert.equal(result.status,'blocked');
    assert.equal(result.scanned,0);
    assert.equal(result.binary_skipped,0);
    assert.deepEqual(result.findings.map(f=>f.path).sort(),[...paths].sort());
    assert.ok(result.findings.every(f=>f.rule==='local_or_sensitive_file'));
  }
});
