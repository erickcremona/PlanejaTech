# Read-only, preparatory diagnostic. No WER configuration, dump or upload.
param(
 [Parameter(Mandatory=$true)][string]$Executable,
 [Parameter(Mandatory=$true)][uint32]$ExpectedPid,
 [Parameter(Mandatory=$true)][string]$LaunchUtc,
 [Parameter(Mandatory=$true)][string]$ExitUtc
)
$ErrorActionPreference='Stop'
function Convert-CrashEvidence {
 param($Event,[string]$ExpectedPath,[uint32]$ExpectedPid,[datetime]$StartUtc,[datetime]$EndUtc)
 if($null -eq $Event -or $null -eq $Event.TimeCreated){return $null}
 $time=$Event.TimeCreated.ToUniversalTime()
 if($time -lt $StartUtc -or $time -gt $EndUtc){return $null}
 $id=[int]$Event.Id
 if(-not (($id -eq 1000 -and $Event.ProviderName -ceq 'Application Error') -or ($id -eq 1001 -and $Event.ProviderName -ceq 'Windows Error Reporting'))){return $null}
 # Parse structured event data only in memory; do not read/emit .Message or raw XML.
 $xml=[xml]$Event.ToXml()
 $d=@{}
 foreach($n in $xml.Event.EventData.Data){
  $key=[string]$n.GetAttribute('Name')
  if($key -in @('AppName','AppPath','ProcessId','ModuleName','ExceptionCode','P1','EventName')){
   if($d.ContainsKey($key)){return $null}
   $d[$key]=[string]$n.InnerText
  }
 }
 if($id -eq 1001){
  if($d['P1'] -ieq 'PlanejaTech.exe' -and $d['EventName'] -in @('APPCRASH','BEX','BEX64','MoAppCrash')){
   return [ordered]@{eventId=1001;provider='Windows Error Reporting';correlation='name-time-only';module='not_collected';exception='not_collected'}
  }
  return $null
 }
 if($d['AppName'] -ine 'PlanejaTech.exe'){return $null}
 if([string]::IsNullOrWhiteSpace($d['AppPath'])){return $null}
 try{if([IO.Path]::GetFullPath($d['AppPath']) -ine $ExpectedPath){return $null}}catch{return $null}
 $pidText=$d['ProcessId']; $correlation='path-time-only'
 if(-not [string]::IsNullOrWhiteSpace($pidText)){
  try{
   if($pidText -match '^0[xX]([0-9a-fA-F]{1,8})$'){$observedPid=[Convert]::ToUInt32($Matches[1],16)}
   elseif($pidText -match '^[0-9]{1,10}$'){$observedPid=[uint32]$pidText}
   else{return $null}
  }catch{return $null}
  if($observedPid -ne $ExpectedPid){return $null}
  $correlation='exact-path-pid-time'
 }
 $allowed=@('PlanejaTech.exe','electron.exe','ntdll.dll','kernelbase.dll','kernel32.dll','ucrtbase.dll','chrome_elf.dll','vcruntime140.dll','vcruntime140_1.dll','node.dll','windows.storage.dll','combase.dll')
 $module='other-or-unavailable'
 foreach($m in $allowed){if($d['ModuleName'] -ieq $m){$module=$m;break}}
 $exception='unavailable'
 if($d['ExceptionCode'] -match '^(?:0[xX])?([0-9a-fA-F]{8})$'){$exception='0x'+$Matches[1].ToLowerInvariant()}
 return [ordered]@{eventId=1000;provider='Application Error';correlation=$correlation;module=$module;exception=$exception}
}
# Dot-source for synthetic test only. No query when PS was explicitly dot-sourced.
if($MyInvocation.InvocationName -eq '.'){return}
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted'){throw 'disposable hosted runner required'}
$expected=[IO.Path]::GetFullPath($Executable)
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')+'\'
if(-not $expected.StartsWith($temp,[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($expected) -ine 'PlanejaTech.exe' -or $ExpectedPid -eq 0){throw 'invalid fixture path or process'}
$style=[Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal
$launch=[datetime]::ParseExact($LaunchUtc,'yyyy-MM-ddTHH:mm:ss.fffZ',[Globalization.CultureInfo]::InvariantCulture,$style)
$exit=[datetime]::ParseExact($ExitUtc,'yyyy-MM-ddTHH:mm:ss.fffZ',[Globalization.CultureInfo]::InvariantCulture,$style)
if($exit -lt $launch -or ($exit-$launch).TotalSeconds -gt 150 -or $exit -gt [datetime]::UtcNow.AddSeconds(1) -or $exit -lt [datetime]::UtcNow.AddSeconds(-15)){throw 'invalid bounded process clock'}
$end=$exit.AddSeconds(30)
$elapsed=[Diagnostics.Stopwatch]::StartNew()
$rows=@(); $seen=@{}; $queryFailures=0; $queries=0; $truncated=$false
do{
 foreach($pair in @(@{id=1000;provider='Application Error'},@{id=1001;provider='Windows Error Reporting'})){
  $queries++
  try{
   $events=@(Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName=$pair.provider;Id=$pair.id;StartTime=$launch.ToLocalTime();EndTime=$end.ToLocalTime()} -MaxEvents 64 -ErrorAction Stop)
   if($events.Count -ge 64){$truncated=$true}
   foreach($event in $events){
    if($seen.ContainsKey([long]$event.RecordId)){continue}
    $seen[[long]$event.RecordId]=$true
    $row=Convert-CrashEvidence $event $expected $ExpectedPid $launch $end
    if($null -ne $row){if($rows.Count -lt 16){$rows+=,$row}else{$truncated=$true}}
   }
  }catch{
   if($_.FullyQualifiedErrorId -notmatch '^NoMatchingEventsFound,'){$queryFailures++}
  }
 }
 if([datetime]::UtcNow -lt $end -and $elapsed.ElapsedMilliseconds -lt 30000){Start-Sleep -Milliseconds 1000}
}while([datetime]::UtcNow -lt $end -and $elapsed.ElapsedMilliseconds -lt 30000 -and $queries -lt 64)
$status=if($queryFailures -gt 0){'partial-or-unavailable'}elseif($truncated){'truncated'}elseif($rows.Count -eq 0){'no-correlated-event'}else{'observed'}
[ordered]@{classification='read-only-os-crash-events';status=$status;queryCount=$queries;queryFailures=$queryFailures;truncated=$truncated;events=$rows;qualificationOnly=$true;formalGate='NOT_RUN';productE2E='NOT_RUN';networkIsolation='not_proven';dumpCollected=$false;configurationChanged=$false} | ConvertTo-Json -Depth 5 -Compress
