// Conservative, read-only DACL check. Never repair permissions automatically.
// The operating system and administrators remain trusted; this is not a
// guarantee against another process running as the same Windows identity.
import {spawnSync} from 'node:child_process';
import {isAbsolute,join} from 'node:path';
import {lstatSync} from 'node:fs';

const sid=value=>typeof value==='string'&&/^S-1-(?:[0-9]+-)*[0-9]+$/.test(value);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const fail=()=>{const error=new Error('storage_error');error.code='storage_error';throw error;};
export function evaluateWindowsStorageAcl(report,count){
 if(!exact(report,['userSid','entries'])||!sid(report.userSid)||!Number.isSafeInteger(count)||count<1||!Array.isArray(report.entries)||report.entries.length!==count)return false;
 const trusted=new Set([report.userSid,'S-1-5-18','S-1-5-32-544']);
 for(const entry of report.entries){
  if(!exact(entry,['ownerSid','acl'])||!trusted.has(entry.ownerSid)||!Array.isArray(entry.acl)||entry.acl.length===0)return false;
  let trustedAllow=false;
  for(const ace of entry.acl){
   if(!exact(ace,['sid','allow','inheritOnly','rights'])||!sid(ace.sid)||typeof ace.allow!=='boolean'||typeof ace.inheritOnly!=='boolean'||!Number.isInteger(ace.rights)||ace.rights< -2147483648||ace.rights>2147483647)return false;
   if(!ace.allow||ace.rights===0)continue;
   // Reject untrusted inheritable grants too: newly created SQLite files must
   // not inherit a broader access policy. CREATOR OWNER is allowed only as a
   // non-effective inheritance placeholder.
   if(!trusted.has(ace.sid)&&!(ace.sid==='S-1-3-0'&&ace.inheritOnly))return false;
   if(trusted.has(ace.sid)&&!ace.inheritOnly)trustedAllow=true;
  }
  if(!trustedAllow)return false;
 }
 return true;
}
const query=String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$PSModuleAutoLoadingPreference = 'None'
Import-Module -Name ([System.IO.Path]::Combine($PSHOME,'Modules','Microsoft.PowerShell.Security','Microsoft.PowerShell.Security.psd1')) -ErrorAction Stop
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$entries = @()
foreach ($encoded in ($env:PLANEJA_ACL_TARGETS -split ';')) {
 $path = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($encoded))
 if ([string]::IsNullOrEmpty($path)) { throw 'Invalid path' }
 $acl = Microsoft.PowerShell.Security\Get-Acl -LiteralPath $path
 $raw = [System.Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(),0)
 if ($null -eq $raw.Owner -or $null -eq $raw.DiscretionaryAcl) { throw 'ACL unavailable' }
 $rules=@()
 foreach ($ace in $raw.DiscretionaryAcl) {
  if ($ace -isnot [System.Security.AccessControl.CommonAce] -or $ace.IsCallback) { throw 'Unsupported ACL' }
  if ($ace.AceType -ne [System.Security.AccessControl.AceType]::AccessAllowed -and $ace.AceType -ne [System.Security.AccessControl.AceType]::AccessDenied) { throw 'Unsupported ACE' }
  $allow=($ace.AceType -eq [System.Security.AccessControl.AceType]::AccessAllowed).ToString().ToLowerInvariant()
  $inherit=((([int]$ace.AceFlags) -band ([int][System.Security.AccessControl.AceFlags]::InheritOnly)) -ne 0).ToString().ToLowerInvariant()
  $rights=([int]$ace.AccessMask).ToString([System.Globalization.CultureInfo]::InvariantCulture)
  $rules += ('{"sid":"'+$ace.SecurityIdentifier.Value+'","allow":'+$allow+',"inheritOnly":'+$inherit+',"rights":'+$rights+'}')
 }
 $entries += ('{"ownerSid":"'+$raw.Owner.Value+'","acl":['+[string]::Join(',', [string[]]$rules)+']}')
}
# Serialize only validated OS SID values and invariant primitive values; no path is returned.
[Console]::WriteLine('{"userSid":"'+$identity+'","entries":['+[string]::Join(',', [string[]]$entries)+']}')
`;
export function verifyWindowsStoragePermissions(paths){
 if(process.platform!=='win32')return true;
 if(!Array.isArray(paths)||!paths.length||paths.length>5||paths.some(p=>typeof p!=='string'||!isAbsolute(p)||p.includes('\0')||Buffer.from(p,'utf8').toString('utf8')!==p))fail();
 try{
  const root=process.env.SystemRoot;
  if(!root||!isAbsolute(root))fail();
  const exe=join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'),info=lstatSync(exe);
  if(!info.isFile()||info.isSymbolicLink())fail();
  // Pin Windows PowerShell's own system module directory. Do not inherit
  // PSModulePath from another host (e.g. PowerShell 7) or user modules.
  const system=join(root,'System32'),modules=join(system,'WindowsPowerShell','v1.0','Modules');
  const env={SystemRoot:root,WINDIR:root,PATH:system,PSModulePath:modules,PLANEJA_ACL_TARGETS:paths.map(p=>Buffer.from(p,'utf8').toString('base64')).join(';')};
  for(const key of ['TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','HOMEDRIVE','HOMEPATH','SystemDrive','ProgramData','ProgramFiles','CommonProgramFiles','COMSPEC']){
   if(typeof process.env[key]==='string'&&process.env[key])env[key]=process.env[key];
  }
  const result=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(query,'utf16le').toString('base64')],{
   windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:256*1024,env
  });
  if(result.error||result.status!==0||!evaluateWindowsStorageAcl(JSON.parse(result.stdout),paths.length))fail();
  return true;
 }catch{fail();}
}
