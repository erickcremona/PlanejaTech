import {win32 as path} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';

export function homologationDirectory(base) {
 if(typeof base!=='string'||!/^[A-Za-z]:\\[^\\]/.test(base)||base.includes('\0')||base.slice(2).includes(':')||path.normalize(base)!==base||base.endsWith('\\'))throw Error('local_application_directory_unavailable');
 return path.join(base,'PlanejaTech-MSIX-Homologacao','data');
}
export async function startHomologation(base=process.env.LOCALAPPDATA){
 if(process.platform!=='win32')throw Error('windows_required');
 const {startLocalApplication}=await import('../../src/runtime/local-app.mjs');
 return startLocalApplication({dataDirectory:homologationDirectory(base),requireAssets:true});
}
async function main(){
 const app=await startHomologation();
 try{
  const explorer=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
  const child=spawn(explorer,[app.launchUrl],{shell:false,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
  child.unref();
 }catch{await app.close();throw Error('browser_unavailable')}
 console.log('PlanejaTech - Homologacao MSIX. Use APENAS dados ficticios.');
 console.log('Ao terminar, feche a aba e pressione Ctrl+C nesta janela.');
 const shutdown=()=>app.close().then(()=>process.exit(0),()=>process.exit(1));
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 main().catch(()=>{console.error('Nao foi possivel abrir o PlanejaTech. Confira a instalacao e o navegador padrao.');process.exitCode=1});
}
