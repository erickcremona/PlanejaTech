import {win32 as path} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {verifyNativeVault,verifyLiveCatalogEnvironment} from './catalog-native-proof.mjs';
import {readVerifiedPackageRelease} from './catalog-online-launcher.mjs';
import {prepareHomologationBase,describeLaunchFailure} from './private-storage.mjs';
import {acquireFrontendLease} from './session-lock.mjs';

export function homologationDirectory(base) {
 if(typeof base!=='string'||!/^[A-Za-z]:\\[^\\]/.test(base)||base.includes('\0')||base.slice(2).includes(':')||path.normalize(base)!==base||base.endsWith('\\'))throw Error('local_application_directory_unavailable');
 return path.join(base,'PlanejaTech-Catalogo-v6','data');
}
export function homologationVaultDirectory(base){return path.join(path.dirname(homologationDirectory(base)),'vault');}
export async function runIntegratedGate({confirm,prove,start}){let online=false;if(await confirm()===true){try{online=(await prove())?.status==='verified'}catch{online=false}}return start(online)}
export async function runAutomaticIntegratedGate({available,prove,start}){let online=false;try{if(await available()===true)online=(await prove())?.status==='verified'}catch{}return start(online)}
export async function startHomologation(base=process.env.LOCALAPPDATA,liveAuthorization=null,{interfaceKind='web',expectedVersionName}={}){
 if(process.platform!=='win32')throw Error('windows_required');
 if(!['web','desktop'].includes(interfaceKind))throw Error('invalid_package_release');
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 const required=interfaceKind==='desktop'?(await import('../../desktop/policy.mjs')).desktopRequired:undefined;
 if(interfaceKind==='desktop'&&typeof expectedVersionName!=='string')throw Error('invalid_package_release');
 const applicationRelease=readVerifiedPackageRelease(root,required,{expectedVersionName});
 const {startLocalApplication}=await import('../../src/runtime/local-app.mjs');
 return startLocalApplication({dataDirectory:homologationDirectory(base),requireAssets:true,applicationRelease,...(liveAuthorization?{planIntegrationAuthorization:liveAuthorization,integrationDirectory:homologationVaultDirectory(base)}:{})});
}
async function main(){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 try{readVerifiedPackageRelease(root)}catch{console.error(describeLaunchFailure('package'));process.exitCode=1;return;}
 if(!['runtime/node.exe','src/runtime/local-app.mjs','frontend/dist/index.html','frontend/dist/.vite/manifest.json','packaging/homologacao/session-lock.mjs'].every(name=>existsSync(path.join(root,name)))){console.error(describeLaunchFailure('package'));process.exitCode=1;return;}
 let privateBase;
 try{
  privateBase=await prepareHomologationBase(process.env.LOCALAPPDATA,async()=>{
   console.log('PlanejaTech - Estudio - IA integrada v6.5 (DESENVOLVIMENTO). Use APENAS dados ficticios.');
   console.log('Na primeira abertura, o PlanejaTech cria uma pasta privada do ensaio Estudio - IA integrada v6. Dados e permissoes anteriores ficam intactos.');
   const rl=createInterface({input:process.stdin,output:process.stdout});try{return /^s$/i.test((await rl.question('Preparar a pasta privada? [S/N] ')).trim())}finally{rl.close()}
  });
 }catch{console.error(describeLaunchFailure('storage'));process.exitCode=1;return;}
 if(privateBase.status==='cancelled'){console.log('Preparacao cancelada. Nenhum dado foi gravado.');return;}
 let lease;try{lease=acquireFrontendLease(privateBase.dir)}catch(error){console.error(describeLaunchFailure(error?.code==='session_in_use'?'session':'storage'));process.exitCode=1;return;}
 let app,onlineConsent=false;
 try{app=await runAutomaticIntegratedGate({available:()=>!process.argv.includes('--offline')&&verifyLiveCatalogEnvironment(),prove:()=>verifyNativeVault(privateBase.dir),start:async online=>{onlineConsent=online;if(online){try{console.log('Cofre verificado. IA online disponivel apos configuracao e confirmacao de cada pedido.');return await startHomologation(privateBase.dir,()=>onlineConsent&&verifyLiveCatalogEnvironment())}catch{onlineConsent=false;console.log('IA online indisponivel. O planejamento offline permanece disponivel; sem chamadas externas.')}}else console.log('Modo offline. Nenhuma chamada externa.');return startHomologation(privateBase.dir)}})}catch(error){lease.close();console.error(describeLaunchFailure(error?.message==='storage_error'||error?.code==='storage_error'?'storage':error?.message==='invalid_build'?'package':'startup'));process.exitCode=1;return;}
 try{
  const explorer=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
  const child=spawn(explorer,[app.launchUrl],{shell:false,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
  child.unref();
 }catch{try{await app.close()}finally{lease.close()}console.error(describeLaunchFailure('browser'));process.exitCode=1;return;}
 console.log('PlanejaTech - Estudio - IA integrada v6.5 (DESENVOLVIMENTO). Use APENAS dados ficticios.');
 console.log('Ao terminar, feche a aba e pressione Ctrl+C nesta janela.');
 const shutdown=()=>{onlineConsent=false;return app.close().finally(()=>lease.close()).then(()=>process.exit(0),()=>process.exit(1))};
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 main().catch(()=>{console.error(describeLaunchFailure('startup'));process.exitCode=1});
}
