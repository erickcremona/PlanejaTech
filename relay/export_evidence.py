"""Allowlisted bounded diagnostic evidence export; never export home/config."""
from pathlib import Path
import os,re,stat,json,sys,hashlib
from guard import require
CASES={'aligned','delayed-visual','direct-positive','direct-negative','reader-silent','reader-global'}
TOP={'host.json','fixture-manifest.json','calibration-fixtures.json','progress.json','result.json','stop.json'}
CASE={'capture.pcm','audio-buffers.json','video-buffers.json','capture-state.json','classification.json','overlay-events.json','editor-setup.json','tip.png','focus-proof.json','focus-observations.json','capture-end-proof.json','cleanup.json','player-cleanup.json','late-callback-error.json'}
MAX=64*1024*1024
def allowed(name):
 p=Path(name).parts
 if name in ('pulse-verified.json','lab-identity-observed.json'):return 65536
 if len(p)==2 and p[0]=='observed' and p[1] in TOP:return 4*1024*1024
 if len(p)==3 and p[0]=='observed' and p[1]=='frames' and re.fullmatch(r'[a-f0-9]{64}\.rgb',p[2]):return 820*130*3
 if len(p)==3 and p[0]=='observed' and p[1] in CASES and p[2] in CASE:return 2_500_000 if p[2]=='capture.pcm' else 4*1024*1024
 return 0
def verify_lab_proof(v):
 require(v=={'uid':59001,'gid':59001,'supplementary_groups':[],'capability_sets_zero':True,'no_new_privileges':True,'authority':'none','payload_readonly_verified':True,'payload_files':19},'dedicated_lab_identity_proof_missing_or_invalid')
 return True
def export(src,dest,rc):
 require(dest.parent.is_dir() and not dest.exists(),'export_destination')
 dest.mkdir(mode=0o700);total=0;rows=[]
 for p in sorted(src.rglob('*')):
  st=p.lstat()
  require(not stat.S_ISLNK(st.st_mode),'evidence_symlink')
  if p.is_dir():continue
  require(stat.S_ISREG(st.st_mode) and st.st_nlink==1,'evidence_nonregular')
  rel=p.relative_to(src).as_posix();cap=allowed(rel)
  if not cap:continue # raw LO log and temp/config are not included
  require(0<st.st_size<=cap and total+st.st_size<=MAX-65536,'evidence_size')
  with p.open('rb') as f:b=f.read(cap+1)
  require(len(b)==st.st_size and p.stat().st_ino==st.st_ino,'evidence_changed')
  if rel.endswith('.rgb'):require(len(b)==cap and hashlib.sha256(b).hexdigest()==p.stem,'rgb_digest')
  if rel.endswith('.json'):json.loads(b)
  q=dest/rel;q.parent.mkdir(parents=True,exist_ok=True);q.write_bytes(b)
  total+=len(b);rows.append({'path':rel,'size':len(b),'sha256':hashlib.sha256(b).hexdigest()})
 require(len(rows)<=500,'evidence_file_limit')
 # No success based on process exit alone. Preserve incomplete/missing as block.
 result=dest/'observed/result.json'
 if rc==0:
  proof=dest/'lab-identity-observed.json';require(proof.is_file(),'dedicated_lab_identity_proof_missing')
  verify_lab_proof(json.loads(proof.read_bytes()))
 numeric=False
 if result.exists():
  v=json.loads(result.read_bytes());numeric=v.get('review_status')=='all_numeric_controls_satisfied' and v.get('authority')=='none' and v.get('gate_effect')=='none' and v.get('evidence_status')=='not_verified'
 status={'status':'numeric_candidate_only' if rc==0 and numeric else 'blocked_or_inconclusive','reader_exit':rc,'authority':'none','evidence_status':'not_verified','gate_effect':'none','files':rows,'bytes':total}
 (dest/'export-manifest.json').write_text(json.dumps(status,sort_keys=True)+'\n')
 require(rc!=0 or numeric,'reader_result_missing_or_invalid')
if __name__=='__main__':export(Path(sys.argv[1]),Path(sys.argv[2]),int(sys.argv[3]))
