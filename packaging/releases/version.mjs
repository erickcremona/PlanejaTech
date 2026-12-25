import assert from 'node:assert/strict';
export function releaseVersion(run){
 if(run===undefined||run==='')return {code:66,name:'6.5.66-dev'};
 assert.match(String(run),/^[1-9][0-9]*$/);const code=100000+Number(run);
 assert.ok(Number.isSafeInteger(code)&&code<=2100000000);
 return {code,name:'6.5.'+code};
}
