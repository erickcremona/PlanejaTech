"""Exact bounded candidate artifacts only. Runs inside disposable hosted job."""
import hashlib,json,pathlib,re,stat,sys,zipfile,shutil
from pathlib import Path
CTX='91d3f913a17f8d9073c62e3aad2ee85c092a75d12a3451f664370b4b9c97b581'
RAW='8c8d5473d5581992c9fb85921059c667aa47295dad7b2925e13e59d5e6e0cb13'
PREP='58d15c99f4c3930df6a781f85355c7c6f51fab92fa7cf5dc6a127254ee5dd943'
SKILL='bc63da8f5c03efc28243a1a78223fb15aafe5e969c2beb6c193f0a8794d41f34'
BASE='4c91ecdcec2d87ab890cc8b60825f2329045978c'
ZIP='a564227fad86a7ed2622b5550fb2d2dd2f1a9e4986b41fdb7a5be4862e63cbe5'
MAN='43543dfb7951e9965f79f81c8fe8e304758acbb8ba4bfbf31127abc19bbf21df'
PSTATE='ed3ba267d0b468f12d5dc2de22feb89f287e42ece2a1e959ca8e592f3fdf959f'
PGRAPH='f5f5b96962bb0f01ddb705eef233488d98e043ebc5585c2c4c315ac16ebbb8da'
PREPORT='ced881ffef4ea8e65c76fe67ef2fbe3f31166c9897ef96374fdb8e3f2698f96b'
DOC='docs/planos/estudio-criativo-2-etapa-ec04-mf-uvd-proposta'
FILES={'architecture-decision.json':'0f53788d22b47a3bbd28e784aa37e122cb40ab70835c63e53bc09be5b8d59ac1','business-plan-v2.json':'454d0ecd9dd275dfe657aa8bc5b38b8e5bb648382b731e785839f8b0ff22332c','functional-spec.json':'e5db17704f3eda45319134ee29c4c6aeb240fd9a229aaefb51a1369f955dbe5b','technical-design.json':'b4b53404e8aa25557d9c7ad3b6c72a54b389ddc7938080161f4f4432949d517a','technology-decision.json':'1530635509297715accb5c914c206439323e381395fc935ad696577b1c044a4b','ec04-audiovisual.json':'2b2d50c24700e2de7d455bcc1708777f5d7eb526d3a871fe25116167b31fa7c3','uvd-unificacao.json':'47001b659e798f8c27a5e2dae9f823e9451d65236b48bf21c8274c4050cfc64a','ec04-uvd-mp4-product-linux-qa.json':'b5db82fc0988554093098a749e8b094ddd3db8ea116f4a27cefa234520b12da4'}
GENERATED={'references/domain-preparation.json':'4909670f1b95bd2abb4d27aa05ab277e6f4d96437132f13c75b286e006ebf08d','references/domain-specialist.json':'c534d304182956a43a6ea1eef08a8316dae859b59496d8fe552e0b59cfe3ea1b','tools/PlanejaTech.IA.Toolkit/fabrica/skills/planejatech-especialista-dominio/SKILL.md':SKILL,'.agents/skills/planejatech-especialista-dominio/SKILL.md':SKILL}
STATE='references/project-state.json';GRAPH='references/traceability-graph.json';REPORT='references/capability-recommendations.md'
RELCTX='references/domain-context-uvd-materialization-candidate.json'
def digest(b):return hashlib.sha256(b).hexdigest()
def writejson(path,x):path.write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n')
def read(path):return json.loads(path.read_text())
def h(path): return digest(path.read_bytes())
def require(ok): 
    if not ok: raise ValueError('exact input/evidence contract failed')
def safe_file(root,rel):
    p=root/rel
    require(not pathlib.PurePosixPath(rel).is_absolute() and '..' not in pathlib.PurePosixPath(rel).parts)
    for f in [p,*p.parents]:
        if f==root:break
        require(not f.is_symlink())
    return p
def snapshot(c):return {k:h(c/k) for k in [STATE,GRAPH,REPORT,RELCTX,*GENERATED]}
def stage(w, inputp, ctx):
    c=w/'copy'; out=w/'out'; private=w/'private'; private.mkdir();out.mkdir(exist_ok=True)
    meta=read(w/'artifact.json'); wr=meta['workflow_run']
    require(meta['id']==17936997618 and meta['size_in_bytes']==28520 and not meta['expired'] and meta['name']=='uvd-mp4-linux-qa-specialist-candidate-materialization' and meta['digest']=='sha256:'+ZIP and wr['id']==52011880887 and wr['head_sha']==BASE)
    require((w/'specialist.zip').stat().st_size==28520 and h(w/'specialist.zip')==ZIP)
    names={'SHA256SUMS','checkout-clean.txt','copy-context-binding.json','materialization-result.json','original-verification.json','preparation-binding.json','specialist-prepare.exit','specialist-prepare.json','specialist-prepare.stderr','specialist-status.exit','specialist-status.json','specialist-status.stderr',*('generated/'+p for p in GENERATED)}
    with zipfile.ZipFile(w/'specialist.zip') as z:
        info=z.infolist()
        require(len(info)==len(names) and {i.filename for i in info}==names and sum(i.file_size for i in info)<200000)
        require(all(not i.is_dir() and not stat.S_ISLNK(i.external_attr>>16) for i in info))
        content={i.filename:z.read(i) for i in info}
    require(digest(content['SHA256SUMS'])==MAN)
    manifest={}
    for line in content['SHA256SUMS'].decode().splitlines():
        m=re.fullmatch(r'([0-9a-f]{64})  \./([A-Za-z0-9._/-]+)',line);require(m and m[2] not in manifest);manifest[m[2]]=m[1]
    require(set(manifest)==names-{'SHA256SUMS'} and all(digest(content[n])==v for n,v in manifest.items()))
    require(all(digest(content['generated/'+n])==v for n,v in GENERATED.items()))
    require(content['specialist-prepare.exit'].strip()==b'0' and content['specialist-status.exit'].strip()==b'0')
    sp=json.loads(content['generated/references/domain-specialist.json']); prep=json.loads(content['generated/references/domain-preparation.json'])
    for k,v in [('context_sha256',CTX),('preparation_sha256',PREP),('skill_sha256',SKILL)]:require(sp[k]==v)
    require(prep['context_sha256']==CTX and len(prep['sources'])==12 and all(x['required'] and x.get('receipt') for x in prep['sources']))
    require(h(ctx)==RAW and h(c/STATE)==PSTATE and h(c/GRAPH)==PGRAPH and h(c/REPORT)==PREPORT)
    require(read(c/'project.json')['is_model'] is False)
    original={n:h(c/n) for n in [STATE,GRAPH,REPORT]}
    # Snapshot exact bytes privately; never publish preexisting state or product files.
    for n in [STATE,GRAPH,REPORT,*GENERATED]:
        p=safe_file(c,n)
        if p.exists():
            dest=safe_file(private,'base/'+n);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
    require(h(inputp/'SHA256SUMS')=='3ff50b2751b910fcbcd284428f396c220523daf18b324279ab68b3063f895731')
    require({p.name for p in inputp.iterdir()}==set(FILES)|{'SHA256SUMS'})
    for n,v in FILES.items():require(h(inputp/n)==v)
    d=safe_file(c,RELCTX);require(not d.exists());d.write_bytes(ctx.read_bytes())
    for n in GENERATED:
        d=safe_file(c,n);d.parent.mkdir(parents=True,exist_ok=True);d.write_bytes(content['generated/'+n])
    state=read(c/STATE);state['context_path']=RELCTX;writejson(c/STATE,state)
    for n in FILES:
        if n in {'ec04-audiovisual.json','uvd-unificacao.json','ec04-uvd-mp4-product-linux-qa.json'}:
            rel='references/domain-consultations/'+n
            d=safe_file(c,rel)
            if d.exists():
                prior=safe_file(private,'base/'+rel);prior.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(d,prior)
            record=read(inputp/n);require(record['context_sha256']==CTX and record['feature_id']==n[:-5])
        else:rel=DOC+'/'+n;d=safe_file(c,rel);require(not d.exists())
        d.parent.mkdir(parents=True,exist_ok=True);d.write_bytes((inputp/n).read_bytes())
    writejson(private/'state-before.json',read(c/STATE))
    writejson(out/'binding.json',{'source_base':BASE,'context_raw':RAW,'context_normalized':CTX,'preparation':PREP,'skill':SKILL,'artifact':17936997618,'run':52011880887,'artifact_sha256':ZIP,'artifact_manifest_sha256':MAN,'generated':GENERATED,'candidates':FILES,'original_hashes':original,'pre_refresh_hashes':snapshot(c),'classification':'copied candidate only; prior source state historical; no graph changes or approval'})
    require(h(c/GRAPH)==PGRAPH and h(c/REPORT)==PREPORT)
def clean_result(w,name):
    path=w/'private'/(name+'.json')
    if not path.exists():return {'status':'not_run'}
    try:
        x=read(path)
        require(isinstance(x,dict))
        # Keys returned by approved exact toolkit; no arbitrary stdout published.
        keys={'status','path','report_context_sha256','current_context_sha256','integrity_matches','context_sha256','history_preserved','approval_required','implementation_authorized','reason','plan_sha256','specification_sha256','design_sha256','scope','node_count','edge_count'}
        y={k:x[k] for k in keys if k in x}
        if name=='graph-after':
            y['error_codes']=[v.get('code') for v in x.get('errors',[]) if isinstance(v,dict)]
            y['warnings_count']=len(x.get('warnings',[]))
        raw=json.dumps(y)
        require(len(raw)<32768 and not re.search(r'(?i)(github_pat_|gh[pousr]_[A-Za-z0-9]{20,}|/home/|/workspace/|[A-Z]:\\|BEGIN .*PRIVATE KEY)',raw))
        return y
    except Exception:return {'status':'unavailable','reason':'official result not safely serializable'}
def finish(w):
    c=w/'copy';o=w/'out';p=w/'private';binding=read(o/'binding.json');before=binding['pre_refresh_hashes'];after=snapshot(c)
    state_before=read(p/'state-before.json');state_after=read(c/STATE)
    changes=sorted(k for k in set(state_before)|set(state_after) if state_before.get(k)!=state_after.get(k))
    require(set(changes)<={'capability_recommendations_sha256'})
    require(all(before[n]==after[n] for n in [GRAPH,RELCTX,*GENERATED]))
    require(all(h(c/(('references/domain-consultations/' if n in {'ec04-audiovisual.json','uvd-unificacao.json','ec04-uvd-mp4-product-linux-qa.json'} else DOC+'/')+n))==v for n,v in FILES.items()))
    result={}
    for n in ['capability-before','capability-refresh','capability-after','plan-check-after','graph-after']:
        exit_file=p/(n+'.exit'); rc=int(exit_file.read_text()) if exit_file.exists() else None
        y=clean_result(w,n);y['exit_code']=rc
        if rc and y['status']=='not_run' or rc and y['status']=='unavailable':
            stderr=(p/(n+'.stderr')).read_text(errors='replace') if (p/(n+'.stderr')).exists() else ''
            y['error_class']='proxy_policy_unverified' if 'Proxy configurado' in stderr else 'source_changed' if 'mudou entre consultas' in stderr else 'official_command_failed'
        result[n]=y
    refreshed=result['capability-refresh']['exit_code']==0 and result['capability-refresh'].get('status') in {'refreshed','unchanged'}
    if refreshed:
        require(result['capability-after'].get('status')=='current' and state_after['capability_recommendations_sha256']==after[REPORT])
        if before[REPORT]!=after[REPORT]:
            hist=c/('references/history/capability-recommendations/'+before[REPORT]+'.md')
            require(h(hist)==before[REPORT])
        # Only derived capability report, from exact sanitized public candidate research; no state contents.
        report=(c/REPORT).read_text();require(len(report.encode())<131072 and CTX in report)
        require(not re.search(r'(?i)(github_pat_|gh[pousr]_[A-Za-z0-9]{20,}|/home/|/workspace/|[A-Z]:\\|BEGIN .*PRIVATE KEY|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})',report))
        (o/'capability-recommendations.md').write_bytes((c/REPORT).read_bytes())
    else:require(before==after and not changes)
    writejson(o/'results.json',{'pre_refresh_hashes':before,'post_refresh_hashes':after,'state_changed_keys':changes,'graph_unchanged':True,'commands':result,'result':'capability_report_current_not_approval' if refreshed else 'blocked_unchanged','plan_activated':False,'implementation_authorized':False,'graph_sync_executed':False})
    if result['plan-check-after'].get('status') in {'valid','blocked'}:
        require(result['plan-check-after'].get('implementation_authorized') is False and result['plan-check-after'].get('approval_required') is True)
    # Even a structurally valid proposal is not a plan approval; preserve actual status.
try:
    mode=sys.argv[1];w=Path(sys.argv[2])
    if mode=='stage':stage(w,Path(sys.argv[3]),Path(sys.argv[4]))
    elif mode=='finish':finish(w)
    else:raise ValueError('unknown mode')
except Exception:
    print('Capability refresh preparation/evidence contract failed; no raw error output.',file=sys.stderr);sys.exit(2)
