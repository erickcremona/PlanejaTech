import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readCatalog,previousAsset} from '../packaging/releases/previous.mjs';
const url='https://api.github.com/repos/erickcremona/PlanejaTech/contents/manifest.json?ref=compilacoes';
const source='a'.repeat(40),file='PlanejaTech-Desktop-Homologacao-x64.exe';
const catalog={repository:'erickcremona/PlanejaTech',status:'homologation-only',source,tag:'homologacao-'+source,files:[{interface:'desktop',file,url:'https://github.com/erickcremona/PlanejaTech/releases/download/homologacao-'+source+'/'+file,sha256:'b'.repeat(64),bytes:123}]};
const raw=Buffer.from(JSON.stringify(catalog));
const sha=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
const data={type:'file',name:'manifest.json',path:'manifest.json',encoding:'base64',size:raw.length,sha,content:raw.toString('base64')};
function response(status,value,location=url){const r=new Response(JSON.stringify(value),{status});Object.defineProperty(r,'url',{value:location});return r;}
test('catalog uses authenticated GitHub contents endpoint with bounded retry on transient 503',async()=>{
 const calls=[];const result=await readCatalog({token:'fictitious-test-token',pause:async()=>{},fetcher:async(u,o)=>{calls.push([u,o]);return calls.length===1?response(503,{}):response(200,data)}});
 assert.deepEqual(result,catalog);assert.equal(calls.length,2);assert.equal(calls[0][0],url);assert.equal(calls[0][1].headers.Authorization,'Bearer fictitious-test-token');assert.equal(calls[0][1].redirect,'error');
});
test('catalog rejects permanent access error without retry and does not accept bad Git blob checksum',async()=>{
 let n=0;await assert.rejects(readCatalog({pause:async()=>{},fetcher:async()=>{n++;return response(404,{})}}),/HTTP 404/);assert.equal(n,1);
 await assert.rejects(readCatalog({pause:async()=>{},fetcher:async()=>response(200,{...data,sha:'a'.repeat(40)})}),/catalog Git blob/);
});
test('catalog rejects untrusted origin and previous asset redirect references',async()=>{
 await assert.rejects(readCatalog({pause:async()=>{},fetcher:async()=>response(200,data,'https://example.invalid/manifest.json')}),/unexpected download origin/);
 assert.throws(()=>previousAsset({...catalog,files:[{...catalog.files[0],url:'https://example.invalid/old.exe'}]},'desktop'));
});
