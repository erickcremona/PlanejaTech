// This module is NOT product code and must only be imported by the test
// transport in a disposable diagnostic copy. Native JSON.stringify remains
// the normal path. Fall back only on RangeError + the exact 4000-child fixture.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const marker='__r8_depth_4000_transport_only_fallback__',quoted=JSON.stringify(marker);
const paths=[['expectedRevision'],['sourceId'],['sourceRevision'],['draft','unknown'],['draft','scenes',0,'unknown']];
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
function field(v,path){for(const part of path){if(v===null||typeof v!=='object'||!Object.hasOwn(v,part))return undefined;v=v[part];}return v;}
function exactNested(v){
 for(let i=0;i<4000;i++){
  if(!plain(v)||Object.keys(v).length!==1||!Object.hasOwn(v,'child'))return false;
  v=v.child;
 }
 return v===1;
}
function replaced(v,path){
 const [key,...rest]=path,copy=Array.isArray(v)?[...v]:{...v};
 copy[key]=rest.length?replaced(v[key],rest):marker;return copy;
}
export function encodeExactDeepFixture(data){
 const valid=paths.filter(path=>exactNested(field(data,path)));assert.equal(valid.length,1,'not exact diagnostic fixture');
 const shallow=JSON.stringify(replaced(data,valid[0]));assert.equal(shallow.split(quoted).length,2,'unexpected placeholder count');
 return shallow.replace(quoted,'{"child":'.repeat(4000)+'1'+'}'.repeat(4000));
}
export function diagnosticStringify(data){
 try{return JSON.stringify(data)}catch(e){
  if(!(e instanceof RangeError))throw e;
  const raw=encodeExactDeepFixture(data);
  // Only evidence of synthetic transport fallback; do not print the payload,
  // session, paths, or auth headers.
  console.log(JSON.stringify({diagnostic_transport:'exact_depth_4000_fallback',bytes:Buffer.byteLength(raw),sha256:createHash('sha256').update(raw).digest('hex')}));
  return raw;
 }
}
