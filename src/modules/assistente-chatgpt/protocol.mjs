import {createHash,randomBytes,timingSafeEqual,createPublicKey,verify} from 'node:crypto';
import {createServer} from 'node:http';
export const RESOURCE='https://api.openai.com/v1',ISSUER='https://auth.openai.com';
const AUTH=ISSUER+'/api/accounts/authorize',TOKEN=ISSUER+'/api/accounts/oauth/token',REVOKE=ISSUER+'/api/accounts/oauth/revoke',JWKS=ISSUER+'/.well-known/jwks.json';
export const USAGE='https://chatgpt.com/settings/usage';
const SCOPE='openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const fail=code=>{const e=Error(code);e.code=code;throw e};
const match=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const token=()=>randomBytes(32).toString('base64url');
const clean=(s,max=250)=>typeof s==='string'&&s.length>0&&s.length<=max&&s.isWellFormed()&&!/[\u0000-\u001f\u007f]/u.test(s);
export const validClient=v=>typeof v==='string'&&/^oaiapp_[A-Za-z0-9_-]{1,250}$/.test(v);
export function createAttempt({host,redirect,clientId=null}){
 if(!/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(host)||!/^http:\/\/127\.0\.0\.1:\d{1,5}\/auth\/callback$/.test(redirect)||new URL(redirect).port===''||clientId!==null&&!validClient(clientId))fail('invalid_attempt');
 return {host,redirect,clientId,state:token(),nonce:token(),verifier:token()};
}
export function authorizationUrl(a,{reconsent=false}={}){
 const u=new URL(AUTH),p={client_id:a.clientId||'dynamic_agent_client',ext_agent_host_id:a.host,response_type:'code',redirect_uri:a.redirect,scope:SCOPE,resource:RESOURCE,state:a.state,nonce:a.nonce,code_challenge_method:'S256',code_challenge:createHash('sha256').update(a.verifier).digest('base64url')};
 if(!a.clientId)p.agent_name_hint='PlanejaTech';else if(reconsent)p.prompt='consent';
 for(const [k,v] of Object.entries(p))u.searchParams.set(k,v);return u;
}
export function parseCallback(a,url){
 const u=new URL(url);if(u.origin+u.pathname!==a.redirect||Array.from(u.searchParams.keys()).some(k=>u.searchParams.getAll(k).length!==1))fail('callback_invalid');
 if(!match(a.state,u.searchParams.get('state')))fail('callback_state');
 const iss=u.searchParams.get('iss');if(iss!==null&&iss!==ISSUER)fail('callback_invalid');
 const error=u.searchParams.get('error');if(error)fail(error==='access_denied'?'consent_declined':'callback_invalid');
 const code=u.searchParams.get('code'),reported=u.searchParams.get('client_id'),clientId=a.clientId||reported;
 if(!clean(code,4096)||!validClient(clientId)||a.clientId&&reported!==null&&reported!==a.clientId)fail('callback_invalid');return {code,clientId};
}
export function permissions(scope){const scopes=typeof scope==='string'?scope.split(/\s+/).filter(x=>/^[A-Za-z0-9._:-]{1,120}$/.test(x)):[];return {scopes,sharing:scopes.includes('chatgpt.tokens.use.direct')&&scopes.includes('resource.invoke')}}
function decode(s){if(typeof s!=='string'||s.length>32768||!/^[-_A-Za-z0-9]+$/.test(s))fail('invalid_identity');const b=Buffer.from(s,'base64url');if(b.toString('base64url')!==s)fail('invalid_identity');return b}
export function verifyIdentity(jwt,jwks,{clientId,nonce,now=Date.now()/1000,subject}){
 try{const parts=jwt.split('.');if(parts.length!==3)fail('invalid_identity');const h=JSON.parse(decode(parts[0])),p=JSON.parse(decode(parts[1]));
 if(h.alg!=='RS256'||!clean(h.kid)||h.crit||!Array.isArray(jwks))fail('invalid_identity');
 const candidates=jwks.filter(j=>j.kid===h.kid&&j.kty==='RSA'&&(!j.alg||j.alg==='RS256')&&(!j.use||j.use==='sig'));if(candidates.length!==1)fail('invalid_identity');
 const key=createPublicKey({key:candidates[0],format:'jwk'});if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048||!verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),key,decode(parts[2])))fail('invalid_identity');
 const audience=typeof p.aud==='string'?p.aud===clientId:Array.isArray(p.aud)&&p.aud.includes(clientId)&&(p.aud.length===1||p.azp===clientId);
 if(p.iss!==ISSUER||!audience||!Number.isSafeInteger(p.exp)||p.exp<=now||p.nbf!==undefined&&(!Number.isSafeInteger(p.nbf)||p.nbf>now+30)||p.iat!==undefined&&(!Number.isSafeInteger(p.iat)||p.iat>now+30)||nonce!==undefined&&!match(nonce,p.nonce)||!clean(p.sub,300)||subject!==undefined&&!match(subject,p.sub))fail('invalid_identity');
 return {iss:p.iss,sub:p.sub,email:clean(p.email,254)?p.email:null};
 }catch{fail('invalid_identity')}
}
async function readBounded(response,max=1_000_000){if(!response.body)fail('provider_unavailable');const reader=response.body.getReader(),chunks=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>max)fail('response_too_large');chunks.push(value)}return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks.map(x=>Buffer.from(x))))}finally{try{await reader.cancel()}catch{}reader.releaseLock()}}
const safeErrors=new Set(['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired','refresh_token_invalidated','refresh_token_reused','invalid_client','subscription_sharing_user_not_eligible','subscription_sharing_usage_limit_exceeded','subscription_sharing_usage_unavailable','subscription_sharing_unsupported_capability','subscription_sharing_route_not_supported','subscription_sharing_invalid_user','chatpass_v2_scope_not_authorized','chatpass_v2_invalid_authorization_context','subscription_sharing_user_unavailable']);
async function checked(r){if(r.ok)return r;let code;try{const body=JSON.parse(await readBounded(r,16384));const v=typeof body.error==='string'?body.error:body.error?.code;if(safeErrors.has(v))code=v}catch{}fail(code||({401:'auth_required',403:'not_eligible',429:'usage_limit',503:'provider_unavailable'}[r.status]||'provider_unavailable'))}
async function completedStream(r){const reader=r.body?.getReader();if(!reader)fail('incomplete_response');const decoder=new TextDecoder('utf-8',{fatal:true});let buffer='',out='',doneEvent=false,total=0;function event(raw){const data=raw.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');if(!data||data==='[DONE]')return;let j;try{j=JSON.parse(data)}catch{fail('incomplete_response')}if(j.type==='response.output_text.delta'&&typeof j.delta==='string')out+=j.delta;if(j.type==='response.failed'||j.type==='response.incomplete'||j.type==='error')fail('incomplete_response');if(j.type==='response.completed')doneEvent=true;if(out.length>24000)fail('response_too_large')}
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>1_000_000)fail('response_too_large');buffer+=decoder.decode(value,{stream:true});let m;while((m=buffer.match(/\r?\n\r?\n/))){event(buffer.slice(0,m.index));buffer=buffer.slice(m.index+m[0].length)}}buffer+=decoder.decode();if(buffer.trim())event(buffer);if(!doneEvent||!out.trim())fail('incomplete_response');return out}finally{try{await reader.cancel()}catch{}reader.releaseLock()}}
export function createPlanTransport({fetchImpl,authorized=false}={}){
 if(typeof fetchImpl!=='function'){if(authorized!==true||process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')fail('external_not_authorized');fetchImpl=globalThis.fetch}
 const request=async(url,opts={})=>{let r;try{r=await fetchImpl(url,{...opts,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(45000)})}catch{fail('provider_unavailable')}return checked(r)};
 const form=async(url,body)=>JSON.parse(await readBounded(await request(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams(body).toString()})));
 const bearer=a=>{if(!clean(a,32768))fail('auth_required');return {Authorization:'Bearer '+a,Accept:'application/json'}};
 return {
 exchange:(a,c)=>form(TOKEN,{grant_type:'authorization_code',client_id:c.clientId,code:c.code,code_verifier:a.verifier,redirect_uri:a.redirect,resource:RESOURCE}),
 refresh:(clientId,refresh_token)=>form(TOKEN,{grant_type:'refresh_token',client_id:clientId,refresh_token,resource:RESOURCE}),
 async jwks(){const r=JSON.parse(await readBounded(await request(JWKS,{method:'GET',headers:{Accept:'application/json'}})));if(!Array.isArray(r.keys))fail('invalid_identity');return r.keys},
 async revoke(clientId,refresh_token){await request(REVOKE,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,token:refresh_token,token_type_hint:'refresh_token'}).toString()});return true},
 async models(access){const json=JSON.parse(await readBounded(await request(RESOURCE+'/models',{method:'GET',headers:bearer(access)})));if(!Array.isArray(json.models)||json.models.length>10000)fail('invalid_catalog');const seen=new Set(),out=[];for(const x of json.models){if(x?.visibility!=='list')continue;if(!clean(x.slug)||!clean(x.display_name)||seen.has(x.slug)||JSON.stringify(x).includes(access))fail('invalid_catalog');seen.add(x.slug);out.push({id:x.slug,label:x.display_name})}return out},
 async infer(access,model,prompt){if(!clean(model)||!clean(prompt,2000))fail('invalid_prompt');const r=await request(RESOURCE+'/responses',{method:'POST',headers:{...bearer(access),'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({model,input:[{role:'user',content:prompt}],store:false,stream:true})});return completedStream(r)}
 }
}
// Listener belongs to the process, never to a renderer. Invalid state does not consume a valid attempt.
export async function startCallback({host,clientId,timeoutMs=180000}){
 let a,resolveResult,rejectResult,settled=false,timer;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject});result.catch(()=>{});
 function finish(err,val){if(settled)return;settled=true;clearTimeout(timer);server.close();err?rejectResult(err):resolveResult(val)}
 const server=createServer({requestTimeout:10000,headersTimeout:8000,maxHeaderSize:8192},(req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");res.setHeader('Content-Type','text/plain; charset=utf-8');if(!a||req.method!=='GET'||req.headers.host!==new URL(a.redirect).host||String(req.url).length>16000){res.writeHead(400);res.end('Solicitação inválida.');return}
 try{const c=parseCallback(a,new URL(req.url,a.redirect));res.writeHead(200);res.end('Retorne ao PlanejaTech. O código será verificado localmente.');finish(null,c)}catch(e){res.writeHead(400);res.end('Não foi possível concluir esta autorização.');if(e.code==='consent_declined')finish(e)}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const redirect='http://127.0.0.1:'+server.address().port+'/auth/callback';a=createAttempt({host,clientId,redirect});timer=setTimeout(()=>{const e=Error('authorization_timeout');e.code='authorization_timeout';finish(e)},timeoutMs);timer.unref?.();
 return {attempt:a,result,cancel:()=>{const e=Error('cancelled');e.code='cancelled';finish(e)}}
}
