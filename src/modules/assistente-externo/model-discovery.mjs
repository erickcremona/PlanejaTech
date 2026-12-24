const sources={openai:'https://api.openai.com/v1/models',anthropic:'https://api.anthropic.com/v1/models',google:'https://generativelanguage.googleapis.com/v1beta/models'};
export const lifecycleSources={openai:'https://developers.openai.com/api/docs/deprecations',anthropic:'https://platform.claude.com/docs/en/about-claude/model-deprecations',google:'https://aistudio.google.com/docs/deprecations.md'};
const fail=(code='catalog_unavailable')=>{const e=Error(code);e.code=code;throw e};
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9._:/-]{1,250}$/.test(v);
const safeLabel=v=>typeof v==='string'&&v.length<=200&&v.isWellFormed()&&!/[\u0000-\u001f\u007f]/u.test(v);
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T[^ ]+)?$/.test(v)||!Number.isFinite(Date.parse(v)))return null;return v.slice(0,10)};
function publicDate(v){if(date(v))return date(v);if(!/^[A-Z][a-z]{2,8} \d{1,2}, \d{4}$/.test(v))return null;const n=Date.parse(v+' UTC');return Number.isFinite(n)?new Date(n).toISOString().slice(0,10):null}
const clean=s=>s.replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').trim();
export function parseGeminiLifecycle(doc){
 const result=new Map();if(typeof doc!=='string'||doc.length>2_000_000)return result;
 function take(cells){if(cells.length<4)return;const [idCell,,when,replacement]=cells.map(clean),id=idCell.match(/^`([a-z0-9._-]+)`$/)?.[1];if(!id)return;
  const shutdownDate=publicDate(when),deprecated=!!shutdownDate||/deprecated|no longer available|automatically route/i.test(replacement),lifecycle=deprecated?'deprecated':/^No shutdown date announced$/i.test(when)?'active':'unknown';
  if(lifecycle==='unknown')return;
  const next=replacement.match(/^`([a-z0-9._-]+)`/)?.[1]??null;
  // If two statements conflict, preserve the more restrictive evidence.
  const prior=result.get(id);if(prior?.lifecycle==='deprecated'&&lifecycle==='active')return;
  result.set(id,{lifecycle,shutdownDate,replacement:next,dateQualifier:'earliest',source:lifecycleSources.google});
 }
 for(const row of doc.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi))take([...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(x=>x[1]));
 for(const line of doc.split('\n'))if(line.trim().startsWith('|')&&line.trim().endsWith('|'))take(line.trim().slice(1,-1).split('|'));
 return result;
}
async function bounded(response,limit){if(!response?.ok||!response.body)fail();const reader=response.body.getReader(),chunks=[];let count=0;try{for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;if(count>limit)fail();chunks.push(Buffer.from(value))}return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))}catch{try{await reader.cancel()}catch{}fail()}finally{reader.releaseLock()}}
function normalize(p,x,notices,key){if(!x||typeof x!=='object')fail();let id=p==='google'&&typeof x.name==='string'&&x.name.startsWith('models/')?x.name.slice(7):x.id;if(!safeId(id)||id.includes(key))fail();let label=x.display_name??x.displayName??id;if(!safeLabel(label)||label.includes(key))label=id;
 let lifecycle='unknown',shutdownDate=null,compatible=null,replacement=null,dateQualifier=null;
 if(p==='openai'){shutdownDate=date(x.shutdown_date);lifecycle=shutdownDate?'deprecated':x.shutdown_date===null?'active':'unknown'}
 if(p==='anthropic'){lifecycle=['active','deprecated','retired'].includes(x.lifecycle)?x.lifecycle:'unknown';shutdownDate=date(x.retires_at)}
 if(p==='google'){compatible=Array.isArray(x.supportedGenerationMethods)?x.supportedGenerationMethods.includes('generateContent'):null;({lifecycle='unknown',shutdownDate=null,replacement=null,dateQualifier=null}=notices.get(id)||{})}
 return {id,label,lifecycle,shutdownDate,compatible,replacement,dateQualifier,source:lifecycleSources[p]};
}
export function modelWarning(m){if(!m)return 'O modelo selecionado não aparece mais no catálogo da conta. Não significa necessariamente extinção.';if(m.lifecycle==='retired')return 'Modelo encerrado pelo provedor.';if(m.lifecycle==='deprecated')return 'Modelo em descontinuação.'+(m.shutdownDate?' Data '+(m.dateQualifier==='earliest'?'mais cedo anunciada':'informada')+': '+m.shutdownDate+'.':' Sem data informada.')+(m.replacement?' Alternativa indicada: '+m.replacement+'.':'');if(m.lifecycle==='unknown')return 'Ciclo de vida não confirmado pelo provedor.';return ''}
export function createModelDiscovery({fetchImpl,authorized=false}={}){
 if(typeof fetchImpl!=='function'){if(authorized!==true||process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw Error('external_not_authorized');fetchImpl=globalThis.fetch}
 return {async list(p,key){if(!Object.hasOwn(sources,p)||typeof key!=='string'||!/^[!-~]{1,1024}$/.test(key))fail();
 let notices=new Map();const signal=AbortSignal.timeout(30000),base={method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal},headers={Accept:'application/json'};
 if(p==='openai')headers.Authorization='Bearer '+key;
 if(p==='anthropic'){headers['x-api-key']=key;headers['anthropic-version']='2026-10-21'}
 if(p==='google')headers['x-goog-api-key']=key;
 try{if(p==='google'){try{const response=await fetchImpl(new URL(lifecycleSources.google),{...base,headers:{Accept:'text/markdown'}});notices=parseGeminiLifecycle(await bounded(response,2_000_000))}catch{/* unknown, not active */}}
 const rows=[],seen=new Set(),ids=new Set();let cursor=null;
 for(let page=0;page<100;page++){const url=new URL(sources[p]);url.searchParams.set(p==='google'?'pageSize':'limit','100');if(cursor)url.searchParams.set(p==='google'?'pageToken':p==='anthropic'?'after_id':'after',cursor);
 const response=await fetchImpl(url,{...base,headers});if([401,403].includes(response.status)){try{await response.body?.cancel()}catch{}fail('catalog_auth')}if(response.status===429){try{await response.body?.cancel()}catch{}fail('catalog_rate')}const data=JSON.parse(await bounded(response,2_000_000)),arr=p==='google'?data.models:data.data;if(!Array.isArray(arr))fail();
 for(const entry of arr){const m=normalize(p,entry,notices,key);if(ids.has(m.id)||rows.length>=10000)fail();ids.add(m.id);rows.push(m)}
 let next=null;if(p==='google'){if(data.nextPageToken!==undefined&&data.nextPageToken!==null){if(typeof data.nextPageToken!=='string'||data.nextPageToken.length>2048)fail();next=data.nextPageToken||null}}else{if(data.has_more===true){if(!safeId(data.last_id))fail();next=data.last_id}else if(data.has_more!==false&&data.has_more!==undefined)fail()}
 if(!next)return rows;if(seen.has(next)||next.includes(key))fail();seen.add(next);cursor=next}
 fail()}catch(error){fail(['catalog_auth','catalog_rate'].includes(error?.code)?error.code:'catalog_unavailable')}
 }}
}
