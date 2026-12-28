# One authorized synthetic suspended-process diagnosis; no candidate/toolchain launch or product build.
param([Parameter(Mandatory=$true)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
if($PSVersionTable.PSVersion.Major -ne 5 -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_REPOSITORY -ne 'erickcremona/PlanejaTech' -or $env:GITHUB_REF -ne 'refs/heads/dot/uvd-p1a-launch-environment-r4' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_RUN_ID -cnotmatch '^[0-9]{1,20}$'){throw 'context'}
$os=Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version
if($os.Caption -notmatch 'Windows Server 2025' -or $os.Version -notmatch '^10[.]0[.]26100(?:[.]|$)' -or $env:ImageOS -ne 'win25-vs2026' -or $env:ImageVersion -ne '20261213.340.1'){throw 'host identity drift'}
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\');if($temp -notmatch '^[A-Za-z]:\\' -or -not [IO.Directory]::Exists($temp)){throw 'temp'}
$out=[IO.Path]::GetFullPath($OutputDirectory);if($out -ne [IO.Path]::Combine($temp,'uvd-p1a-launch-r4-evidence') -or [IO.Directory]::Exists($out)){throw 'output'}
function New-OwnedDir([string]$p){if([IO.Directory]::Exists($p) -or [IO.File]::Exists($p)){throw 'exists'};[void][IO.Directory]::CreateDirectory($p);if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'reparse'}}
$p=$temp;while($p){if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'temp reparse'};$next=[IO.Path]::GetDirectoryName($p);if($next -eq $p){break};$p=$next}
New-OwnedDir $out
$root=[IO.Path]::Combine($temp,('uvd-r4-'+[Guid]::NewGuid().ToString('N')));$bin=[IO.Path]::Combine($root,'bin');$allowed=[IO.Path]::Combine($root,'allowed');$exe=[IO.Path]::Combine($bin,'worker.exe')
$data=[ordered]@{schema='uvd-p1a-launch-environment-r4';commit=$env:GITHUB_SHA;run_id=$env:GITHUB_RUN_ID;host='windows-server-2025-x64-ci';environment_binding='not_checked';status='blocked';stage='initialize_fixture';code_kind='logical';code=0;process_created=$false;process_resumed=$false;process_terminated='not_applicable';profile_deleted='not_run';fixture_deleted='not_run';candidate_execution='not_performed';product_compilation='not_performed';qualification='not_established';gate_effect='none'}
$attempted=$false
try{
    New-OwnedDir $root;New-OwnedDir $bin;New-OwnedDir $allowed
    # Exactly the same low-integrity label as R2, applied only to the newly created fixture data directory.
    & 'C:\Windows\System32\icacls.exe' $allowed '/setintegritylevel' '(OI)(CI)L' | Out-Null
    if($LASTEXITCODE -ne 0){throw 'fixture integrity'}
    $data.stage='compile_verifier'
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'probe.cs'))) -Language CSharp
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'worker.cs'))) -Language CSharp -OutputAssembly $exe -OutputType ConsoleApplication
    if(-not [IO.File]::Exists($exe) -or ([IO.FileInfo]::new($exe)).Length -gt 131072){throw 'fixture image'}
    $attempted=$true;$data.stage='create_profile';$data.profile_deleted='inconclusive'
    $r=[LaunchProbe]::Observe($root)
    foreach($k in @('environment_binding','stage','code_kind','code','process_created','process_terminated','profile_deleted')){$data[$k]=$r[$k]}
}catch{Write-Host ('Stopped bounded diagnostic at '+$data.stage)}
finally{
    if((-not $attempted) -or (($data.profile_deleted -eq 'confirmed' -or $data.profile_deleted -eq 'not_run') -and ($data.process_terminated -eq 'confirmed' -or (-not $data.process_created -and $data.process_terminated -eq 'not_applicable')))){
        try{if([IO.File]::Exists($exe)){if(([IO.File]::GetAttributes($exe)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'fixture link'};[IO.File]::Delete($exe)};foreach($d in @($allowed,$bin,$root)){if([IO.Directory]::Exists($d)){if(([IO.File]::GetAttributes($d)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'fixture directory link'};[IO.Directory]::Delete($d,$false)}};$data.fixture_deleted='confirmed'}catch{$data.fixture_deleted='inconclusive'}
    }else{$data.fixture_deleted='not_run'}
    if($data.stage -eq 'token_verified' -and $data.environment_binding -eq 'profile_and_temp_verified' -and $data.code_kind -eq 'none' -and $data.process_terminated -eq 'confirmed' -and $data.profile_deleted -eq 'confirmed' -and $data.fixture_deleted -eq 'confirmed'){$data.status='observed_suspended'}elseif($data.stage -eq 'token_verified'){$data.stage='cleanup';$data.code_kind='logical';$data.code=0}
    $json=$data|ConvertTo-Json -Depth 4 -Compress;if([Text.Encoding]::UTF8.GetByteCount($json)-gt 16384){throw 'evidence size'}
    $file=[IO.Path]::Combine($out,'launch.json');[IO.File]::WriteAllText($file,$json,[Text.UTF8Encoding]::new($false));$h=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant();[IO.File]::WriteAllText([IO.Path]::Combine($out,'SHA256SUMS'),"$h  launch.json`n",[Text.UTF8Encoding]::new($false))
}
