import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
// Test-only setup: no production bypass, uses the same authenticated API as UI.
export async function registerProfileFixture(origin,authorization,csrfToken){
 const legalResponse=await fetch(origin+'/api/privacy',{headers:{authorization}});assert.equal(legalResponse.status,200);const legal=await legalResponse.json();assert.equal(legal.status,'acceptance_required');assert.equal(legal.existingProfile,false);const acceptance={accepted:true,version:legal.terms.version,sha256:legal.terms.sha256};
 const response=await fetch(origin+'/api/profile',{method:'POST',headers:{authorization,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({operationId:randomUUID(),expectedRevision:0,fullName:'Docente QA Fictício',displayName:'Docente QA',role:'Docente',registration:'',includeRegistration:false,acceptance})});assert.equal(response.status,200);
}
