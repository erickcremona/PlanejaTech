import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const [repo,output]=process.argv.slice(2);
const BASE='https://dl.google.com/dl/android/maven2/androidx/webkit/webkit/1.18.0/webkit-1.18.0';
const COORD={group:'androidx.webkit',module:'webkit',version:'1.18.0'};
const ORIGINAL='cfe9a0f8ab5d0c1b2cd8dfc052b83da4025f8065179f91535bf806960e76fdd7';
const SUFFIXES=['.pom','.module',...['.pom','.module','.aar','-sources.jar'].flatMap(a=>['.sha256','.sha512','.sha1','.asc'].map(e=>a+e))];
const ACCESS_LIMIT=18, MAX_BODY=262144, MAX_REPORT=524288;
const hash=(b,alg='sha256')=>createHash(alg).update(b).digest('hex');
function require(x){if(!x)throw Error('metadata contract blocked');}
function safe(s,n=120){return typeof s==='string'&&s.length<=n&&/^[A-Za-z0-9._+,:()\[\]<> =!\-]+$/.test(s)?s:null;}
function hex(s,n){return typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/i.test(s)?s.toLowerCase():null;}
function reason(e){
 const s=String(e?.message??'');
 if(s.startsWith('Proxy configurado'))return 'research_proxy_unverified';
 if(s.startsWith('Proxy inválido'))return 'research_proxy_invalid';
 if(s.startsWith('Falha de DNS'))return 'source_dns_failure';
 if(s.startsWith('Consulta HTTPS falhou'))return 'source_https_failure';
 if(s.startsWith('Destino rejeitado')||s.startsWith('Pesquisa exige destino'))return 'destination_rejected';
 return 'metadata_access_failed';
}
const lib=await import(pathToFileURL(path.resolve(repo,'tools/PlanejaTech.IA.Toolkit/scripts/lib/domain-research.mjs')).href);
require(SUFFIXES.length===ACCESS_LIMIT && !process.env.GH_TOKEN && !process.env.GITHUB_TOKEN);
const route=lib.inspectResearchRoute();require(['research_proxy_unverified','research_network_not_checked'].includes(route.reason_code));
const rows=[], bodies=new Map();
for(const suffix of SUFFIXES){
 const url=BASE+suffix;
 require(SUFFIXES.includes(suffix)&&new URL(url).hostname==='dl.google.com'&&new URL(url).protocol==='https:');
 const row={suffix,url,classification:'public_metadata_only',status:'unavailable'};
 try{
   const r=await lib.httpsRequest(url); // actual guarded implementation; no overrides or redirect following.
   row.http_status=r.status;
   if([301,302,303,307,308].includes(r.status)){row.status='redirect_not_followed';}
   else if(r.status!==200){row.status='unavailable';}
   else if(!Buffer.isBuffer(r.body)||r.body.length<1||r.body.length>MAX_BODY){row.status='invalid_or_above_metadata_bound';}
   else{
     row.bytes=r.body.length;row.raw_sha256=hash(r.body);
     if(r.body[0]===0x50&&r.body[1]===0x4b&&[0x03,0x05,0x07].includes(r.body[2])){row.status='unexpected_zip_at_metadata_endpoint_discarded';}
     else{row.status='observed_bytes';bodies.set(suffix,r.body);}
   }
 }catch(e){row.reason_code=reason(e);}
 rows.push(row);
}
function selectAttrs(v){
 const accepted={},omitted=[];
 if(v&&typeof v==='object'&&!Array.isArray(v))for(const [k,val] of Object.entries(v).slice(0,64)){
  if(!/^[A-Za-z0-9_.-]{1,160}$/.test(k))continue;
  if(typeof val==='boolean'||typeof val==='number'&&Number.isFinite(val)||safe(val,160)!==null)accepted[k]=val;
  else omitted.push(k);
 }
 return {accepted,omitted};
}
function version(v){
 if(!v||typeof v!=='object')return {};
 const out={};for(const k of ['requires','strictly','prefers'])if(safe(v[k],80)!==null)out[k]=v[k];
 if(Array.isArray(v.rejects))out.rejects=v.rejects.slice(0,32).map(x=>safe(x,80)).filter(Boolean);
 return out;
}
function dep(v){
 if(!v||!safe(v.group)||!safe(v.module))return null;
 return {group:v.group,module:v.module,version:version(v.version),attributes:selectAttrs(v.attributes),
  excludes:Array.isArray(v.excludes)?v.excludes.slice(0,32).map(x=>({group:safe(x.group),module:safe(x.module)})):[],
  requestedCapabilities:Array.isArray(v.requestedCapabilities)?v.requestedCapabilities.slice(0,32).map(x=>({group:safe(x.group),name:safe(x.name),version:safe(x.version)})):[],endorseStrictVersions:typeof v.endorseStrictVersions==='boolean'?v.endorseStrictVersions:null};
}
function files(v){
 return Array.isArray(v)?v.slice(0,32).map(f=>{
  const name=typeof f.name==='string'&&/^[A-Za-z0-9._-]{1,160}$/.test(f.name)?f.name:null;
  const url=typeof f.url==='string'&&/^[A-Za-z0-9._-]{1,160}$/.test(f.url)?f.url:null;
  return {name,relative_url:url,size:Number.isSafeInteger(f.size)&&f.size>=0?f.size:null,sha256:hex(f.sha256,64),sha512:hex(f.sha512,128),sha1:hex(f.sha1,40),md5:hex(f.md5,32)};
 }):[];
}
const moduleBody=bodies.get('.module');let module={status:'unavailable'};
if(moduleBody){
 try{
  const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(moduleBody));
  require(x.component?.group===COORD.group&&x.component?.module===COORD.module&&x.component?.version===COORD.version);
  require(Array.isArray(x.variants)&&x.variants.length<=64&&x.variants.every(v=>(v.dependencies?.length??0)<=128&&(v.dependencyConstraints?.length??0)<=128&&(v.files?.length??0)<=32));
  module={status:'observed_declared_metadata',formatVersion:safe(x.formatVersion),component:COORD,createdByGradle:safe(x.createdBy?.gradle?.version),
     componentAttributes:selectAttrs(x.component.attributes),variants:x.variants.map(v=>({name:safe(v.name),attributes:selectAttrs(v.attributes),
       dependencies:(v.dependencies??[]).map(dep),dependencyConstraints:(v.dependencyConstraints??[]).map(dep),files:files(v.files),
       availableAt:v['available-at']?{group:safe(v['available-at'].group),module:safe(v['available-at'].module),version:safe(v['available-at'].version)}:null})),
     classification:'declared variant dependency constraints and metadata hashes, no Gradle resolution or artifact retrieval'};
  const sdkAttrs=[];
  for(const group of [module.componentAttributes,...module.variants.map(v=>v.attributes)])for(const [key,value] of Object.entries(group.accepted))if(/minSdk|minCompileSdk|compileSdk|minAgp|targetSdk/i.test(key))sdkAttrs.push({key,value});
  module.sdk_like_declared_attributes=sdkAttrs;
 }catch{module={status:'invalid_or_unexpected_metadata',reason:'coordinate, parse or bounded variant contract failed'};}
}
const pomBody=bodies.get('.pom');let pom={status:'unavailable',previous_verified_sha256:ORIGINAL};
if(pomBody){
 const same=hash(pomBody)===ORIGINAL;
 pom={status:same?'matches_verified_r4_bytes':'different_bytes_requires_review',previous_verified_sha256:ORIGINAL,current_raw_sha256:hash(pomBody),bytes:pomBody.length};
 if(same)Object.assign(pom,{coordinate:COORD,packaging:'aar',declared_license:'Apache License 2.0 (POM declaration only)',gradle_metadata_preferred:true,direct_declarations:[
 {group:'androidx.annotation',artifact:'annotation-experimental',version:'1.3.0',type:'aar',scope:'compile'},
 {group:'org.jspecify',artifact:'jspecify',version:'1.0.0',type:null,scope:'compile'},
 {group:'androidx.core',artifact:'core',version:'1.1.0',type:'aar',scope:'compile'},
 {group:'androidx.annotation',artifact:'annotation',version:'1.8.1',type:null,scope:'compile'}]});
}
const checksums=[];
for(const row of rows.filter(x=>/\.(sha256|sha512|sha1|asc)$/.test(x.suffix))){
 const b=bodies.get(row.suffix);const rec={suffix:row.suffix,status:row.status,http_status:row.http_status??null};
 if(b){
  const ext=row.suffix.split('.').at(-1);const target=row.suffix.slice(0,-ext.length-1);
  if(ext==='asc'){
   const text=b.toString('utf8');rec.signature_format=text.startsWith('-----BEGIN PGP SIGNATURE-----')?'openpgp_armor_observed':'unrecognized_text_or_binary';
   rec.signature_verified=false;
  }else{
   const n={sha256:64,sha512:128,sha1:40}[ext];
   const text=b.toString('utf8').trim();const match=text.match(new RegExp('^([a-fA-F0-9]{'+n+'})(?:\\s+\\*?(webkit-1\\.18\\.0[.A-Za-z0-9_-]+))?\\s*$'));
   rec.declared_checksum=match?match[1].toLowerCase():null;
   const targetBody=bodies.get(target);
   if(rec.declared_checksum&&targetBody)rec.matches_fetched_metadata=hash(targetBody,ext)===rec.declared_checksum;
   if(rec.declared_checksum&&module.status==='observed_declared_metadata'&&['.aar','-sources.jar'].includes(target)){
    const fileName='webkit-1.18.0'+target;
    const values=module.variants.flatMap(v=>v.files).filter(f=>f.name===fileName||f.relative_url===fileName).map(f=>f[ext]).filter(Boolean);
    rec.matches_declared_module_file_hash=values.length?values.every(x=>x===rec.declared_checksum):null;
   }
  }
 }checksums.push(rec);
}
const result={schema:'androidx-webkit-metadata-only-v1',coordinate:COORD,classification:'technical metadata observation only, not product decision or dependency adoption',context_scope:'separate technical R4 bridge research; product context91d3f913 remained unapproved',route:{status:route.status,reason_code:route.reason_code,network:route.network},requests:rows,pom,module,checksum_and_signature_observations:checksums,artifact_binary_endpoint_requested:false,artifact_source_jar_endpoint_requested:false,unexpected_zip_metadata_bodies_discarded:rows.filter(r=>r.status==='unexpected_zip_at_metadata_endpoint_discarded').length,dependency_resolution_executed:false,artifact_signature_verified:false,metadata_raw_bodies_published:false,transitive_resolution_status:'NOT_RUN; direct/variant declared dependencies only; no nested coordinate fetch',published_aar_manifest_min_sdk:'NOT_RUN',published_aar_consumer_compile_sdk_and_agp:'NOT_RUN',artifact_notice_license_verification:'NOT_RUN',runtime_feature_verified:'NOT_RUN',approval:false};
const json=JSON.stringify(result,null,2)+'\n';
require(Buffer.byteLength(json)<=MAX_REPORT);
fs.writeFileSync(path.join(output,'metadata-result.json'),json,{flag:'wx'});
console.log('Metadata-only diagnostic recorded; unavailable/invalid items remain unverified.');
