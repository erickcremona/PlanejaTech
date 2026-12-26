import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [mode,work]=process.argv.slice(2);
const c=path.resolve(work,'copy'), priv=path.resolve(work,'private'), out=path.resolve(work,'out');
const state='references/project-state.json', graph='references/traceability-graph.json', report='references/capability-recommendations.md';
const ctxPath='references/domain-context-uvd-materialization-candidate.json', prepPath='references/domain-preparation.json', specPath='references/domain-specialist.json';
const skill='tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md';
const adapter='.agents/skills/planejatech-especialista-dominio/SKILL.md';
const rawCtx='8c8d5473d5581992c9fb85921059c667aa47295dad7b2925e13e59d5e6e0cb13';
const ctx='91d3f913a17f8d9073c62e3aad2ee85c092a75d12a3451f664370b4b9c97b581';
const prepHash='58d15c99f4c3930df6a781f85355c7c6f51fab92fa7cf5dc6a127254ee5dd943';
const priorResults='32ee1cb20aea4e896b80c621b139b3c2419063fadb5d33859600a65aa14dc3e1';
const files=[state,graph,report,ctxPath,prepPath,specPath,skill,adapter];
const abs=n=>path.join(c,n);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const write=(p,o)=>fs.writeFileSync(p,JSON.stringify(o,null,2)+'\n',{flag:'wx'});
const snapshot=()=>Object.fromEntries(files.map(n=>[n,hash(abs(n))]));
const require=(x)=>{if(!x)throw new Error('diagnostic contract');};
const safeError=(msg)=>{
  const s=String(msg??'');
  const operational=s.match(/(?:erro operacional |\b)(EPERM|EACCES|EEXIST|ENOENT|ENOTDIR|ENOSPC|EMFILE|ENFILE|ELOOP|EXDEV|EROFS|ETIMEDOUT)\b/);
  if(operational)return 'operation_'+operational[1].toLowerCase();
  if(/Proxy configurado/.test(s))return 'research_proxy_unverified';
  if(/Proxy inválido/.test(s))return 'research_proxy_invalid';
  if(/mudou entre consultas/.test(s))return 'source_changed';
  if(/Falha de DNS/.test(s))return 'source_dns_failure';
  if(/Consulta HTTPS falhou/.test(s))return 'source_https_failure';
  if(/Fonte .*indisponível, vazia ou acima do limite/.test(s))return 'source_unavailable_or_size';
  if(/redirecionamento/i.test(s))return 'source_redirect_failure';
  if(/Destino rejeitado|destino HTTPS público|credencial aparente/.test(s))return 'source_destination_rejected';
  if(/Pesquisa bloqueada: evidência|Evidência de consulta inválida/.test(s))return 'receipt_invalid';
  if(/Histórico de recomendações conflitante/.test(s))return 'history_conflict';
  if(/Capacidade interna não encontrada/.test(s))return 'capability_catalog_missing';
  if(/Recomendação|recomendações|Cobertura de recomendações/.test(s))return 'capability_contract';
  if(/Pesquisa de domínio diverge|Contexto insuficiente|Preparação de domínio/.test(s))return 'preparation_or_context_invalid';
  if(/Documento da operação inválido/.test(s))return 'document_invalid';
  if(/link não permitido|link simbólico/i.test(s))return 'filesystem_link_rejected';
  return 'official_command_failed_unclassified';
};
function check(name,fn) {
  try{return {name,status:'observed',...fn()};}
  catch(e){return {name,status:'blocked',reason_code:safeError(e.code??e.message)};}
}
const lib=n=>pathToFileURL(path.join(c,'tools/PlanejaTech.IA.Toolkit/scripts/lib',n)).href;
if(mode==='pre'){
 try{
  const binding=read(path.join(out,'binding.json')), p=read(abs(prepPath)), context=read(abs(ctxPath));
  require(binding.context_raw===rawCtx&&binding.context_normalized===ctx&&binding.preparation===prepHash);
  const before=snapshot();require(JSON.stringify(before)===JSON.stringify(binding.pre_refresh_hashes));
  require(before[ctxPath]===rawCtx&&before[prepPath]==='4909670f1b95bd2abb4d27aa05ab277e6f4d96437132f13c75b286e006ebf08d');
  const domain=await import(lib('domain-specialist.mjs')), research=await import(lib('domain-research.mjs')), caps=await import(lib('capability-recommendations.mjs'));
  const checks=[
    check('preparation',()=>{const x=domain.inspectPreparation({context,preparation:p});require(x.context_sha256===ctx&&x.preparation_sha256===prepHash);return {context_sha256:ctx,preparation_sha256:prepHash};}),
    check('receipt_validation',()=>{research.inspectReceipts(p);require(p.sources.length===12&&p.sources.every(s=>s.required&&s.receipt));return {count:12};}),
    check('capability_catalog_contract',()=>{const x=caps.inspectCapabilityRecommendations({repo:c,preparation:p});return {items:x.items.length,categories:x.categories.length};}),
    check('in_memory_render_only',()=>{const r=caps.renderCapabilityRecommendations({name:read(abs('project.json')).name,context,preparation:p});return {would_render_sha256:createHash('sha256').update(r).digest('hex'),bytes:Buffer.byteLength(r),report_written:false};}),
    check('lock_history_preflight_readonly',()=>{
      const lock=abs('references/.capability-report.lock'), oldHash=before[report], hist=abs('references/history/capability-recommendations/'+oldHash+'.md');
      const lockPresent=fs.existsSync(lock), historyPresent=fs.existsSync(hist);
      const historyMatches=historyPresent?hash(hist)===oldHash:null;
      return {lock_present:lockPresent,history_present:historyPresent,history_hash_matches:historyMatches,observed_conflict:lockPresent||historyMatches===false};
    }),
    check('permissions_preflight_readonly',()=>{for(const n of [abs(state),abs(report),path.dirname(abs(report))])fs.accessSync(n,fs.constants.R_OK|fs.constants.W_OK);return {access_check_only:true,atomic_write_test:false};}),
  ];
  const route=research.inspectResearchRoute();
  require(['research_proxy_unverified','research_network_not_checked'].includes(route.reason_code));
  write(path.join(out,'diagnostic-pre.json'),{context_sha256:ctx,preparation_sha256:prepHash,route:{status:route.status,reason_code:route.reason_code,network:route.network},checks,before_hashes:before,prior_refresh:{run:52013499156,results_sha256:priorResults,status:'blocked_unchanged',graph:{status:'valid',scope:'declared_links_only',nodes:32,edges:42,warnings:20,approval:false}}});
  require(JSON.stringify(snapshot())===JSON.stringify(before));
 }catch{console.error('read-only diagnostic precheck contract failed');process.exitCode=2;}
} else if(mode==='post'){
 try{
  const p=read(abs(prepPath)), before=read(path.join(out,'diagnostic-pre.json')), after=snapshot();
  const unchanged=Object.entries(before.before_hashes).every(([k,v])=>after[k]===v);
  const rc=Number(fs.readFileSync(path.join(priv,'research-diagnose.exit'),'utf8').trim());
  let diagnostic;
  try {
    const raw=read(path.join(priv,'research-diagnose.json'));
    require(['observed','blocked'].includes(raw.status)&&raw.network==='attempted'&&raw.approval===false&&raw.sources.length===12);
    require(new Set(raw.sources.map(s=>s.id)).size===12);
    const sources=raw.sources.map(s=>{
      const original=p.sources.find(x=>x.id===s.id);require(original&&s.required===true&&s.host===new URL(original.url).hostname&&['unchanged','changed','blocked'].includes(s.status));
      const reason=s.status==='changed'?'source_changed':s.status==='blocked'?'source_unavailable':null;
      require((s.reason_code??null)===reason);
      return {id:s.id,host:s.host,required:true,status:s.status,reason_code:reason};
    });
    const counts=Object.fromEntries(['unchanged','changed','blocked'].map(k=>[k,sources.filter(s=>s.status===k).length]));
    require((raw.status==='observed'&&rc===0&&counts.unchanged===12)||(raw.status==='blocked'&&rc===2&&counts.changed+counts.blocked>0));
    diagnostic={status:raw.status,exit_code:rc,counts,sources,approval:false,network:'attempted'};
  }catch{
    const stderr=fs.readFileSync(path.join(priv,'research-diagnose.stderr'),'utf8');
    diagnostic={status:'unavailable',exit_code:rc,reason_code:rc===124?'diagnostic_timeout':safeError(stderr),approval:false};
  }
  write(path.join(out,'diagnostic-result.json'),{schema:'uvd-receipt-diagnosis-v1',context_sha256:ctx,preparation_sha256:prepHash,diagnostic,post_hashes:after,all_declared_hashes_unchanged:unchanged,capability_report_executed:false,graph_sync_executed:false,plan_activated:false,implementation_authorized:false,interpretation:'Current diagnosis only; unchanged source is not approval or proof of earlier failure cause. No receipt replacement.'});
  require(unchanged && (diagnostic.status!=='unavailable'||rc!==0));
 }catch{console.error('read-only diagnostic result contract failed');process.exitCode=2;}
} else {console.error('invalid diagnostic mode');process.exitCode=2;}
