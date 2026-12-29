# Fresh standard hosted Windows Server 2022 only. No installation or policy
# change, no raw capture or external source, no arbitrary process termination.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:RUNNER_TEMP 'ec05-windows-observer-capability-once'
$guardPath = Join-Path $root 'guard.json'
$resultPath = Join-Path $root 'result.json'
if (-not (Test-Path -LiteralPath $guardPath -PathType Leaf)) { throw 'guard_absent' }
$stage = 'preflight'
$reason = 'preflight_blocked'
$build = 0
$compiled = $false
$observed = $false
$ready = $false
$flags = [ordered]@{}
$keys = @('interactive','qpc','dpi_context','foreground_owned','dxgi_two_colors','present_qpc','process_loopback_activated','audio_qpc','own_tone','cleanup_observed','capability_only','ready')
function Run-OwnedProcess([string]$File, [string[]]$Arguments, [string]$Name, [int]$TimeoutMs) {
    $stdout = Join-Path $root ($Name + '.stdout')
    $stderr = Join-Path $root ($Name + '.stderr')
    $opts = @{FilePath=$File; WorkingDirectory=$root; PassThru=$true; RedirectStandardOutput=$stdout; RedirectStandardError=$stderr; NoNewWindow=$true}
    if ($Arguments.Count -gt 0) { $opts.ArgumentList=$Arguments }
    $p = Start-Process @opts
    try {
        if (-not $p.WaitForExit($TimeoutMs)) {
            # Exact Process object, descendants only; never kill existing processes.
            try { $p.Kill($true); [void]$p.WaitForExit(5000) } catch {}
            throw 'owned_process_timeout'
        }
        $p.Refresh()
        if ((Get-Item -LiteralPath $stdout).Length -gt 65536 -or (Get-Item -LiteralPath $stderr).Length -gt 65536) { throw 'owned_output_bound' }
        return [pscustomobject]@{ExitCode=$p.ExitCode; Stdout=$stdout}
    } finally { $p.Dispose() }
}
try {
    $guard = Get-Content -LiteralPath $guardPath -Raw | ConvertFrom-Json -AsHashtable
    if ($guard.schema -ne 'windows-observer-capability-guard-v1' -or $guard.scope -ne 'synthetic_capability_only' -or $guard.gate_effect -ne 'none' -or $guard.head -ne $env:GITHUB_SHA -or $guard.run_id -ne [long]$env:GITHUB_RUN_ID -or $guard.attempt -ne 1) { throw 'guard_binding' }
    if ((Get-FileHash -LiteralPath (Join-Path $root 'capability.cpp') -Algorithm SHA256).Hash.ToLowerInvariant() -ne $guard.source_sha256 -or (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $guard.runner_script_sha256) { throw 'raw_bytes' }
    if ($env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not [Environment]::Is64BitProcess) { throw 'runner_scope' }
    $build = [int](Get-ItemPropertyValue -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name CurrentBuildNumber)
    if ($build -ne 20348) { throw 'os_not_server2022' }
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path -LiteralPath $vswhere -PathType Leaf)) { throw 'compiler_unavailable' }
    $paths = @(& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath)
    if ($LASTEXITCODE -ne 0 -or $paths.Count -ne 1) { throw 'compiler_unavailable' }
    $vsPath = [string]$paths[0]
    $devCmd = Join-Path $vsPath 'Common7\Tools\VsDevCmd.bat'
    if ($devCmd -notmatch '^[A-Za-z]:\\[A-Za-z0-9_ .()\\-]+$' -or -not (Test-Path -LiteralPath $devCmd -PathType Leaf)) { throw 'compiler_path' }
    $cmd = Join-Path $root 'compile.cmd'
    $commands = @(
        '@echo off',
        ('call "' + $devCmd + '" -arch=x64 -host_arch=x64 >nul 2>&1'),
        'if errorlevel 1 exit /b 9',
        'cl.exe /nologo /std:c++17 /EHsc /W4 /DUNICODE /D_UNICODE capability.cpp /Fe:capability.exe d3d11.lib dxgi.lib ole32.lib mmdevapi.lib winmm.lib user32.lib gdi32.lib',
        'exit /b %ERRORLEVEL%'
    ) -join "`r`n"
    [IO.File]::WriteAllText($cmd, $commands + "`r`n", [Text.Encoding]::ASCII)
    $stage = 'compile'
    $reason = 'compile_blocked'
    $c = Run-OwnedProcess $env:ComSpec @('/d','/c','compile.cmd') 'compile' 90000
    $exe = Join-Path $root 'capability.exe'
    if ($c.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'compile_failed' }
    $compiled = $true
    $stage = 'runtime'
    $reason = 'runtime_blocked'
    $r = Run-OwnedProcess $exe @() 'probe' 45000
    $raw = Get-Content -LiteralPath $r.Stdout -Raw
    if ($raw.Length -gt 4096 -or [string]::IsNullOrWhiteSpace($raw)) { throw 'probe_output' }
    $v = $raw | ConvertFrom-Json -AsHashtable
    if ($v.Count -ne $keys.Count) { throw 'probe_schema' }
    foreach ($key in $keys) {
        if (-not $v.Contains($key) -or $v[$key] -isnot [bool]) { throw 'probe_schema' }
        $flags[$key] = $v[$key]
    }
    $observed = $true
    $ready = ($r.ExitCode -eq 0) -and ($flags.capability_only -eq $true) -and (-not ($flags.Values -contains $false))
    if ($ready) { $stage = 'complete'; $reason = 'none' } else { $reason = 'capability_not_available' }
} catch {
    # Closed stage reason only; do not export raw compiler/browser/desktop/audio data.
} finally {
    $result = [ordered]@{schema='windows-observer-capability-result-v1';scope='synthetic_capability_only';head=$env:GITHUB_SHA;run_id=[long]$env:GITHUB_RUN_ID;attempt=1;os_build=$build;stage=$stage;reason=$reason;compiled=$compiled;observed=$observed;flags=$flags;ready=$ready;authority='none';gate_effect='none'}
    [IO.File]::WriteAllText($resultPath, ($result | ConvertTo-Json -Depth 4 -Compress) + "`n", [Text.UTF8Encoding]::new($false))
}
if (-not $ready) { exit 1 }
