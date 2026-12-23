import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { captureFeedback, exportFeedback, importFeedback, listFeedback, updateFeedback } from '../scripts/lib/toolkit-feedback.mjs';

test('adoção captura feedback sem interrupção e preserva decisões append-only', t => {
  const repo = mkdtempSync(join(tmpdir(), 'toolkit-feedback-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const item = captureFeedback({ repo, record: { id: 'TF-adoption-0001', stage: 'planejamento', description: 'O resumo divergiu do plano.', classification: 'modelo', sanitized_description: 'Resumo de retomada pode divergir do estado autoritativo.' } });
  assert.equal(item.status, 'capturado');
  updateFeedback({ repo, id: item.id, status: 'triado', reason: 'Reproduzido com arquivos desatualizados.' });
  assert.equal(listFeedback({ repo }).records[0].status, 'triado');
  assert.equal(readFileSync(join(repo, 'references/toolkit-feedback.jsonl'), 'utf8').trim().split(/\r?\n/).length, 2);
});

test('modelo importa somente o contrato sanitizado e preserva o ID de origem', t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-import-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const result = importFeedback({ repo, package: { schema_version: 1, records: [{ id: 'TF-origin-0001', stage: 'retomada', technical_description: 'Resumo não confere com plano autoritativo.', sanitized_evidence: { result: 'hash divergente' }, classification: 'modelo', suggested_improvement: 'comparar estado' }] } });
  assert.equal(result.status, 'imported');
  assert.equal(listFeedback({ repo }).records[0].id, 'TF-origin-0001');
  assert.equal(listFeedback({ repo }).records[0].description, 'Resumo não confere com plano autoritativo.');
});

test('captura e listagem aceitam IDs legados estáveis do feedback importado', t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-legacy-id-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const id = 'feedback-simple-app-review-projection-20261209';
  captureFeedback({ repo, record: { id, stage: 'resume', description: 'Review projection blocked a simple initial architecture.', classification: 'modelo' } });
  assert.equal(listFeedback({ repo }).records[0].id, id);
  assert.throws(() => captureFeedback({ repo, record: { id, stage: 'resume', description: 'duplicate', classification: 'modelo' } }), /ID inválido ou já registrado/);
});

test('exportação é sanitizada e promoção exige alteração existente e validação', t => {
  const repo = mkdtempSync(join(tmpdir(), 'toolkit-feedback-export-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const item = captureFeedback({ repo, record: { id: 'TF-export-0001', stage: 'retomada', description: 'privado manuscrito', evidence: { path: 'private.docx', excerpt: 'segredo' }, classification: 'inconclusivo', sanitized_description: 'Verificação de resumo não compara o plano atual.', sanitized_impact: 'Dificulta identificar a próxima tarefa.' } });
  const exported = exportFeedback({ repo });
  assert.equal(exported.records[0].technical_description, 'Verificação de resumo não compara o plano atual.');
  assert.equal(exported.records[0].project_impact, 'Dificulta identificar a próxima tarefa.');
  assert.equal(JSON.stringify(exported).includes('segredo'), false);
  assert.equal(JSON.stringify(exported).includes('private.docx'), false);
  assert.throws(() => updateFeedback({ repo, id: item.id, status: 'promovido ao modelo', model_change: { path: 'model.mjs' }, evidence: { validation: 'passed' } }), /alteração existente/);
  writeFileSync(join(repo, 'model.mjs'), 'change');
  const validationText = JSON.stringify({ status: 'passed' }); writeFileSync(join(repo, 'validation.json'), validationText);
  const validation = { path: 'validation.json', sha256: createHash('sha256').update(validationText).digest('hex') };
  updateFeedback({ repo, id: item.id, status: 'promovido ao modelo', model_change: { path: 'model.mjs', version: 'abc123' }, evidence: { validation } });
  assert.throws(() => updateFeedback({ repo, id: item.id, status: 'promovido ao modelo', model_change: { path: 'model.mjs', version: 'abc123' }, evidence: { validation: { ...validation, sha256: '0'.repeat(64) } } }), /hash.*diverge/);
  assert.equal(listFeedback({ repo }).records[0].status, 'promovido ao modelo');
  assert.throws(() => updateFeedback({ repo, id: item.id, status: 'adiado' }), /exige motivo/);
});

test('encerramento sem achados não gera pacote; com achados exporta apenas campos revisados', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-close-')); t.after(() => rmSync(repo, { recursive: true, force: true }));
  const { main } = await import('../scripts/toolkit.mjs');
  const close = () => main(['feedback-close', '--repo', repo]);
  assert.deepEqual(await close(), { status: 'no_findings' });
  captureFeedback({ repo, record: {stage:'adoção', description:'privado@example.com', classification:'inconclusivo',
    sanitized_description:'Falha ao preparar a cópia.', sanitized_evidence:{code:'adoption_apply_failed'}}});
  captureFeedback({ repo, record: {stage:'adoção', description:'não revisado', classification:'modelo',
    sanitized_description:'Enviar para privado@example.com'}});
  const result = await close();
  assert.equal(result.count, 2);
  assert.equal(result.pending_review, 1);
  assert.equal(result.exported, 1);
  assert.match(result.next_step, /responsável pelo repositório-modelo de origem/);
  assert.doesNotMatch(result.next_step, /PlanejaTech|ProdutoAdotado/);
  const data = readFileSync(join(repo, result.path), 'utf8');
  assert.doesNotMatch(data, /privado@example.com|não revisado/);
  assert.equal(JSON.parse(data).records.length, 1);
  assert.deepEqual(await close(), result);
  const maintainer = mkdtempSync(join(tmpdir(), 'feedback-maintainer-')); t.after(() => rmSync(maintainer,{recursive:true,force:true}));
  assert.equal(importFeedback({repo:maintainer,package:JSON.parse(data)}).count,1);
});

test('importação é idempotente inclusive após triagem; conflito ou item inválido não grava parte do lote', t => {
  const repo = mkdtempSync(join(tmpdir(), 'feedback-import-idempotent-')); t.after(() => rmSync(repo, {recursive:true,force:true}));
  const record = {id:'TF-repeat-0001',stage:'retomada',technical_description:'Resumo divergiu.',classification:'modelo',sanitized_evidence:{result:'divergente',code:'resume'}};
  const pkg = (...records) => ({schema_version:1, records});
  const log = join(repo,'references/toolkit-feedback.jsonl');
  assert.equal(importFeedback({repo,package:pkg(record,record)}).count,1);
  updateFeedback({repo,id:record.id,status:'adiado',reason:'Aguardar evidência'});
  const prior=readFileSync(log,'utf8');
  const same = {...record,sanitized_evidence:{code:'resume',result:'divergente'}};
  const result=importFeedback({repo,package:pkg(same)});
  assert.equal(result.count,0); assert.equal(result.skipped,1);
  assert.equal(readFileSync(log,'utf8'),prior);
  const fresh={...record,id:'TF-repeat-0002'};
  assert.throws(()=>importFeedback({repo,package:pkg(fresh,{...record,technical_description:'Diferente'})}),/divergente/);
  assert.throws(()=>importFeedback({repo,package:pkg(fresh,{...fresh,sanitized_evidence:{value:'privado@example.com'}})}),/sanitizado/);
  assert.throws(()=>importFeedback({repo,package:pkg(fresh,{...fresh,id:'bad'})}),/sanitizado/);
  assert.equal(readFileSync(log,'utf8'),prior);
  assert.equal(listFeedback({repo}).records[0].status,'adiado');
});

test('importação não sobrescreve registro ocupado por outra operação', t => {
  const repo=mkdtempSync(join(tmpdir(),'feedback-lock-'));t.after(()=>rmSync(repo,{recursive:true,force:true}));
  captureFeedback({repo,record:{id:'TF-lock-0001',stage:'adoção',description:'Teste.',classification:'modelo'}});
  const log=join(repo,'references/toolkit-feedback.jsonl'), prior=readFileSync(log,'utf8');
  const lock=join(repo,'references/toolkit-feedback.lock');writeFileSync(lock,'');
  assert.throws(()=>importFeedback({repo,package:{schema_version:1,records:[]}}),/ocupado/);
  assert.throws(()=>updateFeedback({repo,id:'TF-lock-0001',status:'triado'}),/ocupado/);
  assert.equal(readFileSync(log,'utf8'),prior);
  assert.equal(readFileSync(lock,'utf8'),'');
});
