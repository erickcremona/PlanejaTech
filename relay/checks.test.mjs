import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {sha,bytes,stripReceipts,projectReceipts,compareCollected,safeRel,verifyGitTree,tree,verifyPendingState} from './checks.mjs';
const p=JSON.parse(fs.readFileSync(new URL('./public-parameters.json',import.meta.url),'utf8'));
const old=p.historical_receipts;const fake={sources:old.map(s=>({id:s.id,required:true,url:s.final_url,receipt:{final_url:s.final_url,content_sha256:s.content_sha256,bytes:s.bytes,accessed_at:'2026-12-28'}})),assessment:{x:'fictional-y'}};
const draft=stripReceipts(fake);
test('exact historical receipt projection pinned, timestamps not promoted',()=>{assert.equal(sha(Buffer.from(JSON.stringify(old))),'dad29d6dd0840b652bb153475d19459c779f3dae28a4afa96d5788030ab89cc9');const r=compareCollected(draft,fake,old);assert.equal(r.match,true);assert.deepEqual(r.drift_ids,[]);assert.deepEqual(r.url_drift_ids,[]);assert.equal(r.raw_pair_publishable,true);});
for(const key of ['content_sha256','final_url','bytes'])test('drift on '+key+' must block subsequent materialization',()=>{let x=structuredClone(fake);x.sources[4].receipt[key]=key==='bytes'?1:key==='content_sha256'?'0'.repeat(64):'https://example.invalid';const r=compareCollected(draft,x,old);assert.equal(r.match,false);assert.deepEqual(r.drift_ids,[old[4].id]);assert.equal(r.raw_pair_publishable,key!=='final_url');assert.equal(r.url_drift_ids.length,key==='final_url'?1:0);assert.ok(!JSON.stringify(r).includes('https://example.invalid'));});
test('declaration drift, missing receipts and prior mismatch fail closed',()=>{let x=structuredClone(fake);x.assessment.x='changed';assert.throws(()=>compareCollected(draft,x,old),/declaration_drift/);x=structuredClone(fake);delete x.sources[0].receipt;assert.throws(()=>projectReceipts(x),/receipt_shape/);assert.throws(()=>compareCollected(draft,fake,[...old].reverse()),/prior_receipt_pin/);});
test('safe archive paths and strict regular modes',()=>{for(const s of ['../x','x/../../z','x\\y','C:x','/x','x//y','x.','x/..'])assert.equal(safeRel(s),false);let row='100644 blob '+'a'.repeat(40)+'\tfile.js\x00';verifyGitTree(Buffer.from(row),1);assert.throws(()=>verifyGitTree(Buffer.from(row+row),2),/collision/);assert.throws(()=>verifyGitTree(Buffer.from(row.replace('100644','120000')),1),/entry/);});
test('archive inventory exact and pending state',()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bussola-tree-'));try{fs.writeFileSync(path.join(dir,'a'),'x');assert.deepEqual(tree(dir),{count:1,sha256:sha(Buffer.from(JSON.stringify({a:sha(Buffer.from('x'))})))});}finally{fs.rmSync(dir,{recursive:true,force:true});}const s={project_mode:'attached',scope_status:'pending',plan_gate:'pending',plan_path:null,approval_path:null};assert.equal(verifyPendingState(s),true);assert.throws(()=>verifyPendingState({...s,plan_gate:'approved'}),/state_unexpected_gate/);});

test('raw Git batch extraction verifies exact bytes including LF, CRLF, binary NUL and empty blob', async()=>{
 const {parseGitBatch,parseGitTreeRows}=await import('./checks.mjs');
 const {createHash}=await import('node:crypto');
 const objects=[Buffer.from('a\nb\n'),Buffer.from('a\r\nb\r\n'),Buffer.from([1,0,255,10]),Buffer.alloc(0)];
 const ids=objects.map(b=>createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex'));
 const gitTree=Buffer.from(ids.map((id,i)=>'100644 blob '+id+'\tfile'+i+'\0').join(''));
 const rows=parseGitTreeRows(gitTree,4);
 const batch=Buffer.concat(objects.flatMap((b,i)=>[Buffer.from(ids[i]+' blob '+b.length+'\n'),b,Buffer.from('\n')]));
 const out=parseGitBatch(batch,rows);
 assert.equal(out.length,4);for(let i=0;i<out.length;i++)assert.ok(out[i].bytes.equals(objects[i]));
 const changed=Buffer.from(batch);changed[batch.indexOf(Buffer.from('a\nb\n'))]=90;assert.throws(()=>parseGitBatch(changed,rows),/git_blob_hash/);
 assert.throws(()=>parseGitBatch(batch.subarray(0,-1),rows),/git_batch/);
 assert.throws(()=>parseGitBatch(Buffer.concat([batch,Buffer.from('extra')]),rows),/git_batch/);
 assert.throws(()=>parseGitBatch(batch,[...rows].reverse()),/git_batch_header/);
});
