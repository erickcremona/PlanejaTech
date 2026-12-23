import {win32 as path} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {prepareHomologationBase,describeLaunchFailure} from './private-storage.mjs';

export function homologationDirectory(base) {
 if(typeof base!=='string'||!/^[A-Za-z]:\\[^\\]/.test(base)||base.includes('\0')||base.slice(2).includes(':')||path.normalize(base)!==base||base.endsWith('\\'))throw Error('local_application_directory_unavailable');
 return path.join(base,'PlanejaTech-Homologacao','data');
}
export async function startHomologation(base=process.env.LOCALAPPDATA){
 if(process.platform!=='win32')throw Error('windows_required');
 const {startLocalApplication}=await import('../../src/runtime/local-app.mjs');
 return startLocalApplication({dataDirectory:homologationDirectory(base),requireAssets:true});
}
async function main(){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 if(!['runtime/node.exe','src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json'].every(name=>existsSync(path.join(root,name)))){console.error(describeLaunchFailure('package'));process.exitCode=1;return;}
 let privateBase;
 try{
  privateBase=await prepareHomologationBase(process.env.LOCALAPPDATA,async()=>{
   console.log('PlanejaTech - Homologacao. Use APENAS dados ficticios.');
   console.log('Na primeira abertura, o PlanejaTech cria uma pasta privada de ensaio. Dados e permissoes anteriores ficam intactos.');
   const rl=createInterface({input:process.stdin,output:process.stdout});try{return /^s$/i.test((await rl.question('Preparar a pasta privada? [S/N] ')).trim())}finally{rl.close()}
  });
 }catch{console.error(describeLaunchFailure('storage'));process.exitCode=1;return;}
 if(privateBase.status==='cancelled'){console.log('Preparacao cancelada. Nenhum dado foi gravado.');return;}
 let app;
 try{app=await startHomologation(privateBase.dir)}catch(error){console.error(describeLaunchFailure(error?.message==='storage_error'||error?.code==='storage_error'?'storage':error?.message==='invalid_build'?'package':'startup'));process.exitCode=1;return;}
 try{
  const explorer=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
  const child=spawn(explorer,[app.launchUrl],{shell:false,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
  child.unref();
 }catch{await app.close();console.error(describeLaunchFailure('browser'));process.exitCode=1;return;}
 console.log('PlanejaTech - Homologacao. Use APENAS dados ficticios.');
 console.log('Ao terminar, feche a aba e pressione Ctrl+C nesta janela.');
 const shutdown=()=>app.close().then(()=>process.exit(0),()=>process.exit(1));
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 main().catch(()=>{console.error(describeLaunchFailure('startup'));process.exitCode=1});
}
