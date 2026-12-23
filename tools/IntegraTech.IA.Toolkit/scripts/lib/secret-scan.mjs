import { execFileSyncWithFileFallback as execFileSync } from './process-fallback.mjs';
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertNoLinks, contained } from './paths.mjs';
import { scanText } from './secret-patterns.mjs';
export { scanText } from './secret-patterns.mjs';

const limits={entries:20_000,fileBytes:2*1024*1024,totalBytes:128*1024*1024,depth:48};
const operationalRoots=new Set(['.scratch','.integratech','qa-artifacts','runtime-publish','node_modules']);
const privateDirectory=/^(?:\.codex-(?:remote-)?attachments|\.aws|\.ssh)$/i;
const privatePath=path=>path.split(/[\\/]/).some(part=>privateDirectory.test(part));
const repoStat = path => {try{return lstatSync(path,{bigint:true});}catch(error){if(error.code!=='ENOENT')throw error;}};
const same=(a,b)=>['dev','ino','size','nlink','ctimeNs','mtimeNs'].every(key=>a[key]===b[key]);

function* archiveFiles(root,scope={entries:0},prefix='',depth=0){
  if(depth>limits.depth)throw new Error('archive_inventory_limit');
  const dir=opendirSync(prefix?contained(root,prefix):root);
  try{
    for(let entry;(entry=dir.readSync());){
      if(++scope.entries>limits.entries)throw new Error('archive_inventory_limit');
      const path=prefix?prefix+'/'+entry.name:entry.name;
      if(!prefix&&operationalRoots.has(entry.name)&&entry.isDirectory()&&!entry.isSymbolicLink())continue;
      if(entry.isDirectory()&&!entry.isSymbolicLink()&&!privateDirectory.test(entry.name))yield* archiveFiles(root,scope,path,depth+1);
      else yield path;
    }
  }finally{dir.closeSync();}
}
function boundedFile(path,stat){
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try{
    if(!same(stat,fstatSync(fd,{bigint:true})))throw new Error('file_changed_during_scan');
    const bytes=Buffer.alloc(Number(stat.size)+1);
    let total=0;
    for(let n;total<bytes.length&&(n=readSync(fd,bytes,total,bytes.length-total,null));)total+=n;
    assertNoLinks(path);
    const after=repoStat(path);
    if(total!==Number(stat.size)||!after||!same(stat,after)||!same(stat,fstatSync(fd,{bigint:true})))throw new Error('file_changed_during_scan');
    return bytes.subarray(0,total);
  }finally{closeSync(fd);}
}
export function scanRepository(repo,{listFiles}={}){
  const root=resolve(repo);assertNoLinks(root);
  const git=repoStat(resolve(root,'.git'));
  const archive=!listFiles&&!git;
  const scope=archive?'archive_worktree_patterns_only':'tracked_worktree_patterns_only';
  const findings=[];
  let scanned=0,binary_skipped=0,bytesRead=0,count=0;
  try{
    if(git?.isSymbolicLink())throw new Error('unsafe_git_metadata');
    const files=listFiles?listFiles():archive?archiveFiles(root):execFileSync('git',['-C',root,'ls-files','--cached','-z'],{encoding:'utf8',windowsHide:true,maxBuffer:2*1024*1024,timeout:8000}).split('\0').filter(Boolean);
    for(const path of files){
      if(++count>limits.entries)throw new Error('archive_inventory_limit');
      if(privatePath(path)||/(^|\/)(?:\.scratch|qa-artifacts|runtime-publish|bin|obj|secrets)(\/|$)|\.(?:pem|pfx|key|log|trx)$/i.test(path)
        || /(^|\/)\.env(?:\.|$)/i.test(path) && !path.endsWith('.env.example')){
        findings.push({path,rule:'local_or_sensitive_file'});continue;
      }
      let full;
      try{full=contained(root,path);}catch{findings.push({path,rule:'unsafe_file_link'});continue;}
      const stat=repoStat(full);
      if(!stat){if(archive)findings.push({path,rule:'file_changed_during_scan'});continue;}
      if(!stat.isFile()||stat.nlink!==1n){findings.push({path,rule:'unsafe_file_link'});continue;}
      if(stat.size>BigInt(limits.fileBytes)){findings.push({path,rule:'file_exceeds_scan_limit'});continue;}
      bytesRead+=Number(stat.size);
      if(bytesRead>limits.totalBytes)throw new Error('archive_inventory_limit');
      let data;
      try{data=boundedFile(full,stat);}catch{findings.push({path,rule:'file_changed_during_scan'});continue;}
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(data);if(text.includes('\0'))throw new Error('binary');}
      catch{binary_skipped++;continue;}
      scanned++;
      findings.push(...scanText(text).map(rule=>({path,rule})));
    }
  }catch(error){
    findings.push({path:'.',rule:['archive_inventory_limit','unsafe_git_metadata'].includes(error.message)?error.message:'inventory_unavailable'});
  }
  return {status:findings.length?'blocked':'passed',scanned,binary_skipped,findings,scope};
}
