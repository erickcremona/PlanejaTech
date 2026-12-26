# In-process .NET; only known regular file is materialized after full archive verification.
function Export-PinnedBundle([string]$Tar,[string]$Bundle){
 $stream=$null;$gzip=$null;$reader=$null;$buffered=$null
 try{
  $stream=[IO.File]::Open($Tar,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  if($stream.Length -ne 2457117){throw 'pinned tar size'}
  $sha=[Security.Cryptography.SHA256]::Create();$sri=[Security.Cryptography.SHA512]::Create()
  try{
   $actual=[Convert]::ToHexString($sha.ComputeHash($stream)).ToLowerInvariant()
   $stream.Position=0;$actualSri=[Convert]::ToBase64String($sri.ComputeHash($stream))
   if($actual -cne '250b5175d647f969745d4eab351d39a3a0bd2039eac1c0444ebe87e4d301b2c2' -or $actualSri -cne '/1FZuI/nWLOxvDSNTyTh5dYaVenQvAzfBm3c+jkVCiaPeuR1rSoEKS5plM8l8cJxp2TLD3BhNNtYVp4lHkh4Og=='){throw 'pinned tar integrity'}
  }finally{$sha.Dispose();$sri.Dispose()}
  $stream.Position=0;Record 'archive-open' ([ordered]@{verifiedSameReadStream=$true})
  $gzip=[IO.Compression.GZipStream]::new($stream,[IO.Compression.CompressionMode]::Decompress,$true)
  $reader=[System.Formats.Tar.TarReader]::new($gzip,$true)
  $names=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $count=0L;$total=0L;$found=$false
  while($null -ne ($entry=$reader.GetNextEntry($false))){
   $count++;$total+=$entry.Length
   if($count -gt 298 -or $total -gt 12041298 -or $entry.Length -lt 0 -or $entry.Length -gt 1758024){throw 'archive bound'}
   $name=$entry.Name
   if($entry.EntryType -ne [System.Formats.Tar.TarEntryType]::RegularFile -or $name -cnotmatch '^package/[A-Za-z0-9_@./-]+$' -or $name.Contains('//') -or ($name.Split('/') -contains '..') -or ($name.Split('/') -contains '.') -or -not $names.Add($name)){throw 'archive member'}
   if($name -ceq 'package/dist/bundles/mediabunny.mjs'){
    if($found -or $entry.Length -ne 1662754 -or $null -eq $entry.DataStream){throw 'bundle member'}
    $buffered=[byte[]]::new(1662754);$offset=0
    while($offset -lt $buffered.Length){
     $n=$entry.DataStream.Read($buffered,$offset,$buffered.Length-$offset)
     if($n -le 0){throw 'bundle truncated'}
     $offset+=$n
    }
    if($entry.DataStream.ReadByte() -ne -1){throw 'bundle trailing bytes'}
    $h=[Security.Cryptography.SHA256]::Create()
    try{$bundleHash=[Convert]::ToHexString($h.ComputeHash($buffered)).ToLowerInvariant()}finally{$h.Dispose()}
    if($bundleHash -cne '1da140cda11ea3e56f377872b1bacef78e736bb246faa99cfdf9dd7e710299bf'){throw 'bundle hash'}
    $found=$true;Record 'bundle-member-verified' ([ordered]@{memberSize=$buffered.Length;hashMatches=$true})
   }
  }
  if($count -ne 298 -or $total -ne 12041298 -or -not $found){throw 'archive inventory'}
  Record 'archive-inventory' ([ordered]@{regularUniqueMembers=$count;totalMemberBytes=$total;onlyPinnedMemberBuffered=$true})
  $outStream=[IO.File]::Open($Bundle,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$outStream.Write($buffered,0,$buffered.Length);$outStream.Flush($true)}finally{$outStream.Dispose()}
 }finally{
  if($reader){$reader.Dispose()}
  if($gzip){$gzip.Dispose()}
  if($stream){$stream.Dispose()}
 }
}
