param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference='Stop'
$out=[IO.Path]::GetFullPath($OutputDirectory)
if(Test-Path -LiteralPath $out){throw 'New diagnostic output directory required'}
New-Item -ItemType Directory -Path $out | Out-Null
$src=Join-Path $PSScriptRoot 'mf-mp4-probe.cpp'
$exe=Join-Path $out 'mf-mp4-probe.exe'
$candidate=Join-Path $out 'candidate.mp4'
$record=[ordered]@{classification='standalone-Media-Foundation-native-MP4-diagnostic';productE2E='NOT_RUN';installedProduct=$false;sourceSHA256=(Get-FileHash $src -Algorithm SHA256).Hash.ToLowerInvariant();status='NOT_RUN'}
function Save-Record { $record | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8NoBOM (Join-Path $out 'run.json') }
try {
 $os=Get-CimInstance Win32_OperatingSystem
 $record.os=[ordered]@{caption=$os.Caption;version=$os.Version;build=$os.BuildNumber;architecture=$os.OSArchitecture}
 $vswhere=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
 if(!(Test-Path -LiteralPath $vswhere)){throw 'Pre-existing Visual Studio/MSVC unavailable'}
 $vs=& $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
 if($LASTEXITCODE -or !$vs){throw 'Pre-existing x64 MSVC unavailable'}
 $vcvars=Join-Path $vs 'VC\Auxiliary\Build\vcvars64.bat'
 if(!(Test-Path -LiteralPath $vcvars)){throw 'Pre-existing vcvars64 unavailable'}
 # Dedicated runner command script, no install or fallback toolchain.
 $bat=Join-Path $out 'build.cmd'
 @(
  '@echo off',
  ('call "'+$vcvars+'"'),
  'if errorlevel 1 exit /b 1',
  'where cl',
  'echo WindowsSdkDir=%WindowsSdkDir%',
  'echo WindowsSDKVersion=%WindowsSDKVersion%',
  'cl /Bv',
  ('cl /nologo /std:c++17 /EHsc /W4 /DUNICODE /D_UNICODE /Fo:"'+(Join-Path $out 'mf-mp4-probe.obj')+'" /Fe:"'+$exe+'" "'+$src+'" /link mfplat.lib mfreadwrite.lib mfuuid.lib ole32.lib'),
  'exit /b %ERRORLEVEL%'
 ) | Set-Content -Encoding ascii $bat
 & cmd.exe /d /c ('"'+$bat+'"') *> (Join-Path $out 'compile.log')
 if($LASTEXITCODE -or !(Test-Path -LiteralPath $exe)){throw "MSVC compilation failed, exit=$LASTEXITCODE"}
 $record.executableSHA256=(Get-FileHash $exe -Algorithm SHA256).Hash.ToLowerInvariant()
 $record.status='COMPILED_ONLY';Save-Record
 $p=Start-Process -FilePath $exe -ArgumentList ('"'+$candidate+'"') -PassThru -NoNewWindow -RedirectStandardOutput (Join-Path $out 'native.stdout.log') -RedirectStandardError (Join-Path $out 'native.stderr.log')
 $watch=[Diagnostics.Stopwatch]::StartNew()
 while(!$p.WaitForExit(250)){
  if($watch.Elapsed.TotalSeconds -gt 90 -or ((Test-Path -LiteralPath $candidate) -and (Get-Item -LiteralPath $candidate).Length -gt 64MB)){
   $p.Kill();$p.WaitForExit();throw 'External process deadline/output bound; quarantine any partial bytes'
  }
 }
 $record.elapsedMs=$watch.ElapsedMilliseconds;$record.exitCode=$p.ExitCode
 if($p.ExitCode -ne 0){throw "Native Media Foundation failure, exit=$($p.ExitCode)"}
 if(!(Test-Path -LiteralPath $candidate)){throw 'No native result'}
 $n=(Get-Item -LiteralPath $candidate).Length
 if($n -lt 1 -or $n -gt 64MB){throw 'Native result size divergent'}
 $record.bytes=$n;$record.candidateSha256=(Get-FileHash $candidate -Algorithm SHA256).Hash.ToLowerInvariant()
 $record.candidateSha256 | Set-Content -Encoding ascii (Join-Path $out 'candidate.sha256')
 $record.status='CANDIDATE_ONLY_INDEPENDENT_DECODER_PENDING';Save-Record
} catch {
 $record.status='FAILED_OR_NOT_RUN';$record.firstFailure=$_.Exception.Message;Save-Record;throw
}
