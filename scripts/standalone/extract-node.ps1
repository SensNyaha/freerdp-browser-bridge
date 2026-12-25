param(
  [Parameter(Mandatory=$true)][string]$ArchivePath,
  [Parameter(Mandatory=$true)][string]$DestinationPath
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$source=[System.IO.Path]::GetFullPath($ArchivePath)
$destination=[System.IO.Path]::GetFullPath($DestinationPath)
if(-not [System.IO.File]::Exists($source)) { throw 'STANDALONE_EXTRACT_ARCHIVE_MISSING' }
if([System.IO.Directory]::Exists($destination)) { [System.IO.Directory]::Delete($destination,$true) }
[System.IO.Compression.ZipFile]::ExtractToDirectory($source,$destination)
