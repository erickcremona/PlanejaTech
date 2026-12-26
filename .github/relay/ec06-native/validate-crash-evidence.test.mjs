import test from 'node:test';import assert from 'node:assert/strict';
import {validateCrashEvidence} from './validate-crash-evidence.mjs';
const base={classification:'read-only-os-crash-events',status:'observed',queryCount:10,queryFailures:0,truncated:false,events:[{eventId:1000,provider:'Application Error',correlation:'exact-path-pid-time',module:'ntdll.dll',exception:'0x80000003'}],qualificationOnly:true,formalGate:'NOT_RUN',productE2E:'NOT_RUN',networkIsolation:'not_proven',dumpCollected:false,configurationChanged:false};
test('exact path/pid evidence accepted as observation only',()=>assert.deepEqual(validateCrashEvidence(base),base));
test('uncorrelated WER is explicitly weak',()=>assert.doesNotThrow(()=>validateCrashEvidence({...base,events:[{eventId:1001,provider:'Windows Error Reporting',correlation:'name-time-only',module:'not_collected',exception:'not_collected'}]})));
test('reject raw paths, messages, unexpected module and counterfeit gate claims',()=>{
 for(const v of [{...base,secret:'PRIVATE'}, {...base,formalGate:'PASS'},{...base,events:[{...base.events[0],message:'PRIVATE'}]},{...base,events:[{...base.events[0],module:'C:\\private\\name.dll'}]},{...base,events:[{...base.events[0],exception:'BREAKPOINT PRIVATE'}]},{...base,events:[{eventId:1001,provider:'Windows Error Reporting',correlation:'exact-path-pid-time',module:'not_collected',exception:'not_collected'}]}])assert.throws(()=>validateCrashEvidence(v));
});
test('absence and query error cannot claim observed evidence',()=>{
 assert.doesNotThrow(()=>validateCrashEvidence({...base,status:'no-correlated-event',events:[]}));
 assert.throws(()=>validateCrashEvidence({...base,events:[]}));
 assert.doesNotThrow(()=>validateCrashEvidence({...base,status:'partial-or-unavailable',queryFailures:1,events:[]}));
 assert.throws(()=>validateCrashEvidence({...base,queryFailures:1}));
});
