import assert from 'node:assert/strict';
const modules=new Set(['PlanejaTech.exe','electron.exe','ntdll.dll','kernelbase.dll','kernel32.dll','ucrtbase.dll','chrome_elf.dll','vcruntime140.dll','vcruntime140_1.dll','node.dll','windows.storage.dll','combase.dll','other-or-unavailable']);
const keys=(x,expected)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===expected.sort().join('|');
export function validateCrashEvidence(x){
 const fields=['classification','status','queryCount','queryFailures','truncated','events','qualificationOnly','formalGate','productE2E','networkIsolation','dumpCollected','configurationChanged'];
 assert.ok(keys(x,fields),'unexpected OS crash evidence shape');
 assert.equal(x.classification,'read-only-os-crash-events');assert.ok(['partial-or-unavailable','truncated','no-correlated-event','observed'].includes(x.status));
 assert.ok(Number.isInteger(x.queryCount)&&x.queryCount>=2&&x.queryCount<=64);
 assert.ok(Number.isInteger(x.queryFailures)&&x.queryFailures>=0&&x.queryFailures<=x.queryCount);
 assert.equal(typeof x.truncated,'boolean');
 assert.equal(x.qualificationOnly,true);assert.equal(x.formalGate,'NOT_RUN');assert.equal(x.productE2E,'NOT_RUN');assert.equal(x.networkIsolation,'not_proven');assert.equal(x.dumpCollected,false);assert.equal(x.configurationChanged,false);
 assert.ok(Array.isArray(x.events)&&x.events.length<=16);
 for(const e of x.events){
  assert.ok(keys(e,['eventId','provider','correlation','module','exception']),'unexpected event shape');
  if(e.eventId===1001){assert.equal(e.provider,'Windows Error Reporting');assert.equal(e.correlation,'name-time-only');assert.equal(e.module,'not_collected');assert.equal(e.exception,'not_collected')}
  else{assert.equal(e.eventId,1000);assert.equal(e.provider,'Application Error');assert.ok(['path-time-only','exact-path-pid-time'].includes(e.correlation));assert.ok(modules.has(e.module));assert.ok(e.exception==='unavailable'||/^0x[0-9a-f]{8}$/.test(e.exception))}
 }
 const expected=x.queryFailures>0?'partial-or-unavailable':x.truncated?'truncated':x.events.length?'observed':'no-correlated-event';
 assert.equal(x.status,expected);return x;
}
