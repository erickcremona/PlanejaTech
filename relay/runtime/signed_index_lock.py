"""EC05 signed snapshot preflight. No Apt install/download is performed here. Offline helper only."""
import hashlib,json,re,subprocess,tempfile,os,selectors,time,datetime,email.utils,stat
from pathlib import Path
from package_preflight import need as require,load_historical,PIN
from acquisition_receipt import validate_receipt
from acquire_snapshot import validsig_fingerprint,UBUNTU_SIGNERS
SNAPSHOT='20261227T225405Z'
SUITES=('noble','noble-updates','noble-security')
MAX_DEB=230*1024**2
MAX_INSTALLED_GROSS=800*1024**2

def command(args,timeout=30,limit=1024*1024):
    p=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    sel=selectors.DefaultSelector();buf=[bytearray(),bytearray()]
    sel.register(p.stdout,selectors.EVENT_READ,0);sel.register(p.stderr,selectors.EVENT_READ,1)
    deadline=time.monotonic()+timeout
    try:
        while sel.get_map():
            left=deadline-time.monotonic();require(left>0,'command_timeout')
            for event,_ in sel.select(min(left,.2)):
                data=os.read(event.fileobj.fileno(),min(16384,limit+1))
                if not data:sel.unregister(event.fileobj);continue
                buf[event.data].extend(data)
                require(sum(map(len,buf))<=limit,'command_output_bound')
        require(p.wait(timeout=max(.1,deadline-time.monotonic()))==0,'command_failed')
        return bytes(buf[0]).decode('utf-8','strict')
    finally:
        sel.close();p.stdout.close();p.stderr.close()
        if p.poll() is None:p.kill();p.wait(timeout=5)

def release_index_hashes(text):
    # Only authenticated cleartext is supplied by caller. Exact SHA256
    # section lines with canonical index paths are accepted.
    section=False;result={}
    for line in text.splitlines():
        if line=='SHA256:': section=True;continue
        if section and not line.startswith(' '): section=False
        if not section: continue
        m=re.fullmatch(r' +([a-f0-9]{64}) +([0-9]+) +((?:main|universe|restricted|multiverse)/binary-amd64/Packages)',line)
        if m:
            require(m.group(3) not in result,'release_duplicate_index')
            result[m.group(3)]=(m.group(1),int(m.group(2)))
    return result

def cleartext_envelope(raw):
    require(len(raw)<=2*1024*1024 and b'\x00' not in raw,'release_size')
    lines=raw.splitlines()
    require(lines and lines[0]==b'-----BEGIN PGP SIGNED MESSAGE-----','release_envelope')
    require(lines.count(b'-----BEGIN PGP SIGNED MESSAGE-----')==1 and lines.count(b'-----BEGIN PGP SIGNATURE-----')==1 and lines.count(b'-----END PGP SIGNATURE-----')==1,'release_envelope')
    require(lines[-1]==b'-----END PGP SIGNATURE-----','release_unsigned_trailing')
    require(b'' in lines and lines.index(b'-----BEGIN PGP SIGNATURE-----')>lines.index(b''),'release_envelope')

def stanzas(text):
    require(type(text) is str,'stanza_input');result=[];row={};seen=set();previous=None
    scalar={'package','version','architecture','sha256','size','filename','installed-size','origin','codename','suite','architectures','components','date','valid-until'}
    for line in text.splitlines():
        if not line:
            if row:result.append(row)
            row={};seen=set();previous=None;continue
        if line[:1].isspace():
            require(previous is not None,'orphan_continuation');require(previous not in scalar or previous=='sha256' and row.get('SHA256')=='','folded_scalar');continue
        key,sep,value=line.partition(':');require(sep==':' and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]*',key) and key.lower() not in seen,'malformed_or_duplicate_field')
        seen.add(key.lower())
        row[key]=value.strip();previous=key.lower()
    if row:result.append(row)
    return result

def authenticated_release(text,now):
    rows=stanzas(text);require(len(rows)==1,'release_stanza');r=rows[0]
    require(r.get('Origin')=='Ubuntu' and r.get('Codename')=='noble','release_origin')
    suite=r.get('Suite');require(suite in SUITES,'release_suite')
    require('amd64' in r.get('Architectures','').split(),'release_arch')
    require(set(('main','universe','restricted','multiverse'))<=set(r.get('Components','').split()),'release_components')
    date=email.utils.parsedate_to_datetime(r['Date']);snapshot=datetime.datetime(2026,12,27,22,54,5,tzinfo=datetime.timezone.utc)
    require(now.tzinfo is not None and date.tzinfo is not None and date<=snapshot and date<=now,'release_after_snapshot')
    require(suite=='noble' or 'Valid-Until' in r,'release_expiry_missing')
    if 'Valid-Until' in r:
        until=email.utils.parsedate_to_datetime(r['Valid-Until']);require(until.tzinfo is not None and until>=now and until>=date,'release_expired')
    indexes=release_index_hashes(text);require(set(indexes)=={x+'/binary-amd64/Packages' for x in ('main','universe','restricted','multiverse')},'release_index_set')
    return suite,indexes

def parse_index_map(text,releases):
    require(type(text) is str and len(text.encode())<=32768 and text.endswith('\n') and set(releases)==set(SUITES),'index_map_shape')
    wanted={(s,f'{c}/binary-amd64/Packages') for s in SUITES for c in ('main','universe','restricted','multiverse')}
    seen=set();names=set();rows=[]
    for line in text.splitlines():
        cols=line.split('\t');require(len(cols)==3,'index_map_columns');suite,meta,name=cols
        require((suite,meta) in wanted and (suite,meta) not in seen and meta in releases[suite],'index_map_binding')
        component=meta.split('/')[0]
        require(re.fullmatch(rf'{re.escape(suite)}\.{re.escape(component)}\.Packages\.(?:lz4|gz|xz|plain)',name) and name not in names,'index_map_filename')
        seen.add((suite,meta));names.add(name);rows.append((suite,meta,name))
    require(seen==wanted,'index_map_incomplete');return rows

def canonical_pool_path(value):
    return isinstance(value,str) and len(value)<=512 and re.fullmatch(r'pool/(?:main|universe|restricted|multiverse)/[A-Za-z0-9+._~-]+/[A-Za-z0-9+._~-]+/[A-Za-z0-9+._~:-]+\.deb',value) is not None and all(part not in ('.','..') for part in value.split('/'))

def safe_regular(path,max_bytes):
    path=Path(path)
    require(path.is_absolute() and path.exists() and path.resolve(strict=True)==path,'unsafe_path')
    s=path.lstat();require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and 0<s.st_size<=max_bytes,'unsafe_file')
    return s
def same_stat(a,b):
    return (a.st_dev,a.st_ino,a.st_nlink,a.st_size,a.st_mtime_ns,a.st_ctime_ns)==(b.st_dev,b.st_ino,b.st_nlink,b.st_size,b.st_mtime_ns,b.st_ctime_ns)
def hash_regular(path,max_bytes):
    path=Path(path);before=safe_regular(path,max_bytes);h=hashlib.sha256();total=0
    fd=os.open(path,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_NONBLOCK',0))
    try:
        require(same_stat(before,os.fstat(fd)),'file_changed')
        while True:
            b=os.read(fd,1024*1024)
            if not b:break
            total+=len(b);require(total<=before.st_size,'file_size_changed');h.update(b)
        require(total==before.st_size and same_stat(before,os.fstat(fd)) and same_stat(before,safe_regular(path,max_bytes)),'file_changed')
    finally:os.close(fd)
    return h.hexdigest(),total

def signed_packages(root,releases,wanted):
    helper=Path('/usr/lib/apt/apt-helper');require(helper.is_file(),'apt_helper_missing')
    rows=[];matches={k:[] for k in wanted};seen=set();total=0;compressed_total=0
    map_path=root/'indexes.tsv';before_map=safe_regular(map_path,32768);mt=map_path.read_bytes()
    require(same_stat(before_map,safe_regular(map_path,32768)),'index_map_changed')
    mapping=parse_index_map(mt.decode('utf-8','strict'),releases)
    for suite,meta,name in mapping:
        seen.add((suite,meta));p=root/'indexes'/name
        before=safe_regular(p,256*1024**2);compressed_sha,compressed_size=hash_regular(p,256*1024**2);compressed_total+=compressed_size
        require(compressed_total<=512*1024**2,'compressed_index_total')
        expect_sha,expect_size=releases[suite][meta];require(0<expect_size<=512*1024**2,'index_expansion');total+=expect_size;require(total<=1536*1024**2,'index_total_expansion')
        h=hashlib.sha256();count=0
        with tempfile.TemporaryFile(dir=root) as tmp:
            proc=subprocess.Popen(['/usr/bin/unshare','--net','--','/usr/sbin/runuser','-u','_apt','--',str(helper),'cat-file',str(p)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
            cap=selectors.DefaultSelector();cap.register(proc.stdout,selectors.EVENT_READ);deadline=time.monotonic()+90
            try:
                while True:
                    left=deadline-time.monotonic();require(left>0,'index_decode_timeout')
                    if not cap.select(min(left,.2)):continue
                    b=os.read(proc.stdout.fileno(),1024*1024)
                    if not b:break
                    count+=len(b);require(count<=expect_size,'index_expansion');h.update(b);tmp.write(b)
                require(proc.wait(timeout=10)==0 and count==expect_size and h.hexdigest()==expect_sha,'signed_index_bytes')
            finally:
                cap.close();proc.stdout.close()
                if proc.poll() is None:proc.kill();proc.wait(timeout=5)
            tmp.seek(0);stanza=bytearray()
            def inspect_stanza(blob):
                if not blob:return
                parsed=stanzas(bytes(blob).decode('utf-8','strict'));require(len(parsed)==1,'index_stanza');x=parsed[0];key=(x.get('Package'),x.get('Version'),x.get('Architecture'))
                if key in matches:
                    require(len(matches[key])<12,'too_many_index_matches')
                    matches[key].append({'suite':suite,'meta':meta,'index_sha256':expect_sha,'stanza_sha256':hashlib.sha256(blob).hexdigest(),'sha256':x.get('SHA256'),'size':x.get('Size'),'filename':x.get('Filename'),'installed_size':x.get('Installed-Size')})
            while True:
                raw=tmp.readline(256*1024+1)
                if not raw:break
                require(len(raw)<=256*1024,'index_line_limit')
                if raw in (b'\n',b'\r\n'):
                    inspect_stanza(stanza);stanza.clear()
                else:
                    stanza.extend(raw);require(len(stanza)<=1024*1024,'index_stanza_limit')
            inspect_stanza(stanza)
        require(same_stat(before,safe_regular(p,256*1024**2)) and hash_regular(p,256*1024**2)==(compressed_sha,compressed_size),'compressed_index_changed')
        rows.append({'suite':suite,'meta':meta,'compressed_sha256':compressed_sha,'uncompressed_sha256':expect_sha,'uncompressed_bytes':expect_size})
    require(seen=={(s,m) for s,idx in releases.items() for m in idx} and {p.name for p in (root/'indexes').iterdir()}=={r[2] for r in mapping},'index_inventory')
    require(same_stat(before_map,safe_regular(map_path,32768)) and hash_regular(map_path,32768)[0]==hashlib.sha256(mt).hexdigest(),'index_map_changed')
    return rows,matches

def derive_pins(matches,historical_raw):
    expected=load_historical(historical_raw)
    observed={(r['package'],r['version'],r['arch']):tuple(r['suite'].split('/')) for r in json.loads(historical_raw)['packages']}
    wanted={(n,v,a) for n,(v,a) in expected.items()}
    require(set(matches)==wanted and set(observed)==wanted,'signed_wanted_set')
    pins=[];total=0;gross=0;digests=set()
    for key in sorted(wanted):
        found=matches[key];require(type(found) is list and 0<len(found)<=12,'signed_package_missing')
        by_index=set();facts=set();selected=None
        for r in found:
            require(set(r)=={'suite','meta','index_sha256','stanza_sha256','sha256','size','filename','installed_size'},'signed_record_shape')
            suite=r['suite'];meta=r['meta'];component=meta.split('/')[0] if isinstance(meta,str) else ''
            require(suite in SUITES and isinstance(meta,str) and re.fullmatch(r'(main|universe|restricted|multiverse)/binary-amd64/Packages',meta) and (suite,meta) not in by_index,'signed_record_index');by_index.add((suite,meta))
            require(all(isinstance(r[k],str) and re.fullmatch(r'[a-f0-9]{64}',r[k]) for k in ('index_sha256','stanza_sha256','sha256')),'signed_record_hash')
            require(isinstance(r['size'],str) and re.fullmatch(r'[1-9][0-9]{0,9}',r['size']) and isinstance(r['installed_size'],str) and re.fullmatch(r'(?:0|[1-9][0-9]{0,9})',r['installed_size']),'signed_record_size')
            require(canonical_pool_path(r['filename']) and r['filename'].split('/')[1]==component,'signed_pool_path')
            facts.add((r['sha256'],int(r['size']),int(r['installed_size'])))
            if (suite,component)==observed[key]:selected=r
        require(selected is not None and len(facts)==1,'historical_origin_missing_or_digest_conflict')
        h,size,installed=next(iter(facts));require(h not in digests,'duplicate_archive_digest');digests.add(h)
        total+=size;gross+=installed*1024;require(total<=MAX_DEB and gross<=MAX_INSTALLED_GROSS,'archive_or_installed_budget')
        n,v,a=key
        pins.append({'package':n,'version':v,'architecture':a,'sha256':h,'bytes':size,'installed_kib':installed,
                     'historical_suite':selected['suite'],'historical_component':observed[key][1], 'filename':selected['filename'],
                     'signed_indexes':sorted(found,key=lambda r:(r['suite'],r['meta']))})
    require(len(pins)==263,'archive_pin_count')
    return {'schema':'ec05-runtime-pins-v1','snapshot':SNAPSHOT,'historical_download_observations_sha256':PIN,'archives_bytes':total,'gross_installed_kib':gross//1024,'packages':pins}

def derive_index_lock(root,keyring,historical_raw,expected_keyring_sha256,receipt,expected_controller):
    expected=load_historical(historical_raw)
    wanted={(n,v,a) for n,(v,a) in expected.items()}
    require(type(expected_controller) is dict and expected_controller.get('keyring_sha256')==expected_keyring_sha256 and expected_controller.get('expected_signer_fingerprints')==list(UBUNTU_SIGNERS),'controller_signer_binding')
    keyring=Path(keyring);require(keyring==Path('/usr/share/keyrings/ubuntu-archive-keyring.gpg'),'keyring_path')
    ks=safe_regular(keyring,2*1024**2);require(ks.st_uid==0 and not ks.st_mode&0o022,'keyring_ownership')
    kh,kb=hash_regular(keyring,2*1024**2);require(kh==expected_keyring_sha256 and receipt.get('keyring',{}).get('bytes')==kb,'keyring_binding')
    root=Path(root);require(root.is_absolute() and root.resolve(strict=True)==root and root.is_dir(),'root_path')
    inrelease=sorted((root/'inrelease').iterdir());require(len(inrelease)==len(SUITES),'release_count')
    release_rows=[];signed_releases={};observed_transport_binding={}
    for path in inrelease:
        before=safe_regular(path,2*1024**2);raw=path.read_bytes();cleartext_envelope(raw)
        with tempfile.TemporaryDirectory() as temp:
            plain=Path(temp)/'verified-release'
            status_text=command(['/usr/bin/gpgv','--status-fd','1','--homedir',temp,'--keyring',str(keyring),'--output',str(plain),str(path)],limit=65536)
            signer=validsig_fingerprint(status_text)
            safe_regular(plain,2*1024**2);text=plain.read_bytes().decode('utf-8','strict')
        require(same_stat(before,safe_regular(path,2*1024**2)) and hashlib.sha256(raw).hexdigest()==hash_regular(path,2*1024**2)[0],'release_changed')
        suite,indexes=authenticated_release(text,datetime.datetime.now(datetime.timezone.utc))
        require(suite not in signed_releases and path.name==f'snapshot.ubuntu.com_ubuntu_{SNAPSHOT}_dists_{suite}_InRelease','release_binding')
        signed_releases[suite]=indexes
        fields=stanzas(text)[0]
        utc=lambda x:email.utils.parsedate_to_datetime(x).astimezone(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        observed_transport_binding[suite]={'raw_sha256':hashlib.sha256(raw).hexdigest(),'raw_bytes':len(raw),'cleartext_sha256':hashlib.sha256(text.encode()).hexdigest(),
                                           'signer_fingerprint':signer,'release_date':utc(fields['Date']),'valid_until':utc(fields['Valid-Until']) if 'Valid-Until' in fields else None}
        release_rows.append({'name':path.name,'suite':suite,'sha256':hashlib.sha256(raw).hexdigest(),'authenticated_cleartext_sha256':hashlib.sha256(text.encode()).hexdigest()})
    require(set(signed_releases)==set(SUITES),'release_suite_set')
    structure=validate_receipt(receipt,expected_controller,observed_transport_binding,datetime.datetime.now(datetime.timezone.utc))
    require(structure['status']=='structural_match_only','acquisition_binding')
    indexes,matched=signed_packages(root,signed_releases,wanted)
    require(hash_regular(keyring,2*1024**2)==(kh,kb),'keyring_changed')
    result=derive_pins(matched,historical_raw)
    result.update(keyring_sha256=expected_keyring_sha256,release=release_rows,indexes=indexes,acquisition_receipt_sha256=hashlib.sha256(json.dumps(receipt,sort_keys=True,separators=(',',':')).encode()).hexdigest(),acquisition_binding='structural_only',authority='none')
    return result

def verify_debs(debdir,pins):
    # The future trusted invocation must rederive the signed index lock and
    # compare predownload bytes, never accept pins from caller JSON alone.
    require(pins.get('schema')=='ec05-runtime-pins-v1' and pins.get('snapshot')==SNAPSHOT and len(pins.get('packages',[]))==263,'pins_shape')
    bysha={r['sha256']:r for r in pins['packages']};require(len(bysha)==263,'pins_duplicate')
    paths=sorted(Path(debdir).iterdir());require(len(paths)==263,'archive_count')
    rows=[];seen=set();total=0
    for path in paths:
        require(re.fullmatch(r'[A-Za-z0-9_+.%~-]+\.deb',path.name),'archive_name')
        before=safe_regular(path,MAX_DEB);h,size=hash_regular(path,MAX_DEB);total+=size
        require(total<=MAX_DEB and h in bysha and h not in seen and size==bysha[h]['bytes'],'archive_digest_size')
        pin=bysha[h]
        # Only parse metadata after digest and size match a signed pin.
        text=command(['/usr/bin/dpkg-deb','-f',str(path),'Package','Version','Architecture'],timeout=30,limit=65536)
        fields=stanzas(text);require(len(fields)==1 and set(fields[0])=={'Package','Version','Architecture'},'archive_metadata_shape')
        r=fields[0];require((r['Package'],r['Version'],r['Architecture'])==(pin['package'],pin['version'],pin['architecture']),'archive_metadata_mismatch')
        require(same_stat(before,safe_regular(path,MAX_DEB)) and hash_regular(path,MAX_DEB)==(h,size),'archive_changed')
        seen.add(h);rows.append({'name':path.name,'package':pin['package'],'version':pin['version'],'architecture':pin['architecture'],'sha256':h,'bytes':size})
    require(seen==set(bysha) and total==pins['archives_bytes'],'archive_inventory')
    return {'schema':'ec05-verified-archives-v1','snapshot':SNAPSHOT,'packages':rows,'total_bytes':total,'authority':'none','reader_executed':False}
