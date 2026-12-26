param([Parameter(Mandatory=$true)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$context = '91d3f913a17f8d9073c62e3aad2ee85c092a75d12a3451f664370b4b9c97b581'
$prep = '58d15c99f4c3930df6a781f85355c7c6f51fab92fa7cf5dc6a127254ee5dd943'
function Clean([object]$Value, [int]$Max=96) {
    if ($null -eq $Value) { return $null }
    $s = [string]$Value
    if ($s.Length -gt $Max -or $s -notmatch '^[A-Za-z0-9 ._+(),:()/\-]+$' -or $s -match '[\\/]') { return $null }
    return $s
}
function FileFact([string]$Path, [string]$Label, [string]$Origin) {
    try {
        if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
            return [ordered]@{label=$Label;origin=$Origin;status='unavailable'}
        }
        $f = Get-Item -LiteralPath $Path
        if (($f.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or $f.Length -gt 536870912) {
            return [ordered]@{label=$Label;origin=$Origin;status='unavailable';reason='reparse-or-size-bound'}
        }
        $sha = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
        $fv = $null; $pv = $null; $company = $null; $versionStatus='not-applicable-data-file'
        if ($f.Extension -match '^[.](exe|dll)$') {
            $versionStatus='unavailable'
            try {
                $v = [Diagnostics.FileVersionInfo]::GetVersionInfo($f.FullName)
                $fv = Clean $v.FileVersion; $pv = Clean $v.ProductVersion; $company = Clean $v.CompanyName
                if ($fv -or $pv) {$versionStatus='observed'}
            } catch {}
        }
        return [ordered]@{label=$Label;origin=$Origin;status='observed';bytes=$f.Length;sha256=$sha;fileVersion=$fv;productVersion=$pv;companyName=$company;versionStatus=$versionStatus;versionSource='PE version resource only; no binary execution';signatureStatus='NOT_RUN'}
    } catch {
        return [ordered]@{label=$Label;origin=$Origin;status='unavailable';reason='read-or-hash-failed'}
    }
}
function Subdirs([string]$Path, [string]$Pattern, [int]$Max=16) {
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) { return @() }
    return @(Get-ChildItem -LiteralPath $Path -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $Pattern -and ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 } | Sort-Object Name | Select-Object -First $Max)
}
function RegistryPresence([string]$Key, [string]$Label, [int]$Max=512) {
    try {
        if (-not (Test-Path -LiteralPath $Key)) { return [ordered]@{label=$Label;status='unavailable'} }
        $items = @(Get-ChildItem -LiteralPath $Key | Select-Object -First ($Max + 1))
        $h264 = $false; $aac = $false
        foreach ($item in ($items | Select-Object -First $Max)) {
            $name = [string]$item.GetValue('')
            if ($name -match '^(Microsoft )?(H[.]?264|AVC)( Video)? Encoder( MFT)?$') { $h264 = $true }
            if ($name -match '^(Microsoft )?AAC( Audio)? Encoder( MFT)?$') { $aac = $true }
        }
        return [ordered]@{label=$Label;status='observed';subkeyCountBounded=[Math]::Min($items.Count,$Max);truncated=($items.Count -gt $Max);h264EncoderFriendlyNameMatch=$h264;aacEncoderFriendlyNameMatch=$aac;classification='registry/friendly-name hints only, no activation or capability'}
    } catch { return [ordered]@{label=$Label;status='unavailable';reason='registry-read-failed'} }
}
# Fail closed on output contract; never print exceptions containing local paths.
try {
    if ($env:RUNNER_OS -ne 'Windows' -or $env:GITHUB_SHA -notmatch '^[0-9a-f]{40}$' -or $env:GITHUB_RUN_ID -notmatch '^[0-9]{1,20}$') { throw 'unexpected runner metadata' }
    $tempRoot = [IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')
    $out = [IO.Path]::GetFullPath($OutputDirectory)
    if (-not $out.StartsWith($tempRoot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'invalid output root' }
    if (Test-Path -LiteralPath $out) { throw 'output must not exist' }
    [void](New-Item -ItemType Directory -Path $out)
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version,BuildNumber,OSArchitecture
    $nt = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $label = Clean $env:ImageOS
    $image = Clean $env:ImageVersion
    $edition = Clean $nt.EditionID
    $build = Clean $os.BuildNumber
    if (-not $edition -or -not $build -or -not (Clean $os.OSArchitecture)) { throw 'missing OS evidence' }
    $runner = [ordered]@{requestedLabel='windows-2025';imageOS=$label;imageVersion=$image;runnerOS='Windows';runnerArch=(Clean $env:RUNNER_ARCH);caption=(Clean $os.Caption);osVersion=(Clean $os.Version);build=$build;edition=$edition;architecture=(Clean $os.OSArchitecture);ubr=([int]$nt.UBR);classification='hosted lab; not Windows 10/11 client or N/non-N proof'}
    if ($null -eq $label -or $null -eq $image) { $runner['imageMetadataStatus']='unavailable' } else { $runner['imageMetadataStatus']='observed' }
    $msvc = @()
    $roots = @()
    if ($env:ProgramFiles) { $roots += [ordered]@{p=(Join-Path $env:ProgramFiles 'Microsoft Visual Studio');tag='ProgramFiles'} }
    if (${env:ProgramFiles(x86)}) { $roots += [ordered]@{p=(Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio');tag='ProgramFilesX86'} }
    foreach ($root in $roots) {
        foreach ($year in (Subdirs $root.p '^(20[0-9]{2}|1[56789])$' 4)) {
            foreach ($sku in (Subdirs $year.FullName '^(Enterprise|Professional|Community|BuildTools|Preview|Insiders)$' 8)) {
                $base = Join-Path $sku.FullName 'VC\Tools\MSVC'
                $def = Join-Path $sku.FullName 'VC\Auxiliary\Build\Microsoft.VCToolsVersion.default.txt'
                $defaultVersion = $null
                if (Test-Path -LiteralPath $def -PathType Leaf) {
                    $df = Get-Item -LiteralPath $def
                    if ($df.Length -le 128) {
                        $dv = (Get-Content -LiteralPath $def -Raw).Trim()
                        if ($dv -match '^[0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?$') { $defaultVersion = $dv }
                    }
                }
                foreach ($tool in (Subdirs $base '^[0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?$' 16)) {
                    if ($msvc.Count -ge 32) { break }
                    $bin = Join-Path $tool.FullName 'bin\Hostx64\x64'
                    $origin = $root.tag + '/Microsoft Visual Studio/' + $year.Name + '/' + $sku.Name + '/VC/Tools/MSVC/' + $tool.Name
                    $msvc += [ordered]@{origin=$origin;toolsetVersion=$tool.Name;declaredDefaultVersion=$defaultVersion;hostTarget='Hostx64/x64';cl=(FileFact (Join-Path $bin 'cl.exe') 'cl.exe' $origin);link=(FileFact (Join-Path $bin 'link.exe') 'link.exe' $origin);c1xx=(FileFact (Join-Path $bin 'c1xx.dll') 'c1xx.dll' $origin);c2=(FileFact (Join-Path $bin 'c2.dll') 'c2.dll' $origin);selection='not selected/initialized';provenance='installed known VS directory and file hash; not signature/build attestation'}
                }
            }
        }
    }
    $sdk = @()
    try {
        $kits = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots'
        $kit = $kits.KitsRoot10
        if ($kit -and (Test-Path -LiteralPath $kit -PathType Container)) {
            foreach ($ver in (Subdirs (Join-Path $kit 'Include') '^10\.[0-9]+\.[0-9]+\.[0-9]+$' 16)) {
                $v = $ver.Name; $facts = @()
                foreach ($n in @('mfapi.h','mfidl.h','mfreadwrite.h','mfobjects.h','mferror.h','mftransform.h','wmcodecdsp.h')) { $facts += FileFact (Join-Path $ver.FullName ('um\' + $n)) ('Include/' + $v + '/um/' + $n) 'Windows Kits Installed Roots/KitsRoot10' }
                foreach ($n in @('mfplat.lib','mf.lib','mfreadwrite.lib','mfuuid.lib','ole32.lib')) { $facts += FileFact (Join-Path $kit ('Lib\' + $v + '\um\x64\' + $n)) ('Lib/' + $v + '/um/x64/' + $n) 'Windows Kits Installed Roots/KitsRoot10' }
                $facts += FileFact (Join-Path $kit ('bin\' + $v + '\x64\rc.exe')) ('bin/' + $v + '/x64/rc.exe') 'Windows Kits Installed Roots/KitsRoot10'
                $sdk += [ordered]@{version=$v;origin='HKLM registered KitsRoot10; raw path omitted';selectedFiles=$facts;classification='selected MF-related headers/libs/tools; incomplete SDK provenance, not build proof'}
            }
        }
    } catch { $sdk = @() }
    $mf = @()
    foreach ($n in @('mfplat.dll','mf.dll','mfreadwrite.dll','mfcore.dll','msmpeg2venc.dll','mfaacenc.dll')) { $mf += FileFact (Join-Path ([Environment]::SystemDirectory) $n) $n 'Windows SystemDirectory' }
    $reg = @(
        (RegistryPresence 'HKLM:\SOFTWARE\Microsoft\Windows Media Foundation\Transforms' 'native MF transforms'),
        (RegistryPresence 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows Media Foundation\Transforms' 'WOW64 MF transforms'),
        (RegistryPresence 'HKLM:\SOFTWARE\Microsoft\Windows Media Foundation\Transforms\Categories' 'native MF transform categories')
    )
    $ff = @()
    $found = @(Get-Command ffprobe.exe -CommandType Application -All -ErrorAction SilentlyContinue | Select-Object -First 8)
    foreach ($cmd in $found) { $ff += FileFact $cmd.Path 'ffprobe.exe' 'application resolution via PATH (raw path omitted)' }
    $data = [ordered]@{
        schema='uvd-mp4-p0-windows-inventory-v1'
        scope='P0 inventory only; no compile/link/codec activation/media/decoder/ffprobe invocation/install/distribution'
        contextSha256=$context; preparationSha256=$prep; sourceCommit=$env:GITHUB_SHA; sourceScriptSha256=(Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant(); runId=$env:GITHUB_RUN_ID; runAttempt=(Clean $env:GITHUB_RUN_ATTEMPT)
        generatedUtc=[DateTime]::UtcNow.ToString('o'); runner=$runner
        msvc=[ordered]@{status=$(if($msvc.Count){'observed'}else{'unavailable'});instances=$msvc;maxInstances=32;boundReached=($msvc.Count -ge 32)}
        sdk=[ordered]@{status=$(if($sdk.Count){'observed'}else{'unavailable'});versions=$sdk;maxVersions=16;boundReached=($sdk.Count -ge 16)}
        mediaFoundation=[ordered]@{files=$mf;registration=$reg;capability='NOT_RUN';activation='NOT_RUN'}
        independentProbe=[ordered]@{status=$(if($ff.Count){'observed'}else{'unavailable'});ffprobeFiles=$ff;versionSource='PE metadata only; missing = unavailable, executable not invoked';capability='NOT_RUN';licensing='UNKNOWN'}
        limitations=@('No actual compiler invocation or activation; absent items remain unavailable.','Hosted Server is not Win10/11 N/non-N client, no native product proof.','No network isolation claim. No rights, profile, N4, product or distribution approval.','Inventory only, no signatures/whole bundle/DLL dependencies or full SDK proof.')
        contractStatus='observed_inventory_only'
    }
    $json = $data | ConvertTo-Json -Depth 14
    if ([Text.Encoding]::UTF8.GetByteCount($json) -gt 524288) { throw 'artifact size bound' }
    $inventory = Join-Path $out 'inventory.json'
    [IO.File]::WriteAllText($inventory, $json + "`n", [Text.UTF8Encoding]::new($false))
    $hash = (Get-FileHash -LiteralPath $inventory -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText((Join-Path $out 'SHA256SUMS'), $hash + "  inventory.json`n", [Text.UTF8Encoding]::new($false))
    Write-Host 'P0 inventory recorded. No media execution or approval.'
} catch {
    Write-Host 'P0 inventory contract failed; no sensitive exception emitted.'
    exit 1
}
