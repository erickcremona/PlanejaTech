import { existsSync, lstatSync, mkdirSync, readFileSync, appendFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { assertSanitized, contained } from './paths.mjs';
import { atomicFileWrite } from './adoption-recovery.mjs';

export const feedbackLogPath = 'references/toolkit-feedback.jsonl';
const pathFor = repo => contained(resolve(repo), feedbackLogPath);
const classifications = ['modelo', 'ambiente', 'produto', 'inconclusivo'];
const states = ['capturado', 'triado', 'promovido ao modelo', 'rejeitado', 'adiado'];
const validId = value => typeof value === 'string'
  && (/^TF-[A-Za-z0-9-]{8,64}$/.test(value) || /^feedback-[A-Za-z0-9][A-Za-z0-9_-]{0,120}$/.test(value));
const readEvents = repo => {
  const path = pathFor(repo);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
};
// Only a bounded, recognized feedback log can be carried into a new adoption.
function adoptionFeedbackEvents(repo) {
  const path = pathFor(repo);
  if (!existsSync(path)) return null;
  const info = lstatSync(path);
  if (!info.isFile() || info.size > 1024 * 1024) throw new Error('registro de feedback inválido ou acima do limite');
  const origins = new Set();
  const events = readEvents(repo);
  for (const item of events) {
    if (!validId(item?.id) || !states.includes(item.status) || !classifications.includes(item.classification)
      || !Array.isArray(item.history) || typeof item.description !== 'string'
      || !['captured','decision'].includes(item.type) || (item.type === 'decision' && !origins.has(item.id))
      || (item.type === 'captured' && origins.has(item.id))) throw new Error('registro de feedback inválido');
    origins.add(item.id);
  }
  return events;
}
export const hasAdoptionFeedback = repo => adoptionFeedbackEvents(repo) !== null;

const adoptionSignals = {
  host_unverified: ['verificação', 'ambiente', 'O diagnóstico do ambiente não conseguiu verificar dependências obrigatórias da adoção.'],
  host_missing: ['verificação', 'ambiente', 'Dependências obrigatórias do ambiente não estavam disponíveis para a adoção.'],
  structural_audit_blocked: ['verificação', 'inconclusivo', 'A auditoria estrutural bloqueou uma cópia que passou na conferência da baseline.'],
  apply_rolled_back: ['aplicação', 'inconclusivo', 'A aplicação da adoção falhou e o toolkit restaurou a cópia.']
};
export function recordAdoptionSignal(repo, code) {
  const signal = Object.hasOwn(adoptionSignals, code) && adoptionSignals[code];
  if (!signal) throw new Error('sinal de adoção desconhecido');
  if (adoptionFeedbackEvents(repo)?.some(item => item.sanitized_evidence?.adoption_signal === code)) return null;
  const [stage, classification, description] = signal;
  return captureFeedback({repo, record:{stage,classification,description,sanitized_description:description,
    sanitized_evidence:{adoption_signal:code,suggested_triage:'revisar antes de classificar como ajuste do modelo'}}});
}

const append = (repo, event) => {
  const path = pathFor(repo); mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(event) + '\n', { encoding: 'utf8', flag: 'a' });
  return event;
};

function captureFeedbackUnlocked({ repo, record }) {
  if (!record || typeof record.stage !== 'string' || !record.stage.trim() || typeof record.description !== 'string' || !record.description.trim()) throw new Error('etapa e descrição observada são obrigatórias');
  if (!classifications.includes(record.classification)) throw new Error('classificação inválida');
  const id = record.id ?? `TF-${randomUUID()}`;
  if (!validId(id) || readEvents(repo).some(event => event.id === id)) throw new Error('ID inválido ou já registrado');
  const now = new Date().toISOString();
  return append(repo, { id, type: 'captured', at: now, stage: record.stage.trim(), description: record.description.trim(), evidence: record.evidence ?? null,
    project_impact: record.project_impact ?? '', classification: record.classification, suggested_improvement: record.suggested_improvement ?? '',
    sanitized_description: record.sanitized_description ?? '', sanitized_evidence: record.sanitized_evidence ?? null, sanitized_improvement: record.sanitized_improvement ?? '', sanitized_impact: record.sanitized_impact ?? '',
    status: 'capturado', model_change: null,
    history: [{ at: now, action: 'capturado' }] });
}

function updateFeedbackUnlocked({ repo, id, status, reason, model_change, evidence }) {
  if (!states.slice(1).includes(status)) throw new Error('estado de triagem inválido');
  const current = readEvents(repo).filter(event => event.id === id).at(-1);
  if (!current) throw new Error('feedback não encontrado');
  if (['rejeitado', 'adiado'].includes(status) && !reason?.trim()) throw new Error('rejeição/adiamento exige motivo');
  if (status === 'promovido ao modelo') {
    const modelRepo = resolve(model_change?.repo ?? repo);
    if (!model_change?.path || !model_change?.version || !existsSync(contained(modelRepo, model_change.path))) throw new Error('promoção exige caminho e versão da alteração existente');
    const validation = evidence?.validation;
    if (!validation?.path || !/^[a-f0-9]{64}$/.test(validation.sha256 ?? '')) throw new Error('promoção exige referência e hash da evidência de validação');
    const validationPath = contained(modelRepo, validation.path);
    if (!existsSync(validationPath)) throw new Error('evidência de validação não encontrada');
    const validationText = readFileSync(validationPath, 'utf8');
    if (createHash('sha256').update(validationText).digest('hex') !== validation.sha256) throw new Error('hash da evidência de validação diverge');
    let report; try { report = JSON.parse(validationText); } catch { throw new Error('evidência de validação precisa ser JSON verificável'); }
    if (!['passed', 'valid', 'completed'].includes(report.status)) throw new Error('evidência não registra validação aprovada');
  }
  const at = new Date().toISOString();
  return append(repo, { ...current, type: 'decision', at, id, status, reason: reason ?? null, model_change: model_change ? { path: model_change.path, version: model_change.version ?? null } : current.model_change,
    resolution_evidence: evidence ?? null, history: [...current.history, { at, action: status, reason: reason ?? null, model_change: model_change?.path ?? null }] });
}

function latestFeedback(events) {
  const latest = new Map();
  for (const event of events) latest.set(event.id, event);
  return [...latest.values()];
}

export function listFeedback({ repo }) {
  return { status: 'available', path: feedbackLogPath, records: latestFeedback(readEvents(repo)) };
}

export function exportFeedback({ repo, ids }) {
  const records = listFeedback({ repo }).records.filter(item => !ids?.length || ids.includes(item.id));
  return { schema_version: 1, exported_at: new Date().toISOString(), records: records.map(item => ({ id: item.id, date: item.at, stage: item.stage,
    technical_description: item.sanitized_description ?? '', sanitized_evidence: item.sanitized_evidence ?? null,
    project_impact: item.sanitized_impact ?? '', classification: item.classification, suggested_improvement: item.sanitized_improvement ?? '', status: item.status,
    model_change: item.model_change, history: item.history.map(({ at, action, reason, model_change }) => ({ at, action, reason, model_change })) })) };
}

// The close handoff never exports raw evidence, paths from decisions, or free-form triage history.
export function closeAdoptionFeedback({ repo }) {
  const candidates = latestFeedback(adoptionFeedbackEvents(repo) ?? []).filter(item => ['capturado','triado'].includes(item.status));
  if (!candidates.length) return {status:'no_findings'};
  const records = candidates.flatMap(item => {
    if (typeof item.sanitized_description !== 'string' || !item.sanitized_description.trim()) return [];
    const record = {
      id:item.id, date:item.at, stage:item.stage, classification:item.classification, status:item.status,
      technical_description:item.sanitized_description, sanitized_evidence:item.sanitized_evidence ?? null,
      project_impact:item.sanitized_impact, suggested_improvement:item.sanitized_improvement
    };
    const serialized = JSON.stringify(record);
    try { assertSanitized(serialized); } catch { return []; }
    if (Buffer.byteLength(serialized) > 4096 || /[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|[a-z]:\\\\|\/(?:home|Users)\//i.test(serialized)) return [];
    return [record];
  });
  const counts = {count:candidates.length, exported:records.length, pending_review:candidates.length-records.length};
  if (!records.length) return {status:'needs_sanitization',...counts,
    next_step:'Revise os achados no projeto; não compartilhe o registro local com conteúdo bruto.'};
  const id = createHash('sha256').update(JSON.stringify(records)).digest('hex').slice(0,20);
  const path = `.scratch/toolkit-feedback-${id}.json`;
  const output = contained(resolve(repo), path);
  mkdirSync(dirname(output), {recursive:true});
  if (existsSync(output)) {
    const info = lstatSync(output);
    if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error('pacote local inválido');
    const existing = JSON.parse(readFileSync(output,'utf8'));
    if (existing.schema_version !== 1 || JSON.stringify(existing.records) !== JSON.stringify(records)
      || Object.keys(existing).sort().join(',') !== 'exported_at,records,schema_version'
      || typeof existing.exported_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(existing.exported_at)) throw new Error('pacote local divergente');
  } else atomicFileWrite(output, JSON.stringify({schema_version:1,exported_at:new Date().toISOString(),records},null,2)+'\n',{exclusive:true});
  return {status:'ready_to_share',...counts,path,
    next_step:'Revise o pacote sanitizado e envie este JSON à pessoa responsável pelo repositório-modelo de origem. Nada foi enviado automaticamente.'
      + (counts.pending_review ? ' Há achados fora do pacote que ainda precisam de revisão local.' : '')};
}

const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])) : item);
const safePackageText = value => {
  const text = JSON.stringify(value);
  assertSanitized(text);
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|[a-z]:\\\\|\/(?:home|Users)\//i.test(text)) throw new Error('pacote sanitizado inválido');
  return text;
};
const core = item => ({id:item.id, stage:item.stage?.trim(), technical_description:item.technical_description?.trim(),
  classification:item.classification, sanitized_evidence:item.sanitized_evidence ?? null,
  suggested_improvement:item.suggested_improvement ?? '', project_impact:item.project_impact ?? ''});

function importFeedbackUnlocked({ repo, package: input }) {
  // Validate the complete batch before creating or changing the local registry.
  if (input?.schema_version !== 1 || !Array.isArray(input.records) || input.records.length > 2048
    || Buffer.byteLength(safePackageText(input)) > 2 * 1024 * 1024) throw new Error('pacote sanitizado inválido');
  const events = adoptionFeedbackEvents(repo) ?? [];
  const seen = new Map(events.filter(item => item.type === 'captured').map(item => [item.id, canonical(core({
    id:item.id,stage:item.stage,technical_description:item.sanitized_description,classification:item.classification,
    sanitized_evidence:item.sanitized_evidence,suggested_improvement:item.sanitized_improvement,project_impact:item.sanitized_impact
  }))]));
  const pending = [];
  const skippedIds = new Set();
  for (const item of input.records) {
    if (!validId(item?.id) || typeof item.stage !== 'string' || !item.stage.trim()
      || typeof item.technical_description !== 'string' || !item.technical_description.trim()
      || !classifications.includes(item.classification)
      || ![item.suggested_improvement,item.project_impact].every(value => value == null || typeof value === 'string')
      || Buffer.byteLength(safePackageText(item)) > 4096) throw new Error('pacote sanitizado inválido');
    const source = core(item);
    const identity = canonical(source);
    if (seen.has(item.id)) {
      if (seen.get(item.id) !== identity) throw new Error('feedback divergente para ID já registrado; nenhum item importado');
      skippedIds.add(item.id);
      continue;
    }
    seen.set(item.id, identity);
    const at = new Date().toISOString();
    pending.push({id:source.id,type:'captured',at,stage:source.stage,description:source.technical_description,evidence:null,
      project_impact:source.project_impact,classification:source.classification,suggested_improvement:'',
      sanitized_description:source.technical_description,sanitized_evidence:source.sanitized_evidence,
      sanitized_improvement:source.suggested_improvement,sanitized_impact:source.project_impact,status:'capturado',
      model_change:null,history:[{at,action:'capturado'}]});
  }
  if (pending.length) {
    const path = pathFor(repo);
    const existing = existsSync(path) ? readFileSync(path,'utf8') : null;
    // Preserve all previous registry bytes and decisions, including existing line endings.
    const addition = pending.map(event => JSON.stringify(event)+'\n').join('');
    const payload = (existing ?? '') + (existing && !existing.endsWith('\n') ? '\n' : '') + addition;
    if (Buffer.byteLength(payload) > 1024 * 1024) throw new Error('registro de feedback acima do limite');
    mkdirSync(dirname(path), {recursive:true});
    atomicFileWrite(path,payload,{exclusive:existing===null});
  }
  return {status:'imported',count:pending.length,ids:pending.map(item=>item.id),skipped:input.records.length-pending.length,skipped_ids:[...skippedIds]};
}

// Serialize toolkit writers so an import cannot discard a simultaneous triage or capture.
function withFeedbackLock(repo, operation) {
  const lock = contained(resolve(repo), 'references/toolkit-feedback.lock');
  mkdirSync(dirname(lock), {recursive:true});
  let descriptor;
  try { descriptor=openSync(lock,'wx'); }
  catch(error) { if(error.code==='EEXIST') throw new Error('registro de feedback ocupado; preserve os dados e confira outra operação antes de repetir'); throw error; }
  try { return operation(); }
  finally { closeSync(descriptor); unlinkSync(lock); }
}
export function captureFeedback(options) { return withFeedbackLock(options.repo,()=>captureFeedbackUnlocked(options)); }
export function updateFeedback(options) { return withFeedbackLock(options.repo,()=>updateFeedbackUnlocked(options)); }
export function importFeedback(options) { return withFeedbackLock(options.repo,()=>importFeedbackUnlocked(options)); }
