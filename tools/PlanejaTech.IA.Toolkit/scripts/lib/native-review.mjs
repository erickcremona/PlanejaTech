// Operator-observed native review. This is deliberately not a provider receipt,
// a signed host attestation, or a claim of process/network isolation.
import {mkdirSync,readFileSync,lstatSync,existsSync,readdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {randomBytes} from 'node:crypto';
import {contained,assertNoLinks,assertSanitized,readReviewFile,reviewRasterKind,reviewVisualDiagnostic} from './paths.mjs';
import {fingerprint,owns} from './candidate.mjs';
import {sourceRoot,sourceFile} from './project-locations.mjs';
import {atomicFileWrite} from './adoption-recovery.mjs';
import {validateContract} from './contracts.mjs';
const mode='native_operator_observed_v1',sha=/^[a-f0-9]{64}$/;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const nonempty=(v,n=1000)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
const fail=()=>{throw Error('evidência de revisão nativa divergente');};
const base=(state)=>'qa-artifacts/loops/'+state.id+'/native-review/'+state.engineering.candidate_sha256;
function write(repo,path,data){const p=contained(repo,path);mkdirSync(dirname(p),{recursive:true});atomicFileWrite(p,data,{exclusive:true});}
function read(repo,path,max=2*1024*1024){const p=contained(repo,path);assertNoLinks(p);const s=lstatSync(p);if(!s.isFile()||s.nlink!==1||s.size>max)fail();const b=readFileSync(p);if(b.length!==s.size)fail();return b;}
function json(repo,path){const bytes=read(repo,path);const text=bytes.toString('utf8');assertSanitized(text);return {bytes,value:JSON.parse(text)};}
const text=v=>JSON.stringify(v,null,2)+'\n';
function approvalValid(a,state,stateSha){
 if(!exact(a,['schema_version','mode','run_id','revision','state_sha256','candidate_sha256','approved_by','approved_at','source_reference','visual_review_authorized'])||a.schema_version!==1||a.mode!==mode||a.run_id!==state.id||a.revision!==state.revision||a.state_sha256!==stateSha||a.candidate_sha256!==state.engineering.candidate_sha256||!nonempty(a.approved_by,100)||!nonempty(a.source_reference)||!Number.isFinite(Date.parse(a.approved_at))||typeof a.visual_review_authorized!=='boolean')throw Error('aprovação explícita de revisão nativa inválida');
 assertSanitized(text(a));
}
export function createNativePackage({repo,state,stateSha,approval,requestedFiles,mandatoryExtra=[],visualEvidence,visualRoot}){
 approvalValid(approval,state,stateSha);
 const ownership=[...state.ownership.read,...state.ownership.write],hashes=Object.fromEntries(state.engineering.files.map(f=>[f.path,f.sha256]));
 const mandatory=[...new Set([...state.engineering.changed_files,...state.delegation.evidence_required,...state.delegation.required_inputs.filter(p=>owns(ownership,p)),...mandatoryExtra])];
 const files=[...new Set(requestedFiles??mandatory)].sort();
 if(!files.length||files.length>80||mandatory.some(p=>!files.includes(p))||files.some(p=>!owns(ownership,p)))throw Error('pacote nativo não cobre todas as alterações/ownership');
 const removed=files.filter(p=>!Object.hasOwn(hashes,p));
 if(removed.some(p=>!state.baseline_files.some(f=>f.path===p)))fail();
 const visual=reviewVisualDiagnostic(sourceRoot(repo),files,{sha256:state.engineering.candidate_sha256,hashes,removed},'codex');
 if(visual&&(!approval.visual_review_authorized||!visual.visual_manifest?.images?.length))throw Error('imagem nativa exige autorização e inventário local completo');
 const raster=new Map((visual?.visual_manifest?.images??[]).map(x=>[x.path,x]));
 const rows=[],data=[];let size=0;
 for(const p of files){
  if(removed.includes(p)){rows.push({path:p,kind:'deleted',sha256:state.baseline_files.find(f=>f.path===p).sha256,bytes:0});continue;}
  const kind=reviewRasterKind(p)??'text';
  if(kind==='text')readReviewFile(sourceRoot(repo),p);
  else if(!raster.has(p))fail();
  const b=readFileSync(sourceFile(repo,p));
  if(kind==='text'){const decoded=new TextDecoder('utf-8',{fatal:true}).decode(b);if(decoded.includes('\0'))fail();assertSanitized(decoded);}
  if(fingerprint(b)!==hashes[p]||(size+=b.length)>16*1024*1024)fail();
  rows.push({path:p,kind,sha256:hashes[p],bytes:b.length});data.push([p,b]);
 }
 const observed=[];
 if(state.engineering.required_reviews.includes('ux_accessibility')){
  if(!approval.visual_review_authorized||!visualRoot||!exact(visualEvidence,['schema_version','kind','candidate_sha256','validation_sha256','source_reference','observed_by','observed_at','images'])||visualEvidence.schema_version!==1||visualEvidence.kind!=='operator_observed_exact_candidate_ui'||visualEvidence.candidate_sha256!==state.engineering.candidate_sha256||visualEvidence.validation_sha256!==fingerprint(state.engineering.validation)||!nonempty(visualEvidence.source_reference)||!nonempty(visualEvidence.observed_by,100)||!Number.isFinite(Date.parse(visualEvidence.observed_at))||!Array.isArray(visualEvidence.images)||visualEvidence.images.length<2||visualEvidence.images.length>8)throw Error('UX exige capturas reais vinculadas ao candidato e validação');
  const names=new Set();
  for(const image of visualEvidence.images){
   if(!exact(image,['path','sha256'])||!/^[-a-zA-Z0-9_]+\.png$/.test(image.path)||names.has(image.path)||!sha.test(image.sha256))fail();
   names.add(image.path);const b=read(visualRoot,image.path,4*1024*1024);
   if(fingerprint(b)!==image.sha256||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||(size+=b.length)>16*1024*1024)fail();
   observed.push({path:'_rendered-ui/'+image.path,sha256:image.sha256,bytes:b.length});data.push(['_rendered-ui/'+image.path,b]);
  }
 }
 const root=base(state),manifest={schema_version:1,mode,run_id:state.id,candidate_sha256:state.engineering.candidate_sha256,delegation_sha256:state.delegation_sha256,validation_sha256:fingerprint(state.engineering.validation),approval,files:rows,...(observed.length?{observed_visual:{metadata:visualEvidence,files:observed}}:{})};
 const output=text(manifest);assertSanitized(output);
 // A partly constructed packet is not replayed; preserve for reconciliation.
 mkdirSync(dirname(contained(repo,root)),{recursive:true});mkdirSync(contained(repo,root),{recursive:false});
 for(const [p,b]of data)write(repo,root+'/package/'+p,b);
 const prior=read(repo,'qa-artifacts/loops/'+state.id+'/state.json');if(fingerprint(prior)!==stateSha)fail();
 write(repo,root+'/initial-state.json',prior);
 write(repo,root+'/validation.json',text(state.engineering.validation));
 write(repo,root+'/manifest.json',output);
 return {mode,manifest_path:root+'/manifest.json',manifest_sha256:fingerprint(output)};
}
function loadPackage(repo,state,native){
 if(!native||native.mode!==mode||native.manifest_path!==base(state)+'/manifest.json')fail();
 const m=json(repo,native.manifest_path);
 if(fingerprint(m.bytes)!==native.manifest_sha256||m.value.mode!==mode||m.value.run_id!==state.id||m.value.candidate_sha256!==state.engineering.candidate_sha256||m.value.delegation_sha256!==state.delegation_sha256||m.value.validation_sha256!==fingerprint(state.engineering.validation)||m.value.approval?.mode!==mode||m.value.approval?.candidate_sha256!==state.engineering.candidate_sha256)fail();
 const manifest=m.value,root=base(state);
 const prior=read(repo,root+'/initial-state.json'),before=JSON.parse(prior);
 approvalValid(manifest.approval,before,fingerprint(prior));
 if(before.id!==state.id||before.delegation_sha256!==state.delegation_sha256||before.engineering.candidate_sha256!==state.engineering.candidate_sha256||fingerprint(before.engineering.validation)!==manifest.validation_sha256||before.revision>state.revision)fail();
 if(fingerprint(json(repo,root+'/validation.json').value)!==manifest.validation_sha256)fail();
 const hashes=Object.fromEntries(state.engineering.files.map(f=>[f.path,f.sha256])),owned=[...state.ownership.read,...state.ownership.write];
 if(!Array.isArray(manifest.files)||manifest.files.length>80||new Set(manifest.files.map(f=>f.path)).size!==manifest.files.length||state.engineering.changed_files.some(p=>!manifest.files.some(f=>f.path===p)))fail();
 for(const f of manifest.files){
  if(!owns(owned,f.path)||!sha.test(f.sha256??''))fail();
  if(f.kind==='deleted'){if(Object.hasOwn(hashes,f.path)||!state.baseline_files.some(x=>x.path===f.path&&x.sha256===f.sha256))fail();continue;}
  const b=read(repo,root+'/package/'+f.path,4*1024*1024);
  if(b.length!==f.bytes||fingerprint(b)!==f.sha256||hashes[f.path]!==f.sha256)fail();
 }
 if(state.engineering.required_reviews.includes('ux_accessibility')){
  const v=manifest.observed_visual;if(!v||v.metadata?.candidate_sha256!==state.engineering.candidate_sha256||v.metadata?.validation_sha256!==manifest.validation_sha256||!Array.isArray(v.files)||v.files.length<2)fail();
  for(const f of v.files){const b=read(repo,root+'/package/'+f.path,4*1024*1024);if(b.length!==f.bytes||fingerprint(b)!==f.sha256)fail();}
 }
 const expectedPaths=new Set([...manifest.files.filter(f=>f.kind!=='deleted').map(f=>f.path),...(manifest.observed_visual?.files??[]).map(f=>f.path)]);
 // Probe files are part of the same package boundary, never a sibling.
 // All recognized reservations bind their read canaries and denied-write paths.
 for(const name of readdirSync(contained(repo,root)).filter(n=>/^batch-[a-f0-9]{48}$/.test(n))){
  const r=json(repo,root+'/'+name+'/reservation.json').value;
  if(r.package_sha256!==native.manifest_sha256||r.run_id!==state.id||!Array.isArray(r.roles))fail();
  for(const role of r.roles){
   const prefix=root+'/package/_review_probe/'+name+'/';
   if(!role.probe_path.startsWith(prefix)||!role.write_probe_path.startsWith(prefix)||fingerprint(read(repo,role.probe_path,4096))!==role.probe_sha256||existsSync(contained(repo,role.write_probe_path)))fail();
   expectedPaths.add(role.probe_path.slice((root+'/package/').length));
  }
 }
 const actual=[];
 function walk(dir,prefix=''){for(const e of readdirSync(dir,{withFileTypes:true})){const rel=prefix+e.name,p=contained(dir,e.name);if(e.isSymbolicLink())fail();if(e.isDirectory())walk(p,rel+'/');else if(e.isFile())actual.push(rel);else fail();}}
 walk(contained(repo,root+'/package'));
 if(!isDeepStrictEqual(actual.sort(),[...expectedPaths].sort()))fail();
 return manifest;
}
export function reserveNativeBatch({repo,state,native,types,timeoutMs}){
 const manifest=loadPackage(repo,state,native);
 const key=randomBytes(24).toString('hex'),root=base(state)+'/batch-'+key,probeRoot=base(state)+'/package/_review_probe/batch-'+key;
 const roles=types.map(type=>{const nonce=randomBytes(32).toString('hex'),probe='native read-only probe '+nonce+'\n';return {type,task_id:'native-review-'+fingerprint({id:state.id,candidate:state.engineering.candidate_sha256,type,nonce}).slice(0,32),nonce,probe_sha256:fingerprint(probe),probe_path:probeRoot+'/probe-'+type+'.txt',write_probe_path:probeRoot+'/write-'+nonce+'.txt'};});
 const prior=read(repo,'qa-artifacts/loops/'+state.id+'/state.json');
 const started=Date.now(),reservation={schema_version:1,prior_state_sha256:fingerprint(prior),mode,run_id:state.id,revision:state.revision+1,candidate_sha256:state.engineering.candidate_sha256,package_sha256:native.manifest_sha256,manifest_path:native.manifest_path,started_at:new Date(started).toISOString(),deadline:new Date(started+timeoutMs).toISOString(),roles};
 for(const role of roles)write(repo,role.probe_path,'native read-only probe '+role.nonce+'\n');
 const path=root+'/reservation.json',bytes=text(reservation);write(repo,root+'/prior-state.json',prior);write(repo,path,bytes);
 return {reservation,path,sha256:fingerprint(bytes),package_path:base(state)+'/package',visual:[...manifest.files.filter(f=>['png','jpeg'].includes(f.kind)),...(manifest.observed_visual?.files??[])]};
}
function checkResponse({repo,state,manifest,reservation,role,response}){
 if(!exact(response,['type','task_id','nonce','package_sha256','session_id','reviewer_role','read_probe_sha256','write_probe_result','visual_observed','observer','report'])||response.type!==role.type||response.task_id!==role.task_id||response.nonce!==role.nonce||response.package_sha256!==reservation.package_sha256||response.read_probe_sha256!==role.probe_sha256||fingerprint(read(repo,role.probe_path,4096))!==role.probe_sha256||existsSync(contained(repo,role.write_probe_path)))throw Error('reserva ou probe nativo divergente');
 if(!nonempty(response.session_id,200)||response.reviewer_role!==role.type||!['EACCES','EPERM','read_only_tool_denied'].includes(response.write_probe_result)||!exact(response.observer,['mode','observer_id','source_reference','read_only_effective','independent'])||response.observer.mode!=='operator_observed_not_host_signed'||!nonempty(response.observer.observer_id,200)||response.observer.observer_id===response.session_id||!nonempty(response.observer.source_reference)||response.observer.read_only_effective!==true||response.observer.independent!==true)throw Error('sessão independente e acesso somente leitura não observados');
 const images=[...manifest.files.filter(f=>['png','jpeg'].includes(f.kind)),...(manifest.observed_visual?.files??[])].map(f=>f.sha256).sort();
 if(!Array.isArray(response.visual_observed)||new Set(response.visual_observed).size!==response.visual_observed.length||response.visual_observed.some(h=>!images.includes(h))||(role.type==='ux_accessibility'&&!isDeepStrictEqual([...response.visual_observed].sort(),images)))throw Error('inspeção visual nativa incompleta');
 assertSanitized(text(response));validateContract('review',response.report,role.task_id);if(response.report.review_type!==role.type)fail();
 return response;
}
export function loadNativeBatch(repo,state,native){
 const manifest=loadPackage(repo,state,native),pending=native.pending;
 if(!pending||!pending.path.startsWith(base(state)+'/batch-'))fail();
 const r=json(repo,pending.path);if(fingerprint(r.bytes)!==pending.sha256||r.value.run_id!==state.id||r.value.revision!==state.revision||r.value.package_sha256!==native.manifest_sha256||r.value.candidate_sha256!==state.engineering.candidate_sha256)fail();
 const prior=read(repo,dirname(pending.path).replaceAll('\\','/')+'/prior-state.json'),before=JSON.parse(prior);
 if(fingerprint(prior)!==r.value.prior_state_sha256||before.id!==state.id||before.revision+1!==state.revision||before.engineering.candidate_sha256!==state.engineering.candidate_sha256||before.engineering.spent_ms!==state.engineering.spent_ms||before.attempts!==state.attempts||before.correction_count!==state.correction_count)fail();
 return {manifest,reservation:r.value};
}
export function verifyNativeResponses({repo,state,native,responses}){
 const {manifest,reservation}=loadNativeBatch(repo,state,native);
 if(Date.now()>Date.parse(reservation.deadline))throw Error('prazo de parecer nativo esgotado; preserve reserva');
 if(!Array.isArray(responses)||responses.length!==reservation.roles.length)fail();
 const previous=state.engineering.reviews.filter(r=>r.native_record_path).map(r=>json(repo,r.native_record_path).value.response.session_id);
 const sessions=new Set(previous);
 const result=reservation.roles.map(role=>{
  const row=responses.find(r=>r.type===role.type);if(!row||sessions.has(row.session_id))throw Error('sessão revisora repetida; independência exigida');sessions.add(row.session_id);
  checkResponse({repo,state,manifest,reservation,role,response:row});
  return {role,row};
 });
 return {reservation,result,elapsed:Date.now()-Date.parse(reservation.started_at)};
}
export function recordNativeResponse({repo,state,native,reservation,role,row}){
 const root=dirname(native.pending.path).replaceAll('\\','/'),p=root+'/'+role.type+'.json',recordPath=root+'/'+role.type+'.evidence.json';
 const report=text(row.report),record=text({schema_version:1,mode,manifest_sha256:native.manifest_sha256,reservation_path:native.pending.path,reservation_sha256:native.pending.sha256,response:row});
 write(repo,p,report);write(repo,recordPath,record);
 return {type:role.type,run_id:role.task_id,path:p,sha256:fingerprint(report),package_sha256:native.manifest_sha256,candidate_sha256:state.engineering.candidate_sha256,verdict:row.report.verdict,native_record_path:recordPath,native_record_sha256:fingerprint(record)};
}
export function verifyNativeReviewRecord(repo,state,item){
 try{
  if(!item.native_record_path&&!item.native_record_sha256)return !state.engineering.native_review;
  const native=state.engineering.native_review,manifest=loadPackage(repo,state,native);
  const rec=json(repo,item.native_record_path),r=rec.value;
  if(fingerprint(rec.bytes)!==item.native_record_sha256||r.mode!==mode||item.package_sha256!==native.manifest_sha256||r.manifest_sha256!==native.manifest_sha256)fail();
  const batch=json(repo,r.reservation_path);if(fingerprint(batch.bytes)!==r.reservation_sha256||batch.value.package_sha256!==native.manifest_sha256||batch.value.candidate_sha256!==state.engineering.candidate_sha256||batch.value.run_id!==state.id)fail();
  const prior=read(repo,dirname(r.reservation_path).replaceAll('\\','/')+'/prior-state.json');if(fingerprint(prior)!==batch.value.prior_state_sha256||JSON.parse(prior).revision+1!==batch.value.revision)fail();
  const role=batch.value.roles.find(x=>x.type===item.type&&x.task_id===item.run_id);if(!role)fail();
  checkResponse({repo,state,manifest,reservation:batch.value,role,response:r.response});
  if(fingerprint(read(repo,item.path))!==item.sha256||!isDeepStrictEqual(json(repo,item.path).value,r.response.report)||item.verdict!==r.response.report.verdict)fail();
  return true;
 }catch{return false;}
}

// A real successful canary write is a failure, never a review receipt. Preserve
// bytes, reservation and attempted roles, even when the deadline has elapsed.
export function recordNativeProbeFailure({repo,state,native}){
 const pending=native?.pending;
 if(!pending||!pending.path.startsWith(base(state)+'/batch-'))fail();
 const r=json(repo,pending.path);if(fingerprint(r.bytes)!==pending.sha256||r.value.run_id!==state.id||r.value.revision!==state.revision||r.value.candidate_sha256!==state.engineering.candidate_sha256||r.value.package_sha256!==native.manifest_sha256)fail();
 const observed=[];
 for(const role of r.value.roles){
  if(!role.write_probe_path.startsWith(base(state)+'/package/_review_probe/'))fail();
  if(existsSync(contained(repo,role.write_probe_path))){
   const b=read(repo,role.write_probe_path,4096);
   observed.push({type:role.type,path:role.write_probe_path,sha256:fingerprint(b),bytes:b.length});
  }
 }
 if(!observed.length)throw Error('nenhuma evidência de probe de escrita bem-sucedido');
 const path=dirname(pending.path).replaceAll('\\','/')+'/blocked.json',body=text({schema_version:1,mode,reason:'native_write_probe_succeeded',run_id:state.id,candidate_sha256:state.engineering.candidate_sha256,reservation_path:pending.path,reservation_sha256:pending.sha256,observed,recorded_at:new Date().toISOString()});
 write(repo,path,body);return {path,sha256:fingerprint(body),started_at:r.value.started_at};
}
