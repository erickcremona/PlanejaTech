param([Parameter(Mandatory)][string]$Root)
$ErrorActionPreference='Stop'
# Native command exit codes are evaluated and recorded below.
$PSNativeCommandUseErrorActionPreference=$false
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT'){throw 'invalid fixture host'}
$root=[IO.Path]::GetFullPath($Root)
$base=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')+'\'
if(-not $root.StartsWith($base,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $root)){throw 'fresh runner temp required'}
$out=Join-Path $root 'receipts';$private=Join-Path $root 'private'
$null=New-Item -ItemType Directory -Path $root,$out,$private
$clock=[Diagnostics.Stopwatch]::StartNew();$script:n=0;$phase='journal';$success=$false
function Record([string]$stage,$fields){
 $script:n++;$rec=[ordered]@{classification='windows-package-only-qualification';stage=$stage;sequence=$script:n;elapsedMs=[int]$clock.ElapsedMilliseconds;run=$env:GITHUB_RUN_ID;attempt=$env:GITHUB_RUN_ATTEMPT;head=$env:GITHUB_SHA;electron='NOT_RUN';productE2E='NOT_RUN'}
 foreach($key in $fields.Keys){$rec[$key]=$fields[$key]}
 $data=[Text.Encoding]::UTF8.GetBytes(($rec|ConvertTo-Json -Compress));$path=Join-Path $out ('{0:D2}-{1}.json' -f $script:n,$stage)
 $h=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$h.Write($data,0,$data.Length);$h.Flush($true)}finally{$h.Dispose()}
}
try{
 Record 'journal' ([ordered]@{ok=$true})
 $phase='download';Record 'download-start' ([ordered]@{version='1.66.8';source='pinned-npm-registry'})
 $tar=Join-Path $private 'mediabunny-exact.tgz'
 try{Invoke-WebRequest -Uri 'https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz' -OutFile $tar -TimeoutSec 120}
 catch{
  $httpStatus=$null
  try{if($_.Exception.Response.StatusCode){$httpStatus=[int]$_.Exception.Response.StatusCode}}catch{}
  Record 'download-failed' ([ordered]@{httpStatus=$httpStatus;exceptionType=$_.Exception.GetType().Name})
  throw
 }
 Record 'download-done' ([ordered]@{fileCreated=(Test-Path -LiteralPath $tar -PathType Leaf)})
 $phase='size';$bytes=(Get-Item -LiteralPath $tar -ErrorAction Stop).Length
 Record 'size' ([ordered]@{bytes=$bytes;expected=2457117;matches=($bytes -eq 2457117)})
 if($bytes -ne 2457117){throw 'pinned size mismatch'}
 $phase='sha256';$hash=(Get-FileHash -LiteralPath $tar -Algorithm SHA256).Hash.ToLowerInvariant()
 Record 'sha256' ([ordered]@{matches=($hash -ceq '250b5175d647f969745d4eab351d39a3a0bd2039eac1c0444ebe87e4d301b2c2')})
 if($hash -cne '250b5175d647f969745d4eab351d39a3a0bd2039eac1c0444ebe87e4d301b2c2'){throw 'pinned SHA mismatch'}
 $phase='sri';$stream=[IO.File]::OpenRead($tar);$sha512=[Security.Cryptography.SHA512]::Create()
 try{$sri=[Convert]::ToBase64String($sha512.ComputeHash($stream))}finally{$stream.Dispose();$sha512.Dispose()}
 $sriOK=$sri -ceq '/1FZuI/nWLOxvDSNTyTh5dYaVenQvAzfBm3c+jkVCiaPeuR1rSoEKS5plM8l8cJxp2TLD3BhNNtYVp4lHkh4Og=='
 Record 'sri' ([ordered]@{matches=$sriOK})
 if(-not $sriOK){throw 'pinned SRI mismatch'}
 $phase='python-discovery';$python=(Get-Command python -CommandType Application -ErrorAction Stop).Source
 Record 'python-discovery' ([ordered]@{applicationFound=([bool]$python)})
 $phase='python-capability';$version=& $python -I -c 'import sys,tarfile,hashlib,base64;print(sys.version_info.major)'
 $code=$LASTEXITCODE;Record 'python-capability' ([ordered]@{exitCode=$code;python3=([string]$version -eq '3')})
 if($code -ne 0 -or [string]$version -ne '3'){throw 'python capability'}
 $phase='extract-verify';$bundle=Join-Path $private 'mediabunny.mjs'
 Record 'extract-start' ([ordered]@{onlyPinnedMember=$true})
 # No installation, imports, or lifecycle scripts. stdout/stderr fixed categories only.
 $result=& $python -I (Join-Path $PSScriptRoot 'verify-bundle.py') $tar $bundle
 $code=$LASTEXITCODE
 $category=if([string]$result -cmatch '^FAIL:(file|archive|member|bundle-integrity|write)$'){$Matches[1]}elseif($code -eq 0){'verified'}else{'unknown'}
 Record 'extract-exit' ([ordered]@{exitCode=$code;category=$category;bundleCreated=(Test-Path -LiteralPath $bundle -PathType Leaf)})
 if($code -ne 0){throw 'bundle extraction'}
 $phase='bundle-check';$bundleOK=(Get-Item -LiteralPath $bundle).Length -eq 1662754 -and (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash.ToLowerInvariant() -ceq '1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf'
 Record 'bundle-check' ([ordered]@{matches=$bundleOK})
 if(-not $bundleOK){throw 'pinned bundle mismatch'}
 $success=$true
}catch{
 Record 'blocked' ([ordered]@{phase=$phase;status='NOT_QUALIFIED'})
}finally{
 $clean=$false;try{Remove-Item -LiteralPath $private -Recurse -Force -ErrorAction Stop;$clean=-not(Test-Path -LiteralPath $private)}catch{}
 Record 'terminal' ([ordered]@{status=$(if($success -and $clean){'PINNED_PACKAGE_ONLY_QUALIFIED'}else{'NOT_QUALIFIED'});localPackageRemoved=$clean;packageBytesUploaded=$false})
}
if(-not($success -and $clean)){exit 1}
