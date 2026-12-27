import { createHash } from 'node:crypto';
import { normalizeInitialContext } from './business-context.mjs';
import { validateContract } from './contracts.mjs';
import { inspectInterfaceSelection } from './interface-selection.mjs';
import { inspectSpecialist } from './domain-workflow.mjs';
import { inspectTechnicalResearch, readActiveTechnicalResearch, rejectStaleTechnicalState, readTechnicalFileSnapshot, technologyBodyHash } from './technical-research.mjs';
import { contained, assertSanitized } from './paths.mjs';

export const technologyContextHash = context => createHash('sha256').update(JSON.stringify(normalizeInitialContext(context))).digest('hex');
function meaningful(value) {
  if (typeof value === 'string' && (!value.trim() || /^(todo|tbd|pendente|a definir|\.\.\.)[.!]?$/i.test(value.trim()))) throw new Error('decisão tecnológica incompleta');
  if (Array.isArray(value)) value.forEach(meaningful);
  else if (value && typeof value === 'object') Object.values(value).forEach(meaningful);
}
function httpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('fonte exige URL HTTPS sem credenciais');
  return url.href;
}
export function inspectTechnologyDecision({ decision, context, repo, requireApproval = false, preparation, technicalResearch }) {
  if (Buffer.byteLength(JSON.stringify(decision) ?? '') > 128 * 1024) throw new Error('decisão acima do limite');
  validateContract('technology-decision', decision);
  meaningful(decision);
  assertSanitized(JSON.stringify(decision));
  if (decision.context_sha256 !== technologyContextHash(context)) throw new Error('decisão diverge do contexto atual');
  const ids = new Set(decision.options.map(option => option.id));
  if (ids.size !== decision.options.length) throw new Error('alternativas duplicadas');
  const selection = decision.options.find(option => option.id === decision.selected_option);
  if (!selection) throw new Error('alternativa selecionada não existe');
  const sources = new Map();
  for (const source of decision.research) {
    const url = httpsUrl(source.url);
    if (sources.has(url)) throw new Error('fonte duplicada');
    const date = new Date(source.accessed_at);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(source.accessed_at) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== source.accessed_at || source.accessed_at > new Date().toISOString().slice(0, 10)) throw new Error('data de consulta inválida');
    sources.set(url, source.status);
  }
  for (const option of decision.options) {
    for (const url of option.source_urls) if (!sources.has(httpsUrl(url))) throw new Error('fonte da alternativa não registrada');
  }
  if (!selection.source_urls.some(url => sources.get(httpsUrl(url)) === 'consulted')) throw new Error('pesquisa indisponível para a seleção; não há evidência consultada');
  for (const option of decision.options) {
    inspectInterfaceSelection(option.interface, sources);
    if (option.interface?.source_urls?.some(url=>!option.source_urls.includes(url))) throw new Error('pesquisa de interface deve integrar as fontes da alternativa');
  }
  if (requireApproval && decision.approval.status !== 'approved') throw new Error('decisão tecnológica exige aprovação');
  if (decision.approval.status === 'approved') {
    readTechnologyApprovalEvidence(decision,repo);
    if(decision.research_mode==='supplemental-v1'){
      if(!technicalResearch&&!preparation){
        ({technicalResearch,preparation}=readActiveTechnicalResearch(repo));
        inspectSpecialist(repo);
      }
      inspectTechnicalResearch({context,preparation,decision,technicalResearch});
    }else {
      if(technicalResearch||decision.approval.technical_research_sha256||decision.approval.source_reference_sha256)throw new Error('Pesquisa técnica suplementar exige modo explícito');
      rejectStaleTechnicalState(repo);
    }
  }
  return { interface: inspectInterfaceSelection(selection.interface, sources), status: decision.approval.status === 'approved' ? 'approved' : 'proposed', selection, context_sha256: decision.context_sha256,...(decision.research_mode==='supplemental-v1'?{technology_sha256:technologyBodyHash(decision)}:{}) };
}

// Read and validate the same bounded bytes that callers may preserve. No reread
// of unchecked approval content is allowed after asynchronous research.
export function readTechnologyApprovalEvidence(decision,repo){
 if(decision?.approval?.status!=='approved'||!repo||!decision.approval.source_reference)throw new Error('decisão tecnológica exige aprovação e referência local de aceite');
 const reference=decision.approval.source_reference;
 if(decision.research_mode==='supplemental-v1'&&(reference.includes('\\')||reference.split('/').some(part=>!part||part==='.'||part==='..')||/[\u0000-\u001f\u007f]/.test(reference)))throw new Error('aceite técnico exige caminho relativo canônico');
 const path=contained(repo,reference),snapshot=readTechnicalFileSnapshot(path),{bytes}=snapshot;
 const evidence=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(!evidence.trim())throw new Error('aceite vazio');
 assertSanitized(evidence);
 if(decision.research_mode==='supplemental-v1'){
  if(decision.approval.source_reference_sha256!==createHash('sha256').update(bytes).digest('hex'))throw new Error('aceite técnico alterado ou sem hash');
  const lines=evidence.split(/\r?\n/);
  if(!lines.includes('technology_sha256: '+technologyBodyHash(decision))||!lines.includes('technical_research_sha256: '+decision.approval.technical_research_sha256))throw new Error('aceite exige referências explícitas aos hashes exatos da decisão e pesquisa técnica');
 }
 return snapshot;
}
