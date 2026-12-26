param([Parameter(Mandatory)][string]$Private,[Parameter(Mandatory)][string]$Out)
$ErrorActionPreference='Stop'
if($env:PT_OBSERVER_FIXTURE -ne 'synthetic-only' -or [Threading.Thread]::CurrentThread.ApartmentState -ne 'STA'){exit 2}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$f=[Windows.Forms.Form]::new()
$f.Text='PT observer QA - synthetic only';$f.Width=440;$f.Height=240;$f.StartPosition='CenterScreen'
$b=[Windows.Forms.Button]::new();$b.Text='QA: confirmar';$b.SetBounds(30,30,180,42)
$l=[Windows.Forms.Label]::new();$l.Text='QA: aguardando';$l.SetBounds(30,90,320,35)
$f.Controls.Add($b);$f.Controls.Add($l)
$script:clicked=$false
function Write-ExclusiveJson([string]$path,$obj){
 $data=[Text.Encoding]::UTF8.GetBytes(($obj|ConvertTo-Json -Compress));$h=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$h.Write($data,0,$data.Length);$h.Flush($true)}finally{$h.Dispose()}
}
$b.Add_Click({
 if($script:clicked){$l.Text='QA: duplicado';return}
 $script:clicked=$true;$l.Text='QA: confirmado'
 Write-ExclusiveJson (Join-Path $Out 'fixture-click.json') ([ordered]@{classification='synthetic-own-window';stage='button-event';clicks=1;productE2E='NOT_RUN'})
})
$f.Add_Shown({
 # Handles and PID are private handshake only; never archived.
 $tmp=Join-Path $Private 'ready.tmp'
 Write-ExclusiveJson $tmp ([ordered]@{pid=$PID;window=$f.Handle.ToInt64();button=$b.Handle.ToInt64();label=$l.Handle.ToInt64()})
 [IO.File]::Move($tmp,(Join-Path $Private 'ready.json'))
})
$timer=[Windows.Forms.Timer]::new();$timer.Interval=40000;$timer.Add_Tick({$timer.Stop();$f.Close()})
$f.Add_FormClosed({$timer.Stop()})
try{$timer.Start();[Windows.Forms.Application]::Run($f)}finally{$timer.Dispose();$f.Dispose()}
if(-not $script:clicked){exit 3}
