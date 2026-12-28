param([Parameter(Mandatory=$true)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if($PSVersionTable.PSVersion.Major -ne 5 -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_REPOSITORY -ne 'erickcremona/PlanejaTech' -or $env:GITHUB_REF -ne 'refs/heads/dot/uvd-p1a-network-r8' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_RUN_ID -cnotmatch '^[0-9]{1,20}$'){throw 'context'}
$os=Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version
if($os.Caption -notmatch 'Windows Server 2025' -or $os.Version -notmatch '^10[.]0[.]26100(?:[.]|$)' -or $env:ImageOS -ne 'win25-vs2026' -or $env:ImageVersion -ne '20261213.340.1'){throw 'host identity drift'}
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')
if($temp -notmatch '^[A-Za-z]:\\' -or -not [IO.Directory]::Exists($temp)){throw 'temp'}
$out=[IO.Path]::GetFullPath($OutputDirectory)
if($out -ne [IO.Path]::Combine($temp,'uvd-p1a-network-r8-evidence') -or [IO.Directory]::Exists($out)){throw 'output'}
function New-OwnedDirectory([string]$p){if([IO.Directory]::Exists($p) -or [IO.File]::Exists($p)){throw 'exists'};[void][IO.Directory]::CreateDirectory($p);if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'reparse'}}
$p=$temp;while($p){if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'temp reparse'};$parent=[IO.Path]::GetDirectoryName($p);if($parent -eq $p){break};$p=$parent}
New-OwnedDirectory $out
$root=[IO.Path]::Combine($temp,('uvd-r8-'+[Guid]::NewGuid().ToString('N')))
$bin=[IO.Path]::Combine($root,'bin');$allowed=[IO.Path]::Combine($root,'allowed');$exe=[IO.Path]::Combine($bin,'worker.exe');$observer=[IO.Path]::Combine($root,'observer')
function Empty-Route {return [ordered]@{before='not_observed';after='not_observed';listener='not_observed';process='not_observed';socket='not_observed';code=0;event='not_checked';decision='inconclusive'}}
$data=[ordered]@{schema='uvd-p1a-network-r8';commit=$env:GITHUB_SHA;run_id=$env:GITHUB_RUN_ID;host='windows-server-2025-x64-ci';qualification='not_established';gate_effect='none';candidate_execution='not_performed';product_compilation='not_performed';environment_binding='not_checked';launch_stage='not_attempted';launch_code=0;token='not_observed';zero_capabilities='not_observed';low_integrity='not_observed';no_loopback_exemption='not_observed';job_limits='not_observed';loopback=(Empty-Route);local_interface=(Empty-Route);timeout='not_observed';cleanup='not_run';netevents_before='not_checked';netevents_after='not_checked'}
$attempted=$false;$nativeCleanup=$false;$stage='initialize'
try{
    New-OwnedDirectory $root;New-OwnedDirectory $bin;New-OwnedDirectory $allowed;New-OwnedDirectory $observer
    $stage='fixture-label-only'
    $icacls='C:\Windows\System32\icacls.exe';if(-not [IO.File]::Exists($icacls)){throw 'icacls unavailable'}
    & $icacls $allowed '/setintegritylevel' '(OI)(CI)L' | Out-Null
    if($LASTEXITCODE -ne 0){throw 'fixture integrity label'}
    $stage='compile-synthetic-only'
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'native.cs'))) -Language CSharp -ReferencedAssemblies 'System.dll','System.Core.dll','System.Xml.dll'
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'worker.cs'))) -Language CSharp -OutputAssembly $exe -OutputType ConsoleApplication
    if(-not [IO.File]::Exists($exe) -or ([IO.FileInfo]::new($exe)).Length -gt 131072){throw 'fixture binary'}
    $stage='network-diagnostic';$attempted=$true
    $r=[NativeR8]::Containment($root)
    $nativeCleanup=$r['cleanup'] -eq 'confirmed'
    foreach($name in @('environment_binding','launch_stage','zero_capabilities','low_integrity','no_loopback_exemption','job_limits','timeout','netevents_before','netevents_after')){$data[$name]=$r[$name]}
    $data.token=$r['appcontainer_token'];$data.launch_code=[uint32]$r['launch_code']
    foreach($route in @('loopback','local_interface')){foreach($field in @('before','after','listener','process','socket','event','decision')){$data[$route][$field]=$r[$route+'_'+$field]};$data[$route].code=[uint32]$r[$route+'_code']}
}catch{Write-Host ('Bounded lab stopped at '+$stage+'; no qualification.')}
finally{
    if((-not $attempted) -or $nativeCleanup){
        try{
            foreach($f in @($exe,[IO.Path]::Combine($allowed,'timeout-ready.txt'))){if([IO.File]::Exists($f)){if(([IO.File]::GetAttributes($f)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'unexpected fixture link'};[IO.File]::Delete($f)}}
            foreach($d in @($observer,$allowed,$bin,$root)){if([IO.Directory]::Exists($d)){if(([IO.File]::GetAttributes($d)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'unexpected fixture directory'};[IO.Directory]::Delete($d,$false)}}
            $data.cleanup='confirmed'
        }catch{$data.cleanup='inconclusive'}
    }else{$data.cleanup='inconclusive'}
    $json=$data|ConvertTo-Json -Depth 8 -Compress
    if([Text.Encoding]::UTF8.GetByteCount($json)-gt 32768){throw 'evidence size'}
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'network.json'),$json,[Text.UTF8Encoding]::new($false))
    $h=(Get-FileHash -LiteralPath ([IO.Path]::Combine($out,'network.json')) -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'SHA256SUMS'),"$h  network.json`n",[Text.UTF8Encoding]::new($false))
}
