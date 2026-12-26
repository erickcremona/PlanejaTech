param([Parameter(Mandatory)][string]$Root)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT'){throw 'host scope denied'}
$root=[IO.Path]::GetFullPath($Root)
$base=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')+'\'
if(-not $root.StartsWith($base,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $root)){throw 'fresh runner temp required'}
$out=Join-Path $root 'out';$private=Join-Path $root 'private';$temp=Join-Path $private 'temp'
$null=New-Item -ItemType Directory $root,$out,$private,$temp
$clock=[Diagnostics.Stopwatch]::StartNew();$script:n=0;$phase='preflight';$proc=$null;$passed=$false;$terminated=$false
function Record([string]$stage,$fields){
 $script:n++;$record=[ordered]@{classification='windows-observer-synthetic-qualification';stage=$stage;sequence=$script:n;elapsedMs=[int]$clock.ElapsedMilliseconds;utc=[DateTime]::UtcNow.ToString('o');run=$env:GITHUB_RUN_ID;attempt=$env:GITHUB_RUN_ATTEMPT;head=$env:GITHUB_SHA;productE2E='NOT_RUN'}
 foreach($key in $fields.Keys){$record[$key]=$fields[$key]}
 $data=[Text.Encoding]::UTF8.GetBytes(($record|ConvertTo-Json -Compress))
 $file=Join-Path $out ('{0:D2}-{1}.json' -f $script:n,$stage)
 $h=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$h.Write($data,0,$data.Length);$h.Flush($true)}finally{$h.Dispose()}
}
try {
 Record 'journal-probe' ([ordered]@{ok=$true})
 $phase='desktop-preflight'
 Add-Type -Path (Join-Path $PSScriptRoot 'win32.cs')
 $sid=(Get-Process -Id $PID).SessionId
 $station=[FixtureWin32]::StationVisible();$desktop=[FixtureWin32]::SameInputDesktop();$active=[FixtureWin32]::ActiveSession([uint32]$sid)
 $interactive=[Environment]::UserInteractive
 Record 'desktop-preflight' ([ordered]@{interactiveUser=$interactive;nonzeroSession=($sid -gt 0);activeSession=$active;visibleStation=$station;sameInputDesktop=$desktop;consoleSessionMatches=[FixtureWin32]::ConsoleMatches([uint32]$sid);os=[Environment]::OSVersion.Version.ToString()})
 if(-not($interactive -and $sid -gt 0 -and $active -and $station -and $desktop)){throw 'desktop not qualified'}
 $phase='firewall-check'
 $profiles=@(Get-NetFirewallProfile -PolicyStore ActiveStore)
 $enabled=$profiles.Count -eq 3 -and @($profiles|Where-Object {$_.Enabled -ne $true}).Count -eq 0
 Record 'firewall-check' ([ordered]@{allProfilesEnabled=$enabled;globalNetworkIsolation='NOT_PROVEN';policyModified=$false})
 if(-not $enabled){throw 'firewall host not qualified'}
 $phase='fixture-process'
 $psi=[Diagnostics.ProcessStartInfo]::new();$psi.FileName=(Get-Process -Id $PID).Path;$psi.UseShellExecute=$false;$psi.WorkingDirectory=$private;$psi.Environment.Clear()
 foreach($key in @('SystemRoot','windir','SystemDrive','ComSpec','ProgramFiles','ProgramFiles(x86)','ProgramData','PUBLIC','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','OS')){
  $value=[Environment]::GetEnvironmentVariable($key,'Process');if($value){$psi.Environment[$key]=$value}
 }
 if(-not $psi.Environment['SystemRoot']){throw 'OS environment absent'}
 $fake=Join-Path $private 'fake-user';$roam=Join-Path $fake 'Roaming';$local=Join-Path $fake 'Local'
 $null=New-Item -ItemType Directory $fake,$roam,$local
 $psi.Environment['USERPROFILE']=$fake;$psi.Environment['HOME']=$fake;$psi.Environment['APPDATA']=$roam;$psi.Environment['LOCALAPPDATA']=$local;$psi.Environment['TEMP']=$temp;$psi.Environment['TMP']=$temp
 $psi.Environment['HOMEDRIVE']=[IO.Path]::GetPathRoot($fake).TrimEnd('\');$psi.Environment['HOMEPATH']=$fake.Substring(2)
 $psi.Environment['PATH']=(Join-Path $psi.Environment['SystemRoot'] 'System32')+';'+$psi.Environment['SystemRoot'];$psi.Environment['PT_OBSERVER_FIXTURE']='synthetic-only'
 foreach($arg in @('-NoLogo','-NoProfile','-NonInteractive','-STA','-File',(Join-Path $PSScriptRoot 'window-fixture.ps1'),'-Private',$private,'-Out',$out)){$psi.ArgumentList.Add($arg)}
 $proc=[Diagnostics.Process]::Start($psi)
 Record 'fixture-started' ([ordered]@{processStarted=$true;credentialEnvironmentInherited=$false;credentialAccess='NOT_TESTED';fixtureOnly=$true})
 $phase='window-handshake';$deadline=$clock.ElapsedMilliseconds+10000
 while(-not(Test-Path (Join-Path $private 'ready.json'))){if($proc.HasExited -or $clock.ElapsedMilliseconds -ge $deadline){throw 'fixture ready timeout'};Start-Sleep -Milliseconds 100}
 $h=Get-Content -LiteralPath (Join-Path $private 'ready.json') -Raw|ConvertFrom-Json
 if($h.pid -ne $proc.Id -or $proc.SessionId -ne $sid){throw 'fixture identity mismatch'}
 $hw=[IntPtr][long]$h.window;$button=[IntPtr][long]$h.button;$label=[IntPtr][long]$h.label
 $pid32=[uint32]$proc.Id
 if(-not([FixtureWin32]::Own($hw,$pid32) -and [FixtureWin32]::Own($button,$pid32) -and [FixtureWin32]::Own($label,$pid32) -and [FixtureWin32]::IsChild($hw,$button) -and [FixtureWin32]::IsChild($hw,$label))){throw 'unexpected handle owner'}
 $phase='window-read';$windowClass=[FixtureWin32]::ClassNameOwn($hw,$pid32);$buttonClass=[FixtureWin32]::ClassNameOwn($button,$pid32);$labelClass=[FixtureWin32]::ClassNameOwn($label,$pid32);$buttonId=[FixtureWin32]::ControlIdOwn($hw,$button,$pid32);$labelId=[FixtureWin32]::ControlIdOwn($hw,$label,$pid32)
 $classesExpected=$windowClass.StartsWith('WindowsForms10.Window.',[StringComparison]::OrdinalIgnoreCase) -and $buttonClass.StartsWith('WindowsForms10.BUTTON.',[StringComparison]::OrdinalIgnoreCase) -and $labelClass.StartsWith('WindowsForms10.STATIC.',[StringComparison]::OrdinalIgnoreCase)
 $rect=[FixtureWin32+Rect]::new()
 $bounds=[FixtureWin32]::GetWindowRect($hw,[ref]$rect) -and $rect.Right -gt $rect.Left -and $rect.Bottom -gt $rect.Top
 $foreground=[FixtureWin32]::GetForegroundWindow() -eq $hw
 $visible=[FixtureWin32]::IsWindowVisible($hw) -and [FixtureWin32]::IsWindowVisible($button) -and [FixtureWin32]::IsWindowVisible($label)
 $text=[FixtureWin32]::ReadOwnText($hw,$pid32) -ceq 'PT observer QA - synthetic only' -and [FixtureWin32]::ReadOwnText($button,$pid32) -ceq 'QA: confirmar' -and [FixtureWin32]::ReadOwnText($label,$pid32) -ceq 'QA: aguardando'
 Record 'window-read' ([ordered]@{ownerVerified=$true;boundsValid=$bounds;ownForeground=$foreground;visible=$visible;expectedInitialText=$text;expectedControlClasses=$classesExpected;controlIdsRead=$true})
 if(-not($bounds -and $foreground -and $visible -and $text -and $classesExpected)){throw 'own window unavailable'}
 $phase='window-interaction';[FixtureWin32]::ClickOwnButton($hw,$button,$pid32,$buttonClass,$buttonId)
 $deadline=$clock.ElapsedMilliseconds+5000
 while(-not(Test-Path (Join-Path $out 'fixture-click.json'))){if($proc.HasExited -or $clock.ElapsedMilliseconds -ge $deadline){throw 'button event timeout'};Start-Sleep -Milliseconds 100}
 $click=Get-Content -LiteralPath (Join-Path $out 'fixture-click.json') -Raw|ConvertFrom-Json
 $changed=([FixtureWin32]::ClassNameOwn($label,$pid32) -ceq $labelClass) -and ([FixtureWin32]::ControlIdOwn($hw,$label,$pid32) -eq $labelId) -and [FixtureWin32]::ReadOwnText($label,$pid32) -ceq 'QA: confirmado'
 $event=$click.classification -ceq 'synthetic-own-window' -and $click.stage -ceq 'button-event' -and $click.clicks -eq 1
 Record 'window-interaction' ([ordered]@{targetedNativeButtonMessage=$true;expectedChangedText=$changed;ownEventExactlyOnce=$event;physicalMouse='NOT_TESTED'})
 if(-not($changed -and $event)){throw 'own window interaction failed'}
 $phase='window-close';[FixtureWin32]::CloseOwnWindow($hw,$pid32)
 if(-not $proc.WaitForExit(5000) -or $proc.ExitCode -ne 0){throw 'own window close not qualified'}
 Record 'window-closed' ([ordered]@{spontaneousExitCode=$proc.ExitCode;controlledClose=$true})
 $passed=$true
} catch {
 Record 'blocked' ([ordered]@{phase=$phase;status='NOT_QUALIFIED'})
} finally {
 if($proc -and -not $proc.HasExited){$terminated=$true;try{$proc.Kill($true);$null=$proc.WaitForExit(3000)}catch{}}
 $cleanup=-not $proc -or $proc.HasExited
 Record 'terminal' ([ordered]@{status= $(if($passed -and $cleanup){'QUALIFIED_SYNTHETIC_HOST_ONLY'}else{'NOT_QUALIFIED'});cleanupConfirmed=$cleanup;terminatedByObserver=$terminated;electron='NOT_RUN';codec='NOT_RUN';networkIsolation='NOT_PROVEN';policyModified=$false})
}
if(-not($passed -and $cleanup)){exit 1}
