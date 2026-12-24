import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Test-only setup: no production bypass, uses the same authenticated API as UI.
export async function registerProfileFixture(origin,authorization,csrfToken){
 const response=await fetch(origin+'/api/profile',{method:'POST',headers:{authorization,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({operationId:randomUUID(),expectedRevision:0,fullName:'Docente QA Fictício',displayName:'Docente QA',role:'Docente',registration:'',includeRegistration:false})});assert.equal(response.status,200);
}
