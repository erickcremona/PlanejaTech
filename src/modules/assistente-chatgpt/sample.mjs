import {randomUUID} from 'node:crypto';
import {promptFor} from '../assistente-externo/catalog.mjs';
import {invalid,shape} from '../acompanhamento/common.mjs';

// One explicit sample per process. No persistence, no fall back, no replay.
// Authorizations are ephemeral, tied to the currently selected OAuth connection and model.
export function createPlanSample({enabled,clock=()=>Date.now(),selection,dispatch}){
 let quote=null,attempted=false;
 const ready=()=>enabled()===true&&!attempted;
 function prepare(input){
  if(!ready())invalid('sample_not_available');
  const selected=selection();if(!selected?.account||!selected?.model)invalid('model');
  let prompt;try{prompt=promptFor(input)}catch{invalid('selection')}
  if(input.segment==='infantil'&&['test','rubrics'].includes(input.kind))invalid('kind');
  quote={quoteToken:randomUUID(),expiresAt:clock()+300000,account:selected.account,model:selected.model,prompt};
  return {quoteToken:quote.quoteToken,expiresAt:quote.expiresAt,model:quote.model,prompt};
 }
 async function generate(input){
  shape(input,['quoteToken','confirmed','creditsConfirmed']);
  if(!ready()||!quote||quote.quoteToken!==input.quoteToken||input.confirmed!==true||input.creditsConfirmed!==true||clock()>=quote.expiresAt)invalid('sample_confirmation');
  const selected=selection();if(!selected||selected.account!==quote.account||selected.model!==quote.model){quote=null;invalid('sample_selection')}
  const work=quote;quote=null;attempted=true;
  try{const text=await dispatch(work,selected);if(typeof text!=='string'||!text.trim()||text.length>24000||!text.isWellFormed())throw Error('incomplete_response');return {status:'completed',text}}
  catch(e){const code=e?.code;return {status:['usage_limit','subscription_sharing_usage_limit_exceeded'].includes(code)?'usage_limit':['auth_required','consent_required','not_eligible','subscription_sharing_user_not_eligible','reconnect_required'].includes(code)?'connection_required':'uncertain'}}
 }
 return {prepare,generate,invalidate(){quote=null},attempted:()=>attempted,available:ready};
}
