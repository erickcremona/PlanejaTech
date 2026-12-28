# Isolated metadata-only audit. No compiler/linker, no executable candidate,
# no external certificate chain/revocation query, no directory discovery.
param([Parameter(Mandatory=$true)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$expected = @(
    @{id='msvc-cl';file='cl.exe';bytes=784232;sha='d8c46a127d398eba987caecda686ec54f8563774535d364a784aaffac7daadee'},
    @{id='msvc-link';file='link.exe';bytes=3592544;sha='5aaf9365fabd86eb2a7f3fccd85c835e1453c462a93d44270058ba583414c276'},
    @{id='msvc-c1xx';file='c1xx.dll';bytes=12583264;sha='b81dee743af12f5447d091b132a15613e3ab28aeae69b3c16c708101a7926691'},
    @{id='msvc-c2';file='c2.dll';bytes=12683576;sha='edec5bd39cd78cf31137e7a387f94753dc69b5a1ed5a16725a61aa1bfbe67580'}
)
$root='C:\Program Files\Microsoft Visual Studio\18\Enterprise\VC\Tools\MSVC\14.52.37025\bin\Hostx64\x64'
function HexHash([byte[]]$bytes) {
    return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
}
function SafeMetadata([string]$s) {
    if ($s -cmatch '^[A-Za-z0-9._-]{1,64}$') { return $s }
    return 'unavailable'
}
function Test-ClosedPath([string]$path) {
    if (-not [IO.Path]::IsPathFullyQualified($path)) { return $false }
    if (-not [IO.Path]::GetFullPath($path).Equals($path,[StringComparison]::Ordinal)) { return $false }
    $r=[IO.Path]::GetPathRoot($path)
    if ($r -ne 'C:\') { return $false }
    $p=$r
    foreach ($segment in $path.Substring($r.Length).Split('\')) {
        if ($segment -eq '' -or $segment -eq '.' -or $segment -eq '..') { return $false }
        $p=[IO.Path]::Combine($p,$segment)
        $attr=[IO.File]::GetAttributes($p)
        if (($attr -band [IO.FileAttributes]::ReparsePoint) -ne 0) { return $false }
    }
    return $true
}
function Read-EmbeddedCms([byte[]]$b) {
    # This verifies only signed CMS mathematics, never the PE Authenticode
    # digest, certificate chain trust, CRL/OCSP, host provenance or license.
    $unknown=@{signature='cms_unavailable_or_unverified'}
    try {
        if ($b.Length -lt 512 -or [BitConverter]::ToUInt16($b,0) -ne 0x5a4d) { return $unknown }
        $pe=[BitConverter]::ToUInt32($b,0x3c)
        if ($pe -gt ($b.Length-264) -or [BitConverter]::ToUInt32($b,[int]$pe) -ne 0x4550) { return $unknown }
        $opt=[int]$pe+24
        $sizeOpt=[BitConverter]::ToUInt16($b,[int]$pe+20)
        if ($sizeOpt -lt 152 -or [BitConverter]::ToUInt16($b,$opt) -ne 0x20b) { return $unknown }
        if ([BitConverter]::ToUInt32($b,$opt+108) -lt 5) { return $unknown }
        $dir=$opt+112+32
        $start=[int64][BitConverter]::ToUInt32($b,$dir)
        $size=[int64][BitConverter]::ToUInt32($b,$dir+4)
        if ($start -eq 0 -and $size -eq 0) { return @{signature='no_embedded_certificate'} }
        if ($start -lt 512 -or ($start%8) -ne 0 -or $size -lt 8 -or $size -gt 2097152 -or $start+$size -gt $b.Length) { return $unknown }
        $len=[int64][BitConverter]::ToUInt32($b,[int]$start)
        $type=[BitConverter]::ToUInt16($b,[int]$start+6)
        $revision=[BitConverter]::ToUInt16($b,[int]$start+4)
        if ($len -le 8 -or $len -gt $size -or $type -ne 2 -or $revision -ne 0x0200 -or (([int64][Math]::Ceiling($len/8.0))*8) -ne $size) { return $unknown }
        $der=[byte[]]::new([int]($len-8)); [Array]::Copy($b,[int]$start+8,$der,0,$der.Length)
        $cms=[Security.Cryptography.Pkcs.SignedCms]::new()
        $cms.Decode($der)
        if ($cms.ContentInfo.ContentType.Value -ne '1.3.6.1.4.1.311.2.1.4' -or $cms.SignerInfos.Count -ne 1) {return $unknown}
        $cms.CheckSignature($true)
        $cert=$cms.SignerInfos[0].Certificate
        if ($null -eq $cert) {return $unknown}
        return @{signature='embedded_cms_signature_math_valid';certificate_sha256=(HexHash $cert.RawData)}
    } catch { return $unknown }
}
function Inspect-Candidate($candidate) {
    $id=$candidate.id
    $path=[IO.Path]::Combine($root,$candidate.file)
    if (-not [IO.File]::Exists($path)) {return [ordered]@{tool_id=$id;status='not_available'}}
    $f=$null
    try {
        if (-not (Test-ClosedPath $path)) {return [ordered]@{tool_id=$id;status='path_or_read_blocked'}}
        $f=[IO.FileStream]::new($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
        if ($f.Length -ne $candidate.bytes -or $f.Length -gt 16777216) {return [ordered]@{tool_id=$id;status='identity_mismatch'}}
        $bytes=[byte[]]::new([int]$f.Length)
        $f.ReadExactly($bytes)
        $sha=HexHash $bytes
        if ($sha -ne $candidate.sha -or -not (Test-ClosedPath $path)) {return [ordered]@{tool_id=$id;status='identity_mismatch'}}
        $sig=Read-EmbeddedCms $bytes
        $r=[ordered]@{tool_id=$id;status='exact_match';sha256=$sha;signature=$sig.signature;trust='not_verified'}
        if ($sig.ContainsKey('certificate_sha256')) {$r['certificate_sha256']=$sig.certificate_sha256}
        return $r
    } catch { return [ordered]@{tool_id=$id;status='path_or_read_blocked'} } finally {
        if ($null -ne $f) {$f.Dispose()}
    }
}
try {
    if ($env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_REPOSITORY -ne 'erickcremona/PlanejaTech' -or $env:GITHUB_REF -ne 'refs/heads/dot/uvd-p1a-identity-lab-r1' -or $env:GITHUB_SHA -cnotmatch '^[a-f0-9]{40}$' -or $env:GITHUB_RUN_ID -cnotmatch '^[0-9]{1,20}$') { throw 'context' }
    $os=Get-CimInstance -ClassName Win32_OperatingSystem -Property Caption,Version,OSArchitecture
    if ($os.Caption -notmatch 'Windows Server 2025' -or $os.Version -notmatch '^10[.]0[.]26100(?:[.]|$)') {throw 'host'}
    $base=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')
    $out=[IO.Path]::GetFullPath($OutputDirectory)
    if ($out -ne [IO.Path]::Combine($base,'uvd-p1a-identity-lab-evidence') -or [IO.Directory]::Exists($out)) {throw 'output'}
    [void][IO.Directory]::CreateDirectory($out)
    $results=@(foreach($candidate in $expected){Inspect-Candidate $candidate})
    $data=[ordered]@{schema='uvd-p1a-identity-lab-v1';status='metadata_only';host='windows-server-2025-x64-ci';imageOS=(SafeMetadata $env:ImageOS);imageVersion=(SafeMetadata $env:ImageVersion);commit=$env:GITHUB_SHA;runId=$env:GITHUB_RUN_ID;execution='not_performed';qualification='not_established';networkIsolation='not_asserted';gateEffect='none';candidates=$results}
    $json=$data|ConvertTo-Json -Depth 8 -Compress
    if ([Text.Encoding]::UTF8.GetByteCount($json) -gt 32768) {throw 'limit'}
    $target=[IO.Path]::Combine($out,'identity.json')
    [IO.File]::WriteAllText($target,$json,[Text.UTF8Encoding]::new($false))
    $h=HexHash ([IO.File]::ReadAllBytes($target))
    [IO.File]::WriteAllText([IO.Path]::Combine($out,'SHA256SUMS'),"$h  identity.json`n",[Text.UTF8Encoding]::new($false))
    Write-Host 'Identity metadata only; no compiler invocation or qualification.'
} catch { Write-Error 'Closed lab preflight failed (sanitized).'; exit 2 }
