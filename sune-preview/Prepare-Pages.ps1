param(
  [string]$Destination = (Join-Path $PSScriptRoot ('.pages-build\release-' + (Get-Date -Format 'yyyyMMdd-HHmmss')))
)

$ErrorActionPreference = 'Stop'
$pagesSourceRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$pagesOutputRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
$pagesWorkerTemplatePath = Join-Path $pagesSourceRoot 'Cloudflare-Audio-Worker.mjs'
if (-not (Test-Path -LiteralPath $pagesWorkerTemplatePath -PathType Leaf)) {
  throw 'Cloudflare-Audio-Worker.mjs is missing.'
}
if ($pagesOutputRoot.TrimEnd('\') -eq $pagesSourceRoot.TrimEnd('\')) {
  throw 'The deployment destination must differ from the source directory.'
}
if ($pagesOutputRoot.StartsWith((Join-Path $pagesSourceRoot 'assets') + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'The deployment destination cannot be inside source assets.'
}
if (Test-Path -LiteralPath $pagesOutputRoot) {
  if (@(Get-ChildItem -LiteralPath $pagesOutputRoot -Force).Count -gt 0) {
    throw 'Use an empty destination directory to avoid deploying stale files.'
  }
}

$pagesRootFiles = @(Get-ChildItem -LiteralPath $pagesSourceRoot -File |
  Where-Object { $_.Extension -in '.html', '.css', '.js' })
$pagesAssetExtensions = @('.js', '.mjs', '.css', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.cur', '.woff', '.woff2', '.ttf', '.otf', '.txt', '.mp3', '.m4a', '.ogg', '.wav', '.flac')
$pagesAssetFiles = @(Get-ChildItem -LiteralPath (Join-Path $pagesSourceRoot 'assets') -File -Recurse |
  Where-Object { $_.Extension -in $pagesAssetExtensions })
$pagesFiles = @($pagesRootFiles) + @($pagesAssetFiles)
if (-not ($pagesRootFiles.Name -contains 'index.html')) { throw 'index.html is missing.' }
if ($pagesFiles.Count + 3 -gt 20000) { throw 'Cloudflare Pages file count limit exceeded.' }
$pagesOversize = @($pagesFiles | Where-Object { $_.Length -gt 25MB })
if ($pagesOversize.Count) { throw ('Cloudflare Pages 25 MiB limit exceeded: ' + ($pagesOversize.Name -join ', ')) }

New-Item -ItemType Directory -Path $pagesOutputRoot -Force | Out-Null
foreach ($pagesFile in $pagesFiles) {
  $pagesRelativePath = $pagesFile.FullName.Substring($pagesSourceRoot.Length).TrimStart('\')
  $pagesTarget = Join-Path $pagesOutputRoot $pagesRelativePath
  New-Item -ItemType Directory -Path (Split-Path $pagesTarget -Parent) -Force | Out-Null
  Copy-Item -LiteralPath $pagesFile.FullName -Destination $pagesTarget
}

# Assets use stable filenames, so HTML and scripts must revalidate after updates.
$pagesHeaders = @'
/*
  Cache-Control: public, max-age=0, must-revalidate
'@
[IO.File]::WriteAllText((Join-Path $pagesOutputRoot '_headers'), $pagesHeaders + "`n", (New-Object Text.UTF8Encoding($false)))
$pagesTrackSizes = [ordered]@{}
foreach ($pagesAudioFile in ($pagesAssetFiles | Where-Object { $_.Extension -in '.mp3', '.m4a', '.ogg', '.wav', '.flac' })) {
  $pagesAudioPath = '/' + $pagesAudioFile.FullName.Substring($pagesSourceRoot.Length).TrimStart('\').Replace('\', '/')
  $pagesTrackSizes[$pagesAudioPath] = $pagesAudioFile.Length
}
$pagesWorkerTemplate = Get-Content -LiteralPath $pagesWorkerTemplatePath -Raw
$pagesWorker = $pagesWorkerTemplate.Replace('__TRACK_SIZES__', ($pagesTrackSizes | ConvertTo-Json -Compress))
[IO.File]::WriteAllText((Join-Path $pagesOutputRoot '_worker.js'), $pagesWorker, (New-Object Text.UTF8Encoding($false)))
$pagesRoutes = '{"version":1,"include":["/assets/music/*","/auth/*","/api/*","/mcp/*","/oauth/*","/.well-known/oauth-protected-resource/*","/.well-known/oauth-authorization-server/*","/healthz","/readyz"],"exclude":[]}'
[IO.File]::WriteAllText((Join-Path $pagesOutputRoot '_routes.json'), $pagesRoutes, (New-Object Text.UTF8Encoding($false)))
Write-Output ('Pages bundle: ' + $pagesOutputRoot)
Write-Output ('Files: ' + ($pagesFiles.Count + 3))
Write-Output ('Total MiB: ' + [Math]::Round(($pagesFiles | Measure-Object Length -Sum).Sum / 1MB, 2))
