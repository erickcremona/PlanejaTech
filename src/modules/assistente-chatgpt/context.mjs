import {randomUUID} from 'node:crypto';
import {promptFor} from '../assistente-externo/catalog.mjs';
import {invalid,shape,conflict} from '../acompanhamento/common.mjs';
import {runTransaction} from '../../runtime/database.mjs';
const hold=300000;
export function createContextAssistance(db,mode,{clock=()=>Date.now(),authorized,selection,dispatch}){
 db.prepare('INSERT OR IGNORE INTO chatgpt_context(mode) VALUES(?)').run(mode);
 const row=()=>db.prepare('SELECT * FROM chatgpt_context WHERE mode=?').get(mode);
 let quote=null;
 const state=()=>{const r=row();return {contextSupported:authorized()===true,contextEnabled:authorized()===true&&!!r.enabled,contextBlocked:r.attempt_state!=='idle',contextAttemptState:r.attempt_state==='pending'&&clock()>=r.attempt_at+hold?'uncertain':r.attempt_state,contextRecoveryAt:r.attempt_state==='idle'?null:r.attempt_at+hold}};
 function setEnabled(enabled){if(typeof enabled!=='boolean'||enabled&&authorized()!==true)invalid('context_enabled');const s=enabled?selection():null;if(enabled&&(!s?.account||!s?.model))invalid('model');
  quote=null;runTransaction(db,()=>db.prepare('UPDATE chatgpt_context SET enabled=?,account=?,model=? WHERE mode=?').run(enabled?1:0,s?.account||'',s?.model||'',mode));return state()}
 function selected(){const r=row(),s=selection();if(authorized()!==true||!r.enabled||r.attempt_state!=='idle'||!s||s.account!==r.account||s.model!==r.model)invalid('context_unavailable');return s}
 function prepare(input){const s=selected();let prompt;try{prompt=promptFor(input)}catch{invalid('selection')}if(input.segment==='infantil'&&['test','rubrics'].includes(input.kind))invalid('kind');quote={quoteToken:randomUUID(),expiresAt:clock()+hold,account:s.account,model:s.model,prompt};const {account,...safe}=quote;return safe}
 async function generate(input){shape(input,['quoteToken','confirmed','creditsConfirmed']);if(!quote||input.quoteToken!==quote.quoteToken||input.confirmed!==true||input.creditsConfirmed!==true||clock()>=quote.expiresAt)invalid('context_confirmation');const work=quote;const s=selected();if(s.account!==work.account||s.model!==work.model)invalid('context_selection');quote=null;
  runTransaction(db,()=>{const current=selected();if(current.account!==work.account||current.model!==work.model)conflict();const r=db.prepare("UPDATE chatgpt_context SET attempt_id=?,attempt_state='pending',attempt_at=? WHERE mode=? AND attempt_state='idle'").run(work.quoteToken,clock(),mode);if(r.changes!==1)conflict()});
  try{const text=await dispatch(work);if(typeof text!=='string'||!text.trim()||text.length>24000||!text.isWellFormed())throw Error('incomplete_response');runTransaction(db,()=>{const r=db.prepare("UPDATE chatgpt_context SET attempt_id='',attempt_state='idle',attempt_at=0 WHERE mode=? AND attempt_id=? AND attempt_state='pending'").run(mode,work.quoteToken);if(r.changes!==1)conflict()});return {status:'completed',text}}
  catch(e){try{runTransaction(db,()=>db.prepare("UPDATE chatgpt_context SET attempt_state='uncertain',attempt_at=? WHERE mode=? AND attempt_id=? AND attempt_state='pending'").run(clock(),mode,work.quoteToken))}catch{}return {status:['usage_limit','subscription_sharing_usage_limit_exceeded'].includes(e?.code)?'usage_limit':['auth_required','consent_required','not_eligible','subscription_sharing_user_not_eligible','reconnect_required'].includes(e?.code)?'connection_required':'uncertain'}}
 }
 function recover(confirmed,creditsConfirmed){if(authorized()!==true||confirmed!==true||creditsConfirmed!==true)invalid('context_confirmation');runTransaction(db,()=>{const r=row();if(r.attempt_state==='idle'||clock()<r.attempt_at+hold)invalid('context_hold');db.prepare("UPDATE chatgpt_context SET attempt_id='',attempt_state='idle',attempt_at=0 WHERE mode=?").run(mode)});quote=null;return state()}
 return {state,setEnabled,prepare,generate,recover,invalidate(){quote=null}};
}
