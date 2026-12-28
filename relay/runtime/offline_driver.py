"""Future disposable VM only. No action on import; direct-IP namespace check,
not a claim against communication through shared host IPC."""
import os,sys,json,re,hashlib
from pathlib import Path
from signed_index_lock import hash_regular,MAX_DEB,safe_regular,command
from package_preflight import need as require
def verify_namespace(env):
 require(os.readlink('/proc/self/ns/net')!=env['EC05_HOST_NETNS'],'namespace_not_distinct')
 interfaces={line.split(':',1)[0].strip() for line in Path('/proc/self/net/dev').read_text().splitlines()[2:] if ':' in line}
 require(interfaces=={'lo'},'non_loopback_interface')
 for line in Path('/proc/self/net/route').read_text().splitlines()[1:]:
  require(not line.strip() or line.split()[0]=='lo','non_loopback_ipv4_route')
 for line in Path('/proc/self/net/ipv6_route').read_text().splitlines():
  require(not line.strip() or line.split()[-1]=='lo','non_loopback_ipv6_route')
def verify_paths(paths,env):
 root=Path(env['EC05_DEB_DIR']);lock=Path(env['EC05_ARCHIVE_LOCK'])
 require(root.is_absolute() and root.resolve(strict=True)==root and root.is_dir(),'archive_root')
 safe_regular(lock,2*1024**2);raw=lock.read_bytes();require(hashlib.sha256(raw).hexdigest()==env['EC05_ARCHIVE_LOCK_SHA256'] and hash_regular(lock,2*1024**2)[0]==env['EC05_ARCHIVE_LOCK_SHA256'],'archive_lock_changed');rows=json.loads(raw)['packages']
 require(type(rows) is list and len(rows)==263 and len(paths)==263,'archive_count')
 expected={r['name']:r for r in rows};require(len(expected)==263,'archive_name_duplicate')
 got=set()
 for path in paths:
  p=Path(path);require(p.parent==root and str(p)==path and p.name in expected and p.name not in got,'archive_scope')
  r=expected[p.name];require(hash_regular(p,MAX_DEB)==(r['sha256'],r['bytes']),'archive_digest')
  got.add(p.name)
 require(got==set(expected),'archive_missing')
def main(argv):
 require(os.geteuid()==0 and len(argv)==264 and argv[0] in {'simulate','install'},'offline_driver_scope')
 verify_namespace(os.environ);verify_paths(argv[1:],os.environ)
 cfg=Path(os.environ['APT_CONFIG']);require(hash_regular(cfg,65536)[0]==os.environ['EC05_APT_CONFIG_SHA256'],'offline_config_changed')
 inventory=command(['/usr/bin/dpkg-query','-W','-f=${Package}\\t${Architecture}\\t${Version}\\t${db:Status-Abbrev}\\n'],timeout=30,limit=2*1024**2)
 require(hashlib.sha256(inventory.encode()).hexdigest()==os.environ['EC05_INVENTORY_SHA256'],'offline_inventory_drift')
 common=['/usr/bin/apt-get','--no-download','--no-remove','--no-install-recommends']
 if argv[0]=='simulate':common.append('-s')
 else:common.append('-y')
 # Remove controller-only fields before the actual Apt exec.
 env={k:v for k,v in os.environ.items() if k in {'PATH','HOME','TMPDIR','LC_ALL','DEBIAN_FRONTEND','APT_CONFIG'}}
 os.execve(common[0],common+['install',*argv[1:]],env)
if __name__=='__main__':main(sys.argv[1:])
