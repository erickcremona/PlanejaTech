// A persisted receipt and opening the workspace are two different outcomes.
// Recovery reads the current receipt; it never sends a second acceptance.
const digest=value=>typeof value==='string'&&(/^[a-f0-9]{64}$/u).test(value);
const validDocumentAcceptance=value=>value?.accepted===true&&typeof value.version==='string'&&value.version.length>0&&digest(value.sha256);
// Only the current backend response supplies the opaque release scope.
// Historic development responses retain their old shape; a malformed
// versioned response cannot fall back to a document-only acceptance.
export function acceptanceFromPrivacy(privacy){
 const acceptance={accepted:true,version:privacy?.terms?.version,sha256:privacy?.terms?.sha256};
 if(!validDocumentAcceptance(acceptance))return null;
 if(Object.hasOwn(privacy,'release')){
  const r=privacy.release;
  if(!r||!Number.isSafeInteger(r.versionCode)||r.versionCode<1||typeof r.versionName!=='string'||!r.versionName.trim()||!digest(r.scopeSha256))return null;
  return {...acceptance,scopeSha256:r.scopeSha256};
 }
 return acceptance;
}
const sameTerms=(privacy,acceptance)=>{
 const actual=acceptanceFromPrivacy(privacy);
 return actual!==null&&actual.version===acceptance.version&&actual.sha256===acceptance.sha256&&actual.scopeSha256===acceptance.scopeSha256;
};
export async function continueExistingLegal({acceptance,submit,inspect,load,recover=false}){
 if(!validDocumentAcceptance(acceptance)||Object.hasOwn(acceptance,'scopeSha256')&&!digest(acceptance.scopeSha256))return {state:'uncertain'};
 let privacy;
 if(!recover){try{privacy=await submit(acceptance)}catch{/* An incomplete response is not evidence that nothing was saved. */}}
 if(privacy?.status!=='accepted'||!sameTerms(privacy,acceptance)){
  try{privacy=await inspect()}catch{return {state:'uncertain'}}
 }
 if(privacy?.status==='acceptance_required'&&acceptanceFromPrivacy(privacy)){
  return sameTerms(privacy,acceptance)?{state:'not_accepted'}:{state:'documents_changed',privacy};
 }
 if(privacy?.status==='accepted'&&!sameTerms(privacy,acceptance)&&acceptanceFromPrivacy(privacy))return {state:'reload_required'};
 if(privacy?.status!=='accepted'||!sameTerms(privacy,acceptance))return {state:'uncertain'};
 try{await load();return {state:'opened'}}
 catch{return {state:'accepted_load_failed'}}
}
