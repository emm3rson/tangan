# Stages the pinned FFmpeg build used by the Video Processor tool.
#
# Downloads the immutable Gyan FFmpeg 9.1 essentials archive, verifies its
# SHA-256 (fail closed on mismatch), and copies only the two executables plus
# license/README files into src-tauri/resources/ffmpeg/. Run manually from the
# repo root before packaging:
#
#   pwsh -NoProfile -ExecutionPolicy Bypass -File src-tauri/scripts/prepare-ffmpeg.ps1
#
# There is no runtime download: the app only consumes the staged files.

$ErrorActionPreference = 'Stop'

$Version = '9.1'
$ArchiveName = 'ffmpeg-9.1-essentials_build.zip'
$DownloadUrl = "https://github.com/GyanD/codexffmpeg/releases/download/$Version/$ArchiveName"
$ExpectedSha256 = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
$UpstreamUrl = 'https://github.com/GyanD/codexffmpeg'

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$StagingDir = Join-Path $RepoRoot 'src-tauri\resources\ffmpeg'

function Test-Staged {
  param([string]$Dir)
  $provenance = Join-Path $Dir 'PROVENANCE.txt'
  if ((Test-Path (Join-Path $Dir 'ffmpeg.exe')) -and
      (Test-Path (Join-Path $Dir 'ffprobe.exe')) -and
      ((Test-Path (Join-Path $Dir 'LICENSE')) -or (Test-Path (Join-Path $Dir 'LICENSE.txt'))) -and
      (Test-Path $provenance)) {
    $content = Get-Content -LiteralPath $provenance -Raw
    return $content -match [regex]::Escape($ExpectedSha256)
  }
  return $false
}

function Assert-Runtime {
  param([string]$Dir)
  Write-Host 'verifying staged binaries'
  $ffmpegVersion = & (Join-Path $Dir 'ffmpeg.exe') -version 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0 -or $ffmpegVersion -notmatch [regex]::Escape("ffmpeg version $Version")) {
    throw "ffmpeg.exe -version did not report version $Version. Aborting."
  }
  if ($ffmpegVersion -notmatch [regex]::Escape('--enable-gpl')) {
    throw "ffmpeg.exe -version did not report --enable-gpl. Aborting."
  }

  $encoders = & (Join-Path $Dir 'ffmpeg.exe') -hide_banner -encoders 2>&1 | Out-String
  foreach ($encoder in @('libx264', ' aac ', 'libvpx-vp9', 'libopus')) {
    if ($LASTEXITCODE -ne 0 -or -not $encoders.Contains($encoder)) {
      throw "ffmpeg.exe -encoders is missing required encoder '$encoder'. Aborting."
    }
  }

  $ffprobeVersion = & (Join-Path $Dir 'ffprobe.exe') -version 2>&1 | Out-String
  if ($LASTEXITCODE -ne 0 -or $ffprobeVersion -notmatch [regex]::Escape('ffprobe version')) {
    throw "ffprobe.exe -version failed. Aborting."
  }

}

if (Test-Staged -Dir $StagingDir) {
  try {
    Assert-Runtime -Dir $StagingDir
    Write-Host "already staged and verified: $StagingDir"
    exit 0
  } catch {
    Remove-Item -LiteralPath (Join-Path $StagingDir 'PROVENANCE.txt') -Force
    Write-Warning "Existing staged runtime failed validation: $_"
  }
}
# An incomplete or invalid staging directory must not retain a success marker.
$existingMarker = Join-Path $StagingDir 'PROVENANCE.txt'
if (Test-Path -LiteralPath $existingMarker) { Remove-Item -LiteralPath $existingMarker -Force }
New-Item -ItemType Directory -Force -Path (Split-Path $StagingDir -Parent) | Out-Null

$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("ffmpeg-staging-{0}-{1}" -f $PID, [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
$CandidateDir = "$StagingDir.candidate-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Force -Path $CandidateDir | Out-Null

$archivePath = Join-Path $tempDir $ArchiveName
$extractDir = Join-Path $tempDir 'extract'

try {
  Write-Host "downloading $DownloadUrl"
  Invoke-WebRequest -Uri $DownloadUrl -OutFile $archivePath -UseBasicParsing

  $actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
  if (-not $actualHash.Equals($ExpectedSha256, [System.StringComparison]::OrdinalIgnoreCase)) {
    Remove-Item -LiteralPath $archivePath -Force -ErrorAction SilentlyContinue
    Write-Error ("SHA-256 mismatch for {0}: expected {1}, got {2}. Download deleted; aborting." -f $ArchiveName, $ExpectedSha256, $actualHash)
    exit 1
  }
  Write-Host "SHA-256 verified: $actualHash"

  New-Item -ItemType Directory -Force -Path $extractDir | Out-Null
  Expand-Archive -LiteralPath $archivePath -DestinationPath $extractDir -Force

  $inner = Get-ChildItem -LiteralPath $extractDir -Directory |
    Where-Object { Test-Path (Join-Path $_.FullName 'bin\ffmpeg.exe') } |
    Select-Object -First 1
  if ($null -eq $inner) {
    Write-Error "Could not find an extracted directory containing bin/ffmpeg.exe. Aborting."
    exit 1
  }

  $binDir = Join-Path $inner.FullName 'bin'
  # The pinned 9.1 essentials archive ships the license as 'LICENSE'
  # (no extension); accept 'LICENSE.txt' for robustness across versions.
  $license = @('LICENSE', 'LICENSE.txt') |
    ForEach-Object { Join-Path $inner.FullName $_ } |
    Where-Object { Test-Path -LiteralPath $_ } |
    Select-Object -First 1
  $required = @(
    (Join-Path $binDir 'ffmpeg.exe'),
    (Join-Path $binDir 'ffprobe.exe'),
    $license
  )
  foreach ($file in $required) {
    if (-not $file -or -not (Test-Path -LiteralPath $file)) {
      Write-Error "Required file missing from archive layout: $file. Aborting."
      exit 1
    }
  }

  Copy-Item -LiteralPath (Join-Path $binDir 'ffmpeg.exe') -Destination (Join-Path $CandidateDir 'ffmpeg.exe') -Force
  Copy-Item -LiteralPath (Join-Path $binDir 'ffprobe.exe') -Destination (Join-Path $CandidateDir 'ffprobe.exe') -Force
  Copy-Item -LiteralPath $license -Destination (Join-Path $CandidateDir (Split-Path $license -Leaf)) -Force
  $readme = Join-Path $inner.FullName 'README.txt'
  if (Test-Path -LiteralPath $readme) {
    Copy-Item -LiteralPath $readme -Destination (Join-Path $CandidateDir 'README.txt') -Force
  }

  Assert-Runtime -Dir $CandidateDir

  $provenancePath = Join-Path $CandidateDir 'PROVENANCE.txt'
  $stagedAt = (Get-Date).ToUniversalTime().ToString('o')
  @"
FFmpeg staging provenance
=========================
version: $Version
archive: $ArchiveName
download URL: $DownloadUrl
SHA-256: $ExpectedSha256
upstream project: $UpstreamUrl
license: GPL-3.0 (essentials build). Redistribution requires bundling this
license text and publishing matching source/build provenance for FFmpeg and
its GPL components.
staged at: $stagedAt
"@ | Set-Content -LiteralPath $provenancePath -Encoding utf8NoBOM

  # Promote only a validated candidate, restoring the old directory on failure.
  $backupDir = "$StagingDir.backup-$([guid]::NewGuid().ToString('N'))"
  $hadExisting = Test-Path -LiteralPath $StagingDir
  if ($hadExisting) { Move-Item -LiteralPath $StagingDir -Destination $backupDir }
  try {
    Move-Item -LiteralPath $CandidateDir -Destination $StagingDir
  } catch {
    if ($hadExisting) { Move-Item -LiteralPath $backupDir -Destination $StagingDir }
    throw
  }
  if ($hadExisting) { Remove-Item -LiteralPath $backupDir -Recurse -Force }

  Write-Host 'staged files:'
  Get-ChildItem -LiteralPath $StagingDir -File | ForEach-Object {
    Write-Host ("  {0}  {1:N0} bytes" -f $_.Name, $_.Length)
  }
  Write-Host "FFmpeg $Version staged successfully at $StagingDir"
}
finally {
  Remove-Item -LiteralPath $CandidateDir -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
}
