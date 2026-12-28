"""Prospective namespace-local account, no host account mutation.
Pure parsing/tests only unless explicit runtime command is invoked.
"""
import os,json,sys,re,stat
from pathlib import Path
from guard import require
UID=GID=59001
NAME='ec05-lab'
HOME='/tmp/ec05-lab/home'
MAX=2*1024*1024
def records(text,count,kind):
 require(type(text) is str and 0<len(text.encode())<=MAX and '\x00' not in text,'identity_database_bound')
 rows=[];names=set()
 for line in text.splitlines():
  parts=line.split(':')
  require(len(parts)==count and re.fullmatch('[a-zA-Z_][a-zA-Z0-9_.-]*[$]?',parts[0]) is not None and parts[0] not in names,'identity_database_format:'+kind)
  names.add(parts[0]);require(re.fullmatch('[0-9]+',parts[2]) is not None and 0<=int(parts[2])<=2**31-1,'identity_id')
  if kind=='passwd':require(re.fullmatch('[0-9]+',parts[3]) is not None and 0<=int(parts[3])<=2**31-1,'identity_primary_group')
  rows.append(parts)
 require(len(rows)<=8192,'identity_database_count');return rows
def build_databases(passwd,group,runner_uid,runner_gid):
 p=records(passwd,7,'passwd');g=records(group,4,'group')
 require(type(runner_uid) is int and type(runner_gid) is int and 1000<=runner_uid<65534 and 1000<=runner_gid<65534 and runner_uid!=UID and runner_gid!=GID,'distinct_runner_identity')
 require(not any(r[0]==NAME or int(r[2])==UID or int(r[3])==GID for r in p) and not any(r[0]==NAME or int(r[2])==GID or NAME in r[3].split(',') for r in g),'lab_account_already_present')
 require(any(r[0]=='root' and int(r[2])==0 and int(r[3])==0 for r in p) and any(r[0]=='root' and int(r[2])==0 for r in g),'system_root_accounts_missing')
 # System accounts only; exclude all existing human/runner identities and
 # supplementary group membership of excluded usernames. No shadow secrets.
 p=[r for r in p if int(r[2])<1000 or int(r[2])==65534]
 names={r[0] for r in p}
 g=[[r[0], 'x', r[2], ','.join(n for n in r[3].split(',') if n in names)] for r in g if int(r[2])<1000 or int(r[2])==65534]
 p=[[r[0],'x',r[2],r[3],'',r[5],r[6]] for r in p]
 p.append([NAME,'x',str(UID),str(GID),'Dedicated fictional reader QA','/tmp/ec05-lab/home','/usr/sbin/nologin'])
 g.append([NAME,'x',str(GID),''])
 return ':'.join(p[0])+'\n'+'\n'.join(':'.join(r) for r in p[1:])+'\n','\n'.join(':'.join(r) for r in g)+'\n'
def process_ids(status):
 require(type(status) is str and len(status.encode())<=MAX,'proc_status_bound')
 out={}
 for k in ('Uid','Gid','Groups'):
  arr=re.findall(r'^'+k+r':\s*([0-9 \t]*)$',status,re.M)
  require(len(arr)==1,'proc_identity_fields')
  out[k]=[int(x) for x in arr[0].split()]
 require(len(out['Uid'])==len(out['Gid'])==4,'proc_identity_shape')
 return out
def unused_process_identity(statuses):
 for s in statuses:
  ids=process_ids(s)
  require(UID not in ids['Uid'] and GID not in ids['Gid'] and GID not in ids['Groups'],'lab_id_in_use')
 return True
def validate_privilege(status,uid,gid,groups):
 require(uid==UID and gid==GID and groups==[],'lab_uid_gid_or_extra_groups')
 ids=process_ids(status)
 require(ids['Uid']==[UID]*4 and ids['Gid']==[GID]*4 and not ids['Groups'],'lab_process_identity')
 for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb'):
  v=re.findall(r'^'+k+r':\s*([0-9a-fA-F]+)$',status,re.M)
  require(len(v)==1 and int(v[0],16)==0,'lab_capability_not_dropped')
 require(re.findall(r'^NoNewPrivs:\s*([01])$',status,re.M)==['1'],'lab_no_new_privileges_missing')
 return {'uid':uid,'gid':gid,'supplementary_groups':[],'capability_sets_zero':True,'no_new_privileges':True,'authority':'none'}
PAYLOAD_FILES={'pulse_contract.py','guard.py','lab_identity.py','export_evidence.py','lab-user.sh'} | {
 'wrapper/'+n for n in ('WRAPPER-SHA256SUMS','analyzer.py','capture_contract.py','ec05-calibration-fixtures.py','expected-fixture-manifest.json',
 'fixture.py','global-template.pptx','historical-noise-line.js','observation_contract.py','perSlide.pptx','run_capture.py','test_contract.py','test_fixture.py','test_observation.py')}
MODE_KEYS={'uid','gid','mode','regular','directory','links','readable','writable','traversable'}
def validate_payload_mode(entries):
 require(type(entries) is dict and set(entries)==PAYLOAD_FILES|{'.','wrapper'},'payload_exact_inventory')
 for name,row in entries.items():
  require(type(row) is dict and set(row)==MODE_KEYS and row['uid']==row['gid']==0 and row['readable'] is True and row['writable'] is False,'payload_effective_access_or_owner')
  if name in PAYLOAD_FILES:
   require(row['regular'] is True and row['directory'] is False and row['mode']==0o444 and row['links']==1 and row['traversable'] is False,'payload_file_readonly_mode')
  else:
   require(row['directory'] is True and row['regular'] is False and row['mode']==(0o755 if name=='.' else 0o555) and row['traversable'] is True,'payload_directory_traversal')
 return {'payload_readonly_verified':True,'payload_files':len(PAYLOAD_FILES)}
def observe_payload(path):
 require(os.geteuid()==UID and os.getegid()==GID and path==Path('/tmp/ec05-payload'),'payload_observer_identity')
 entries={}
 # Fixed depth expected; reject unexpected symlink, file, directory or extra
 # entry without recursive traversal of an untrusted arbitrary path.
 seen=[path,*path.iterdir()]
 wrapper=path/'wrapper';req=wrapper.lstat();require(stat.S_ISDIR(req.st_mode),'payload_wrapper_directory')
 seen.extend(wrapper.iterdir());require(len(seen)==len(PAYLOAD_FILES)+2,'payload_exact_inventory')
 for p in seen:
  st=p.lstat();name='.' if p==path else p.relative_to(path).as_posix()
  entries[name]={'uid':st.st_uid,'gid':st.st_gid,'mode':stat.S_IMODE(st.st_mode),'regular':stat.S_ISREG(st.st_mode),'directory':stat.S_ISDIR(st.st_mode),'links':st.st_nlink,
   'readable':os.access(p,os.R_OK,effective_ids=True),'writable':os.access(p,os.W_OK,effective_ids=True),'traversable':os.access(p,os.X_OK,effective_ids=True)}
 return validate_payload_mode(entries)
def host_check(runner_uid,runner_gid,dest):
 require(os.geteuid()==0,'identity_host_check_scope')
 build_databases(Path('/etc/passwd').read_text(),Path('/etc/group').read_text(),runner_uid,runner_gid)
 count=0
 for p in Path('/proc').iterdir():
  if not p.name.isdecimal():continue
  count+=1;require(count<=8192,'proc_inventory_bound')
  try:s=(p/'status').read_text()
  except (FileNotFoundError,ProcessLookupError):continue
  unused_process_identity([s])
 require(count>0 and not dest.exists(),'identity_host_check_output')
 dest.write_text(json.dumps({'candidate_uid':UID,'candidate_gid':GID,'local_accounts_absent':True,'process_uid_gid_absent_at_check':True,'runner_uid_distinct':True,'process_entries_checked':count,'absolute_filesystem_inaccessibility_claim':False,'authority':'none'},sort_keys=True)+'\n')
def create(runner_uid,runner_gid,dest):
 require(os.geteuid()==0 and not dest.exists(),'lab_identity_create_scope')
 p,g=build_databases(Path('/etc/passwd').read_text(),Path('/etc/group').read_text(),runner_uid,runner_gid)
 dest.mkdir(mode=0o700)
 (dest/'passwd').write_text(p);(dest/'group').write_text(g)
 (dest/'nsswitch.conf').write_text('passwd: files\ngroup: files\nshadow: files\ngshadow: files\nhosts: files\nnetworks: files\nprotocols: files\nservices: files\n')
 for f in dest.iterdir():f.chmod(0o444)
if __name__=='__main__':
 mode=sys.argv[1]
 if mode in ('host-check','create'):
  require(len(sys.argv)==5,'identity_args')
  (host_check if mode=='host-check' else create)(int(sys.argv[2]),int(sys.argv[3]),Path(sys.argv[4]))
 elif mode=='verify':
  require(len(sys.argv)==3,'identity_verify_args')
  dest=Path(sys.argv[2]);require(not dest.exists(),'identity_observation_existing')
  proof=validate_privilege(Path('/proc/self/status').read_text(),os.getuid(),os.getgid(),os.getgroups())
  proof.update(observe_payload(Path('/tmp/ec05-payload')))
  require(os.path.expanduser('~')==HOME and not Path(HOME).exists(),'lab_home_not_fresh')
  dest.write_text(json.dumps(proof,sort_keys=True)+'\n')
 else:raise ValueError('identity_mode')
