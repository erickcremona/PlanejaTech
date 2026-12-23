import {openSync,closeSync,lstatSync,fstatSync,readSync,writeSync,fsyncSync,linkSync,unlinkSync,constants} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {contained,assertNoLinks} from './paths.mjs';
export const releaseArtifactLimit=256*1024*1024;
export function assertWindowsDestination(path){
 const normalized=path.replaceAll('\\','/');
 const parts=normalized.replace(/^[a-z]:\//i,'/').split('/').filter(part=>part&&part!=='.'&&part!=='..');
 const device=/^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|(?:com|lpt)[1-9¹²³])$/i;
 if(/^\/{2}[?.]\//.test(normalized)||parts.some(part=>/[:<>"|?*\x00-\x1f]|[ .]$/.test(part)||device.test(part.split('.')[0].trimEnd())))throw new Error('destino Windows inválido: use um caminho de arquivo comum, sem nomes reservados ou fluxos alternativos');
}
const same=(a,b)=>['dev','ino','size','mtimeNs','ctimeNs','nlink'].every(key=>a[key]===b[key]);
function stream(path,expected,out){
 assertNoLinks(path);
 const before=lstatSync(path,{bigint:true});
 if(!before.isFile()||before.size<1n||before.size>BigInt(releaseArtifactLimit))throw new Error('artefato inválido ou acima de 256 MiB');
 if(before.nlink!==1n)throw new Error('hardlink não permitido para artefato');
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  if(!same(before,fstatSync(fd,{bigint:true})))throw new Error('artefato alterado na abertura');
  const hash=createHash('sha256'),buffer=Buffer.allocUnsafe(1024*1024);let size=0;
  for(;;){
   const n=readSync(fd,buffer,0,buffer.length,null);
   if(!n)break;
   size+=n;if(size>before.size)throw new Error('artefato cresceu durante a leitura');
   hash.update(buffer.subarray(0,n));
   if(out!==undefined)for(let offset=0;offset<n;){const count=writeSync(out,buffer,offset,n-offset);if(!count)throw new Error('cópia interrompida');offset+=count;}
  }
  const digest=hash.digest('hex');
  assertNoLinks(path);
  if(BigInt(size)!==before.size||digest!==expected||!same(before,fstatSync(fd,{bigint:true}))||!same(before,lstatSync(path,{bigint:true})))throw new Error('artefato alterado');
  return before;
 }finally{closeSync(fd);}
}
export function verifyDistributedArtifact(path,expected){stream(path,expected);}
export function releaseArtifact(repo,artifact,destination){
 if(!artifact||typeof artifact.path!=='string'||!/^qa-artifacts\//.test(artifact.path)||artifact.path.includes('\\')||artifact.path.split('/').some(part=>!part||part==='.'||part==='..')||!/^[a-f0-9]{64}$/.test(artifact.sha256))throw new Error('caminho ou SHA-256 de artefato inválido');
 const source=contained(repo,artifact.path);
 if(destination===undefined)return stream(source,artifact.sha256);
 assertNoLinks(destination);
 const temporary=destination+'.release-'+randomUUID()+'.tmp';
 const fd=openSync(temporary,'wx',0o600);
 try{
  let before;
  try{before=stream(source,artifact.sha256,fd);fsyncSync(fd);}finally{closeSync(fd);}
  const copied=stream(temporary,artifact.sha256);
  assertNoLinks(source);assertNoLinks(destination);
  if(!same(before,lstatSync(source,{bigint:true}))||!same(copied,lstatSync(temporary,{bigint:true})))throw new Error('artefato alterado antes da distribuição');
  linkSync(temporary,destination); // fail closed on collision or unsupported filesystem
 }finally{unlinkSync(temporary);}
}
