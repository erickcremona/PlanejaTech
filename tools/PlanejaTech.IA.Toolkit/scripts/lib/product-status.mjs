// Read-only summary. Existing gates remain authoritative; never forward free-form
// document/exception text or invoke executors from this convenience entry point.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { contained, assertSanitized } from './paths.mjs';
import { localDocument, linkedProject } from './project-locations.mjs';
import { onboarding } from './project-adoption.mjs';
import { precheck, checkProposedSDDPlan } from './governance.mjs';
import { prepareActionPlan, sddStatus, sddResumeDiagnosis } from './sdd-workflow.mjs';
import { checkRelease } from './release-workflow.mjs';
import { releasePreflight } from './release-preflight.mjs';

const phases = ['adoption','discovery','planning','delivery_planning','implementation','staging','production','operation'];
const evidence = (source,status) => ({ source,status });
const action=(owner,message,command)=>({owner,message,...(command?{command}:{})});
const releaseChecks = {
 architecture:'Conferir arquitetura e concluir migração aprovada, quando exigida.',
 version_binding:'A versão do código ou dos documentos mudou; reconfirmar a versão de entrega.',
 approved_scope:'Concluir o escopo aprovado e verificar os registros das tarefas.',
 delivery:'Verificar a entrega técnica da versão atual.',
 artifact:'Gerar ou conferir o arquivo exato de entrega e seu hash.',
 target:'Confirmar ambiente e destino de entrega.',
 functional_acceptance:'Registrar os testes e aceites dos fluxos essenciais.',
 build_provenance:'Comprovar de qual versão do código o arquivo foi gerado.',
 configuration:'Conferir configuração da versão sem expor credenciais.',
 security_operations:'Conferir as exigências de segurança da operação.',
 observability:'Conferir como detectar falhas e consultar os registros.',
 rollback:'Conferir como restaurar a versão anterior e recuperar dados.',
 distribution:'Documentar como instalar ou distribuir a versão.',
 distribution_reconciliation:'Uma tentativa de distribuição não está reconciliada. Confira se os arquivos chegaram ao destino, preserve o registro e não repita a operação.',
 staging_validation:'Comprovar a homologação deste mesmo artefato antes da produção.',
 staging_receipt:'Conferir o comprovante de homologação vinculado à versão.',
 staging_validation_receipt:'Conferir o comprovante de homologação vinculado à versão.'
};
const providers = new Set(['codex','claude','cursor','both','all']);
const releaseIdValid = value => typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/.test(value);
const earlyStates = new Set(['not_started','planning','blocked','review_ready']);
const checkStates = ['pending','planned','blocked','observed','not_applicable'];

// Only inspect manifest identity/environment for enumeration; hashing versions or
// validating artifacts is reserved for the single chosen release.
function manifestStage(repo,id){
 const path=contained(repo,`qa-artifacts/releases/${id}/plan.json`);
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.nlink!==1||stat.size>256*1024)throw new Error();
 const bytes=readFileSync(path);
 if(bytes.length>256*1024)throw new Error();
 const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 assertSanitized(raw);
 const manifest=JSON.parse(raw);
 if(manifest.schema_version!==1||manifest.release_id!==id||!['staging','production'].includes(manifest.target?.environment))throw new Error();
 return manifest.target.environment;
}
function findReleases(repo){
 const path=contained(repo,'qa-artifacts/releases');
 if(!existsSync(path))return [];
 if(!lstatSync(path).isDirectory())throw new Error();
 const choices=[];
 for(const entry of readdirSync(path,{withFileTypes:true})){
  if(!entry.isDirectory()||entry.isSymbolicLink()||!releaseIdValid(entry.name))continue;
  try{choices.push({id:entry.name,stage:manifestStage(repo,entry.name)});}catch{}
 }
 return choices;
}

export async function productStatus({repo,releaseId,stage,provider,commandScope}={}) {
 const scopedAction=(owner,message,command)=>{
  if(!commandScope||!command)return action(owner,message,command);
  const commandArgs=command.replace(/^npm run toolkit -- /,'').split(' ').map(value=>value==='ID'&&releaseIdValid(releaseId)?releaseId:value);
  const placeholders={NOME:'project_name',RESUMO:'project_problem',ID:'release_id',CAMINHO:'evidence_file',CAMINHO_DO_PLANO:'plan_file'};
  const required_inputs=commandArgs.filter(value=>Object.hasOwn(placeholders,value)).map(value=>placeholders[value]);
  if(required_inputs.length)return {...action(owner,message),required_inputs};
  if(commandScope.project&&commandArgs[0]==='doctor')return action(owner,message);
  const args=[commandScope.launcher,...commandArgs,'--repo',commandScope.root,...(commandScope.project?['--project',commandScope.project]:[])];
  const quote=value=>/^[a-zA-Z0-9_./:-]+$/.test(value)?value:process.platform==='win32'?"'"+value.replaceAll("'","''")+"'":"'"+value.replaceAll("'","'\\''")+"'";
  return {...action(owner,message,'node '+args.map(quote).join(' ')),invocation:{executable:'node',args}};
 };
 const stages=phases.map(id=>({id,status:'not_started',summary:'Ainda não comprovado.',evidence:[]}));
 const result={schema_version:1,status:'pending',current_phase:'adoption',stages,blockers:[],next_action:null,assurance:'Resumo dos registros locais; não autoriza execução, publicação nem certifica produção.'};
 const set=(id,status,summary,proof=[])=>Object.assign(stages.find(item=>item.id===id),{status,summary,evidence:proof});
 const block=(id,message)=>{if(!result.blockers.some(item=>item.id===id))result.blockers.push({id,message});};
 const next=(phase,status,owner,message,command)=>{result.current_phase=phase;result.status=status;result.next_action=scopedAction(owner,message,command);};
 const invalidSelection=releaseId!==undefined&&!releaseIdValid(releaseId)||stage!==undefined&&!['staging','production'].includes(stage);
 if(invalidSelection)block('invalid_release_selection','Selecione uma versão e um ambiente válidos para consultar a publicação.');
 if(provider!==undefined&&!providers.has(provider))block('invalid_provider','Selecione uma ferramenta de IA suportada.');
 let identity,state;
 try{
  identity=localDocument(repo,'project.json');state=localDocument(repo,'references/project-state.json');
  if(typeof identity?.is_model!=='boolean'||!['pending','defined'].includes(state?.scope_status))throw new Error();
  linkedProject(repo);
 }catch{
  set('adoption','blocked','Não foi possível conferir os registros do projeto.');
  block('project_records','Registros ausentes, inválidos ou vínculo não conferido.');
  next('adoption','blocked','cto','Confira a pasta e os registros do projeto antes de continuar.','npm run toolkit -- doctor --quick');
  return result;
 }
 if(providers.has(provider??identity.provider))result.provider=provider??identity.provider;
 if(identity.is_model){
  try{
   const initial=onboarding({repo});
   if(initial.status==='prepared_for_discovery'){
    if(provider===undefined)result.provider=initial.provider;
    set('adoption','in_progress','Intenção já registrada; falta concluir descoberta e adoção.',[evidence('onboarding','prepared_for_discovery')]);
    next('adoption','in_progress','business-analyst','Continue a descoberta com os dados já registrados; explique as escolhas e peça apenas o que falta.','npm run toolkit -- adoption-preflight'+(providers.has(provider)?' --provider '+provider:''));
   }else{
    set('adoption','pending','Cópia do modelo; a adoção ainda não foi comprovada.',[evidence('onboarding','needs_input')]);
    next('adoption','pending','cto','Confira o nome e o problema informados na conversa; registre apenas a intenção de adoção com os dados faltantes.','npm run toolkit -- adoption-start --name NOME --problem RESUMO'+(providers.has(provider)?' --provider '+provider:''));
   }
  }catch{
   block('adoption_records','Intenção de adoção não pode ser conferida.');
   set('adoption','blocked','Confira a intenção registrada antes de alterar a cópia.');
   next('adoption','blocked','cto','Reconcilie a intenção existente sem sobrescrevê-la.','npm run toolkit -- onboarding');
  }
  return result;
 }
 set('adoption','completed','Produto existente; não repita a adoção.',[evidence('project_identity','project_real')]);
 try{
  const early=releasePreflight({repo});
  if(earlyStates.has(early?.status)){
   const counts=Object.fromEntries(checkStates.map(status=>[status,Array.isArray(early.checks)?early.checks.filter(check=>check?.status===status).length:0]));
   result.delivery_planning={status:early.status,counts,scope:'planning_only',...(early.status!=='review_ready'?{next_action:scopedAction('release-engineer','Planeje como o produto chegará aos usuários, os custos e o ambiente necessário. Faça isso em paralelo, sem interromper o desenvolvimento aprovado.','npm run toolkit -- release-preflight')}:{})};
   set('delivery_planning',early.status==='review_ready'?'ready':early.status==='blocked'?'blocked':early.status==='planning'?'in_progress':'pending','Planejamento antecipado de entrega; não bloqueia a descoberta nem substitui autorização de lançamento.',[evidence('release-preflight',early.status)]);
  }
 }catch{
  set('delivery_planning','pending','A estratégia de entrega ainda precisa ser conferida.');
 }
 const discovered=precheck(repo,'discovery').status==='ready';
 const designed=discovered&&precheck(repo,'design').status==='ready';
 const approved=designed&&precheck(repo,'business').status==='ready';
 if(!discovered||!designed){
  const contextual=state.scope_status==='defined';
  set('discovery',discovered?'in_progress':'blocked',contextual?'Contexto registrado; falta conferir seus requisitos de desenho.':'Continue a descoberta; confirme apenas as dúvidas ainda abertas.',[evidence('precheck discovery',discovered?'ready':'blocked'),evidence('precheck design','blocked')]);
  if(!discovered||contextual)block('context_prerequisites','Os registros de contexto, pesquisa ou decisão técnica ainda precisam de conferência.');
  next('discovery',discovered?'in_progress':'blocked','business-analyst',contextual?'Revise os registros existentes de contexto e especialista; explique somente as pendências.':'Entenda o problema, quem vai usar e o que precisa funcionar. Aproveite os fatos já anotados.','npm run toolkit -- precheck --phase design');
 }else{
  set('discovery','completed','Contexto e pré-requisitos de desenho conferidos.',[evidence('precheck design','ready')]);
  if(!approved){
   let proposalValid=false;
   if(state.plan_gate!=='approved'&&typeof state.plan_path==='string'){
    try{proposalValid=checkProposedSDDPlan(repo,state.plan_path).status==='valid';}catch{}
   }
   set('planning',proposalValid?'ready':'pending',proposalValid?'Proposta válida para revisão do responsável; ainda não autorizada para implementação.':'Plano ou aprovação ainda não conferidos para implementação.',[evidence('precheck business','blocked'),...(proposalValid?[evidence('sdd-plan-check','valid')]:[])]);
   block('approved_plan','Não há plano aprovado e consistente para liberar implementação.');
   if(proposalValid)next('planning','ready','responsável pelo produto','Revise o escopo, o resultado esperado e os critérios apresentados. Confirme a proposta somente se estiver de acordo.');
   else next('planning','pending','cto','Prepare ou reconcilie uma proposta com escopo, cenários, arquitetura e critérios; peça aprovação antes de implementar.','npm run toolkit -- sdd-plan-check --plan-file CAMINHO_DO_PLANO');
  }else{
   set('planning','completed','Plano e referência de aceite conferidos; não autoriza efeitos externos.',[evidence('precheck business','ready')]);
   result.resume=sddResumeDiagnosis({repo});
   if(result.resume.status==='no_local_history')result.resume.guidance='Nenhuma execução desta aprovação foi encontrada nesta cópia. Se já houve trabalho em outra pasta, confira os identificadores e preserve os registros daquela execução antes de repetir.';
   if(result.resume.status==='baseline_changes_unverified')result.resume.guidance='Há mudanças desde a base local registrada. Confira a tarefa e suas permissões; não use o histórico como aprovação dos arquivos atuais.';
   if(result.resume.status==='records_unverified')result.resume.guidance='Não foi possível conferir os registros locais desta aprovação. Compare a cópia correta antes de recuperar ou substituir qualquer registro.';
   let progress;
   try{progress=sddStatus({repo});}catch{
    try{
     const preview=prepareActionPlan({repo,dryRun:true});
     if(preview.status==='planned'){
      set('planning','in_progress','Plano aprovado; falta preparar os registros das tarefas.',[evidence('sdd-plan --dry-run','planned')]);
      next('planning','in_progress','cto','Prepare as tarefas do plano aprovado, sem executar negócio.','npm run toolkit -- sdd-plan');
     }else throw new Error();
    }catch{
     set('implementation','blocked','Registros SDD não conferidos ou versão alterada.');
     block('sdd_records','Conferir o plano, a versão e os checkpoints antes de retomar.');
     next('implementation','blocked','cto','Reconcilie os registros da execução, não repita tarefas já aprovadas.','npm run toolkit -- sdd-status');
     if(result.resume.status==='reconciliation_required'){
      block('candidate_divergence','O conteúdo local difere do histórico conferido ou há históricos incompatíveis.');
      next('implementation','blocked','cto','Compare os identificadores da versão e as áreas alteradas em uma cópia separada. Preserve os comprovantes anteriores; se for necessário mudar escopo ou base aprovada, prepare nova proposta para aceite e valide a nova versão.','npm run toolkit -- product-status');
     }
    }
   }
   if(progress?.status==='migration_required'){
    set('planning','blocked','Plano legado precisa ser migrado de forma explícita.');
    block('legacy_plan','Migração SDD necessária antes de continuar.');
    next('planning','blocked','cto','Prepare uma proposta de migração e explique a mudança ao responsável.','npm run toolkit -- sdd-status');
   }else if(progress){
    result.progress={completed:progress.completed.length,ready:progress.ready.length,phases_completed:progress.phases.filter(item=>item.completed).length,phases_total:progress.phases.length};
    if(progress.status==='completed'){
     set('implementation','completed','Todas as tarefas têm checkpoints conferidos; isso não comprova publicação.',[evidence('sdd-status','completed')]);
     next('staging','pending','release-engineer','Prepare a versão e as evidências de homologação; isso ainda não publica o produto.','npm run toolkit -- release-init --id ID');
    }else{
     const status=progress.ready.length?'in_progress':'blocked';
     set('implementation',status,'Confira as tarefas e avance somente na próxima tarefa liberada.',[evidence('sdd-status',status)]);
     if(status==='blocked')block('no_ready_task','Nenhuma tarefa está pronta para continuar.');
     next('implementation',status,'cto','Selecione a próxima tarefa liberada, implemente e valide; não refaça checkpoints confirmados.','npm run toolkit -- sdd-status');
    }
   }
  }
 }
 // Release may be consulted even earlier, but never moves the lifecycle past an
 // unresolved preceding phase. Future delivery blockers remain informative.
 let selection='explicit';
 if(!invalidSelection&&releaseId===undefined){
  try{
   const versions=findReleases(repo);
   if(versions.length===1){
    selection='automatic';releaseId=versions[0].id;stage??=versions[0].stage;
   }else if(versions.length>1){
    const guidance='Identifique pelos registros qual versão corresponde à entrega pretendida. Somente se persistir dúvida, peça ao responsável para escolher entre as opções em linguagem simples.';
    result.release={selection:'ambiguous',available_count:versions.length,selection_guidance:guidance};
    block('release_selection','Há mais de uma versão registrada; não escolha a versão de publicação sem conferir a intenção.');
    if(result.current_phase==='staging')next('staging','pending','release-engineer',guidance,'npm run toolkit -- product-status --id ID');
   }
  }catch{
   block('release_records','Não foi possível conferir a pasta de versões.');
   if(result.current_phase==='staging')next('staging','blocked','release-engineer','Confira os registros das versões antes de preparar outra.');
  }
 }
 if(!invalidSelection&&releaseId!==undefined){
  if(stage===undefined){
   try{stage=manifestStage(repo,releaseId);}catch{stage='staging';}
  }
  try{
   const path=contained(repo,`qa-artifacts/releases/${releaseId}/plan.json`);
   if(!existsSync(path)){
    set(stage,'pending','Versão ainda não preparada.');
    if(result.current_phase==='staging')next('staging','pending','release-engineer','Prepare o registro de uma versão para homologação.','npm run toolkit -- release-init --id ID');
   }else{
    const release=checkRelease({repo,id:releaseId,stage});
    const ready=release.status===(stage==='staging'?'ready_for_staging':'ready_for_production');
    const codes=(release.blockers??[]).filter(code=>Object.hasOwn(releaseChecks,code));
    if(stage==='production'&&release.checks?.some(check=>check.id==='staging_validation'&&check.status==='passed')){
     set('staging','completed','Homologação desta mesma versão consta de registros conferidos.',[evidence('release-check staging_validation','passed')]);
    }
    for(const code of codes)block(code,releaseChecks[code]);
    if(!ready&&codes.length!==(release.blockers??[]).length)block('release_checks','Há verificações adicionais de entrega pendentes.');
    // A copied file is not homologation, and an operator's evidence is not an
    // independent runtime test. Only accept the structured verifier's states.
    const post=release.post_deploy_validation;
    const validated=ready&&post?.status==='validated';
    const distributed=post?.distribution==='distributed';
    const distribution=['distributed','manual_attestation','not_confirmed'].includes(post?.distribution)?post.distribution:'not_confirmed';
    const phaseStatus=validated?'completed':!ready?'blocked':distributed?'in_progress':'ready';
    const summary=validated?'Validação no ambiente consta de registros operacionais conferidos; não certifica saúde contínua.':!ready?'Versão não pronta para esse ambiente.':distributed?'Artefato distribuído; validação da aplicação no destino ainda pendente.':'Prontidão registrada: falta ação e comprovação no destino.';
    set(stage,phaseStatus,summary,[evidence('release-check',ready?'ready':'blocked'),evidence('release-validate',validated?'validated':'pending')]);
    result.release={selection,stage,status:ready?'ready':'blocked',checks_satisfied:release.metric?.satisfied??0,checks_required:release.metric?.required??0,automation:release.automation==='local_artifact_distribution_only'?'local_artifact_distribution_only':'manual_guidance',distribution,validation:validated?'validated':'pending'};
    if(result.current_phase==='staging'&&result.stages.find(item=>item.id==='implementation').status==='completed'){
     if(codes.includes('distribution_reconciliation'))next(stage,'blocked','release-engineer','Confira o resultado da tentativa anterior no destino e preserve o recibo. Não publique novamente até reconciliar o que realmente aconteceu.','npm run toolkit -- release-check --id ID --stage '+stage);
     else if(validated&&stage==='staging')next('production','pending','release-engineer','Prepare o destino de produção com o mesmo artefato homologado; obtenha autorização antes de publicar.','npm run toolkit -- release-check --id ID --stage production');
     else if(validated){
      set('operation','in_progress','Há evidência operacional registrada da versão; acompanhe a saúde e os incidentes do produto.');
      next('operation','in_progress','release-engineer','Revise o roteiro de operação, acompanhamento, custos e recuperação da versão.','npm run toolkit -- release-preflight');
     }else if(ready&&distributed)next(stage,'in_progress','qa-engineer','Confirme funcionamento e fluxos essenciais no ambiente após distribuição. Registre evidências reais.','npm run toolkit -- release-validate --id ID --stage '+stage+' --evidence-file CAMINHO');
     else next(stage,phaseStatus,'release-engineer',ready?'Apresente a versão, destino, custos e autorização necessária. Após execução, registre o resultado observado; não declare produção verificada.':'Resolva os bloqueios da versão e explique o que falta antes de liberar a entrega.',`npm run toolkit -- release-check --id ID --stage ${stage}`);
    }
   }
  }catch{
   set(stage,'blocked','Registro de entrega não pôde ser conferido.');
   block('release_records','Confira a consistência dos registros da versão selecionada.');
   if(result.current_phase==='staging')next(stage,'blocked','release-engineer','Confira a versão existente sem inventar evidência.','npm run toolkit -- release-check --id ID');
  }
 }
 if(invalidSelection&&result.current_phase==='staging')next('staging','blocked','release-engineer','Selecione a versão e o ambiente corretos para consultar a entrega.','npm run toolkit -- product-status --id ID');
 return result;
}
