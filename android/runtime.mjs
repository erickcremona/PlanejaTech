// Local Android composition. Only files in the app's private directory are used.
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join,dirname,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';
export function probeAndroidProtector(protector){
 const plain=randomBytes(32);let cipher,again;try{cipher=Buffer.from(protector.protect(plain));again=Buffer.from(protector.unprotect(cipher));if(cipher.includes(plain)||!again.equals(plain)||cipher.length>32768)return false;const altered=Buffer.from(cipher);altered[altered.length-1]^=1;try{protector.unprotect(altered);return false}catch{return true}}catch{return false}finally{plain.fill(0);cipher?.fill(0);again?.fill(0)}
}
export async function startAndroidSession({dataDirectory,handoff,fixture=false,nativeProtector=null,requireAssets=true}){
 if(!isAbsolute(dataDirectory)||!isAbsolute(handoff)||dirname(handoff)===dataDirectory)throw Error('invalid_android_paths');
 const nativeProof=process.platform==='android'&&nativeProtector&&probeAndroidProtector(nativeProtector)===true;
 const nativeReady=!fixture&&nativeProof;
 let runtime,live=false;
 if(nativeReady){try{runtime=await startLocalApplication({dataDirectory,requireAssets,planInterface:true,planIntegrationAuthorization:()=>true,integrationDirectory:join(dirname(dataDirectory),'vault'),nativeProtector});live=true}catch{/* a provider/cofre problem cannot block local planning */}}
 runtime??=await startLocalApplication({dataDirectory,requireAssets,planInterface:true});
 const tmp=handoff+'.pending';try{writeFileSync(tmp,JSON.stringify({launchUrl:runtime.launchUrl,vaultVerified:!!nativeProof,live,runtime:process.version,platform:process.platform}),{mode:0o600,flag:'wx'});renameSync(tmp,handoff);return runtime}catch(e){try{unlinkSync(tmp)}catch{}await runtime.close();throw e}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dataDirectory,handoff,mode,library]=process.argv.slice(2);let nativeProtector=null;
 if(library){try{const mod={exports:{}};process.dlopen(mod,library);nativeProtector=mod.exports}catch{/* fail closed to fixture */}}
 startAndroidSession({dataDirectory,handoff,fixture:mode!=='live',nativeProtector}).catch(()=>{console.error('PLANEJATECH_ANDROID_START_FAILED');process.exitCode=1});
}
