# Proposed standalone feasibility only; not installed app, no product data.
# Disposable Windows host, pre-obtained pinned runtime and vetted FFmpeg.
param([Parameter(Mandatory)][string]$RuntimeZip,[Parameter(Mandatory)][string]$Root,[int[]]$Seconds=@(1,2,10,60))
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT' -or $Seconds.Count -eq 0 -or @($Seconds|Where-Object {$_ -notin @(1,2,10,60)}).Count -gt 0 -or @($Seconds|Sort-Object -Unique).Count -ne $Seconds.Count){throw 'invalid fixture host or duration'}
$root=[IO.Path]::GetFullPath($Root)
$runnerTemp=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')+'\'
if(-not $root.StartsWith($runnerTemp,[StringComparison]::OrdinalIgnoreCase)){throw 'outside disposable runner temp'}
if(Test-Path -LiteralPath $root){throw 'fixture root must be fresh'}
$runtimeSha='995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
if((Get-FileHash -LiteralPath $RuntimeZip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $runtimeSha){throw 'pinned Electron zip mismatch'}
$python=(Get-Command python -ErrorAction Stop).Source
$ffmpeg=(Get-Command ffmpeg -ErrorAction Stop).Source
$ffprobe=(Get-Command ffprobe -ErrorAction Stop).Source
$null=New-Item -ItemType Directory -Path $root
$out=Join-Path $root 'out'
$stage=Join-Path $root 'runtime'
$null=New-Item -ItemType Directory -Path $out,$stage
Expand-Archive -LiteralPath $RuntimeZip -DestinationPath $stage
$exe=Join-Path $stage 'electron.exe'
if(-not(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'runtime exe missing'}
if(Test-Path (Join-Path $stage 'resources/app')){throw 'unexpected app'}
$default=Join-Path $stage 'resources/default_app.asar'
if(Test-Path -LiteralPath $default){Remove-Item -LiteralPath $default}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'app') -Destination (Join-Path $stage 'resources/app') -Recurse
$hashBefore=(Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant()
$rulePrefix='PT-Synthetic-Codec-Fixture-'+[guid]::NewGuid().ToString()
$runtimeExecutables=@(Get-ChildItem -LiteralPath $stage -Filter '*.exe' -File -Recurse)
if($runtimeExecutables.Count -lt 1 -or $runtimeExecutables.Count -gt 64){throw 'unexpected pinned runtime executable inventory'}
$rules=@{}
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
function Invoke-Fixture([string]$Mode,[int]$N) {
 Assert-Firewall
 if((Get-FileHash -LiteralPath $exe).Hash.ToLowerInvariant() -ne $hashBefore){throw 'binary drift'}
 $psi=[Diagnostics.ProcessStartInfo]::new()
 $psi.FileName=$exe;$psi.WorkingDirectory=$stage;$psi.UseShellExecute=$false
 $psi.Environment.Clear()
 foreach($key in @('SystemRoot','windir','SystemDrive','ComSpec','ProgramFiles','ProgramFiles(x86)','ProgramData','PUBLIC','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','OS')) {
  $v=[Environment]::GetEnvironmentVariable($key,'Process')
  if($v){$psi.Environment[$key]=$v}
 }
 if(-not $psi.Environment['SystemRoot']){throw 'OS-required environment missing'}
 $pTemp=Join-Path $root ('temp-'+$Mode+'-'+$N);$null=New-Item -ItemType Directory -Path $pTemp
 $psi.Environment['TEMP']=$pTemp;$psi.Environment['TMP']=$pTemp
 $fake=Join-Path $pTemp 'fake-user';$appdata=Join-Path $fake 'Roaming';$localdata=Join-Path $fake 'Local'
 $null=New-Item -ItemType Directory $fake,$appdata,$localdata
 $psi.Environment['USERPROFILE']=$fake;$psi.Environment['HOME']=$fake
 $psi.Environment['APPDATA']=$appdata;$psi.Environment['LOCALAPPDATA']=$localdata
 $psi.Environment['HOMEDRIVE']=[IO.Path]::GetPathRoot($fake).TrimEnd('\');$psi.Environment['HOMEPATH']=$fake.Substring(2)

 $psi.Environment['PATH']=(Join-Path $psi.Environment['SystemRoot'] 'System32')+';'+$psi.Environment['SystemRoot']
 $psi.Environment['PT_FIXTURE_ROOT']=$root
 $psi.Environment['PT_FIXTURE_MODE']=$Mode
 $psi.Environment['PT_FIXTURE_SECONDS']=[string]$N
 $p=[Diagnostics.Process]::Start($psi)
 $timer=[Diagnostics.Stopwatch]::StartNew();$samples=0;$maxChildren=0
 try{
  while(-not $p.WaitForExit(500)){
   if($timer.ElapsedMilliseconds -ge 180000){throw 'fixture process timeout'}
   $maxChildren=[Math]::Max($maxChildren,(Observe-FixtureChildren ([uint32]$p.Id)));$samples++
  }
 }finally{if(-not $p.HasExited){$p.Kill($true);$p.WaitForExit()}}
 [ordered]@{classification='sampled-process-tree-only';seconds=$N;mode=$Mode;samples=$samples;maxObservedChildren=$maxChildren;exitCode=$p.ExitCode;networkIsolation='not_proven'}|ConvertTo-Json|Set-Content (Join-Path $out "$Mode-$N.host.json") -Encoding utf8
 if($p.ExitCode -ne 0){throw ('fixture exited '+$p.ExitCode)}
 Assert-Firewall
 if(-not(Test-Path (Join-Path $out "$Mode-$N.receipt.json"))){throw 'fixture receipt absent'}
}
try {
 foreach($name in $rules.Keys){$null=New-NetFirewallRule -Name $name -DisplayName $name -Direction Outbound -Action Block -Program $rules[$name] -Profile Any -Enabled True -Protocol Any -RemoteAddress Any}
 Assert-Firewall
 foreach($s in $Seconds){
  Invoke-Fixture 'encode' $s
  $check=& $python (Join-Path $PSScriptRoot 'verify-browser-handoff.py') (Join-Path $out "raw-$s.ivf") (Join-Path $out "raw-$s.json") (Join-Path $out "verified-$s.webm")
  if($LASTEXITCODE -ne 0){throw 'independent packet/full-decode check failed'}
  $check|Set-Content -LiteralPath (Join-Path $out "independent-$s.json") -Encoding utf8
  Invoke-Fixture 'preview' $s
 }
 [ordered]@{classification='standalone-synthetic-electron-capability-only';runtime='45.8.2';zipSha256=$runtimeSha;exeSha256=$hashBefore;activeFirewallChecks=$true;blockedRuntimeExecutableCount=$rules.Count;networkIsolation='not_proven';durations=$Seconds;productE2E='NOT_RUN';formalN4='NOT_APPROVED'}|ConvertTo-Json|Set-Content (Join-Path $out 'host-receipt.json') -Encoding utf8
} finally {
 foreach($name in $rules.Keys){Remove-NetFirewallRule -Name $name -ErrorAction SilentlyContinue}
}
