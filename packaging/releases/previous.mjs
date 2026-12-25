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
 assert.ok(r.ok,'download unavailable');const u=new URL(r.url);
 assert.equal(u.protocol,'https:');assert.ok(hosts.includes(u.hostname),'unexpected download origin');
 const expected=r.headers.get('content-length');if(expected)assert.ok(Number(expected)<=max,'response too large');
 const chunks=[];let total=0;
 for await(const chunk of r.body){total+=chunk.length;assert.ok(total<=max,'response exceeded allowed size');chunks.push(chunk);}
 return Buffer.concat(chunks,total);
}
export async function readCatalog(){
 const r=await fetch('https://raw.githubusercontent.com/'+repository+'/compilacoes/manifest.json',{signal:AbortSignal.timeout(60000)});
 return JSON.parse((await bounded(r,256*1024,['raw.githubusercontent.com'])).toString('utf8'));
}
export async function downloadPrevious(kind,out,catalog){
 const c=catalog??await readCatalog(),a=previousAsset(c,kind);mkdirSync(out,{recursive:true});
 const r=await fetch(a.url,{signal:AbortSignal.timeout(240000)});const b=await bounded(r,a.bytes,['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
 assert.equal(b.length,a.bytes,'previous package bytes mismatch');assert.equal(createHash('sha256').update(b).digest('hex'),a.sha256,'previous package digest mismatch');
 const path=join(out,a.file);writeFileSync(path,b,{flag:'wx'});const record={source:c.source,asset:a,path};writeFileSync(join(out,'previous.json'),JSON.stringify(record,null,2));return record;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [kind,out]=process.argv.slice(2);await downloadPrevious(kind,resolve(out))}
