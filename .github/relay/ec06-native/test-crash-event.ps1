# Synthetic parser tests, no event query. Execute on isolated Windows PowerShell.
$ErrorActionPreference='Stop'
. "$PSScriptRoot/collect-crash-event.ps1" -Executable 'C:\fixture\PlanejaTech.exe' -ExpectedPid 123 -LaunchUtc '2026-12-26T11:00:00.000Z' -ExitUtc '2026-12-26T11:00:01.000Z'
$start=[datetime]'2026-12-26T11:00:00Z';$end=$start.AddSeconds(30)
$expected='C:\fixture\PlanejaTech.exe'
function New-Event($values,$id=1000,$time=$start.AddSeconds(1)){
 $provider=if($id -eq 1000){'Application Error'}else{'Windows Error Reporting'}
 $data='';foreach($key in $values.Keys){$data+='<Data Name="'+$key+'">'+[Security.SecurityElement]::Escape([string]$values[$key])+'</Data>'}
 $e=[pscustomobject]@{Id=$id;ProviderName=$provider;TimeCreated=$time;Raw='<Event><EventData>'+$data+'</EventData></Event>'}
 $e|Add-Member ScriptMethod ToXml {$this.Raw}
 return $e
}
function Assert($condition,$label){if(-not $condition){throw "synthetic test failed: $label"}}
$base=@{AppName='PlanejaTech.exe';AppPath=$expected;ProcessId='0x7b';ModuleName='ntdll.dll';ExceptionCode='80000003';ModulePath='C:\PRIVATE\secret.dll';ReportId='SECRET'}
$r=Convert-CrashEvidence (New-Event $base) $expected 123 $start $end
Assert ($r.correlation -eq 'exact-path-pid-time' -and $r.module -eq 'ntdll.dll' -and $r.exception -eq '0x80000003') 'exact'
Assert (($r|ConvertTo-Json -Compress) -notmatch 'PRIVATE|SECRET|fixture|ProcessId') 'no raw output'
$x=$base.Clone();$x.ProcessId='124';Assert ($null -eq (Convert-CrashEvidence (New-Event $x) $expected 123 $start $end)) 'wrong pid'
$x=$base.Clone();$x.AppPath='C:\different\PlanejaTech.exe';Assert ($null -eq (Convert-CrashEvidence (New-Event $x) $expected 123 $start $end)) 'wrong path'
Assert ($null -eq (Convert-CrashEvidence (New-Event $base 1000 $end.AddSeconds(1)) $expected 123 $start $end)) 'wrong clock'
$x=$base.Clone();$x.Remove('ProcessId');$r=Convert-CrashEvidence (New-Event $x) $expected 123 $start $end;Assert ($r.correlation -eq 'path-time-only') 'weak pid'
$x=$base.Clone();$x.ModuleName='Username-Secret.dll';$x.ExceptionCode='secret';$r=Convert-CrashEvidence (New-Event $x) $expected 123 $start $end;Assert ($r.module -eq 'other-or-unavailable' -and $r.exception -eq 'unavailable') 'redaction'
$r=Convert-CrashEvidence (New-Event @{P1='PlanejaTech.exe';EventName='APPCRASH';P4='SECRET'} 1001) $expected 123 $start $end;Assert ($r.correlation -eq 'name-time-only' -and $r.module -eq 'not_collected') 'weak WER'
Assert ($null -eq (Convert-CrashEvidence (New-Event @{P1='Other.exe';EventName='APPCRASH'} 1001) $expected 123 $start $end)) 'other WER'
Write-Output '9 synthetic checks passed'
