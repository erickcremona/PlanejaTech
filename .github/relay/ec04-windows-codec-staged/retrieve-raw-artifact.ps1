# Runs in the acquisition step only. Token is never forwarded to redirect host or Electron.
param([Parameter(Mandatory)][string]$Root)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:OS -ne 'Windows_NT'){throw 'invalid fixture host'}
$root=[IO.Path]::GetFullPath($Root);$base=[IO.Path]::GetFullPath($env:RUNNER_TEMP).TrimEnd('\')+'\'
if(-not $root.StartsWith($base,[StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $root)){throw 'fresh runner temp required'}
$null=New-Item -ItemType Directory -Path $root
$receiptDir=Join-Path $root 'receipts';$private=Join-Path $root 'private';$null=New-Item -ItemType Directory -Path $receiptDir,$private
$script:receiptSequence=0
function Receipt([string]$stage,$fields){
 $script:receiptSequence++;$v=[ordered]@{classification='exact-origin-acquisition';stage=$stage;sequence=$script:receiptSequence;productE2E='NOT_RUN'}
 foreach($k in $fields.Keys){$v[$k]=$fields[$k]}
 $d=[Text.Encoding]::UTF8.GetBytes(($v|ConvertTo-Json -Compress));$f=[IO.File]::Open((Join-Path $receiptDir ('{0:D2}-{1}.json' -f $script:receiptSequence,$stage)),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$f.Write($d,0,$d.Length);$f.Flush($true)}finally{$f.Dispose()}
}
$handler=$null;$client=$null;$plain=$null;$cancel=$null;$zip=$null;$phase='metadata'
try{
 Receipt 'start' ([ordered]@{artifact=17918187210;run=51963914161})
 if(-not $env:GH_TOKEN){throw 'read token absent'}
 $handler=[Net.Http.HttpClientHandler]::new();$handler.AllowAutoRedirect=$false;$client=[Net.Http.HttpClient]::new($handler)
 $client.DefaultRequestHeaders.Authorization=[Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$env:GH_TOKEN)
 $client.DefaultRequestHeaders.UserAgent.ParseAdd('PlanejaTech-fixture')
 $client.DefaultRequestHeaders.Accept.ParseAdd('application/vnd.github+json')
 $url='https://api.github.com/repos/erickcremona/PlanejaTech/actions/artifacts/17918187210'
 $cancel=[Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(120))
 $response=$client.GetAsync($url,$cancel.Token).GetAwaiter().GetResult()
 try{
  if(-not $response.IsSuccessStatusCode){throw 'metadata status'}
  $meta=$response.Content.ReadAsStringAsync($cancel.Token).GetAwaiter().GetResult()|ConvertFrom-Json
 }finally{$response.Dispose()}
 if($meta.id -ne 17918187210 -or $meta.workflow_run.id -ne 51963914161 -or $meta.workflow_run.head_sha -cne '2e9cde4bf07828eac0ec567fa5b4b26c928f4a4d' -or $meta.expired -or $meta.size_in_bytes -ne 12643581 -or $meta.digest -cne 'sha256:46b1daeaf9ac9a70fbe99b16daec3e9c770c70c4485fd2b519c6fa4c3137664a'){throw 'artifact metadata mismatch'}
 Receipt 'metadata-verified' ([ordered]@{artifact=17918187210;run=51963914161;size=12643581;digestMatches=$true})
 $phase='redirect'
 $response=$client.GetAsync($url+'/zip',[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()
 try{$location=$response.Headers.Location;if([int]$response.StatusCode -ne 302 -or -not $location.IsAbsoluteUri -or $location.Scheme -ne 'https' -or $location.Port -ne 443 -or $location.UserInfo -or -not ($location.Host.EndsWith('.blob.core.windows.net',[StringComparison]::OrdinalIgnoreCase) -or $location.Host.EndsWith('.actions.githubusercontent.com',[StringComparison]::OrdinalIgnoreCase))){throw 'artifact redirect not allowlisted'}}finally{$response.Dispose()}
 $client.Dispose();$client=$null;Remove-Item Env:GH_TOKEN -ErrorAction SilentlyContinue
 Receipt 'redirect-verified' ([ordered]@{https=$true;allowlistedHost=$true;authorizationNotForwarded=$true})
 $phase='zip-download'
 $plainHandler=[Net.Http.HttpClientHandler]::new();$plainHandler.AllowAutoRedirect=$false;$plain=[Net.Http.HttpClient]::new($plainHandler)
 $zpath=Join-Path $private 'origin.zip';$response=$plain.GetAsync($location,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancel.Token).GetAwaiter().GetResult()
 try{
  if(-not $response.IsSuccessStatusCode){throw 'download status'}
  $stream=$response.Content.ReadAsStreamAsync($cancel.Token).GetAwaiter().GetResult()
  $dst=[IO.File]::Open($zpath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$buffer=[byte[]]::new(65536);$total=0L;while(($n=$stream.ReadAsync($buffer,0,$buffer.Length,$cancel.Token).GetAwaiter().GetResult()) -gt 0){$total+=$n;if($total -gt 12643581){throw 'zip bound'};$dst.Write($buffer,0,$n)};$dst.Flush($true)}finally{$dst.Dispose();$stream.Dispose()}
 }finally{$response.Dispose()}
 if((Get-Item -LiteralPath $zpath).Length -ne 12643581 -or (Get-FileHash -LiteralPath $zpath).Hash.ToLowerInvariant() -cne '46b1daeaf9ac9a70fbe99b16daec3e9c770c70c4485fd2b519c6fa4c3137664a'){throw 'zip integrity'}
 Receipt 'zip-verified' ([ordered]@{bytes=12643581;sha256='46b1daeaf9ac9a70fbe99b16daec3e9c770c70c4485fd2b519c6fa4c3137664a'})
 $phase='members';$zip=[IO.Compression.ZipFile]::OpenRead($zpath)
 $expected=[ordered]@{'candidate-unpromoted.webm'=@(6510643,'b28284e54843150e15083841ddc38211e11165527f60c1114620c40b8c1a4f9f');'app-39-success.json'=@(470,'e7349cfc26d9bd63b872a7277d9291351f57ac3e67d4a18a3dc579d9db62232a')}
 foreach($name in $expected.Keys){
  $matches=@($zip.Entries|Where-Object {$_.FullName -ceq $name})
  if($matches.Count -ne 1 -or $matches[0].Length -ne $expected[$name][0]){throw 'exact member mismatch'}
  $entry=$matches[0];$source=$entry.Open();$dstPath=Join-Path $private $name
  $dst=[IO.File]::Open($dstPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$buf=[byte[]]::new(65536);$nbytes=0L;while(($n=$source.Read($buf,0,$buf.Length)) -gt 0){$nbytes+=$n;if($nbytes -gt $expected[$name][0]){throw 'member bound'};$dst.Write($buf,0,$n)};$dst.Flush($true)}finally{$dst.Dispose();$source.Dispose()}
  if((Get-Item -LiteralPath $dstPath).Length -ne $expected[$name][0] -or (Get-FileHash -LiteralPath $dstPath).Hash.ToLowerInvariant() -cne $expected[$name][1]){throw 'member hash'}
  Receipt 'member-verified' ([ordered]@{kind=$name;bytes=$expected[$name][0];hashMatches=$true})
 }
 $zip.Dispose();$zip=$null;Remove-Item -LiteralPath $zpath -Force
 Receipt 'terminal' ([ordered]@{status='EXACT_ORIGIN_ACQUIRED';downloadedZipRemoved=$true})
}catch{
 Receipt 'terminal' ([ordered]@{status='NOT_ACQUIRED';phase=$phase})
 throw 'exact origin acquisition failed'
}finally{
 Remove-Item Env:GH_TOKEN -ErrorAction SilentlyContinue
 if($zip){$zip.Dispose()};if($client){$client.Dispose()};if($plain){$plain.Dispose()};if($cancel){$cancel.Dispose()}
}
