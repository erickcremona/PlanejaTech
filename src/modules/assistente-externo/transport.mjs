import {modelFor,promptFor,usageCost} from './catalog.mjs';
const UNCERTAIN=()=>Error('provider_uncertain');
const MAX_BYTES=256*1024,MAX_TOKENS=2048;
const number=v=>{if(!Number.isSafeInteger(v)||v<0)throw UNCERTAIN();return v};
const text=v=>{if(typeof v!=='string'||!v.isWellFormed()||!v.trim()||v.length>1400||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v))throw UNCERTAIN();return v.trim()};
const keySafe=k=>typeof k==='string'&&/^[!-~]{1,1024}$/.test(k);
export function buildRequest(model,input,key){const m=modelFor(model.provider,model.id),prompt=promptFor(input);if(!keySafe(key))throw Error('invalid_credential');
 let url,body,headers={'Content-Type':'application/json',Accept:'application/json'};
 if(m.provider==='openai'){url='https://api.openai.com/v1/responses';headers.Authorization='Bearer '+key;body={model:m.id,input:prompt,max_output_tokens:MAX_TOKENS,store:false,stream:false,reasoning:{effort:'none'}}}
 else if(m.provider==='anthropic'){url='https://api.anthropic.com/v1/messages';headers['x-api-key']=key;headers['anthropic-version']='2023-06-01';body={model:m.id,max_tokens:MAX_TOKENS,messages:[{role:'user',content:prompt}],stream:false}}
 else if(m.provider==='google'){url='https://generativelanguage.googleapis.com/v1beta/models/'+m.id+':generateContent';headers['x-goog-api-key']=key;body={contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:MAX_TOKENS,candidateCount:1}}}
 else throw Error('invalid_provider_input');
 return {url,options:{method:'POST',headers,body:JSON.stringify(body),redirect:'error',cache:'no-store',credentials:'omit'}};
}
export function parseResponse(model,r){
 const m=modelFor(model.provider,model.id);let out,input,output;
 if(m.provider==='openai'){
  if(r?.status!=='completed'||r.model!==m.id||!Array.isArray(r.output)||r.output.some(x=>!['message','reasoning'].includes(x.type)))throw UNCERTAIN();
  const msgs=r.output.filter(x=>x.type==='message');if(!msgs.length||msgs.some(x=>x.role!=='assistant'||!Array.isArray(x.content)||x.content.some(c=>c.type!=='output_text')))throw UNCERTAIN();
  out=msgs.flatMap(x=>x.content.map(c=>c.text)).join('\n');input=number(r.usage?.input_tokens);output=number(r.usage?.output_tokens);
 }else if(m.provider==='anthropic'){
  if(r?.model!==m.id||!['end_turn','stop_sequence'].includes(r.stop_reason)||!Array.isArray(r.content)||r.content.some(x=>!['text','thinking','redacted_thinking'].includes(x.type)))throw UNCERTAIN();
  out=r.content.filter(x=>x.type==='text').map(x=>x.text).join('\n');input=number(r.usage?.input_tokens)+number(r.usage?.cache_creation_input_tokens??0)+number(r.usage?.cache_read_input_tokens??0);output=number(r.usage?.output_tokens);
 }else if(m.provider==='google'){
  if(r?.modelVersion!==m.id||!Array.isArray(r.candidates)||r.candidates.length!==1)throw UNCERTAIN();
  const c=r.candidates[0];if(c.finishReason!=='STOP'||!Array.isArray(c.content?.parts)||c.content.parts.some(p=>typeof p.text!=='string'||Object.keys(p).some(k=>!['text','thought','thoughtSignature'].includes(k))))throw UNCERTAIN();
  out=c.content.parts.filter(p=>!p.thought).map(p=>p.text).join('\n');const u=r.usageMetadata;input=number(u?.promptTokenCount);output=number(u?.candidatesTokenCount)+number(u?.thoughtsTokenCount??0);if(number(u?.totalTokenCount)!==input+output)throw UNCERTAIN();
 }else throw UNCERTAIN();
 try{usageCost(m,{input,output})}catch{throw UNCERTAIN()}
 return {text:text(out),input,output}
}
async function boundedJSON(response){if(!response?.ok||!response.body)throw UNCERTAIN();const length=response.headers?.get('content-length');if(length&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES))throw UNCERTAIN();const reader=response.body.getReader();let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES)throw UNCERTAIN();chunks.push(Buffer.from(value))}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{try{await reader.cancel()}catch{}throw UNCERTAIN()}finally{reader.releaseLock()}}
export function createProviderTransport({fetchImpl,authorized=false}={}){
 if(typeof fetchImpl!=='function'){if(authorized!==true)throw Error('external_not_authorized');fetchImpl=globalThis.fetch}
 return {async generate(model,input,key){const request=buildRequest(model,input,key);try{const response=await fetchImpl(request.url,{...request.options,signal:AbortSignal.timeout(20000)});const result=parseResponse(model,await boundedJSON(response));if(result.text.includes(key))throw UNCERTAIN();return result}catch{throw UNCERTAIN()}}}
}
