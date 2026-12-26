import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const [repo,out]=process.argv.slice(2);
const url='https://dl.google.com/dl/android/maven2/androidx/webkit/webkit/1.18.0/webkit-1.18.0.aar';
const digest='f15a0bd7d51f4bb8dffdd3a2cf5829f9a7de9ad4ba2682fa85d619032050581f';
let status={request:'exact_official_aar_only',url,status:'unavailable'};
try {
 if(process.env.GITHUB_TOKEN||process.env.GH_TOKEN)throw Error('credential_environment');
 const lib=await import(pathToFileURL(path.join(repo,'tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs')));
 const r=await lib.httpsRequest(url);
 status.http_status=r.status;
 if(r.status!==200) throw Error('http_status');
 const actual=createHash('sha256').update(r.body).digest('hex');
 status.bytes=r.body.length;status.sha256=actual;
 if(r.body.length!==295710||actual!==digest)throw Error('byte_binding_mismatch');
 fs.writeFileSync(path.join(out,'artifact.aar'),r.body,{flag:'wx',mode:0o600});
 status.status='exact_bytes_verified';
} catch(e) {
 const msg=String(e?.message??'');
 status.reason=['credential_environment','http_status','byte_binding_mismatch'].includes(msg)?msg:msg.startsWith('Proxy')?'proxy_blocked':msg.startsWith('Falha de DNS')?'dns_failed':msg.startsWith('Consulta HTTPS')?'https_failed':'retrieval_failed';
}
fs.writeFileSync(path.join(out,'retrieval.json'),JSON.stringify(status)+'\n',{flag:'wx',mode:0o600});
if(status.status!=='exact_bytes_verified') process.exitCode=2;
