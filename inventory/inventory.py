"""Draft only. Read-only public package inventory; never launch installer or bundled binaries."""
import hashlib,json,os,stat,sys,subprocess,tempfile,urllib.request,zipfile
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
def main():
    import resource
    # Per-file write bound; the ephemeral runner must separately have a bounded scratch volume.
    resource.setrlimit(resource.RLIMIT_FSIZE,(2*1024**3,2*1024**3))
    with tempfile.TemporaryDirectory(prefix='planeja-inventory-') as t:
        work=Path(t)
        assets={k:download(k,p,work) for k,p in PIN['assets'].items()}
        sums={}
        for line in assets['upstream_sums'].read_text().splitlines():
            h,_,n=line.partition('  '); sums[n.lstrip('*')]=h
        for key in ('electron','companion'):
            p=PIN['assets'][key]
            if sums.get(p['name'])!=p['sha256']: raise ValueError("upstream checksum disagreement")
        indexes={k:zip_inventory(assets[k]) for k in ('portable','android','electron','companion')}
        # No installer execution: innoextract parses the verified EXE as archive data.
        # Runner timeout + private scratch quota required; parser failure is blocked.
        out=work/'desktop';out.mkdir(mode=0o700)
        v=subprocess.run(['innoextract','--version'],check=True,capture_output=True,text=True,timeout=15).stdout[:500]
        subprocess.run(['innoextract','--test','--silent',str(assets['desktop'])],check=True,timeout=180,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        subprocess.run(['innoextract','--extract','--silent','--output-dir',str(out),str(assets['desktop'])],check=True,timeout=180,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        indexes['desktop']=tree_inventory(out)
        stock=one_ffmpeg(indexes['electron']); actual=one_ffmpeg(indexes['desktop']); companion=one_ffmpeg(indexes['companion'])
        if len(stock)!=1 or len(actual)!=1 or len(companion)!=1: raise ValueError("ambiguous ffmpeg inventory")
        report=dict(status='observed_inventory_only',pins=PIN,extractor=v,archives=indexes,comparisons={
            'desktop_ffmpeg_matches_stock':actual[0]['sha256']==stock[0]['sha256'],
            'desktop_ffmpeg_matches_companion':actual[0]['sha256']==companion[0]['sha256']},
            limitations=['No installer/binary execution. No codec capability or legal conclusion; companion not adopted.','Native inventory is names, sizes and hashes, not proof of actual codec functionality or absence of statically linked codecs.','No network-isolation claim. Only metadata report retained.'])
        Path(sys.argv[1]).write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':main()
