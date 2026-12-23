import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir,platform} from 'node:os';
import {join} from 'node:path';

function probeSymlink(root,kind){
 const isDirectory=kind==='directory';
 const target=join(root,isDirectory?'target-directory':'target-file');
 const link=join(root,isDirectory?'directory-link':'file-link');
 if(isDirectory)mkdirSync(target);else writeFileSync(target,'probe');
 try{symlinkSync(target,link,platform()==='win32'?(isDirectory?'junction':'file'):(isDirectory?'dir':'file'));return {status:'available'};}
 catch(error){return {status:'unavailable',reason_code:'symlink_unavailable',error_code:['EPERM','EACCES','ENOSYS','ENOTSUP'].includes(error.code)?error.code:'UNKNOWN'};}
}

export function symlinkCapability(kind='all'){
 const root=mkdtempSync(join(tmpdir(),'integratech-host-capability-'));
 try{
  if(!['all','directory','file'].includes(kind))throw new Error('capability kind invalid');
  const directory=kind==='file'?null:probeSymlink(root,'directory');
  const file=kind==='directory'?null:probeSymlink(root,'file');
  const unavailable=[directory,file].filter(capability=>capability?.status==='unavailable');
  return {status:unavailable.length?'unavailable':'available',...(directory?{directory}:{}),...(file?{file}:{}),...(unavailable.length?{reason_code:'symlink_unavailable',error_code:unavailable[0].error_code}:{})};
 }finally{rmSync(root,{recursive:true,force:true});}
}
