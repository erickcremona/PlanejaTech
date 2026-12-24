import {spawnSync} from 'node:child_process';import {win32 as path} from 'node:path';import {lstatSync,realpathSync} from 'node:fs';import {models} from './catalog.mjs';
const stages=new Set(['prepare','executable','utility_import','assembly_load','input_decode','dpapi_operation','output_encode','subprocess','invalid_output','roundtrip']);
const fail=(stage='prepare')=>{const e=Error('credential_protection_unavailable');e.stage=stages.has(stage)?stage:'prepare';throw e};
const failureStage=stderr=>{const m=typeof stderr==='string'?stderr.match(/(?:^|\r?\n)PLANEJA_DPAPI_STAGE=([a-z_]+)(?:\r?\n|$)/):null;return m&&stages.has(m[1])?m[1]:'subprocess'};
const providerOk=p=>models.some(m=>m.provider===p);
const secretOk=s=>typeof s==='string'&&/^[!-~]{1,1024}$/.test(s);
const command=mode=>String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$PSModuleAutoLoadingPreference='None'
$phase='utility_import'
$bytes=$null
$result=$null
try {
 Import-Module -Name ([System.IO.Path]::Combine($PSHOME,'Modules','Microsoft.PowerShell.Utility','Microsoft.PowerShell.Utility.psd1')) -ErrorAction Stop
 $phase='assembly_load'
 Microsoft.PowerShell.Utility\Add-Type -AssemblyName System.Security -ErrorAction Stop
 $phase='input_decode'
 $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
 $entropy=[System.Text.Encoding]::UTF8.GetBytes('PlanejaTech/ProviderVault/v1')
 $phase='dpapi_operation'
 $result=[System.Security.Cryptography.ProtectedData]::${mode==='protect'?'Protect':'Unprotect'}($bytes,$entropy,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
 $phase='output_encode'
 [Console]::Write([Convert]::ToBase64String($result))
} catch {
 [Console]::Error.WriteLine('PLANEJA_DPAPI_STAGE='+$phase)
 exit 1
} finally {
 if ($null -ne $result) { [Array]::Clear($result,0,$result.Length) }
 if ($null -ne $bytes) { [Array]::Clear($bytes,0,$bytes.Length) }
}
`;
export function makeDpapiInvocation(mode,buf,env=process.env){
 if(!['protect','unprotect'].includes(mode)||!Buffer.isBuffer(buf)||!buf.length||buf.length>32768)fail();
 const root=env.SystemRoot;if(typeof root!=='string'||!(/^[A-Za-z]:\\[^\\]/.test(root))||path.normalize(root)!==root||root.includes('\0'))fail();
 const system=path.join(root,'System32'),powershell=path.join(system,'WindowsPowerShell','v1.0'),exe=path.join(powershell,'powershell.exe');
 const safeEnv={SystemRoot:root,WINDIR:root,PATH:system,PSModulePath:path.join(powershell,'Modules')};
 for(const k of ['TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','HOMEDRIVE','HOMEPATH','SystemDrive','ProgramData','ProgramFiles','CommonProgramFiles'])if(typeof env[k]==='string'&&env[k])safeEnv[k]=env[k];
 return {exe,args:['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command(mode),'utf16le').toString('base64')],options:{shell:false,windowsHide:true,encoding:'utf8',input:Buffer.from(buf.toString('base64')),timeout:10000,maxBuffer:128*1024,env:safeEnv}};
}
function checkExe(exe){const s=lstatSync(exe);return s.isFile()&&!s.isSymbolicLink()&&realpathSync(exe).toLowerCase()===exe.toLowerCase()}
export function createWindowsProtector({platform=process.platform,env=process.env,inspect=checkExe,run=spawnSync}={}){
 function process(mode,buf){if(platform!=='win32')fail();let invocation;try{invocation=makeDpapiInvocation(mode,buf,env);if(!inspect(invocation.exe))fail('executable');const r=run(invocation.exe,invocation.args,invocation.options),encoded=typeof r.stdout==='string'?r.stdout.trim():'';if(r.error||r.status!==0)fail(failureStage(r.stderr));if(!encoded||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))fail('invalid_output');const result=Buffer.from(encoded,'base64');if(!result.length||result.length>32768)fail('invalid_output');return result}catch(e){fail(e?.stage)}finally{invocation?.options.input.fill(0)}}
 return {protect:buf=>process('protect',buf),unprotect:buf=>process('unprotect',buf)}
}
export function probeWindowsVault({platform=process.platform,...opts}={}){
 if(platform!=='win32')return {status:'unsupported',simulation:true};
 let p,plain,cipher,decoded;try{p=createWindowsProtector({platform,...opts});plain=Buffer.from('PlanejaTech-CHAVE-FICTICIA-NUNCA-REAL');cipher=p.protect(plain);decoded=p.unprotect(cipher);if(cipher.includes(plain)||!decoded.equals(plain))fail('roundtrip');return {status:'verified',simulation:true}}catch(e){return {status:'blocked',simulation:true,stage:stages.has(e?.stage)?e.stage:'prepare'}}finally{plain?.fill(0);decoded?.fill(0);cipher?.fill(0)}
}
// Only call from future approved real composition, never from demo HTTP handlers.
export function putCredential(db,provider,secret,protector){if(!providerOk(provider)||!secretOk(secret))fail();let plain,cipher;try{plain=Buffer.from(provider+'\0'+secret);cipher=Buffer.from(protector.protect(plain));if(!cipher.length||cipher.length>32768||cipher.includes(plain)||cipher.includes(Buffer.from(secret)))fail();db.prepare('INSERT INTO external_credentials(provider,ciphertext) VALUES(?,?) ON CONFLICT(provider) DO UPDATE SET ciphertext=excluded.ciphertext').run(provider,cipher);return true}catch{fail()}finally{plain?.fill(0);cipher?.fill(0)}}
export function getCredential(db,provider,protector){if(!providerOk(provider))fail();const row=db.prepare('SELECT ciphertext FROM external_credentials WHERE provider=?').get(provider);if(!row)return null;let plain;try{plain=Buffer.from(protector.unprotect(Buffer.from(row.ciphertext)));const s=plain.toString('utf8'),prefix=provider+'\0';if(!s.startsWith(prefix)||!secretOk(s.slice(prefix.length)))fail();return s.slice(prefix.length)}catch{fail()}finally{plain?.fill(0)}}
export function deleteCredential(db,provider){if(!providerOk(provider))fail();db.prepare('DELETE FROM external_credentials WHERE provider=?').run(provider)}
