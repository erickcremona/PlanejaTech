// Disposable C01 transport adapter. No UI/native deployment or destination proof.
const endpoint='/api/studio2',chunk=256*1024,limit=64*1024*1024;
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const optionalConsent=['videoOmission','omitPerSlideAudioConfirmed'];
const exact=(value,required,optional=[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>required.includes(k)||optional.includes(k));
const consentsValid=value=>optionalConsent.every(k=>!Object.hasOwn(value,k)||typeof value[k]==='boolean');
const sameConsents=(a,b)=>optionalConsent.every(k=>Object.hasOwn(a,k)===Object.hasOwn(b,k)&&(!Object.hasOwn(a,k)||a[k]===b[k]));
export async function bindC01TransportLab(post,intent,{fileName}={}){
 if(!exact(intent,['intentId','expectedGeneration','projectId','expectedRevision','format','readerProfile'],optionalConsent)||!consentsValid(intent)||!id(intent?.intentId)||!id(intent?.projectId)||!Number.isSafeInteger(intent.expectedRevision)||intent.expectedRevision<1||!Number.isSafeInteger(intent.expectedGeneration)||intent.expectedGeneration<0||intent.format!=='pptx'||intent.readerProfile!=='libreoffice-compatible')throw Error('Intenção inválida.');
 if(typeof fileName!=='string'||fileName.length>128||!/^[\p{L}\p{N}][\p{L}\p{N} _.-]*\.pptx$/iu.test(fileName)||fileName.includes('..'))throw Error('Nome inválido.');
 const s=await post(endpoint,{action:'presentationIntentStatus'}),m=s?.manifest;
 if(!exact(s,['status','generation','intentId','projectId','revision','current','choice','manifest'])||!exact(s.choice,['format','readerProfile'],optionalConsent)||!consentsValid(s.choice)||!sameConsents(s.choice,intent)||s.choice.format!==intent.format||!exact(m,['id','format','sha256','bytes','status'])||s?.status!=='ready'||s.current!==true||s.intentId!==intent.intentId||s.projectId!==intent.projectId||s.revision!==intent.expectedRevision||s.generation!==intent.expectedGeneration||s.choice?.readerProfile!==intent.readerProfile||m?.format!=='pptx'||m.status!=='ready'||!id(m.id)||!Number.isSafeInteger(m.bytes)||m.bytes<1||m.bytes>limit||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('Exportação indisponível para esta intenção.');
 const manifest=Object.freeze({id:m.id,format:m.format,bytes:m.bytes,sha256:m.sha256,mime:'application/vnd.openxmlformats-officedocument.presentationml.presentation',fileName});
 const binding=Object.freeze({action:'readReservedPresentation',intentId:intent.intentId,expectedGeneration:intent.expectedGeneration,exportId:m.id});
 return Object.freeze({manifest,async readPart(offset,length){
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(length)||length<1||length>chunk||offset+length>manifest.bytes)throw Error('Bloco inválido.');
  const part=await post(endpoint,{...binding,offset,length});
  if(part?.offset!==offset||part.length!==length||part.sha256!==manifest.sha256||typeof part.data!=='string'||part.data.length!==4*Math.ceil(length/3))throw Error('Bloco inválido.');
  const decoded=atob(part.data);if(decoded.length!==length||btoa(decoded)!==part.data)throw Error('Bloco inválido.');return part;
 }});
}
