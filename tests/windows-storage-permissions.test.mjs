import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateWindowsStorageAcl} from '../src/runtime/windows-storage-permissions.mjs';
const own='S-1-5-21-100-200-300-1001';
const trusted={userSid:own,entries:[{ownerSid:own,acl:[{sid:own,allow:true,inheritOnly:false,rights:2032127},{sid:'S-1-5-18',allow:true,inheritOnly:false,rights:2032127},{sid:'S-1-5-32-544',allow:true,inheritOnly:false,rights:2032127}]}]};
test('ACL local aceita somente identidade proprietária e principais de sistema confiáveis',()=>{
 assert.equal(evaluateWindowsStorageAcl(trusted,1),true);
 const withRule=(rule)=>({...trusted,entries:[{...trusted.entries[0],acl:[...trusted.entries[0].acl,rule]}]});
 assert.equal(evaluateWindowsStorageAcl(withRule({sid:'S-1-1-0',allow:true,inheritOnly:false,rights:1}),1),false);
 assert.equal(evaluateWindowsStorageAcl(withRule({sid:'S-1-5-11',allow:true,inheritOnly:true,rights:1}),1),false);
 assert.equal(evaluateWindowsStorageAcl(withRule({sid:'S-1-3-0',allow:true,inheritOnly:true,rights:2032127}),1),true);
 assert.equal(evaluateWindowsStorageAcl({...trusted,entries:[{...trusted.entries[0],ownerSid:'S-1-1-0'}]},1),false);
 assert.equal(evaluateWindowsStorageAcl({userSid:own,entries:[]},1),false);
 assert.equal(evaluateWindowsStorageAcl(trusted,2),false);
});

