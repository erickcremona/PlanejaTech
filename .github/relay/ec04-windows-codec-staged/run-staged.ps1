param([Parameter(Mandatory)][string]$Root,[Parameter(Mandatory)][string]$OriginRoot)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT'){throw 'invalid fixture host'}
$root=[IO.Path]::GetFullPath($Root)
$base=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')+'\'
if(-not $root.StartsWith($base,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $root)){throw 'fresh runner temp required'}
$out=Join-Path $root 'out';$stage=Join-Path $root 'runtime'
$null=New-Item -ItemType Directory -Path $root,$out,$stage
$clock=[Diagnostics.Stopwatch]::StartNew();$script:n=0;$phase='host-preflight';$p=$null;$rules=@{};$success=$false;$terminated=$false;$cleanup=$false
function Record([string]$stageName,$fields){
 $script:n++;$rec=[ordered]@{classification='staged-electron-host-only';stage=$stageName;sequence=$script:n;elapsedMs=[int]$clock.ElapsedMilliseconds;run=$env:GITHUB_RUN_ID;attempt=$env:GITHUB_RUN_ATTEMPT;head=$env:GITHUB_SHA;productE2E='NOT_RUN'}
 foreach($key in $fields.Keys){$rec[$key]=$fields[$key]}
 $data=[Text.Encoding]::UTF8.GetBytes(($rec|ConvertTo-Json -Compress))
 $file=Join-Path $out ('host-{0:D2}-{1}.json' -f $script:n,$stageName)
 $h=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$h.Write($data,0,$data.Length);$h.Flush($true)}finally{$h.Dispose()}
}
try {
 Record 'journal' ([ordered]@{ok=$true})
 Add-Type -Path (Join-Path $PSScriptRoot 'win32.cs')
 $sid=(Get-Process -Id $PID).SessionId
 $interactive=[Environment]::UserInteractive;$station=[FixtureWin32]::StationVisible();$desktop=[FixtureWin32]::SameInputDesktop();$active=[FixtureWin32]::ActiveSession([uint32]$sid)
 Record 'desktop' ([ordered]@{interactive=$interactive;nonzeroSession=($sid -gt 0);activeSession=$active;visibleStation=$station;sameInputDesktop=$desktop})
 if(-not($interactive -and $sid -gt 0 -and $active -and $station -and $desktop)){throw 'desktop not qualified'}
 $phase='runtime-download'
 $runtimeSha='995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
 $RuntimeZip=Join-Path $root 'runtime.zip'
 Invoke-WebRequest -Uri 'https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip' -OutFile $RuntimeZip -TimeoutSec 120
 if((Get-FileHash -LiteralPath $RuntimeZip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $runtimeSha){throw 'pinned runtime mismatch'}
 Record 'runtime-verified' ([ordered]@{runtime='45.8.2';sha256=$runtimeSha})
 $phase='runtime-extract'
Expand-Archive -LiteralPath $RuntimeZip -DestinationPath $stage
$exe=Join-Path $stage 'electron.exe'
if(-not(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'runtime exe missing'}
if(Test-Path (Join-Path $stage 'resources/app')){throw 'unexpected app'}
$default=Join-Path $stage 'resources/default_app.asar'
if(Test-Path -LiteralPath $default){Remove-Item -LiteralPath $default}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'app') -Destination (Join-Path $stage 'resources/app') -Recurse
# Download only the previously reviewed bundle and safely extract one regular member.
$phase='exact-origin'
$origin=[IO.Path]::GetFullPath($OriginRoot)
if(-not $origin.StartsWith($base,[StringComparison]::OrdinalIgnoreCase)){throw 'origin root'}
$inputs=Join-Path $stage 'resources/app/input';$null=New-Item -ItemType Directory -Path $inputs
$expected=[ordered]@{'raw-60.ivf'=@(6516391,'424fba044f41a1439df7fd58e1cf8187e7892a79a3639e660b896f0cdf4423b0');'raw-60.json'=@(138411,'d7404345b30bd6881faa8ca86489a51b214218572396e3bd9252a065d5881262');'app-51-success.json'=@(334,'087205a38a8a0d7b5b858d9cb6f03f0a0be45ace089419abd15008ef682978bf')}
foreach($name in $expected.Keys){
 $file=Join-Path $origin $name
 if((Get-Item -LiteralPath $file).Length -ne $expected[$name][0] -or (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() -cne $expected[$name][1]){throw 'origin hash'}
 Copy-Item -LiteralPath $file -Destination (Join-Path $out ('origin-'+$name))
 if($name -ne 'app-51-success.json'){Copy-Item -LiteralPath $file -Destination (Join-Path $inputs $name)}
}
Record 'exact-origin' ([ordered]@{artifact=17916922361;rawHashMatches=$true;metaHashMatches=$true;receiptHashMatches=$true;encode='NOT_RUN'})
$phase='mux-bundle-download'
$tar=Join-Path $root 'mediabunny-exact.tgz'
Record 'mux-bundle-download-start' ([ordered]@{version='1.66.8'})
Invoke-WebRequest -Uri 'https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz' -OutFile $tar -TimeoutSec 120
Record 'mux-bundle-downloaded' ([ordered]@{bytes=(Get-Item -LiteralPath $tar).Length})
$phase='mux-bundle-capability'
Add-Type -AssemblyName System.Formats.Tar
Record 'dotnet-tar-capability' ([ordered]@{tarReaderAvailable=([bool]('System.Formats.Tar.TarReader' -as [type]));dotnetMajor=[Environment]::Version.Major})
. (Join-Path $PSScriptRoot 'extract-pinned-bundle.ps1')
$phase='mux-bundle-verify'
$vendor=Join-Path $stage 'resources/app/vendor';$null=New-Item -ItemType Directory -Path $vendor
$bundle=Join-Path $vendor 'mediabunny.mjs'
Export-PinnedBundle $tar $bundle
if((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash.ToLowerInvariant() -ne '1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf'){throw 'pinned bundle verification'}
Record 'mux-bundle-verified' ([ordered]@{version='1.66.8';tarSha256='250b5175d647f969745d4eab351d39a3a0bd2039eac1c0444ebe87e4d301b2c2';bundleSha256='1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf';license='MPL-2.0';scope='isolated feasibility only'})
Remove-Item -LiteralPath $tar -Force
$hashBefore=(Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
$rulePrefix='PT-Synthetic-Codec-Fixture-'+[guid]::NewGuid().ToString()
$runtimeExecutables=@(Get-ChildItem -LiteralPath $stage -Filter '*.exe' -File -Recurse)
if($runtimeExecutables.Count -lt 1 -or $runtimeExecutables.Count -gt 64){throw 'unexpected pinned runtime executable inventory'}

for($i=0;$i -lt $runtimeExecutables.Count;$i++){
 $item=$runtimeExecutables[$i];$rules[$rulePrefix+'-'+$i]=$item.FullName
}
function Assert-Firewall {
 $profiles=@(Get-NetFirewallProfile -PolicyStore ActiveStore)
 if($profiles.Count -ne 3 -or @($profiles|Where-Object {$_.Enabled -ne $true}).Count -ne 0){throw 'active firewall profile not uniformly enabled'}
 foreach($name in $rules.Keys){
  $r=Get-NetFirewallRule -Name $name -PolicyStore ActiveStore -ErrorAction Stop
  if($r.Enabled -ne 'True' -or $r.Direction -ne 'Outbound' -or $r.Action -ne 'Block' -or $r.Profile -ne 'Any'){throw 'effective rule not exact'}
  $filter=$r|Get-NetFirewallApplicationFilter
  $p=$r|Get-NetFirewallPortFilter
  $addr=$r|Get-NetFirewallAddressFilter
  if($filter.Program -ine $rules[$name] -or [string]$p.Protocol -ne 'Any' -or [string]$addr.RemoteAddress -ne 'Any'){throw 'effective application/protocol/remote filter absent'}
 }
}
# Read-only snapshots of the dedicated launched process tree. Sampled coverage
# does not prove all transient processes or OS-wide network isolation.
function Observe-FixtureChildren([uint32]$ParentId) {
 $todo=New-Object 'System.Collections.Generic.Queue[uint32]'; $todo.Enqueue($ParentId)
 $count=0
 while($todo.Count -gt 0){
  $current=$todo.Dequeue()
  foreach($child in @(Get-CimInstance Win32_Process -Filter ("ParentProcessId = "+$current) -ErrorAction Stop)){
   if(++$count -gt 128 -or -not $child.ExecutablePath -or $rules.Values -inotcontains [string]$child.ExecutablePath){throw 'unqualified observed child process'}
   $todo.Enqueue([uint32]$child.ProcessId)
  }
 }
 return $count
}

 $phase='firewall'
 foreach($name in $rules.Keys){$null=New-NetFirewallRule -Name $name -DisplayName $name -Direction Outbound -Action Block -Program $rules[$name] -Profile Any -Enabled True -Protocol Any -RemoteAddress Any}
 Assert-Firewall
 Record 'firewall-verified' ([ordered]@{activeChecks=$true;exeCount=$rules.Count;globalNetworkIsolation='NOT_PROVEN'})
 if((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $hashBefore){throw 'binary drift'}
 $phase='launch'
 $psi=[Diagnostics.ProcessStartInfo]::new()
 $psi.FileName=$exe;$psi.WorkingDirectory=$stage;$psi.UseShellExecute=$false
 $psi.Environment.Clear()
 foreach($key in @('SystemRoot','windir','SystemDrive','ComSpec','ProgramFiles','ProgramFiles(x86)','ProgramData','PUBLIC','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','OS')) {
  $v=[Environment]::GetEnvironmentVariable($key,'Process')
  if($v){$psi.Environment[$key]=$v}
 }
 if(-not $psi.Environment['SystemRoot']){throw 'OS-required environment missing'}
 $pTemp=Join-Path $root 'temp';$null=New-Item -ItemType Directory -Path $pTemp
 $psi.Environment['TEMP']=$pTemp;$psi.Environment['TMP']=$pTemp
 $fake=Join-Path $pTemp 'fake-user';$appdata=Join-Path $fake 'Roaming';$localdata=Join-Path $fake 'Local'
 $null=New-Item -ItemType Directory $fake,$appdata,$localdata
 $psi.Environment['USERPROFILE']=$fake;$psi.Environment['HOME']=$fake
 $psi.Environment['APPDATA']=$appdata;$psi.Environment['LOCALAPPDATA']=$localdata
 $psi.Environment['HOMEDRIVE']=[IO.Path]::GetPathRoot($fake).TrimEnd('\');$psi.Environment['HOMEPATH']=$fake.Substring(2)

 $psi.Environment['PATH']=(Join-Path $psi.Environment['SystemRoot'] 'System32')+';'+$psi.Environment['SystemRoot']
 $psi.Environment['PT_FIXTURE_ROOT']=$root

 $p=[Diagnostics.Process]::Start($psi)
 Record 'process-started' ([ordered]@{started=$true;credentialEnvironmentInherited=$false;credentialAccess='NOT_TESTED'})
 $phase='main-entry';$timer=[Diagnostics.Stopwatch]::StartNew();$samples=0;$maxChildren=0;$lastCount=0
 while(-not $p.WaitForExit(500)){
  if($timer.ElapsedMilliseconds -ge 125000){throw 'process deadline'}
  $maxChildren=[Math]::Max($maxChildren,(Observe-FixtureChildren ([uint32]$p.Id)));$samples++
  $count=@(Get-ChildItem -LiteralPath $out -File -Filter 'app-*.json').Count
  if($count -gt 0){$phase='process-wait'}
  if($count -ne $lastCount){Record 'progress' ([ordered]@{appReceipts=$count;sampledChildren=$maxChildren});$lastCount=$count}
  if($timer.ElapsedMilliseconds -ge 20000 -and $count -eq 0){throw 'main entry deadline'}
 }
 Record 'process-exited' ([ordered]@{exitCode=$p.ExitCode;sampleCount=$samples;maxObservedChildren=$maxChildren})
 if($p.ExitCode -ne 0){throw 'process failed'}
 $phase='terminal-check';Assert-Firewall
 $proof=@(Get-ChildItem -LiteralPath $out -File -Filter 'app-*-success.json')
 if($proof.Count -ne 1){throw 'success receipt missing'}
 $receipt=Get-Content -LiteralPath $proof[0].FullName -Raw|ConvertFrom-Json
 $raw=Join-Path $out 'origin-raw-60.ivf';$meta=Join-Path $out 'origin-raw-60.json'
 if(-not(Test-Path -LiteralPath $raw -PathType Leaf) -or -not(Test-Path -LiteralPath $meta -PathType Leaf) -or $receipt.frames -ne 1440 -or (Get-Item -LiteralPath $raw).Length -ne $receipt.bytes -or (Get-FileHash -LiteralPath $raw).Hash.ToLowerInvariant() -cne $receipt.sha256){throw 'artifact integrity'}
 $candidate=Join-Path $out 'candidate-unpromoted.webm'
 if(-not(Test-Path -LiteralPath $candidate -PathType Leaf) -or (Get-Item -LiteralPath $candidate).Length -ne $receipt.muxBytes -or (Get-FileHash -LiteralPath $candidate).Hash.ToLowerInvariant() -cne $receipt.muxSha256 -or (Get-FileHash -LiteralPath $meta).Hash.ToLowerInvariant() -cne $receipt.metaSha256){throw 'mux artifact integrity'}
 $success=$true
}catch{
 Record 'blocked' ([ordered]@{phase=$phase;status='NOT_QUALIFIED'})
}finally{
 if($p -and -not $p.HasExited){$terminated=$true;try{$p.Kill($true);$null=$p.WaitForExit(3000)}catch{}}
 $cleanup=-not $p -or $p.HasExited
 if($p -and $cleanup){
  try{$live=@(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {$_.ExecutablePath -and $rules.Values -icontains [string]$_.ExecutablePath});$cleanup=$live.Count -eq 0}catch{$cleanup=$false}
 }
 # If dedicated runtime still observed, preserve its outbound restrictions.
 $removed=$cleanup
 if($cleanup){foreach($name in $rules.Keys){try{Remove-NetFirewallRule -Name $name -ErrorAction Stop}catch{$removed=$false}}}

 Record 'terminal' ([ordered]@{status=$(if($success -and $cleanup -and $removed){'STAGED_ORIGIN_MUX_CAPABILITY_ONLY'}else{'NOT_QUALIFIED'});cleanupConfirmed=$cleanup;terminatedByObserver=$terminated;fixtureRulesRemoved=$removed;networkIsolation='NOT_PROVEN';productE2E='NOT_RUN'})
}
if(-not($success -and $cleanup -and $removed)){exit 1}
