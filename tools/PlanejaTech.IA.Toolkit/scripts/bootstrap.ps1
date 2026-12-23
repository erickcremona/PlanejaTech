[CmdletBinding()]
param(
  [ValidateSet('Check','Install','Run','Verify','Repair')][string]$Mode='Check',
  [ValidateSet('node','curl','git')][string]$Dependency,
  [switch]$Approve,
  [string[]]$Arguments=@()
)
$ErrorActionPreference='Stop'
$script:Root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$Version='24.24.0'
# Published hashes: https://nodejs.org/en/blog/release/v24.24.0
$Pins=@{
  'AMD64'=@{Asset='win-x64/node.exe';Sha='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'}
  'ARM64'=@{Asset='win-arm64/node.exe';Sha='d195496fd982b3eb399836039a4e94a110c887aa500d33ac3e4c0a4f347de096'}
}
$Arch=if($env:PROCESSOR_ARCHITEW6432){$env:PROCESSOR_ARCHITEW6432}else{$env:PROCESSOR_ARCHITECTURE}
$Pin=$Pins[$Arch]
$Local=[Environment]::GetFolderPath('LocalApplicationData')
$CacheBase=if($Local){Join-Path $Local 'ai-toolkit-runtime'}else{$null}
$Cache=if($CacheBase -and $Pin){Join-Path $CacheBase ("node-$Version-$Arch")}else{$null}
$Cached=if($Cache){Join-Path $Cache 'node.exe'}else{$null}
function Fail([string]$Message){[Console]::Error.WriteLine($Message);exit 2}
function SafeCache {
  if(!$Cache -or !$Cached -or $Cache.StartsWith($script:Root.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){return $false}
  foreach($p in @($Local,$CacheBase,$Cache,$Cached)){
    if(Test-Path -LiteralPath $p){
      if(((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){return $false}
    }
  }
  return $true
}
function HashMatches([string]$Path){return ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -eq $Pin.Sha)}
function NodeStatus([string]$Path){
  if($Path.StartsWith($script:Root.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){return 'unverified'}
  try{
    $v=& $Path --version 2>$null
    if($LASTEXITCODE -ne 0){return 'unverified'}
    if($v -notmatch '^v(\d+)\.(\d+)\.\d+$'){return 'unverified'}
    if([int]$Matches[1] -gt 24 -or ([int]$Matches[1] -eq 24 -and [int]$Matches[2] -ge 14)){return 'available'}
    return 'incompatible'
  }catch{return 'unverified'}
}
function ValidNode([string]$Path){return ((NodeStatus $Path) -eq 'available')}
function FindNode {
  $cmd=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if($cmd -and (ValidNode $cmd.Source)){return $cmd.Source}
  if((SafeCache) -and (Test-Path -LiteralPath $Cached -PathType Leaf) -and (HashMatches $Cached) -and (ValidNode $Cached)){return $Cached}
  return $null
}
function Probe([string]$Name){
  $cmd=Get-Command "$Name.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if(!$cmd){return 'missing'}
  try{& $cmd.Source --version 2>$null | Out-Null; if($LASTEXITCODE -eq 0){return 'available'}}catch{}
  return 'unverified'
}
function InstallNode {
  if(FindNode){Write-Output 'node=already_available';return}
  if(!(SafeCache)){Fail 'Plataforma ou cache inseguro. Use instalador oficial autorizado.'}
  $systemNode=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if($systemNode -and (NodeStatus $systemNode.Source) -eq 'unverified'){Fail 'Node presente mas execução não verificável. Resolva a permissão antes de reinstalar.'}
  $temp=Join-Path ([IO.Path]::GetTempPath()) ('ai-toolkit-bootstrap-'+[Guid]::NewGuid().ToString('N'))
  try{
    New-Item -ItemType Directory -Path $temp | Out-Null
    $download=Join-Path $temp 'node.exe'
    [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$Version/$($Pin.Asset)" -MaximumRedirection 0 -TimeoutSec 180 -OutFile $download
    if(!(HashMatches $download)){Fail 'SHA-256 divergente. Download não será executado.'}
    New-Item -ItemType Directory -Path $Cache -Force | Out-Null
    if(!(SafeCache)){Fail 'Cache inseguro.'}
    # Preserve altered cache before replacing it, only in an authorized Install.
    if(Test-Path -LiteralPath $Cached){
      if(HashMatches $Cached){Fail 'Cache íntegro existe, mas runtime não iniciou. Diagnostique compatibilidade/permissão.'}
      [IO.File]::Move($Cached,(Join-Path $Cache ('quarantined-'+[Guid]::NewGuid().ToString('N')+'.exe')))
      Write-Output 'Cache divergente preservado em quarentena.'
    }
    # File.Move refuses to replace an existing path.
    [IO.File]::Move($download,$Cached)
    if(!(HashMatches $Cached) -or !(ValidNode $Cached)){Fail 'Runtime não validado neste computador.'}
    Write-Output 'node=available'
  }finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp -Recurse -Force}}
}
function InstallPackage([string]$Name){
  if((Probe $Name) -eq 'available'){Write-Output "$Name=already_available";return}
  if((Probe $Name) -eq 'unverified'){Fail 'Ferramenta presente mas não verificável; diagnostique antes de reinstalar.'}
  $winget=Get-Command winget.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if(!$winget){Fail 'WinGet indisponível. Proponha instalador oficial autorizado; não altere política nem eleve automaticamente.'}
  $id=if($Name -eq 'curl'){'cURL.cURL'}else{'Git.Git'}
  & $winget.Source install --id $id --exact --source winget --scope user --disable-interactivity
  if($LASTEXITCODE -ne 0){Fail 'A instalação não foi confirmada. Confira permissões e suporte à instalação por usuário.'}
  if((Probe $Name) -ne 'available'){Fail 'Instalação ainda não observada nesta sessão. Reabra o terminal e repita a checagem.'}
}
switch($Mode){
  'Check'{
    $systemNode=Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $n=if(FindNode){'available'}elseif($systemNode){NodeStatus $systemNode.Source}else{'missing'}
    $c=Probe curl;$g=Probe git
    $gitRequired=Test-Path -LiteralPath (Join-Path $script:Root '.git')
    Write-Output "node=$n";Write-Output "curl=$c";Write-Output "git=$g";Write-Output "git_required=$gitRequired";Write-Output 'npm=optional'
    if($n -eq 'available' -and $c -eq 'available' -and (!$gitRequired -or $g -eq 'available')){Write-Output 'status=ready_for_toolkit_probe';exit 0}
    if($n -eq 'unverified' -or $c -eq 'unverified' -or ($gitRequired -and $g -eq 'unverified')){Write-Output 'status=verification_required';exit 2}
    Write-Output 'status=installation_required';exit 2
  }
  'Install'{
    if(!$Approve -or !$Dependency){Fail 'Instalação requer autorização explícita (-Approve) da ferramenta informada.'}
    if($Dependency -eq 'node'){InstallNode}else{InstallPackage $Dependency};exit 0
  }
  default{
    $node=FindNode
    if(!$node){Fail 'Node indisponível: execute Check e solicite autorização para Install.'}
    $entry=switch($Mode){'Run'{'toolkit.mjs'};'Verify'{'verify-model.mjs'};'Repair'{'repair-core.mjs'}}
    if($Mode -eq 'Run' -and $Arguments.Count -eq 0){Fail 'Informe os argumentos da CLI.'}
    Push-Location $script:Root
    $previousPath=$env:PATH
    try{$env:PATH=(Split-Path -Parent $node)+';'+$env:PATH; & $node (Join-Path $PSScriptRoot $entry) @Arguments; $code=$LASTEXITCODE}
    finally{$env:PATH=$previousPath;Pop-Location}
    exit $code
  }
}
