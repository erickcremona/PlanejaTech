param([Parameter(Mandatory=$true)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if($PSVersionTable.PSVersion.Major -ne 5 -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_REPOSITORY -ne 'erickcremona/PlanejaTech' -or $env:GITHUB_REF -ne 'refs/heads/dot/uvd-p1a-network-r7' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_RUN_ID -cnotmatch '^[0-9]{1,20}$'){throw 'context'}
$os=Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version
if($os.Caption -notmatch 'Windows Server 2025' -or $os.Version -notmatch '^10[.]0[.]26100(?:[.]|$)' -or $env:ImageOS -ne 'win25-vs2026' -or $env:ImageVersion -ne '20261213.340.1'){throw 'host identity drift'}
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')
if($temp -notmatch '^[A-Za-z]:\\' -or -not [IO.Directory]::Exists($temp)){throw 'temp'}
$out=[IO.Path]::GetFullPath($OutputDirectory)
if($out -ne [IO.Path]::Combine($temp,'uvd-p1a-network-r7-evidence') -or [IO.Directory]::Exists($out)){throw 'output'}
function New-OwnedDirectory([string]$p){if([IO.Directory]::Exists($p) -or [IO.File]::Exists($p)){throw 'exists'};[void][IO.Directory]::CreateDirectory($p);if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'reparse'}}
$p=$temp;while($p){if(([IO.File]::GetAttributes($p)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'temp reparse'};$parent=[IO.Path]::GetDirectoryName($p);if($parent -eq $p){break};$p=$parent}
New-OwnedDirectory $out
$root=[IO.Path]::Combine($temp,('uvd-r7-'+[Guid]::NewGuid().ToString('N')))
$bin=[IO.Path]::Combine($root,'bin');$allowed=[IO.Path]::Combine($root,'allowed');$exe=[IO.Path]::Combine($bin,'worker.exe')
function Empty-Route {return [ordered]@{before='not_observed';after='not_observed';listener='not_observed';process='not_observed';socket='not_observed';code=0;event='not_checked';decision='inconclusive'}}
$data=[ordered]@{schema='uvd-p1a-network-r7';commit=$env:GITHUB_SHA;run_id=$env:GITHUB_RUN_ID;host='windows-server-2025-x64-ci';qualification='not_established';gate_effect='none';candidate_execution='not_performed';product_compilation='not_performed';environment_binding='not_checked';launch_stage='not_attempted';launch_code=0;token='not_observed';zero_capabilities='not_observed';low_integrity='not_observed';no_loopback_exemption='not_observed';job_limits='not_observed';loopback=(Empty-Route);local_interface=(Empty-Route);timeout='not_observed';cleanup='not_run';audit_before=-1;audit_during=-1;audit_after=-1;audit_restore='inconclusive'}
$attempted=$false;$nativeCleanup=$false;$stage='initialize'
$changeAttempted=$false
$audit='C:\Windows\System32\auditpol.exe'
$sub='/subcategory:{0CCE9226-69AE-11D9-BED3-505054503030}'
function Read-AuditState {
    if(-not [IO.File]::Exists($audit)){throw 'audit tool missing'}
    $raw=@(& $audit '/get' $sub '/r')
    if($LASTEXITCODE -ne 0 -or $raw.Count -gt 5){throw 'audit query'}
    $rows=@($raw | ConvertFrom-Csv)
    if($rows.Count -ne 1 -or $rows[0].'Subcategory GUID' -ne '{0CCE9226-69AE-11D9-BED3-505054503030}' -or $rows[0].'Policy Target' -ne 'System'){throw 'audit scope'}
    $state=switch($rows[0].'Inclusion Setting'){'No Auditing'{0};'Success'{1};'Failure'{2};'Success and Failure'{3};default{throw 'audit state unrecognized'}}
    if($rows[0].PSObject.Properties.Name -contains 'Setting Value' -and [string]$rows[0].'Setting Value' -ne [string]$state){throw 'audit state disagreement'}
    return [int]$state
}

try{
    New-OwnedDirectory $root;New-OwnedDirectory $bin;New-OwnedDirectory $allowed
    $stage='fixture-label-only'
    $icacls='C:\Windows\System32\icacls.exe';if(-not [IO.File]::Exists($icacls)){throw 'icacls unavailable'}
    & $icacls $allowed '/setintegritylevel' '(OI)(CI)L' | Out-Null
    if($LASTEXITCODE -ne 0){throw 'fixture integrity label'}
    $stage='compile-synthetic-only'
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'native.cs'))) -Language CSharp -ReferencedAssemblies 'System.dll','System.Core.dll','System.Xml.dll'
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'worker.cs'))) -Language CSharp -OutputAssembly $exe -OutputType ConsoleApplication
    if(-not [IO.File]::Exists($exe) -or ([IO.FileInfo]::new($exe)).Length -gt 131072){throw 'fixture binary'}
    $stage='audit-preflight'
    $data.audit_before=Read-AuditState
    if(($data.audit_before -band 2) -eq 0){
        $changeAttempted=$true
        & $audit '/set' $sub '/failure:enable' | Out-Null
        if($LASTEXITCODE -ne 0){throw 'audit enable'}
    }
    $data.audit_during=Read-AuditState
    if($data.audit_during -ne ($data.audit_before -bor 2)){throw 'audit state mismatch'}
    $stage='network-diagnostic';$attempted=$true
    $r=[NativeR7]::Containment($root)
    $nativeCleanup=$r['cleanup'] -eq 'confirmed'
    foreach($name in @('environment_binding','launch_stage','zero_capabilities','low_integrity','no_loopback_exemption','job_limits','timeout')){$data[$name]=$r[$name]}
    $data.token=$r['appcontainer_token'];$data.launch_code=[uint32]$r['launch_code']
    foreach($route in @('loopback','local_interface')){foreach($field in @('before','after','listener','process','socket','event','decision')){$data[$route][$field]=$r[$route+'_'+$field]};$data[$route].code=[uint32]$r[$route+'_code']}
}catch{Write-Host ('Bounded lab stopped at '+$stage+'; no qualification.')}
finally{
    # Only restore the single failure flag we may have changed. Never rewrite success or another setting.
    if($data.audit_before -ge 0){
        try {
            if($changeAttempted){
                $current=Read-AuditState
                if(($current -band 2) -ne 0){& $audit '/set' $sub '/failure:disable' | Out-Null;if($LASTEXITCODE -ne 0){throw 'audit restoration'}}
            }
            $data.audit_after=Read-AuditState
            if($data.audit_after -eq $data.audit_before -and $data.audit_during -eq ($data.audit_before -bor 2)){
                if(($data.audit_before -band 2) -ne 0){$data.audit_restore='unchanged'}else{$data.audit_restore='restored'}
            }
        }catch{$data.audit_restore='inconclusive'}
    }
    if((-not $attempted) -or $nativeCleanup){
        try{
            foreach($f in @($exe,[IO.Path]::Combine($allowed,'timeout-ready.txt'))){if([IO.File]::Exists($f)){if(([IO.File]::GetAttributes($f)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'unexpected fixture link'};[IO.File]::Delete($f)}}
            foreach($d in @($allowed,$bin,$root)){if([IO.Directory]::Exists($d)){if(([IO.File]::GetAttributes($d)-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'unexpected fixture directory'};[IO.Directory]::Delete($d,$false)}}
            $data.cleanup='confirmed'
        }catch{$data.cleanup='inconclusive'}
    }else{$data.cleanup='inconclusive'}
    $json=$data|ConvertTo-Json -Depth 8 -Compress
    if([Text.Encoding]::UTF8.GetByteCount($json)-gt 32768){throw 'evidence size'}
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'network.json'),$json,[Text.UTF8Encoding]::new($false))
    $h=(Get-FileHash -LiteralPath ([IO.Path]::Combine($out,'network.json')) -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'SHA256SUMS'),"$h  network.json`n",[Text.UTF8Encoding]::new($false))
}
