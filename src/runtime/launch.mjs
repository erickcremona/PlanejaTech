import {spawn} from 'node:child_process';
import {homedir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {startLocalApplication} from './local-app.mjs';

// Initial local developer launcher; no installation or distribution is claimed.
// The URL contains an ephemeral token: never record it in logs.
async function main(){
 const platform=process.platform;
 const base=platform==='win32'?process.env.LOCALAPPDATA:platform==='linux'?(process.env.XDG_DATA_HOME||join(homedir(),'.local','share')):null;
 if(!base||!isAbsolute(base))throw Error('local_application_directory_unavailable');
 const app=await startLocalApplication({dataDirectory:join(base,'PlanejaTech','data'),requireAssets:true});
 let child;
 try{
  child=spawn(platform==='win32'?'explorer.exe':'xdg-open',[app.launchUrl],{shell:false,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.unref();
 }catch{await app.close();throw Error('browser_unavailable');}
 const shutdown=()=>app.close().then(()=>process.exit(0),()=>process.exit(1));
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
main().catch(()=>{console.error('Não foi possível abrir o PlanejaTech. Confira a instalação e o diretório local.');process.exitCode=1;});
