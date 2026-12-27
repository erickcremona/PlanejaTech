import {validateReleaseIdentity} from '../src/runtime/application-release.mjs';
// Local Android composition. Only files in the app's private directory are used.
import {startLocalApplication} from '../src/runtime/local-app.mjs';
import {writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join,dirname,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';
export function probeAndroidProtector(protector){
 const plain=randomBytes(32);let cipher,again;try{cipher=Buffer.from(protector.protect(plain));again=Buffer.from(protector.unprotect(cipher));if(cipher.includes(plain)||!again.equals(plain)||cipher.length>32768)return false;const altered=Buffer.from(cipher);altered[altered.length-1]^=1;try{protector.unprotect(altered);return false}catch{return true}}catch{return false}finally{plain.fill(0);cipher?.fill(0);again?.fill(0)}
}
export function parseNativeReleaseArguments(mode,codeText,versionName,source){
 if(!['live','fixture'].includes(mode)||typeof codeText!=='string'||!(/^[1-9][0-9]{0,9}$/u).test(codeText))throw Error('invalid_android_release');
 const versionCode=Number(codeText);
 if(versionName!=='6.5.'+versionCode)throw Error('invalid_android_release');
 const expectedKind=mode==='fixture'?'fixture':'packaged';
 return validateReleaseIdentity({schema:1,kind:expectedKind,versionCode,versionName,source},{expectedKind,expectedNativeVersion:{versionCode,versionName}});
}
export async function startAndroidSession({dataDirectory,handoff,fixture=false,nativeProtector=null,requireAssets=true,nativeRelease=null}){
 if(!isAbsolute(dataDirectory)||!isAbsolute(handoff)||dirname(handoff)===dataDirectory)throw Error('invalid_android_paths');
 // Actual Android launch is never permitted to infer the installed version
 // from the shared frontend bundle. Only the local Node fixture may supply
 // an explicit synthetic default for the historical non-native test.
 if(nativeRelease===null){
  if(process.platform==='android'||!fixture||requireAssets)throw Error('invalid_android_release');
  nativeRelease=parseNativeReleaseArguments('fixture','66','6.5.66','0'.repeat(40));
 }
 if(process.platform!=='android'&&!fixture)throw Error('invalid_android_release');
 const release=validateReleaseIdentity(nativeRelease,{expectedKind:fixture?'fixture':'packaged'});
 const versionOptions=fixture?{versionedTermsFixture:release}:{applicationRelease:release};
 const nativeProof=process.platform==='android'&&nativeProtector&&probeAndroidProtector(nativeProtector)===true;
 const nativeReady=!fixture&&nativeProof;
 let runtime,live=false;
 if(nativeReady){try{runtime=await startLocalApplication({dataDirectory,requireAssets,planInterface:true,...versionOptions,planIntegrationAuthorization:()=>true,integrationDirectory:join(dirname(dataDirectory),'vault'),nativeProtector});live=true}catch{/* a provider/cofre problem cannot block local planning */}}
 runtime??=await startLocalApplication({dataDirectory,requireAssets,planInterface:true,...versionOptions});
 const tmp=handoff+'.pending';try{writeFileSync(tmp,JSON.stringify({launchUrl:runtime.launchUrl,vaultVerified:!!nativeProof,live,runtime:process.version,platform:process.platform}),{mode:0o600,flag:'wx'});renameSync(tmp,handoff);return runtime}catch(e){try{unlinkSync(tmp)}catch{}await runtime.close();throw e}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [dataDirectory,handoff,mode,library,versionCode,versionName,source]=process.argv.slice(2);
 const nativeRelease=parseNativeReleaseArguments(mode,versionCode,versionName,source);let nativeProtector=null;
 if(library){try{const mod={exports:{}};process.dlopen(mod,library);nativeProtector=mod.exports}catch{/* fail closed to fixture */}}
 startAndroidSession({dataDirectory,handoff,fixture:mode!=='live',nativeProtector,nativeRelease}).catch(()=>{console.error('PLANEJATECH_ANDROID_START_FAILED');process.exitCode=1});
}
