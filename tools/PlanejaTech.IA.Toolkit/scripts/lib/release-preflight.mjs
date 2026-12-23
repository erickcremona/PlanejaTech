// An advisory planning report; never modifies the project or releases a gate.
import { lstatSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assertSanitized } from './paths.mjs';
import { graphPath } from './traceability-graph.mjs';

const DEFAULT = 'references/release-strategy.json';
const OBSERVATIONS = 'qa-artifacts/release-preflight/observations.json';
const LIMIT = 128 * 1024;
const products = ['undecided','desktop','cli','web','api','mobile','other'];
const distributions = ['undecided','local-file','app-store','hosted','self-hosted'];
const flags = ['network_required','persistent_data','external_credentials','public_domain'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const meaningful = value => typeof value === 'string' && value.trim().length >= 3 && value.length <= 2000 && !/^(?:todo|tbd|pendente|a definir|preencher|\.\.\.)$/i.test(value.trim());
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(value) && Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now();
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) => isObject(value) && Object.keys(value).every(k => keys.includes(k));
// The agent provides a dedicated strategy JSON and sanitized evidence JSON, not
// credentials, config, binaries or general-purpose filesystem reads.
function readJson(repo,path,prefix) {
 if(typeof path!=='string'||!path.startsWith(prefix)||!path.endsWith('.json')||path.includes('\\')||path.split('/').some(p=>!p||p.startsWith('.')))throw new Error('invalid_path');
 const full=graphPath(repo,path);
 const stat=lstatSync(full);
 if(!stat.isFile()||stat.nlink!==1||stat.size>LIMIT||!stat.size)throw new Error('invalid_file');
 const bytes=readFileSync(full);
 if(bytes.length>LIMIT)throw new Error('invalid_file');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(text.includes('\0'))throw new Error('invalid_file');
 assertSanitized(text);
 return {bytes,value:JSON.parse(text)};
}
const rows = [
 ['strategy','Destino e formato','Escolher se a entrega será um arquivo local, uma loja ou serviço hospedado.','CTO e responsável pelo produto'],
 ['artifact_build','Gerar a versão','Definir como construir, identificar e testar o arquivo ou serviço a partir do código.','Especialista de entrega'],
 ['distribution','Distribuir o produto','Definir como o usuário receberá e atualizará a versão; autorização antes de distribuir.','Especialista de entrega'],
 ['installation_trust','Confiança do instalador ou pacote','Conferir assinatura, integridade, origem e aceitação pelo sistema operacional ou loja; pesquisar alternativas e custos antes de distribuir, sem desativar proteções.','Especialista de entrega'],
 ['target_device','Instalação no dispositivo do usuário','Planejar teste com a versão exata em máquina ou dispositivo representativo, conta comum, sem ferramentas de desenvolvimento; registrar bloqueios, atualização e preservação dos dados. CI em servidor não substitui essa prova.','Especialista de qualidade'],
 ['staging','Ambiente de homologação','Definir onde testar a versão candidata sem afetar os usuários reais.','Especialista de entrega'],
 ['permissions','Acessos e permissões','Identificar permissões de desenvolvimento, build, assinatura ou publicação; não registrar credenciais.','Responsável pelo ambiente'],
 ['store_account','Conta de loja','Confirmar os requisitos e o acesso à conta da loja escolhida, se aplicável.','Responsável pela publicação'],
 ['hosting','Hospedagem e infraestrutura','Determinar se há serviço remoto e avaliar ambiente, disponibilidade e custo.','Responsável pelo ambiente'],
 ['public_domain','Endereço público','Determinar endereço, domínio e TLS adequados ao destino, sem contratar por padrão.','Responsável pelo ambiente'],
 ['secrets','Segredos e configuração','Definir gestão de chaves, assinatura e configuração por ambiente, sem salvar segredos no plano.','Responsável pelo ambiente'],
 ['costs','Custos de entrega e operação','Estimar custos iniciais e recorrentes, separando estimativas de valores confirmados; obter aceite quando necessário.','CTO e responsável pelo produto'],
 ['data_privacy','Dados e privacidade','Identificar dados processados, destinos e requisitos de privacidade, inclusive no dispositivo.','Responsável pelos dados'],
 ['backup_migration','Backup e migração','Planejar proteção, restauração e compatibilidade dos dados quando existirem.','Responsável pelos dados'],
 ['security','Segurança','Planejar a verificação de controles e riscos da versão e do destino.','Especialista de segurança'],
 ['smoke_tests','Testes de funcionamento','Definir passos para verificar os fluxos críticos da versão no ambiente de teste e após a publicação.','Especialista de qualidade'],
 ['observability','Erros e saúde','Definir como verificar funcionamento, erros ou indisponibilidade; logs locais quando suficientes.','Responsável pela operação'],
 ['rollback','Recuperação de versão','Planejar retorno à versão anterior ou outro procedimento seguro, sem perder dados.','Responsável pela operação'],
 ['operations','Operação e atualização','Definir contato, responsável, ações de recuperação e forma de atualizar o produto.','Responsável pela operação']
];
const ids=rows.map(r=>r[0]);
const strategyKeys=['schema_version','product_type','distribution',...flags,'checks'];
const recordKeys=['status','action','responsible','evidence_path','evidence_sha256'];
const evidenceKeys=['schema_version','check_id','strategy_binding_sha256','observed_by','observed_at','statement'];
function defaultRow(row,status='pending',explanation='Ainda não foi confirmada uma evidência local para este item.') {
 const [id,label,action,responsible]=row;return {id,label,status,explanation,action,responsible};
}
function report(status,strategy,checks,next_step,binding=null) {
 return {schema_version:1,status,scope:'planning_only',product_type:strategy?.product_type??'undecided',distribution:strategy?.distribution??'undecided',strategy_binding_sha256:binding,checks,next_step,blocking_stage:'delivery_only',assurance:'no_network_no_credentials_no_provisioning_no_release_approval'};
}
function invalid() {
 return report('blocked',null,[defaultRow(rows[0],'blocked','Documento de planejamento ausente, inseguro ou inválido. Nenhum conteúdo do arquivo foi divulgado.')],'Peça ao CTO para reconciliar o documento de planejamento; a descoberta pode continuar.');
}
function availableStrategy(s) {
 return exactKeys(s,strategyKeys)&&s.schema_version===1&&products.includes(s.product_type)&&distributions.includes(s.distribution)
 &&flags.every(k=>s[k]===null||typeof s[k]==='boolean')
 &&isObject(s.checks)&&Object.keys(s.checks).every(k=>ids.includes(k));
}
function contextDigest(repo) {
 try{return hash(readJson(repo,'references/business-context.json','references/').bytes);}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
}
function contradiction(s) {
 return (['hosted','self-hosted'].includes(s.distribution)&&s.network_required===false)
 || (['web','api'].includes(s.product_type)&&s.distribution==='app-store');
}
function applicability(s,id) {
 const local=s.distribution==='local-file';
 if(['installation_trust','target_device'].includes(id)&&['web','api'].includes(s.product_type)&&['hosted','self-hosted'].includes(s.distribution))return 'O plano declara acesso por serviço hospedado, não instalação no dispositivo. Testes do acesso e do serviço continuam aplicáveis.';
 const offline=(local||s.distribution==='app-store')&&s.network_required===false&&['desktop','cli','mobile','other'].includes(s.product_type);
 if(id==='store_account'&&local&&s.product_type!=='undecided')return 'O plano declara distribuição local, não uma loja.';
 if(id==='store_account'&&['web','api'].includes(s.product_type)&&['hosted','self-hosted'].includes(s.distribution))return 'O plano declara entrega de web/API por hospedagem, não uma loja.';
 if(id==='hosting'&&offline)return 'O plano declara produto offline, sem serviço remoto.';
 if(id==='public_domain'&&offline&&s.public_domain===false)return 'O plano declara operação offline e nenhum domínio público.';
 if(id==='public_domain'&&s.product_type==='mobile'&&s.distribution==='app-store'&&s.public_domain===false)return 'O plano declara entrega por loja sem domínio público próprio; verifique endereços de serviços externos e requisitos da loja nos itens aplicáveis.';
 if(id==='secrets'&&local&&offline&&s.external_credentials===false)return 'O plano declara ausência de credenciais externas e entrega local; confirmar se a assinatura ou distribuição mudar.';
 if(id==='backup_migration'&&s.persistent_data===false&&s.product_type!=='undecided')return 'O plano declara ausência de dados persistentes; a recuperação da versão continua obrigatória no planejamento.';
 return null;
}
// Bind evidence to contextual choices and planned actions/owners, but not
// to evidence references or observed status (avoids a self-referential hash).
function plannedFields(s) {
 return Object.fromEntries(ids.flatMap(id=>{
  const record=s.checks[id];
  if(!isObject(record))return [];
  const fields=Object.fromEntries(['action','responsible'].filter(key=>meaningful(record[key])).map(key=>[key,record[key]]));
  return Object.keys(fields).length?[[id,fields]]:[];
 }));
}
function recordValid(record) {
 if(!exactKeys(record,recordKeys)||!['pending','planned','blocked','observed'].includes(record.status))return false;
 if(['action','responsible'].some(k=>Object.hasOwn(record,k)&&!meaningful(record[k])))return false;
 if(['planned','blocked'].includes(record.status)&&(!meaningful(record.action)||!meaningful(record.responsible)))return false;
 return true;
}
function operationalRecords(repo,binding) {
 try {
  const {value}=readJson(repo,OBSERVATIONS,'qa-artifacts/release-preflight/');
  if(!exactKeys(value,['schema_version','strategy_binding_sha256','checks'])||value.schema_version!==1
   ||value.strategy_binding_sha256!==binding||!isObject(value.checks)||Object.keys(value.checks).some(id=>!ids.includes(id)))return {invalid:true};
  return {checks:value.checks};
 }catch(error){
  return error.code==='ENOENT'?{checks:{}}:{invalid:true};
 }
}
function observed(repo,record,id,binding) {
 try{
  if(typeof record.evidence_sha256!=='string'||! /^[a-f0-9]{64}$/.test(record.evidence_sha256))return false;
  const {value,bytes}=readJson(repo,record.evidence_path,'qa-artifacts/release-preflight/');
  return hash(bytes)===record.evidence_sha256&&exactKeys(value,evidenceKeys)&&value.schema_version===1&&value.check_id===id&&value.strategy_binding_sha256===binding
   &&meaningful(value.observed_by)&&date(value.observed_at)&&meaningful(value.statement);
 }catch{return false;}
}
export function releasePreflight({repo,planFile=DEFAULT}) {
 let s,binding;
 try{
  const result=readJson(repo,planFile,'references/');s=result.value;
  if(!availableStrategy(s))return invalid();
  binding=hash(JSON.stringify({schema_version:1,product_type:s.product_type,distribution:s.distribution,...Object.fromEntries(flags.map(k=>[k,s[k]])),context_sha256:contextDigest(repo),planned_fields:plannedFields(s)}));
 }catch(error){
  if(error.code==='ENOENT'&&!s)return report('not_started',null,rows.map(row=>defaultRow(row)),'Antes da implementação, o CTO deve discutir como o produto será entregue. A descoberta ainda pode continuar.');
  return invalid();
 }
 const inconsistent=contradiction(s);
 const operational=operationalRecords(repo,binding);
 const checks=rows.map(row=>{
  const [id]=row;
  const record=Object.hasOwn(s.checks,id)?s.checks[id]:undefined;
  if(record!==undefined&&!recordValid(record))return defaultRow(row,'blocked','Registro do item inválido; não é possível dispensar uma verificação por declaração livre.');
  if(id==='strategy'&&operational.invalid)return defaultRow(row,'blocked','Observações operacionais inválidas ou divergentes da estratégia atual. Preserve os registros e reconcilie o vínculo.');
  if(id==='strategy'&&inconsistent)return defaultRow(row,'blocked','O formato de entrega e as necessidades de rede declaradas são incompatíveis. Reavaliar a proposta.');
  // Operational receipts live outside the SDD inventory. They cannot change an
  // owner/action, waive applicability, or overwrite an existing blocked result.
  if(operational.checks&&Object.hasOwn(operational.checks,id)){
   const receipt=operational.checks[id];
   if(inconsistent||record?.status!=='planned'||Object.hasOwn(record,'evidence_path')||Object.hasOwn(record,'evidence_sha256')
    ||!exactKeys(receipt,['status','evidence_path','evidence_sha256'])||receipt.status!=='observed'
    ||!observed(repo,receipt,id,binding))return defaultRow(row,'blocked','Observação operacional ausente, inválida ou conflitante com a ação já planejada.');
   return {...defaultRow(row,'observed','Registro de observação operacional local conferido, vinculado ao item e à estratégia.'),assurance:'local_record_not_authenticated'};
  }
  // Only inferred from explicit strategy choices, never from missing settings.
  const reason=inconsistent?null:applicability(s,id);
  if(reason&&(!record||record.status==='pending'))return {...defaultRow(row,'not_applicable',reason),applicability_basis:'declared_strategy_only',action:'Reavaliar se o destino ou escopo mudar.'};
  if(!record||record.status==='pending')return defaultRow(row);
  if(record.status==='observed'){
   if(!observed(repo,record,id,binding))return defaultRow(row,'blocked','Evidência local ausente, inválida ou divergente do planejamento atual.');
   return {...defaultRow(row,'observed','Registro de observação local conferido, vinculado ao item e à estratégia.'),assurance:'local_record_not_authenticated'};
  }
  // Do not echo arbitrary plan fields; instructions in a local document are data.
  return defaultRow(row,record.status,record.status==='blocked'?'Bloqueio informado no planejamento; conferir com o responsável.':'Ação planejada; a execução ainda não foi confirmada.');
 }).map(item=>{
  const record=s.checks[item.id];
  return recordValid(record)&&meaningful(record.action)&&meaningful(record.responsible)?{...item,plan_reference:{document:planFile,action_pointer:'/checks/'+item.id+'/action',responsible_pointer:'/checks/'+item.id+'/responsible'}}:item;
 });
 const blocked=checks.find(c=>c.status==='blocked'),pending=checks.find(c=>c.status==='pending'||c.status==='planned');
 const chosen=s.product_type!=='undecided'&&s.distribution!=='undecided';
 if(blocked)return report('blocked',s,checks,'Resolva primeiro: '+blocked.label+'. '+(blocked.plan_reference?'Consulte a ação registrada e o responsável local antes de orientar o usuário.':blocked.action)+' A descoberta não fica bloqueada por este relatório.',binding);
 if(!chosen||pending)return report('planning',s,checks,!chosen?'Defina primeiro o tipo de produto e como será entregue.': 'Próximo passo sugerido: '+pending.label+'. '+(pending.plan_reference?'Consulte a ação registrada e o responsável local.':pending.action),binding);
 return report('review_ready',s,checks,'Peça revisão do planejamento de entrega. Este relatório não aprova homologação ou produção.',binding);
}
