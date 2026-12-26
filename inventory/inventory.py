"""Draft only. Read-only public package inventory; never launch installer or bundled binaries."""
import hashlib,json,os,re,selectors,stat,sys,subprocess,tempfile,time,urllib.request,zipfile
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parent
PIN=json.loads((ROOT/'inventory-pins.json').read_text())
def digest(stream,maxsize):
    h=hashlib.sha256(); n=0
    while b:=stream.read(1024*1024):
        n+=len(b)
        if n>maxsize: raise ValueError("byte cap")
        h.update(b)
    return n,h.hexdigest()
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"PlanejaTech-public-artifact-inventory"}),timeout=30)
def download(key,p,work):
    with get(f"https://api.github.com/repos/{p['repo']}/releases/{p['release_id']}") as r: release=json.load(r)
    if release['tag_name']!=p['tag']: raise ValueError("release moved")
    if p['repo']=='erickcremona/PlanejaTech' and release['target_commitish']!=PIN['planeja_source']: raise ValueError("source moved")
    a=next(x for x in release['assets'] if x['id']==p['id'])
    url=f"https://github.com/{p['repo']}/releases/download/{p['tag']}/{p['name']}"
    if (a['name'],a['size'],a['digest'],a['browser_download_url'])!=(p['name'],p['size'],'sha256:'+p['sha256'],url): raise ValueError("asset identity moved")
    out=work/(key+'-'+p['name'])
    with get(url) as r,out.open('xb') as f:
        h=hashlib.sha256(); n=0
        while b:=r.read(1024*1024):
            n+=len(b)
            if n>p['size']: raise ValueError("oversize")
            h.update(b); f.write(b)
    if (n,h.hexdigest())!=(p['size'],p['sha256']): raise ValueError("wrong asset bytes")
    return out
def safe(name):
    p=PurePosixPath(name)
    if p.is_absolute() or '..' in p.parts or '\\' in name or ':' in name or '\x00' in name: raise ValueError("unsafe archive path")
def relevant(n):
    low=n.lower(); base=PurePosixPath(low).name
    return low.endswith(('.exe','.dll','.so','.a','.lib','.node','.dylib','.wasm','.dex')) or low.startswith('lib/') or 'license' in base or 'notice' in base or base in ('sha256sums.json','manifest.json')
def zip_inventory(path):
    with zipfile.ZipFile(path) as z:
        entries=z.infolist()
        if len(entries)>50000 or sum(i.file_size for i in entries)>2*1024**3: raise ValueError("archive bound")
        seen=set(); rows=[]
        for i in entries:
            safe(i.filename); k=i.filename.casefold()
            if k in seen or stat.S_ISLNK(i.external_attr>>16): raise ValueError("duplicate or link")
            seen.add(k)
            if not i.is_dir() and relevant(i.filename):
                with z.open(i) as f:n,h=digest(f,i.file_size)
                if n!=i.file_size: raise ValueError("member byte mismatch")
                rows.append(dict(path=i.filename,size=n,sha256=h))
        return sorted(rows,key=lambda x:x['path'])
def tree_inventory(root):
    rows=[]; seen=set(); total=0
    for p in root.rglob('*'):
        rel=p.relative_to(root).as_posix(); safe(rel)
        if rel.casefold() in seen or p.is_symlink(): raise ValueError("unsafe extracted tree")
        seen.add(rel.casefold())
        if len(seen)>50000: raise ValueError("extraction count")
        if p.is_file():
            s=p.stat(); total+=s.st_size
            if s.st_nlink!=1 or total>2*1024**3: raise ValueError("unsafe or excessive extraction")
            if relevant(rel):
                with p.open('rb') as f:n,h=digest(f,s.st_size)
                rows.append(dict(path=rel,size=n,sha256=h))
        elif not p.is_dir(): raise ValueError("unexpected extracted object")
    return sorted(rows,key=lambda x:x['path'])
def one_ffmpeg(rows):
    return [r for r in rows if PurePosixPath(r['path']).name.lower()=='ffmpeg.dll']
CHECKSUM_LINE=re.compile(r"([0-9A-Fa-f]{64})([ \t]{1,2})(\*?)([A-Za-z0-9][A-Za-z0-9._+\-]{0,255})",re.ASCII)
def parse_sums(raw):
    if len(raw)>64*1024: raise ValueError("checksum_file_oversize")
    try: text=raw.decode('ascii')
    except UnicodeDecodeError: raise ValueError("checksum_file_non_ascii") from None
    sums={}
    for i,line in enumerate(text.splitlines(),1):
        m=CHECKSUM_LINE.fullmatch(line)
        if not m: raise ValueError("checksum_line_malformed:"+str(i))
        h,separator,marker,name=m.groups()
        if name in sums: raise ValueError("checksum_duplicate:"+name)
        sums[name]=dict(sha256=h.lower(),line=line,line_number=i,
                        separator=repr(separator),gnu_binary_marker=bool(marker))
    if not sums: raise ValueError("checksum_file_empty")
    return sums
def reconcile_sums(sums,pins):
    for key in ('electron','companion'):
        p=pins[key]
        if p['name'] not in sums: raise ValueError("checksum_missing:"+key)
        if sums[p['name']]['sha256']!=p['sha256']: raise ValueError("upstream_checksum_disagreement:"+key)
def sanitize(data,paths):
    text=data.decode('ascii','replace')
    text=''.join(c if c in '\t\n\r' or 32<=ord(c)<127 else '?' for c in text)
    for p in sorted(paths,key=len,reverse=True): text=text.replace(p,'<private-scratch>')
    return text[:8192]
def extractor_run(args,timeout,paths,journal):
    # Capture bounded/sanitized diagnostics even on failure, without unbounded pipes.
    data={'stdout':bytearray(),'stderr':bytearray()}
    deadline=time.monotonic()+timeout
    proc=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,stdin=subprocess.DEVNULL)
    reason=None
    try:
        with selectors.DefaultSelector() as sel:
            for k in data: sel.register(getattr(proc,k),selectors.EVENT_READ,k)
            while sel.get_map():
                remain=deadline-time.monotonic()
                if remain<=0: reason='timeout'; break
                for event,_ in sel.select(min(remain,1)):
                    buf=os.read(event.fileobj.fileno(),4096)
                    if not buf: sel.unregister(event.fileobj); continue
                    k=event.data; data[k].extend(buf[:65536-len(data[k])])
                    if len(data[k])>=65536: reason='diagnostics_cap'; break
                if reason: break
            if reason: proc.kill()
        proc.wait(timeout=max(1,deadline-time.monotonic()))
    except BaseException:
        proc.kill(); proc.wait()
        reason='interrupted'
        raise
    finally:
        for stream in (proc.stdout,proc.stderr): stream.close()
        journal(dict(returncode=proc.returncode,reason=reason,
                     stdout=sanitize(bytes(data['stdout']),paths),
                     stderr=sanitize(bytes(data['stderr']),paths),
                     captured_bytes={k:len(v) for k,v in data.items()}))
    if reason or proc.returncode!=0: raise ValueError("extractor_failed:"+args[1])
def main():
    import resource
    resource.setrlimit(resource.RLIMIT_FSIZE,(2*1024**3,2*1024**3))
    dest=Path(sys.argv[1])
    report=dict(status='in_progress',pins=PIN,verified_assets={},checksum={},archives={},extractor={},steps=[],
        limitations=['No installer/binary execution. No codec capability or legal conclusion; companion not adopted.',
        'Native inventory is names, sizes and hashes, not proof of actual codec functionality or absence of statically linked codecs.',
        'No network-isolation claim. Only metadata report retained.'])
    phase='initial'
    def flush():
        tmp=dest.with_suffix('.tmp'); tmp.write_text(json.dumps(report,indent=2)+'\n'); os.replace(tmp,dest)
    def step(status,**detail):
        report['steps'].append(dict(phase=phase,status=status,**detail));flush()
    flush()
    try:
        with tempfile.TemporaryDirectory(prefix='planeja-inventory-') as t:
            work=Path(t)
            assets={}
            for key,p in PIN['assets'].items():
                phase='asset:'+key;step('started')
                assets[key]=download(key,p,work)
                report['verified_assets'][key]=dict(id=p['id'],release_id=p['release_id'],size=p['size'],sha256=p['sha256'],
                                                     checks=['release_tag','asset_id','name','api_digest','api_size','download_sha256','download_size'])
                step('verified')
            phase='upstream_checksum';step('started')
            raw=assets['upstream_sums'].read_bytes()
            report['checksum']['file_sha256']=hashlib.sha256(raw).hexdigest()
            report['checksum']['file_size']=len(raw)
            # Preserve the exact relevant lines and positions, including malformed delimiters, before parser validation.
            for key in ('electron','companion'):
                name=PIN['assets'][key]['name'].encode('ascii')
                report['checksum'][key]={'candidate_lines':[
                    dict(line_number=i,exact_ascii=line.decode('ascii','backslashreplace'),length=len(line),raw_hex=line.hex())
                    for i,line in enumerate(raw.splitlines(),1) if name in line and len(line)<=512]}
            flush()
            sums=parse_sums(raw)
            for key in ('electron','companion'):
                report['checksum'][key]['parsed']=sums.get(PIN['assets'][key]['name'])
            flush();reconcile_sums(sums,PIN['assets']);step('verified')
            for key in ('portable','android','electron','companion'):
                phase='archive:'+key;step('started')
                report['archives'][key]=zip_inventory(assets[key]);step('verified')
            out=work/'desktop';out.mkdir(mode=0o700)
            # Extraction parser only; no installer invocation. Record diagnostics before blocking.
            for name,args,seconds in [
                ('version',['innoextract','--version'],15),
                ('test',['innoextract','--test','--silent',str(assets['desktop'])],180),
                ('extract',['innoextract','--extract','--silent','--output-dir',str(out),str(assets['desktop'])],180)]:
                phase='extractor:'+name;step('started')
                def record(result):
                    report['extractor'][name]=result;flush()
                extractor_run(args,seconds,[str(work),str(out)],record);step('completed')
            phase='archive:desktop';step('started')
            report['archives']['desktop']=tree_inventory(out);step('verified')
            phase='compare:ffmpeg';step('started')
            stock=one_ffmpeg(report['archives']['electron']);actual=one_ffmpeg(report['archives']['desktop']);companion=one_ffmpeg(report['archives']['companion'])
            if len(stock)!=1 or len(actual)!=1 or len(companion)!=1: raise ValueError("ambiguous_ffmpeg_inventory")
            report['comparisons']={'desktop_ffmpeg_matches_stock':actual[0]['sha256']==stock[0]['sha256'],
               'desktop_ffmpeg_matches_companion':actual[0]['sha256']==companion[0]['sha256']}
            report['status']='observed_inventory_only';step('completed')
    except Exception as exc:
        report['status']='blocked'
        # Only bounded error category/message; do not echo arbitrary network URLs or extracted content.
        report['failure']=dict(phase=phase,error_type=type(exc).__name__,
             reason=str(exc)[:240] if isinstance(exc,ValueError) and re.fullmatch(r"[A-Za-z0-9_.: +\-]{1,240}",str(exc)) else 'see bounded stage journal')
        step('blocked')
        raise SystemExit(1)
if __name__=='__main__':main()
