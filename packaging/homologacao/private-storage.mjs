// Preparation only for a dedicated homologation folder under the current user.
// The existing ACL verifier remains read-only and fail-closed.
import {win32 as path} from 'node:path';
import {lstatSync,realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {verifyWindowsStoragePermissions} from '../../src/runtime/windows-storage-permissions.mjs';

export const privateFolderName='PlanejaTech-Ensaio-Catalogo-v6';
const fail=()=>{const e=Error('storage_error');e.code='storage_error';throw e};
const requireVerified=(verify,dir)=>{if(verify(dir)!==true)fail();return {status:'ready',dir}};
export async function prepareDedicatedDirectory({dir,inspect,confirm,createProtected,verify}){
 const initial=inspect(dir);
 if(initial==='present')return requireVerified(verify,dir);
 if(initial!=='missing')fail();
 if(await confirm()!==true)return {status:'cancelled'};
 const afterConsent=inspect(dir);
 if(afterConsent==='present')return requireVerified(verify,dir);
 if(afterConsent!=='missing')fail();
 createProtected(dir);
 if(inspect(dir)!=='present')fail();
 return requireVerified(verify,dir);
}
function inspectDirectory(dir){
 try{const st=lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink()||realpathSync(dir).toLowerCase()!==dir.toLowerCase())fail();return 'present'}
 catch(e){if(e.code==='ENOENT')return 'missing';throw e}
}
function verifyBase(base){
 if(process.platform!=='win32'||typeof base!=='string'||!path.isAbsolute(base)||path.normalize(base)!==base||base===path.parse(base).root||/^\\\\|^\/\//.test(base)||base.includes('\0')||Buffer.from(base,'utf8').toString('utf8')!==base)fail();
 for(let p=base;;){if(inspectDirectory(p)!=='present')fail();const next=path.dirname(p);if(next===p)break;p=next}
}
// Create the new directory with a protected DACL in the OS call itself.
// Directory.CreateDirectory(path, DirectorySecurity) returns the existing
// directory without setting its ACL if it already exists. Verification is
// mandatory afterwards; we never call Set-Acl or repair an existing path.
// Windows PowerShell 5.1 provides this inbox API, no SDK or runtime install.
const createQuery=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$PSModuleAutoLoadingPreference='None'
$p=[System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:PLANEJA_PRIVATE_TARGET))
$parent=[System.IO.Path]::GetDirectoryName($p)
if(-not [System.IO.Directory]::Exists($parent)){throw 'Parent missing'}
$identity=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
$security=[System.Security.AccessControl.DirectorySecurity]::new()
$security.SetAccessRuleProtection($true,$false)
$inherit=[System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
foreach($sid in @($identity,[System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'),[System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))){
 $rule=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,[System.Security.AccessControl.FileSystemRights]::FullControl,$inherit,[System.Security.AccessControl.PropagationFlags]::None,[System.Security.AccessControl.AccessControlType]::Allow)
 $security.AddAccessRule($rule)
}
$null=[System.IO.Directory]::CreateDirectory($p,$security)
[Console]::WriteLine('ready')
`;
function createProtectedDirectory(dir){
 try{
  verifyBase(path.dirname(dir));
  const root=process.env.SystemRoot;if(!root||!path.isAbsolute(root))fail();
  const system=path.join(root,'System32'),exe=path.join(system,'WindowsPowerShell','v1.0','powershell.exe');
  const stat=lstatSync(exe);if(!stat.isFile()||stat.isSymbolicLink())fail();
  const env={SystemRoot:root,WINDIR:root,PATH:system,PSModulePath:path.join(system,'WindowsPowerShell','v1.0','Modules'),PLANEJA_PRIVATE_TARGET:Buffer.from(dir,'utf8').toString('base64')};
  for(const key of ['TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','HOMEDRIVE','HOMEPATH','SystemDrive','ProgramData','ProgramFiles','CommonProgramFiles','COMSPEC'])if(process.env[key])env[key]=process.env[key];
  const r=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(createQuery,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:256*1024,env});
  if(r.error||r.status!==0||r.stdout?.trim()!=='ready')fail();
 }catch{fail();}
}
export async function prepareHomologationBase(base,confirm){
 verifyBase(base);
 const dir=path.join(base,privateFolderName);
 return prepareDedicatedDirectory({dir,inspect:inspectDirectory,confirm,createProtected:createProtectedDirectory,verify:dir=>verifyWindowsStoragePermissions([dir])});
}
export function describeLaunchFailure(stage){
 switch(stage){
  case 'package':return 'O pacote do PlanejaTech esta incompleto ou invalido. Extraia todos os arquivos novamente em uma pasta local.';
  case 'storage':return 'Nao foi possivel preparar a pasta privada ou acessar os dados com seguranca. Nenhum dado antigo foi alterado. Envie esta mensagem ao suporte; nao desative protecoes nem altere permissoes.';
  case 'session':return 'O PlanejaTech ja esta aberto em outra janela (web ou desktop). Feche o outro PlanejaTech antes de continuar.';
  case 'browser':return 'O PlanejaTech iniciou, mas nao foi possivel abrir o navegador padrao. Verifique o navegador configurado no Windows.';
  default:return 'Nao foi possivel iniciar o aplicativo local. Envie esta mensagem ao suporte.';
 }
}

// Independent base dedicated to real catalog metadata only. Never use the v2 data directory.
export const catalogOnlineFolderName='PlanejaTech-Catalogo-Online-Privado-v6';
export async function prepareCatalogOnlineBase(base,confirm){
 verifyBase(base);
 const dir=path.join(base,catalogOnlineFolderName);
 return prepareDedicatedDirectory({dir,inspect:inspectDirectory,confirm,createProtected:createProtectedDirectory,verify:dir=>verifyWindowsStoragePermissions([dir])});
}
