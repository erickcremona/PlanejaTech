// Only canonical immutable downloads from the public, user-authorized repo.
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const repository='erickcremona/PlanejaTech';
const names={web:'PlanejaTech-Homologacao-Portatil-x64.zip',desktop:'PlanejaTech-Desktop-Homologacao-x64.exe',android:'PlanejaTech-Android-v6.5-Homologacao.apk'};
export function previousAsset(catalog,kind){
 assert.equal(catalog.repository,repository);assert.equal(catalog.status,'homologation-only');
 assert.match(catalog.source,/^[a-f0-9]{40}$/);assert.equal(catalog.tag,'homologacao-'+catalog.source);
 const matches=catalog.files.filter(x=>x.interface===kind);assert.equal(matches.length,1);
 const e=matches[0];assert.equal(e.file,names[kind]);assert.equal(e.url,'https://github.com/'+repository+'/releases/download/'+catalog.tag+'/'+e.file);
 assert.match(e.sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(e.bytes)&&e.bytes>0&&e.bytes<200*1024*1024);
 return e;
}
async function bounded(r,max,hosts){
 assert.ok(r.ok,'download unavailable: HTTP '+r.status);const u=new URL(r.url);
 assert.equal(u.protocol,'https:');assert.ok(hosts.includes(u.hostname),'unexpected download origin');
 const expected=r.headers.get('content-length');if(expected)assert.ok(Number(expected)<=max,'response too large');
 const chunks=[];let total=0;
 for await(const chunk of r.body){total+=chunk.length;assert.ok(total<=max,'response exceeded allowed size');chunks.push(chunk);}
 return Buffer.concat(chunks,total);
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function fetchWithRetry(url,options,{fetcher=fetch,pause=sleep,timeout=60000}={}){
 for(let attempt=0;attempt<3;attempt++){
  let r;try{r=await fetcher(url,{...options,signal:AbortSignal.timeout(timeout)});}
  catch{if(attempt===2)throw Error('download network unavailable after three attempts');await pause((attempt+1)*2000);continue;}
  if(r.ok)return r;
  const transient=r.status===408||r.status===429||r.status>=500;
  await r.body?.cancel().catch(()=>{});
  if(!transient||attempt===2)throw Error('download unavailable: HTTP '+r.status);
  await pause((attempt+1)*2000);
 }
 throw Error('download unavailable');
}
export async function readCatalog({token=process.env.PLANEJA_CATALOG_TOKEN,fetcher=fetch,pause=sleep}={}){
 // Use GitHub's repository contents API rather than the unauthenticated raw
 // gateway (which intermittently refused requests on Windows hosted runners).
 const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 if(token)headers.Authorization='Bearer '+token;
 const r=await fetchWithRetry('https://api.github.com/repos/'+repository+'/contents/manifest.json?ref=compilacoes',{headers,redirect:'error'},{fetcher,pause});
 const payload=JSON.parse((await bounded(r,384*1024,['api.github.com'])).toString('utf8'));
 assert.equal(payload.type,'file');assert.equal(payload.path,'manifest.json');assert.equal(payload.encoding,'base64');
 assert.match(payload.sha,/^[a-f0-9]{40}$/);assert.ok(Number.isSafeInteger(payload.size)&&payload.size>0&&payload.size<=256*1024);
 const raw=Buffer.from(payload.content,'base64');assert.equal(raw.length,payload.size);
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),payload.sha,'catalog Git blob checksum mismatch');
 return JSON.parse(raw.toString('utf8'));
}
export async function downloadPrevious(kind,out,catalog){
 const c=catalog??await readCatalog(),a=previousAsset(c,kind);mkdirSync(out,{recursive:true});
 const r=await fetchWithRetry(a.url,{},{timeout:240000});const b=await bounded(r,a.bytes,['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
 assert.equal(b.length,a.bytes,'previous package bytes mismatch');assert.equal(createHash('sha256').update(b).digest('hex'),a.sha256,'previous package digest mismatch');
 const path=join(out,a.file);writeFileSync(path,b,{flag:'wx'});const record={source:c.source,asset:a,path};writeFileSync(join(out,'previous.json'),JSON.stringify(record,null,2));return record;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [kind,out]=process.argv.slice(2);await downloadPrevious(kind,resolve(out))}
