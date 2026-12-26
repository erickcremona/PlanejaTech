"""Sanitize one official capability-report result without retaining raw logs."""
import hashlib,json,pathlib,re,sys
from pathlib import Path
CTX='91d3f913a17f8d9073c62e3aad2ee85c092a75d12a3451f664370b4b9c97b581'
PREP='58d15c99f4c3930df6a781f85355c7c6f51fab92fa7cf5dc6a127254ee5dd943'
EXPECTED='aaeb25578cf45aeea518c277568dc988e4e5f8ab066a8e672b276e1a36c79a92'
SOURCE_IDS={'android-codec','android-muxer','mf-sinkwriter','mf-h264','mf-aac','mf-mp4','windows-n','windows10-terms','windows11-terms','avc-license','aac-license','electron-security'}
HOSTS={'raw.githubusercontent.com','learn.microsoft.com','www.microsoft.com','www.via-la.com','www.electronjs.org'}
STATE='references/project-state.json';GRAPH='references/traceability-graph.json';REPORT='references/capability-recommendations.md'
LOCK='references/.capability-report.lock'
PRIOR={'diagnosis_run':52014342943,'diagnosis_artifact':17938105946,'diagnosis_zip_sha256':'c53581e737827f19824ac31222aac6ef6f9b37e8f6e814ce0ede325cb07f5209','diagnosis_result_sha256':'a193f9d5bf0044d9dcdbfcc3a202b748715b10108275a0bcabf5d4fc9269b739','diagnosis_pre_sha256':'f93c1e0396c467d02461befc1b3ab6b8bc8959fb97828c5582ceef64c482864a','unchanged':12,'changed':0,'blocked':0,'approval':False}
def h(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text())
def write(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def require(x):
    if not x:raise ValueError('instrumentation contract failed')
def classify(stderr,rc):
    """Allowlist actual toolkit wording/codes, never return stderr or path."""
    s=stderr.strip()
    if rc==124:return {'reason_code':'official_command_timeout','phase':'unknown','phase_basis':'timeout_exit_124'}
    m=re.search(r'\bComando capability-report: erro operacional ([A-Z0-9_]{2,24});',s)
    if m:
        code=m.group(1)
        mapping={'EPERM':'filesystem_permission','EACCES':'filesystem_permission','EROFS':'filesystem_readonly','EEXIST':'lock_or_destination_conflict','ENOENT':'missing_path','ENOTDIR':'invalid_path_type','ENOSPC':'disk_space','EMFILE':'file_limit','ENFILE':'file_limit','ELOOP':'filesystem_link','EXDEV':'filesystem_cross_device','EIO':'filesystem_io','ETIMEDOUT':'operation_timeout','EBUSY':'filesystem_busy','ENAMETOOLONG':'path_length'}
        return {'reason_code':mapping.get(code,'operational_error_unclassified'),'operational_code':code if code in mapping else 'UNKNOWN','phase':'operation_unspecified','phase_basis':'toolkit_operational_code; no exact stage inferred'}
    entries=[
      (r'^Proxy configurado com política','research_proxy_unverified','research_route'),
      (r'^Proxy inválido','research_proxy_invalid','research_route'),
      (r'^Fonte [\w-]+ \([^)]*\) mudou entre consultas','source_changed','research_revalidation'),
      (r'^Falha de DNS','source_dns_failure','research_revalidation'),
      (r'^Consulta HTTPS falhou','source_https_failure','research_revalidation'),
      (r'^Fonte [\w-]+ indisponível, vazia ou acima do limite','source_unavailable_or_size','research_revalidation'),
      (r'^Loop de redirecionamento|^Redirecionamento sem destino|^Limite de redirecionamentos','source_redirect_failure','research_revalidation'),
      (r'^Destino rejeitado|^Pesquisa exige destino HTTPS público|^Pesquisa não aceita credencial aparente','source_destination_rejected','research_revalidation'),
      (r'^Pesquisa bloqueada: evidência de consulta|^Evidência de consulta inválida','receipt_invalid','research_input'),
      (r'^Pesquisa de domínio diverge do contexto','context_binding_mismatch','research_input'),
      (r'^Contexto insuficiente|^Preparação de domínio obrigatória|^Documento incompleto|^Investigue regras|^Fontes duplicadas|^Fonte exige URL HTTPS única|^Achado/cobertura referencia|^Fonte obrigatória sem cobertura|^Plano exige fases|^Plano deve terminar|^Máximo de 12 fontes','preparation_contract','research_input'),
      (r'^Relatório de capacidades só pode ser atualizado em projeto adotado','project_identity_invalid','project_precondition'),
      (r'^Avalie plugins|^A avaliação deve cobrir|^IDs de recomendação duplicados|^Identificador interno inválido|^Capacidade interna do toolkit deve|^Recomendação .+ exige|^Recomendação .+ aponta|^Recomendação .+ precisa|^Capacidade interna não encontrada|^Categoria .+|^Cobertura de recomendações divergente','capability_catalog_or_contract','capability_validation'),
      (r'^Histórico de recomendações conflitante','capability_history_conflict','history_archive'),
      (r'^Documento da operação inválido','document_invalid','input_or_state_parse_unspecified'),
      (r'^schema: keyword não suportada|^\$[^:\n]{0,300}: (?:tipo esperado|const inválida|valor fora do enum|texto vazio/curto|número abaixo do mínimo|quantidade de itens inválida|campo obrigatório|campo adicional)','schema_contract_invalid','validation_unspecified'),
      (r'^possível segredo: conteúdo bloqueado','sanitization_rejected','validation_unspecified'),
      (r'^link não permitido|^link/junction não permitido|^Link simbólico|^caminho fora da cópia|^caminho fora do destino|^caminho relativo obrigatório|^caminho da operação inválido','filesystem_path_or_link_rejected','operation_unspecified'),
    ]
    for pattern,category,phase in entries:
        if re.search(pattern,s):
            ret={'reason_code':category,'phase':phase,'phase_basis':'allowlisted canonical message mapping; not runtime stage tracing'}
            source=re.match(r'^Fonte ([a-z0-9-]+)\b',s)
            if source and source[1] in SOURCE_IDS:ret['source_id']=source[1]
            found=[host for host in HOSTS if re.search(r'(?<![a-zA-Z0-9.])'+re.escape(host)+r'(?![a-zA-Z0-9.])',s)]
            if len(found)==1:ret['source_host']=found[0]
            return ret
    return {'reason_code':'official_command_failed_unclassified','phase':'unknown','phase_basis':'message not in safe allowlist'}
def safe_json(p,name):
    try:
        x=read(p);require(isinstance(x,dict))
        # Only selected fixed fields. Validate scalar patterns to exclude arbitrary content.
        y={}
        enums={'status':{'refreshed','unchanged','current','stale','blocked','valid','missing','unbound','context_unavailable','not_applicable','ready'},'scope':{'declared_links_only'},'path':{REPORT}}
        for k,vs in enums.items():
            if k in x:require(x[k] in vs);y[k]=x[k]
        for k in ['context_sha256','current_context_sha256','report_context_sha256','plan_sha256','specification_sha256','design_sha256']:
            if k in x:require(re.fullmatch('[0-9a-f]{64}',x[k]) is not None);y[k]=x[k]
        for k in ['history_preserved','integrity_matches','approval_required','implementation_authorized']:
            if k in x:require(type(x[k]) is bool);y[k]=x[k]
        for k in ['node_count','edge_count']:
            if k in x:require(type(x[k]) is int and 0<=x[k]<=100000);y[k]=x[k]
        if name=='graph-after':
            y['error_codes']=[v['code'] for v in x.get('errors',[]) if isinstance(v,dict) and re.fullmatch('[a-z0-9_]{1,64}',v.get('code',''))]
            y['warnings_count']=len(x.get('warnings',[]))
        if name=='plan-check-after':
            reason=x.get('reason','')
            if reason.startswith('Relatório de recomendações de capacidades stale'):y['reason_code']='capability_report_stale'
            elif reason.startswith('Proposta SDD bloqueada em '):y['reason_code']='sdd_prerequisite_or_links_blocked'
            elif reason=='Proposta válida para solicitar aceite humano; nenhum plano foi ativado.':y['reason_code']='proposal_valid_approval_required'
            else:y['reason_code']='official_reason_not_reproduced'
        require('status' in y)
        return y
    except Exception:return {'status':'unavailable','reason_code':'official_stdout_not_safely_serializable'}
def finish(w):
    c=w/'copy';out=w/'out';p=w/'private'
    binding=read(out/'binding.json');pre=read(out/'diagnostic-pre.json');before=binding['pre_refresh_hashes']
    require(pre['before_hashes']==before and pre['context_sha256']==CTX and pre['preparation_sha256']==PREP)
    inmem=[x for x in pre['checks'] if x['name']=='in_memory_render_only'][0]
    require(inmem['status']=='observed' and inmem['would_render_sha256']==EXPECTED and not inmem['report_written'])
    after={n:h(c/n) for n in before}
    initial=read(p/'state-before.json');current=read(c/STATE)
    changes=sorted(k for k in set(initial)|set(current) if initial.get(k)!=current.get(k))
    known_changes=[k for k in changes if k in initial or k=='capability_recommendations_sha256']
    unexpected_keys=len(changes)!=len(known_changes)
    cmd={}
    for n in ['capability-before','capability-refresh','capability-after','plan-check-after','graph-after']:
        rcfile=p/(n+'.exit')
        rc=int(rcfile.read_text()) if rcfile.exists() else None
        result=safe_json(p/(n+'.json'),n);result['exit_code']=rc
        errfile=p/(n+'.stderr')
        if rc and n=='capability-refresh':
            text=errfile.read_text(errors='replace') if errfile.exists() else ''
            result['failure']=classify(text,rc)
            result['stderr_present']=bool(text.strip())
            result['stderr_byte_count']=errfile.stat().st_size if errfile.exists() else 0
        cmd[n]=result
    unchanged_protected=all(before[n]==after[n] for n in before if n not in {STATE,REPORT})
    candidate_hashes_current=all(h(c/(('references/domain-consultations/' if n in {'ec04-audiovisual.json','uvd-unificacao.json','ec04-uvd-mp4-product-linux-qa.json'} else 'docs/planos/estudio-criativo-2-etapa-ec04-mf-uvd-proposta/')+n))==v for n,v in binding['candidates'].items())
    oldhist=c/('references/history/capability-recommendations/'+before[REPORT]+'.md')
    history_present=oldhist.is_file() and not oldhist.is_symlink()
    history_matches=h(oldhist)==before[REPORT] if history_present else None
    lock_present=(c/LOCK).exists()
    rc=cmd['capability-refresh']['exit_code']
    refreshed=rc==0 and cmd['capability-refresh']['status'] in {'refreshed','unchanged'}
    report_changed=before[REPORT]!=after[REPORT];state_changed=before[STATE]!=after[STATE]
    persisted_state=current.get('capability_recommendations_sha256')==after[REPORT]
    invariants=unchanged_protected and candidate_hashes_current and not unexpected_keys and set(changes)<= {'capability_recommendations_sha256'}
    success_contract=refreshed and invariants and not lock_present and cmd['capability-after']['status']=='current' and persisted_state and after[REPORT]==EXPECTED and (not report_changed or history_matches is True)
    if success_contract:
        report=(c/REPORT).read_text();require(len(report.encode())<131072 and CTX in report)
        require(not re.search(r'(?i)(github_pat_|gh[pousr]_[A-Za-z0-9]{20,}|/home/|/workspace/|[A-Z]:\\|BEGIN .*PRIVATE KEY|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})',report))
        (out/'capability-recommendations.md').write_bytes((c/REPORT).read_bytes())
    history_before=[x for x in pre['checks'] if x['name']=='lock_history_preflight_readonly'][0]
    blocked_unchanged=not refreshed and invariants and before==after and not lock_present and history_before.get('history_present')==history_present and history_before.get('history_hash_matches')==history_matches
    plan_no_approval=cmd['plan-check-after'].get('implementation_authorized') is False and cmd['plan-check-after'].get('approval_required') is True
    record={'schema':'uvd-capability-instrumented-refresh-v1','previous_directed_diagnosis':PRIOR,'pre_hashes':before,'post_hashes':after,'state_changed_keys':known_changes,'unexpected_state_keys_count':len(changes)-len(known_changes),'graph_unchanged':before[GRAPH]==after[GRAPH],'protected_hashes_unchanged':unchanged_protected,'candidate_hashes_unchanged':candidate_hashes_current,'observed_persistence':{'report_changed':report_changed,'state_changed':state_changed,'state_hash_matches_report':persisted_state,'expected_render_sha256':EXPECTED,'report_matches_expected_render':after[REPORT]==EXPECTED,'old_report_history_present':history_present,'old_report_history_hash_matches':history_matches,'lock_present_after':lock_present},'commands':cmd,'result':'current_report_not_approval' if success_contract else 'blocked_unchanged' if blocked_unchanged else 'blocked_partial_or_unexpected','official_capability_report_invocations':1,'new_receipt_files_written':0,'graph_sync_executed':False,'plan_activated':False,'implementation_authorized':False,'plan_check_approval_still_required':plan_no_approval}
    write(out/'instrumented-result.json',record)
    require((success_contract or blocked_unchanged) and plan_no_approval)
if __name__=='__main__':
    try:finish(Path(sys.argv[1]))
    except Exception:print('Instrumentation evidence contract failed; no raw message emitted.',file=sys.stderr);sys.exit(2)
