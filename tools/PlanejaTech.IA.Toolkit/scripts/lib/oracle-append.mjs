import {existsSync,readFileSync} from 'node:fs';
import {contained} from './paths.mjs';
import {fingerprint,owns} from './candidate.mjs';

// Historical baseline remains immutable. An append journal is committed by
// exactly one revision event, and its prior oracle manifest is reconcilable.
export function verifyOracleAppend(repo,state,{allowPending=false}={}){
 const path=contained(repo,'qa-artifacts/loops/'+state.id+'/oracle-append.json');
 const events=(state.events??[]).filter(e=>e.type==='oracles_frozen');
 if(events.length>1)throw Error('histórico de oráculos anexados inválido');
 if(!events.length){
  if(existsSync(path)&&!allowPending)throw Error('congelamento de oráculos pendente; retome loop-freeze-oracles na mesma revisão');
  return;
 }
 if(!existsSync(path))throw Error('registro histórico de oráculos anexados ausente');
 const bytes=readFileSync(path),manifest=JSON.parse(bytes.toString('utf8')),event=events[0];
 if(fingerprint(bytes)!==event.oracle_append_sha256||manifest.id!==state.id||manifest.prior_revision+1!==event.revision||manifest.baseline_sha256!==fingerprint(state.baseline_files)||manifest.new_oracles?.length!==event.oracle_append_count||!Array.isArray(manifest.new_oracles)||!manifest.new_oracles.length)throw Error('registro histórico de oráculos anexados divergente');
 const newPaths=new Set(manifest.new_oracles.map(f=>f.path));
 if(newPaths.size!==manifest.new_oracles.length||manifest.new_oracles.some(f=>!state.delegation.evidence_required.includes(f.path)||!owns(state.ownership.write,f.path)||state.baseline_files.some(b=>b.path===f.path)||state.oracle_files.filter(o=>o.path===f.path&&o.sha256===f.sha256).length!==1))throw Error('oráculo anexado não corresponde a novo teste aprovado');
 if(manifest.prior_oracle_sha256!==fingerprint(state.oracle_files.filter(f=>!newPaths.has(f.path))))throw Error('manifesto anterior de oráculos alterado');
}
