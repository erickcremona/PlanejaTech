import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../scripts/toolkit.mjs';

function fixture(t) {
  const repo = mkdtempSync(join(tmpdir(), "journey test's-"));
  t.after(() => rmSync(repo, {recursive:true, force:true}));
  mkdirSync(join(repo,'references'));
  const save=(path,data)=>writeFileSync(join(repo,path),JSON.stringify(data));
  save('project.json',{schema_version:1,name:'Fixture',slug:'fixture',is_model:false,provider:'codex'});
  save('references/project-state.json',{scope_status:'pending',execution_workflow:'sdd-v2'});
  save('references/business-context.json',{});
  return repo;
}
test('CLI apresenta jornada e planejamento sem criar estado, iniciar testes ou publicar', async t=>{
  const repo=fixture(t);
  const before = readdirSync(repo,{recursive:true}).sort();
  const initial = await main(['product-status','--repo',repo]);
  assert.equal(initial.schema_version,1);
  assert.equal(initial.current_phase,'discovery');
  assert.ok(initial.next_action.message);
  const early=await main(['release-preflight','--repo',repo]);
  assert.equal(early.status,'not_started');
  assert.equal(early.scope,'planning_only');
  assert.deepEqual(readdirSync(repo,{recursive:true}).sort(),before);
  assert.match(await main(['help']),/product-status/);
  assert.match(await main(['help']),/release-preflight/);
  assert.match(await main(['help']),/release-validate/);
});
test('CLI não aceita atestado de entrega sem prontidão e evidência', async t=>{
  const repo=fixture(t);
  const draft=await main(['release-init','--repo',repo,'--id','v1']);
  assert.equal(draft.status,'draft');
  const path=join(repo,draft.path);
  const before=readFileSync(path);
  await assert.rejects(main(['release-validate','--repo',repo,'--id','v1','--stage','staging','--evidence-file','qa-artifacts/absent.json']),/bloqueada/);
  assert.deepEqual(readFileSync(path),before);
});

test('consultation-check accepts UTF-8 BOM and returns sanitized reason code for invalid contract', async t=>{
 const repo=fixture(t),path=join(repo,'consultation.json');
 writeFileSync(path,'\uFEFF{}');
 const result=await main(['consultation-check','--repo',repo,'--file',path]);
 assert.equal(result.status,'blocked');assert.equal(result.reason_code,'consultation_contract_invalid');
 writeFileSync(path,'\uFEFF{"private":"UNTERMINATED');
 const malformed=await main(['consultation-check','--repo',repo,'--file',path]);
 assert.equal(malformed.reason_code,'document_invalid');
 assert.ok(!JSON.stringify(malformed).includes('UNTERMINATED'));
});
test('dotnet-source-check reads only fixed local feed and detects digest mismatch', async t=>{
 const repo=fixture(t),incoming=join(repo,'qa-artifacts/dotnet-packages/incoming');
 mkdirSync(incoming,{recursive:true});writeFileSync(join(incoming,'fixture.nupkg'),'synthetic archive bytes');
 const measured=await main(['dotnet-source-check','--repo',repo]);
 assert.equal(measured.status,'measured');assert.equal(measured.packages,1);assert.match(measured.sha256,/^[a-f0-9]{64}$/);
 const pinned=join(repo,'qa-artifacts/dotnet-packages',measured.sha256);
 mkdirSync(pinned);writeFileSync(join(pinned,'fixture.nupkg'),'different synthetic bytes');
 const mismatch=await main(['dotnet-source-check','--repo',repo,'--digest',measured.sha256]);
 assert.equal(mismatch.status,'blocked');assert.equal(mismatch.reason_code,'dotnet_feed_digest_mismatch');
 await assert.rejects(main(['dotnet-source-check','--repo',repo,'--digest','../outside']),/hash|digest/i);
});

test('product-status commands round-trip from another cwd and preserve legacy and toolkit selection',async t=>{
  const repo=fixture(t);
  // Source and management root must be disjoint.
  const external=mkdtempSync(join(tmpdir(),'journey source '));
  t.after(()=>rmSync(external,{recursive:true,force:true}));
  const {cpSync}=await import('node:fs');
  const {fileURLToPath}=await import('node:url');
  const {spawnSync}=await import('node:child_process');
  const model=fileURLToPath(new URL('../../../',import.meta.url));
  cpSync(join(model,'tools'),join(repo,'tools'),{recursive:true});
  writeFileSync(join(repo,'project.json'),readFileSync(join(model,'project.json')));
  writeFileSync(join(repo,'package.json'),readFileSync(join(model,'package.json')));
  writeFileSync(join(external,'package.json'),'{"name":"synthetic"}');
  await main(['attach-project','--repo',repo,'--id','atendimento','--name','Atendimento','--source',external,'--provider','cursor']);
  const result=await main(['product-status','--repo',repo,'--project','atendimento']);
  assert.equal(result.project_id,'atendimento');
  for(const action of [result.next_action,result.delivery_planning.next_action]){
    assert.match(action.command,/--project atendimento/);
    const execution=spawnSync(process.execPath,action.invocation.args,{cwd:external,encoding:'utf8'});
    assert.equal(execution.error,undefined);
    assert.equal(JSON.parse(execution.stdout).project_id,'atendimento');
    if(process.platform!=='win32'){
      const literal=spawnSync('/bin/sh',['-c',action.command],{cwd:external,encoding:'utf8'});
      assert.equal(JSON.parse(literal.stdout).project_id,'atendimento');
    }
  }
});
