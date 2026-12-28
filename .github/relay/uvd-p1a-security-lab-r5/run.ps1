# Windows PowerShell 5.1 only: authorized compilation of synthetic verifier/worker, nothing else.
param([Parameter(Mandatory=$true)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$ids=@('msvc-cl','msvc-link','msvc-c1xx','msvc-c2')
$checks=@('appcontainer_token','zero_capabilities','low_integrity','no_loopback_exemption','job_limits','allowed_read','allowed_write','outside_read_denied','outside_write_denied','loopback_denied','local_interface_denied','local_listener_positive','process_exit','outside_preserved','job_timeout_cleanup')
if($PSVersionTable.PSVersion.Major -ne 5 -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_REPOSITORY -ne 'erickcremona/PlanejaTech' -or $env:GITHUB_REF -ne 'refs/heads/dot/uvd-p1a-security-lab-r5' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_RUN_ID -cnotmatch '^[0-9]{1,20}$'){throw 'context'}
$os=Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version
if($os.Caption -notmatch 'Windows Server 2025' -or $os.Version -notmatch '^10[.]0[.]26100(?:[.]|$)' -or $env:ImageOS -ne 'win25-vs2026' -or $env:ImageVersion -ne '20261213.340.1'){throw 'host identity drift'}
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')
if($temp -notmatch '^[A-Za-z]:\\' -or -not [IO.Directory]::Exists($temp)){throw 'temp'}
# Never use caller-supplied worktree/output paths for the synthetic fixture.
$out=[IO.Path]::GetFullPath($OutputDirectory)
if($out -ne [IO.Path]::Combine($temp,'uvd-p1a-security-r5-evidence') -or [IO.Directory]::Exists($out)){throw 'output'}
function New-OwnedDirectory([string]$p){if([IO.Directory]::Exists($p) -or [IO.File]::Exists($p)){throw 'exists'};[void][IO.Directory]::CreateDirectory($p);if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'reparse'}}
# Check ancestors without making policy changes; cannot use ambiguous temp redirects.
$p=$temp;while($p){if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'temp reparse'};$parent=[IO.Path]::GetDirectoryName($p);if($parent -eq $p){break};$p=$parent}
New-OwnedDirectory $out
$root=[IO.Path]::Combine($temp,('uvd-r5-'+[Guid]::NewGuid().ToString('N')))
$bin=[IO.Path]::Combine($root,'bin');$allowed=[IO.Path]::Combine($root,'allowed');$outside=[IO.Path]::Combine($root,'outside');$exe=[IO.Path]::Combine($bin,'worker.exe')
$data=[ordered]@{schema='uvd-p1a-security-lab-v5';commit=$env:GITHUB_SHA;run_id=$env:GITHUB_RUN_ID;host='windows-server-2025-x64-ci';environment_binding='not_checked';launch_stage='not_attempted';launch_code=0;qualification='not_established';gate_effect='none';candidate_execution='not_performed';product_compilation='not_performed';status='bounded_observations';stop_stage='initialize';trust=@(foreach($id in $ids){[ordered]@{tool_id=$id;identity='not_checked';local_policy='not_run'}});unsigned_control='not_run';containment=[ordered]@{status='not_run';checks=@()};cleanup='not_run'}
$attemptedContainment=$false;$nativeCleanup=$false;$stage='initialize'
try{
    New-OwnedDirectory $root;New-OwnedDirectory $bin;New-OwnedDirectory $allowed;New-OwnedDirectory $outside
    # Low integrity ONLY on newly created disposable canary directory (not on host or repo).
    $stage='temporary-canary-label'
    $icacls='C:\Windows\System32\icacls.exe';if(-not [IO.File]::Exists($icacls)){throw 'icacls unavailable'}
    & $icacls $allowed '/setintegritylevel' '(OI)(CI)L' | Out-Null
    if($LASTEXITCODE -ne 0){throw 'fixture integrity label'}
    [IO.File]::WriteAllText([IO.Path]::Combine($allowed,'input.txt'),'fixture-read',[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText([IO.Path]::Combine($outside,'canary.txt'),'fixture-outside',[Text.UTF8Encoding]::new($false))
    $stage='compile-synthetic-verifier-only'
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'native.cs'))) -Language CSharp
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'worker.cs'))) -Language CSharp -OutputAssembly $exe -OutputType ConsoleApplication
    if(-not [IO.File]::Exists($exe) -or ([IO.FileInfo]::new($exe)).Length -gt 131072){throw 'fixture binary'}
    $stage='unsigned-control'
    if([NativeR2]::UnsignedControl($exe)){$data.unsigned_control='rejected'}else{$data.unsigned_control='inconclusive';throw 'negative trust control'}
    $stage='containment';$attemptedContainment=$true
    $data.containment.status='blocked_or_partial';$data.containment.checks=@(foreach($id in $checks){[ordered]@{id=$id;status='not_observed'}})
    $c=[NativeR2]::Containment($root)
    foreach($row in $data.containment.checks){if($c.ContainsKey($row.id)){$row.status=$c[$row.id]}}
    $data.environment_binding=$c['environment_binding'];$data.launch_stage=$c['launch_stage'];$data.launch_code=[uint32]$c['launch_code']
    $nativeCleanup=$c['cleanup'] -eq 'confirmed'
    if(-not $nativeCleanup -or $data.environment_binding -ne 'profile_and_temp_verified' -or $data.launch_stage -ne 'timeout_finished' -or $data.launch_code -ne 0 -or @($data.containment.checks|Where-Object{$_.status -ne 'passed'}).Count -gt 0){throw 'containment not established'}
    # No candidate is launched. Local policy cache-only on verified handles only.
    $stage='candidate-local-policy'
    $data.containment.status='all_probes_passed'
    foreach($row in $data.trust){
        $r=[NativeR2]::Candidate($row.tool_id)
        if($r -eq 'pass'){$row.identity='exact_match';$row.local_policy='cache_policy_pass'}elseif($r -eq 'rejected'){$row.identity='exact_match';$row.local_policy='cache_policy_rejected_or_unavailable';break}elseif($r -eq 'mismatch'){$row.identity='mismatch';break}else{$row.identity='blocked';break}
    }
    if(@($data.trust|Where-Object{$_.local_policy -ne 'cache_policy_pass'}).Count -eq 0){$stage='completed'}
}catch{Write-Host ('Bounded lab stopped at '+$stage+'; do not promote gates.')}
finally{
    # Remove only the known fixture files after process/profile cleanup is confirmed (or before any process attempt).
    if((-not $attemptedContainment) -or $nativeCleanup){
        try{
            foreach($f in @($exe,[IO.Path]::Combine($allowed,'input.txt'),[IO.Path]::Combine($allowed,'output.txt'),[IO.Path]::Combine($allowed,'timeout-ready.txt'),[IO.Path]::Combine($outside,'canary.txt'))){if([IO.File]::Exists($f)){if(([IO.File]::GetAttributes($f)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'unexpected fixture link'};[IO.File]::Delete($f)}}
            foreach($d in @($outside,$allowed,$bin,$root)){if([IO.Directory]::Exists($d)){if(([IO.File]::GetAttributes($d)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'unexpected fixture directory'};[IO.Directory]::Delete($d,$false)}}
            $data.cleanup='confirmed'
        }catch{$data.cleanup='inconclusive'}
    }else{$data.cleanup='inconclusive'}
    if($data.containment.status -eq 'all_probes_passed' -and $data.cleanup -ne 'confirmed'){$data.containment.status='blocked_or_partial'}
    if($stage -eq 'completed' -and $data.cleanup -ne 'confirmed'){$stage='candidate-local-policy'}
    $data.stop_stage=$stage
    $json=$data|ConvertTo-Json -Depth 8 -Compress
    if([Text.Encoding]::UTF8.GetByteCount($json)-gt 32768){throw 'evidence size'}
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'security.json'),$json,[Text.UTF8Encoding]::new($false))
    $h=(Get-FileHash -LiteralPath ([IO.Path]::Combine($out,'security.json')) -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'SHA256SUMS'),"$h  security.json`n",[Text.UTF8Encoding]::new($false))
}
