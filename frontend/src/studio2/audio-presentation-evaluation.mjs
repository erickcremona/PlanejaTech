// OFF browser evaluation only. No external reader, native, rights, or final
// output destination claim. Explicit server state + digest of actual bytes.
export const evaluationEndpoint='/api/studio2/audio-presentation-lab';
export const evaluationProfile='libreoffice-compatible-audio-structural-lab';
const flags={qualification:'not_established',readerPlaybackVerified:false,structuralOnly:true,gateEffect:'none'};
const exact=(s,keys)=>s&&Object.getPrototypeOf(s)===Object.prototype&&Object.keys(s).length===keys.length&&keys.every(k=>Object.hasOwn(s,k));
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const matchesFlags=s=>Object.entries(flags).every(([k,v])=>s[k]===v),flagKeys=Object.keys(flags),modes=['global','perSlide'],limit=64*1024*1024,part=128*1024;
export function evaluationStatus(s){
 if(!s||!matchesFlags(s)||!int(s.generation,0))throw Error('Estado da avaliação inválido.');
 if(s.status==='empty'){if(!exact(s,['status','generation',...flagKeys]))throw Error('Estado inválido.');return s}
 if(!['reserved','ready_structural_only'].includes(s.status)||!id(s.intentId)||!id(s.projectId)||!int(s.revision,1)||!modes.includes(s.audioMode)||typeof s.current!=='boolean')throw Error('Estado inválido.');
 const manifestRequired=s.status==='ready_structural_only'&&s.current;
 if(!exact(s,['status','generation','intentId','projectId','revision','audioMode','current',...flagKeys,...(manifestRequired?['manifest']:[])]))throw Error('Estado inválido.');
 if(manifestRequired){const m=s.manifest;if(!exact(m,['id','format','bytes','sha256','audioMode',...flagKeys])||!matchesFlags(m)||!id(m.id)||m.format!=='pptx'||m.audioMode!==s.audioMode||!int(m.bytes,1,limit)||!hash(m.sha256))throw Error('Manifesto inválido.')}
 return s;
}
export function boundEvaluation(s,q,state){
 const v=evaluationStatus(s);if(v.status!==state||v.intentId!==q.intentId||v.generation!==q.expectedGeneration||v.projectId!==q.projectId||v.revision!==q.expectedRevision||v.audioMode!==q.audioMode||!v.current)throw Error('A preparação não corresponde à escolha.');return v;
}
export function evaluationChoice(s){return {intentId:s.intentId,expectedGeneration:s.generation,projectId:s.projectId,expectedRevision:s.revision,audioMode:s.audioMode}}
export async function evaluationBlob(post,expected,signal){
 const s=boundEvaluation(await post({action:'status'}),evaluationChoice(expected),'ready_structural_only'),m=s.manifest;
 if(JSON.stringify(m)!==JSON.stringify(expected.manifest))throw Error('A cópia mudou.');
 const bytes=new Uint8Array(m.bytes);
 for(let offset=0;offset<m.bytes;offset+=part){signal.throwIfAborted();const length=Math.min(part,m.bytes-offset),v=await post({action:'read',intentId:s.intentId,expectedGeneration:s.generation,exportId:m.id,offset,length});signal.throwIfAborted();
  if(!exact(v,['offset','length','sha256','data',...flagKeys])||!matchesFlags(v)||v.offset!==offset||v.length!==length||v.sha256!==m.sha256||typeof v.data!=='string'||v.data.length!==4*Math.ceil(length/3))throw Error('Bloco inválido.');
  const raw=atob(v.data);if(raw.length!==length||btoa(raw)!==v.data)throw Error('Bloco inválido.');bytes.set(Uint8Array.from(raw,x=>x.charCodeAt(0)),offset);
 }
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');signal.throwIfAborted();if(digest!==m.sha256)throw Error('A cópia não confere.');
 const end=boundEvaluation(await post({action:'status'}),evaluationChoice(expected),'ready_structural_only');signal.throwIfAborted();if(JSON.stringify(end.manifest)!==JSON.stringify(m))throw Error('A cópia mudou.');
 return new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
}
