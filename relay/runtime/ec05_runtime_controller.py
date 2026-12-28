"""Prepared EC05 disposable runner controller. Never runs on import.
Not an authority or proof of actual environment. Execute only through an
independently reviewed and pinned authorized one-use workflow."""
import acquire_snapshot as ac
import acquisition_receipt as ar
import signed_index_lock as si
import package_preflight as pp
import json,hashlib,os,stat,pathlib,tempfile,datetime as dt,email.utils,subprocess,selectors,signal,time,re,shutil
from pathlib import Path
KEYRING=Path('/usr/share/keyrings/ubuntu-archive-keyring.gpg')
CA=Path('/etc/ssl/certs/ca-certificates.crt')
def utc_now():return dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
def utc_date(x):return email.utils.parsedate_to_datetime(x).astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
def write_exclusive(path,raw):
    with path.open('xb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
def json_bytes(v):return (json.dumps(v,sort_keys=True,separators=(',',':'))+'\n').encode()
def direct_releases(root,expected):
    ks=si.safe_regular(KEYRING,2*1024**2);pp.need(ks.st_uid==0 and not ks.st_mode&0o022,'keyring_ownership')
    kh,kb=si.hash_regular(KEYRING,2*1024**2);pp.need(kh==expected['keyring_sha256'] and expected['expected_signer_fingerprints']==list(ac.UBUNTU_SIGNERS),'keyring_expected_binding')
    cs=si.safe_regular(CA,2*1024**2);pp.need(cs.st_uid==0 and not cs.st_mode&0o022,'ca_ownership');ca_hash=si.hash_regular(CA,2*1024**2)[0]
    start=utc_now();entries=[];observed={};d=root/'inrelease';d.mkdir(mode=0o700)
    for suite in ar.SUITES:
        raw,entry=ac.fetch_inrelease(suite,str(CA));si.cleartext_envelope(raw)
        path=d/f'snapshot.ubuntu.com_ubuntu_{ar.SNAPSHOT}_dists_{suite}_InRelease';write_exclusive(path,raw)
        with tempfile.TemporaryDirectory(dir=root) as temp:
            plain=Path(temp)/'verified-release'
            status=si.command(['/usr/bin/gpgv','--status-fd','1','--homedir',temp,'--keyring',str(KEYRING),'--output',str(plain),str(path)],limit=65536)
            signer=ac.validsig_fingerprint(status);si.safe_regular(plain,2*1024**2);b=plain.read_bytes();text=b.decode('utf-8','strict')
        actual_suite,_=si.authenticated_release(text,dt.datetime.now(dt.timezone.utc));pp.need(actual_suite==suite,'suite_mismatch')
        fields=si.stanzas(text)[0];obs={'raw_sha256':hashlib.sha256(raw).hexdigest(),'raw_bytes':len(raw),'cleartext_sha256':hashlib.sha256(b).hexdigest(),'signer_fingerprint':signer,'release_date':utc_date(fields['Date']),'valid_until':utc_date(fields['Valid-Until']) if 'Valid-Until' in fields else None}
        pp.need(si.hash_regular(path,2*1024**2)==(obs['raw_sha256'],obs['raw_bytes']),'release_changed')
        entry.update(gpg_verified_cleartext_sha256=obs['cleartext_sha256'],signer_fingerprint=signer,release_date=obs['release_date'],valid_until=obs['valid_until']);entries.append(entry);observed[suite]=obs
    pp.need(si.hash_regular(KEYRING,2*1024**2)==(kh,kb) and si.hash_regular(CA,2*1024**2)[0]==ca_hash,'trust_bundle_changed')
    receipt={'schema':'ec05-snapshot-acquisition-v1','scope':'ec05-runtime-snapshot-acquisition','snapshot_id':ar.SNAPSHOT,'controller':{k:expected[k] for k in ar.CONTROLLER},'started_at':start,'finished_at':utc_now(),'keyring':{'canonical_path':str(KEYRING),'bytes':kb,'sha256':kh,'root_owned':True,'no_group_world_write':True},'entries':entries,'authority':'none'}
    pp.need(ar.validate_receipt(receipt,expected,observed,dt.datetime.now(dt.timezone.utc))['status']=='structural_match_only','acquisition_binding')
    write_exclusive(root/'acquisition-receipt.json',json_bytes(receipt));write_exclusive(root/'observed-release.json',json_bytes(observed));write_exclusive(root/'public-ca-sha256.txt',(ca_hash+'\n').encode());return receipt

SEEDS=tuple('libreoffice-impress xvfb x11-utils openbox xdotool wmctrl pulseaudio pulseaudio-utils ffmpeg fonts-dejavu gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav gstreamer1.0-pulseaudio gstreamer1.0-x python3-pil python3-gi gir1.2-gstreamer-1.0 gir1.2-gst-plugins-base-1.0 tesseract-ocr tesseract-ocr-eng'.split())
def d0755(path):
    path.mkdir(mode=0o755);path.chmod(0o755)
def config(root,offline=False):
    tag='offline' if offline else 'online';d=root/tag;d0755(d)
    for n in ('etc-parts','sourceparts','preferencesparts','lists','archives','state'):d0755(d/n)
    for n in ('apt-main.conf','preferences','empty.sources'):write_exclusive(d/n,b'')
    src=d/'empty.sources'
    if not offline:
        src=d/'snapshot.sources';write_exclusive(src,('Types: deb\nURIs: https://snapshot.ubuntu.com/ubuntu/'+ar.SNAPSHOT+'/\nSuites: noble noble-updates noble-security\nComponents: main universe restricted multiverse\nSigned-By: '+str(KEYRING)+'\nArchitectures: amd64\n').encode())
    import pwd
    for n in ('lists','archives'):
        part=d/n/'partial';part.mkdir(mode=0o700);os.chown(part,pwd.getpwnam('_apt').pw_uid,0);os.chmod(part,0o700)
    cfg={'Dir::Etc::main':str(d/'apt-main.conf'),'Dir::Etc::parts':str(d/'etc-parts'),'Dir::Etc::sourcelist':str(src),'Dir::Etc::sourceparts':str(d/'sourceparts'),'Dir::Etc::preferences':str(d/'preferences'),'Dir::Etc::preferencesparts':str(d/'preferencesparts'),'Dir::State::status':'/var/lib/dpkg/status','Dir::State::lists':str(d/'lists'),'Dir::State::extended_states':str(d/'state'/'extended_states'),'Dir::Cache::archives':str(d/'archives'),'Dir::Cache::pkgcache':'','Dir::Cache::srcpkgcache':'','APT::Sandbox::User':'_apt','APT::Install-Recommends':'false','APT::Install-Suggests':'false','APT::Get::AllowUnauthenticated':'false','Acquire::AllowInsecureRepositories':'false','Acquire::AllowDowngradeToInsecureRepositories':'false','Acquire::Check-Valid-Until':'true','Acquire::Check-Date':'true','Acquire::https::Verify-Peer':'true','Acquire::https::Verify-Host':'true','Acquire::https::AllowRedirect':'false','Acquire::https::CaInfo':str(CA),'Acquire::Retries':'0','Acquire::https::Timeout':'30','Acquire::Languages':'none'}
    ap=d/'apt.conf';write_exclusive(ap,''.join(f'{k} "{v}";\n' for k,v in cfg.items()).encode());return d,ap,cfg

def safe_run(args,env,timeout,cap=2*1024*1024):
    # Only called from the independently scoped disposable controller. No shell.
    p=subprocess.Popen(list(args),env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
    sel=selectors.DefaultSelector();data=[bytearray(),bytearray()];deadline=time.monotonic()+timeout
    try:
        sel.register(p.stdout,selectors.EVENT_READ,0);sel.register(p.stderr,selectors.EVENT_READ,1)
        while sel.get_map():
            left=deadline-time.monotonic();pp.need(left>0,'stage_timeout')
            for event,_ in sel.select(min(left,.2)):
                buf=os.read(event.fileobj.fileno(),min(16384,cap+1))
                if not buf:sel.unregister(event.fileobj);continue
                data[event.data].extend(buf);pp.need(sum(map(len,data))<=cap,'stage_output_bound')
        pp.need(p.wait(timeout=max(.1,deadline-time.monotonic()))==0,'stage_failed')
        return bytes(data[0]),bytes(data[1])
    finally:
        sel.close();p.stdout.close();p.stderr.close()
        if p.poll() is None:
            os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=5)

def clean_apt_output(out,err):
    text=(out+b'\n'+err).decode('utf-8','strict')
    pp.need(not re.search(r'(?mi)^\s*(?:W:|E:|Err:|N:)|unsandboxed|permission denied',text),'apt_warning')
    return text

def collect_index_targets(root,online,text):
    d=root/'indexes';d0755(d);lines=[];seen=set();total=0
    expected={(suite,component+'/binary-amd64/Packages') for suite in ar.SUITES for component in ('main','universe','restricted','multiverse')}
    for line in text.splitlines():
        parts=line.split('|');pp.need(len(parts)==3,'indextarget_columns');name,meta,suite=parts
        pp.need((suite,meta) in expected and (suite,meta) not in seen,'indextarget_selection');seen.add((suite,meta))
        src=Path(name);pp.need(src.is_absolute() and src.parent==online/'lists' and src.resolve(strict=True)==src,'indextarget_path')
        if src.name.endswith('_Packages'):ext='plain'
        else:
            ext=src.suffix.lstrip('.');pp.need(ext in ('lz4','gz','xz') and src.name.endswith('_Packages.'+ext),'index_extension')
        component=meta.split('/')[0];destname=f'{suite}.{component}.Packages.{ext}';dest=d/destname
        before=si.safe_regular(src,256*1024**2);h,size=si.hash_regular(src,256*1024**2)
        total+=size;pp.need(total<=512*1024**2,'index_copy_budget')
        # Bounded source, destination exclusive. Rehash both before accepting.
        with src.open('rb') as f,dest.open('xb') as g:
            copied=0
            while True:
                b=f.read(min(1024*1024,size+1-copied))
                if not b:break
                copied+=len(b);pp.need(copied<=size,'index_copy_growth');g.write(b)
            g.flush();os.fsync(g.fileno())
        dest.chmod(0o644)
        pp.need(copied==size and si.same_stat(before,si.safe_regular(src,256*1024**2)) and si.hash_regular(src,256*1024**2)==(h,size) and si.hash_regular(dest,256*1024**2)==(h,size),'index_copy_changed')
        lines.append(f'{suite}\t{meta}\t{destname}')
    pp.need(seen==expected,'indextarget_incomplete')
    write_exclusive(root/'indexes.tsv',('\n'.join(sorted(lines))+'\n').encode())
def compare_direct_releases(root,online):
    direct={p.name:p for p in (root/'inrelease').iterdir()}
    actual={p.name:p for p in (online/'lists').glob('*_InRelease')}
    pp.need(len(direct)==3 and set(direct)==set(actual),'apt_release_set')
    for name in direct:pp.need(si.hash_regular(direct[name],2*1024**2)==si.hash_regular(actual[name],2*1024**2),'apt_release_differs')

from urllib.parse import urlsplit,unquote_to_bytes,quote
def validate_print_uris(text,pins):
    expected={r['filename']:r for r in pins['packages']};pp.need(len(expected)==263,'pin_filename_collision');seen=set()
    for line in text.splitlines():
        if not line.startswith("'"):continue
        m=re.fullmatch(r"'([^' ]+)' ([A-Za-z0-9_+.%~-]+\.deb) ([1-9][0-9]{0,9})(?: [A-Za-z0-9]+:[a-fA-F0-9]+)?",line);pp.need(m is not None,'apt_uri_format')
        url,name,size=m.groups();u=urlsplit(url)
        pp.need(u.scheme=='https' and u.netloc=='snapshot.ubuntu.com' and not u.query and not u.fragment,'apt_uri_origin')
        prefix='/ubuntu/'+ar.SNAPSHOT+'/';pp.need(u.path.startswith(prefix),'apt_uri_snapshot')
        path=unquote_to_bytes(u.path[len(prefix):]).decode('ascii','strict')
        pp.need(si.canonical_pool_path(path) and path in expected and path not in seen and int(size)==expected[path]['bytes'],'apt_uri_pin')
        seen.add(path)
    pp.need(seen==set(expected),'apt_uri_inventory')
def check_apt_config(text,cfg):
    # Repeated list elements (`::`) are normal APT defaults; required scalar
    # keys and privilege-sensitive/proxy/hook entries must be unambiguous.
    rows={};seen=set();pairs=[]
    for l in text.splitlines():
        m=re.fullmatch(r'([^ ]+) "(.*)";',l)
        pp.need(m is not None,'apt_config_format')
        key,value=m.groups();lo=key.lower()
        pp.need(lo not in seen or key.endswith('::') and key not in cfg,'apt_config_duplicate')
        seen.add(lo);rows[key]=value;pairs.append((key,value))
    for k,v in cfg.items():pp.need(rows.get(k)==v,'apt_config_requested_mismatch')
    for key,value in pairs:
        lo=key.lower()
        if value and ('proxy' in lo or any(t in lo for t in ('pre-invoke','post-invoke','pre-install-pkgs'))):raise pp.Blocked('apt_config_hook_or_proxy')
        if ('allowunauthenticated' in lo or 'allowinsecurerepositories' in lo or 'allowdowngradetoinsecurerepositories' in lo) and value.lower() not in ('','false','0','no'):raise pp.Blocked('apt_config_insecure')
    return True
def read_inventory(env):
    raw,err=safe_run(['/usr/bin/dpkg-query','-W','-f=${Package}\\t${Architecture}\\t${Version}\\t${db:Status-Abbrev}\\n'],env,30)
    pp.need(not err.strip(),'inventory_stderr')
    return raw,pp.parse_inventory(raw.decode('utf-8','strict'))
def apt(env,args,timeout=180,allow_empty_stderr=True):
    out,err=safe_run(['/usr/bin/apt-get',*args],env,timeout)
    clean_apt_output(out,err)
    return out,err
def audit(env):
    out,err=safe_run(['/usr/bin/dpkg','--audit'],env,30);pp.need(not out.strip() and not err.strip(),'dpkg_audit')
def exact_before(env,raw):
    present,rows=read_inventory(env);pp.need(present==raw,'inventory_drift');return rows
def collect_debs(root,online,pins):
    # Move only expected archive regular files within own bounded mount; no extra acquisition.
    source=online/'archives';dest=root/'debs';d0755(dest)
    partial=source/'partial';pp.need(partial.is_dir() and not partial.is_symlink() and not list(partial.iterdir()),'partial_archive')
    files=[]
    for f in source.iterdir():
        if f.name=='partial':continue
        if f.name=='lock':pp.need(f.is_file() and not f.is_symlink(),'cache_lock');continue
        pp.need(re.fullmatch(r'[A-Za-z0-9_+.%~-]+\.deb',f.name),'unexpected_archive')
        si.safe_regular(f,si.MAX_DEB);files.append(f)
    pp.need(len(files)==263,'archive_inventory')
    total=0;expected={x['sha256']:x for x in pins['packages']}
    for f in files:
        h,size=si.hash_regular(f,si.MAX_DEB);total+=size
        pp.need(total<=si.MAX_DEB and h in expected and size==expected[h]['bytes'],'archive_digest_size')
        target=dest/f.name;pp.need(not target.exists(),'archive_destination_exists')
        f.rename(target);os.chown(target,0,0);target.chmod(0o644)
        pp.need(si.hash_regular(target,si.MAX_DEB)==(h,size),'archive_after_move')
    pp.need(total==pins['archives_bytes'],'archive_total')
    return dest

def no_proxy(env):
    pp.need(not any(k.lower().endswith('_proxy') and v for k,v in env.items()),'proxy_policy_unqualified')
def sanitized_env(root):
    # This runs only in a dedicated trusted disposable runner. Never silently
    # strip proxy settings to bypass them; stop before opening the network.
    no_proxy(os.environ)
    home=root/'private-home';home.mkdir(mode=0o700)
    scratch=root/'private-tmp';scratch.mkdir(mode=0o700)
    return {'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','HOME':str(home),'TMPDIR':str(scratch),'LC_ALL':'C','DEBIAN_FRONTEND':'noninteractive'}
def verify_runtime_metadata():
    pp.need(os.geteuid()==0,'disposable_privilege')
    pp.need(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted' and os.environ.get('RUNNER_OS')=='Linux' and os.environ.get('RUNNER_ARCH')=='X64','runner_metadata')
    pp.need(os.environ.get('ImageOS')=='ubuntu24' and os.environ.get('ImageVersion')=='20261129.29.1' and os.environ.get('GITHUB_RUN_ATTEMPT')=='1','runner_image')
    pp.need(os.environ.get('GITHUB_REPOSITORY')=='erickcremona/PlanejaTech','runner_repo')
    pp.need(any(line.strip() in ('VERSION_ID="24.04"','VERSION_ID=24.04') for line in Path('/etc/os-release').read_text().splitlines()),'runner_os_release')
def prepare_packages(root,expected,historical_raw,env):
    # No network or Apt command is run by unit tests; this sequence is reserved
    # for the future qualified one-use controlled workflow.
    verify_runtime_metadata()
    audit(env);raw,before=read_inventory(env);pp.check_already(before)
    pp.need(safe_run(['/usr/bin/dpkg','--print-architecture'],env,10)[0].strip()==b'amd64','runner_arch')
    original,original_err=safe_run(['/usr/bin/apt-config','dump'],env,15)
    pp.need(not original_err.strip() and not re.search(r'(?im)^.*proxy[^\n]*"[^"]+";',original.decode('utf-8','strict')),'original_apt_proxy_unqualified')
    receipt=direct_releases(root,expected)
    online,ap,cfg=config(root);online_env={**env,'APT_CONFIG':str(ap)}
    dump,dump_err=safe_run(['/usr/bin/apt-config','dump'],online_env,15);pp.need(not dump_err.strip(),'apt_config_stderr');check_apt_config(dump.decode('utf-8','strict'),cfg)
    for n in ('lists','archives'):
        safe_run(['/usr/sbin/runuser','-u','_apt','--','/usr/bin/test','-w',str(online/n/'partial')],env,10)
        safe_run(['/usr/sbin/runuser','-u','_apt','--','/usr/bin/test','-x',str(online/n/'partial')],env,10)
    safe_run(['/usr/sbin/runuser','-u','_apt','--','/usr/bin/test','-r',str(CA)],env,10)
    out,err=apt(online_env,['update','--error-on=any'],180);write_exclusive(root/'apt-update.log',out+b'\n'+err)
    exact_before(env,raw);compare_direct_releases(root,online)
    out,err=apt(online_env,['indextargets','--format','$(FILENAME)|$(METAKEY)|$(SUITE)','Identifier: Packages'],30)
    pp.need(not err.strip(),'indextargets_stderr');collect_index_targets(root,online,out.decode('utf-8','strict'))
    # APT already authenticated these isolated local lists; helper rechecks signed
    # uncompressed digests before interpreting stanzas. Actual decoder execution
    # is bounded by its input/output/time caps and disposable mount.
    pins=si.derive_index_lock(root,KEYRING,historical_raw,expected['keyring_sha256'],receipt,expected)
    write_exclusive(root/'predownload-pins.json',json_bytes(pins))
    expected_pkgs=pp.load_historical(historical_raw)
    out,err=apt(online_env,['-s','--no-install-recommends','--no-remove','install',*SEEDS],60)
    pp.check_simulation(out.decode('utf-8','strict'),expected_pkgs,before);write_exclusive(root/'simulation.log',out+b'\n'+err);exact_before(env,raw)
    out,err=apt(online_env,['--print-uris','--download-only','--no-install-recommends','--no-remove','install',*SEEDS],60);validate_print_uris(out.decode('utf-8','strict'),pins);write_exclusive(root/'uri-plan.log',out+b'\n'+err)
    exact_before(env,raw)
    out,err=apt(online_env,['-y','--download-only','--no-install-recommends','--no-remove','install',*SEEDS],240);write_exclusive(root/'download.log',out+b'\n'+err)
    exact_before(env,raw);compare_direct_releases(root,online)
    dest=collect_debs(root,online,pins)
    again=si.derive_index_lock(root,KEYRING,historical_raw,expected['keyring_sha256'],receipt,expected)
    pp.need(json_bytes(again)==json_bytes(pins),'signed_pin_drift')
    archives=si.verify_debs(dest,again);write_exclusive(root/'verified-archives.json',json_bytes(archives))
    return raw,before,receipt,pins,archives,dest

def install_prepared(root,expected,historical_raw,env,prepared,offline_driver):
    # Requires a reviewed fixed offline_driver that verifies a fresh direct-IP
    # namespace and exact argv/archives before exec. No absolute IPC isolation
    # claim; dedicated no-private-data runner only. Never call on user's host.
    verify_runtime_metadata()
    raw,before,receipt,pins,archives,dest=prepared
    exact_before(env,raw)
    offline,ap,cfg=config(root,offline=True);offline_env={**env,'APT_CONFIG':str(ap)}
    dump,err=safe_run(['/usr/bin/apt-config','dump'],offline_env,15);pp.need(not err.strip(),'offline_config_stderr');check_apt_config(dump.decode('utf-8','strict'),cfg)
    pp.need(shutil.disk_usage('/').free>=2*1024**3,'install_free_disk')
    # The driver is a pre-reviewed pinned executable path, no arbitrary argv.
    driver=Path(offline_driver);manifest=driver.parent/'RUNTIME-SHA256SUMS'
    pp.need(driver.is_absolute() and driver.is_file() and si.hash_regular(manifest,65536)[0]==expected['controller_runtime_manifest_sha256'],'offline_driver_manifest')
    row=[line.split('  ',1)[0] for line in manifest.read_text('utf-8').splitlines() if line.endswith('  offline_driver.py')]
    pp.need(len(row)==1 and si.hash_regular(driver,4*1024**2)[0]==row[0],'offline_driver_hash')
    paths=[str(dest/r['name']) for r in archives['packages']]
    # In the dedicated runner only: prove the _apt user can traverse/read
    # the exact owned immutable local archives and cannot write them.
    for path in paths:
        st=si.safe_regular(Path(path),si.MAX_DEB)
        pp.need(st.st_uid==0 and not st.st_mode&0o022,'archive_ownership')
    probe='import os,sys;sys.exit(0 if len(sys.argv)==264 and all(os.access(p,os.R_OK) and not os.access(p,os.W_OK) for p in sys.argv[1:]) else 2)'
    safe_run(['/usr/sbin/runuser','-u','_apt','--','/usr/bin/python3','-c',probe,*paths],env,30)
    for n in ('lists','archives'):
        safe_run(['/usr/sbin/runuser','-u','_apt','--','/usr/bin/test','-w',str(offline/n/'partial')],env,10)
        safe_run(['/usr/sbin/runuser','-u','_apt','--','/usr/bin/test','-x',str(offline/n/'partial')],env,10)
    again=si.derive_index_lock(root,KEYRING,historical_raw,expected['keyring_sha256'],receipt,expected)
    pp.need(json_bytes(again)==json_bytes(pins),'preinstall_pin_drift')
    pp.need(json_bytes(si.verify_debs(dest,again))==json_bytes(archives),'preinstall_archive_drift')
    expected_pkgs=pp.load_historical(historical_raw)
    offline_env.update(EC05_HOST_NETNS=os.readlink('/proc/self/ns/net'),EC05_DEB_DIR=str(dest),EC05_ARCHIVE_LOCK=str(root/'verified-archives.json'),EC05_ARCHIVE_LOCK_SHA256=si.hash_regular(root/'verified-archives.json',2*1024**2)[0],EC05_APT_CONFIG_SHA256=si.hash_regular(ap,65536)[0],EC05_INVENTORY_SHA256=hashlib.sha256(raw).hexdigest())
    prefix=['/usr/bin/unshare','--net','--','/usr/bin/python3',str(offline_driver)]
    out,err=safe_run([*prefix,'simulate',*paths],offline_env,90)
    clean_apt_output(out,err);pp.check_simulation(out.decode('utf-8','strict'),expected_pkgs,before);write_exclusive(root/'offline-simulation.log',out+b'\n'+err)
    exact_before(env,raw)
    pp.need(json_bytes(si.verify_debs(dest,pins))==json_bytes(archives),'offline_archive_drift')
    # Reject expired updates/security sources immediately before mutation.
    now=dt.datetime.now(dt.timezone.utc)
    for r in receipt['entries']:
        if r['valid_until'] is not None:pp.need(ar.timestamp(r['valid_until'])>=now,'release_expired_preinstall')
    pp.need(si.hash_regular(manifest,65536)[0]==expected['controller_runtime_manifest_sha256'] and si.hash_regular(driver,4*1024**2)[0]==row[0] and si.hash_regular(ap,65536)[0]==offline_env['EC05_APT_CONFIG_SHA256'],'offline_driver_or_config_changed')
    out,err=safe_run([*prefix,'install',*paths],offline_env,300)
    clean_apt_output(out,err);write_exclusive(root/'offline-install.log',out+b'\n'+err)
    post_raw,after=read_inventory(env);delta=pp.check_post(before,after,expected_pkgs);pp.check_already(after);audit(env)
    write_exclusive(root/'post-inventory-sha256.txt',(hashlib.sha256(post_raw).hexdigest()+'\n').encode())
    lo,loerr=safe_run(['/usr/bin/libreoffice','--version'],env,30);pp.need(not loerr.strip() and lo.strip()==b'LibreOffice 24.2.7.2 420(Build:2)','reader_version')
    gst,gerr=safe_run(['/usr/bin/gst-inspect-1.0','--version'],env,30);pp.need(not gerr.strip() and re.search(rb'\bGStreamer 1\.24\.2\b',gst) is not None,'gstreamer_version')
    return {'status':'runtime_dependency_stage_passed','delta':delta,'authority':'none','reader_executed':False,'network_isolation_claim':'direct-IP namespace only, not absolute host IPC isolation'}
