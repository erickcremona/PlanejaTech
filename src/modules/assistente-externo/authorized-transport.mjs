// Future production composition. The preview runtime DOES NOT import this module.
// The future release controller must supply the actual decision/reservation verifier
// and a DPAPI credential reader. This module never accepts a key from the renderer.
import {modelFor,promptFor} from './catalog.mjs';
import {createProviderTransport} from './transport.mjs';
export function createVaultTransport({authorizeRequest,readCredential,adapter}={}){
 if(typeof authorizeRequest!=='function'||typeof readCredential!=='function')throw Error('external_not_authorized');
 return {async generate(model,input,context){
  const canonical=modelFor(model.provider,model.id);promptFor(input);
  if(await authorizeRequest({model:canonical,input:Object.freeze({...input}),context})!==true)throw Error('external_not_authorized');
  let key;try{key=await readCredential(canonical.provider)}catch{throw Error('credential_protection_unavailable')}
  if(typeof key!=='string'||!key)throw Error('credential_protection_unavailable');
  const transport=adapter??createProviderTransport({authorized:true});
  try{return await transport.generate(canonical,input,key)}finally{key=null}
 }}
}
