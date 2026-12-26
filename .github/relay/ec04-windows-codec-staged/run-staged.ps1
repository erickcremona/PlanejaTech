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
# Materialize only the previously verified candidate; no package preparation.
$phase='exact-origin'
$origin=[IO.Path]::GetFullPath($OriginRoot)
if(-not $origin.StartsWith($base,[StringComparison]::OrdinalIgnoreCase)){throw 'origin root'}
$inputs=Join-Path $stage 'resources/app/input';$null=New-Item -ItemType Directory -Path $inputs
$expected=[ordered]@{'candidate-unpromoted.webm'=@(6510643,'b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f');'app-39-success.json'=@(470,'e7349cfc26d9bd63b872a7277d9291351f57ac3e67d4a18a3dc579d9db62232a')}
foreach($name in $expected.Keys){
 $file=Join-Path $origin $name
 if((Get-Item -LiteralPath $file).Length -ne $expected[$name][0] -or (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() -cne $expected[$name][1]){throw 'origin hash'}
 if($name -eq 'candidate-unpromoted.webm'){Copy-Item -LiteralPath $file -Destination (Join-Path $inputs $name)}
}
Record 'exact-origin' ([ordered]@{artifact=17918187210;candidateHashMatches=$true;receiptHashMatches=$true;independentRun=51963914161;encode='NOT_RUN';mux='NOT_RUN'})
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
  if($timer.ElapsedMilliseconds -ge 140000){throw 'process deadline'}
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
 $candidate=Join-Path $inputs 'candidate-unpromoted.webm'
 if((Get-Item -LiteralPath $candidate).Length -ne 6510643 -or (Get-FileHash -LiteralPath $candidate).Hash.ToLowerInvariant() -cne 'b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f' -or $receipt.sha256 -cne 'b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f' -or $receipt.bytes -ne 6510643 -or $receipt.preview -cne 'VISIBLE_FULL_PLAYBACK' -or $receipt.encode -cne 'NOT_RUN' -or $receipt.mux -cne 'NOT_RUN' -or $receipt.ended -ne $true -or $receipt.wallMs -lt 59000 -or $receipt.deniedRequests -ne 0){throw 'preview integrity'}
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

 Record 'terminal' ([ordered]@{status=$(if($success -and $cleanup -and $removed){'STAGED_EXACT_CANDIDATE_PREVIEW_ONLY'}else{'NOT_QUALIFIED'});cleanupConfirmed=$cleanup;terminatedByObserver=$terminated;fixtureRulesRemoved=$removed;networkIsolation='NOT_PROVEN';productE2E='NOT_RUN'})
}
if(-not($success -and $cleanup -and $removed)){exit 1}
