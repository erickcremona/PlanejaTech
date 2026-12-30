import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';import {startLocalApplication} from '../src/runtime/local-app.mjs';
export const id=()=>randomUUID();
export async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'planeja-acomp-'));let app;
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true})});
 async function start(){
  app=await startLocalApplication({dataDirectory:dir});const base=app.address;
  const response=await fetch(base+'/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({token:new URL(app.launchUrl).hash.slice(1)})});
  const {sessionToken,csrfToken}=await response.json();const auth={Authorization:'Bearer '+sessionToken};
  const r=(path,data,headers={},rawJson)=>fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...auth,...(data===undefined?{}:{Origin:base,'Content-Type':'application/json','X-CSRF-Token':csrfToken}),...headers},...(data===undefined?{}:{body:rawJson??JSON.stringify(data)})});
  return {r,base};
 }
 const first=await start();
 async function profile(r=first.r){const legalResponse=await r('/api/privacy');assert.equal(legalResponse.status,200);const legal=await legalResponse.json();assert.equal(legal.status,'acceptance_required');assert.equal(legal.existingProfile,false);const acceptance={accepted:true,version:legal.terms.version,sha256:legal.terms.sha256};const response=await r('/api/profile',{operationId:id(),expectedRevision:0,fullName:'Docente QA Fictício',displayName:'QA',role:'Docente',registration:'',includeRegistration:false,acceptance});assert.equal(response.status,200);}
 async function cls(name='Turma QA',segment='fundamental',r=first.r){const response=await r('/api/classes',{operationId:id(),schoolYear:2027,segment,grade:segment==='infantil'?2:5,className:name,subjectName:segment==='infantil'?'Campos de experiências integrados':'Matemática'});assert.equal(response.status,201);return response.json();}
 async function student(scope,name='Estudante QA',rollNo=1,validFrom='2027-02-01',r=first.r){return good(r,'/api/students',{action:'save',...scope,operationId:id(),enrollmentId:id(),studentId:id(),expectedRevision:0,name,rollNo,validFrom,validTo:null});}
 return {...first,dir,profile,cls,student,async restart(){await app.close();return start();}};
}
export async function good(r,path,data,status=200){const response=await r(path,data);const body=await response.json();assert.equal(response.status,status,JSON.stringify(body));return body;}
