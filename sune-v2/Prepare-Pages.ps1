param(
  [ValidateSet('production', 'staging')]
  [string]$Environment = 'production',
  [string]$Destination
)

$pagesEnvironment = $Environment.ToLowerInvariant()
$pagesTargets = @{
  production = @{ canonicalOrigin = 'https://sune-web.pages.dev'; apiService = 'sune-api' }
  staging = @{ canonicalOrigin = 'https://sune-web-staging.pages.dev'; apiService = 'sune-api-staging' }
}
$pagesTargetEnvironment = $pagesTargets[$pagesEnvironment]
if (-not $pagesTargetEnvironment) { throw 'A recognized Pages release environment is required.' }
if ([string]::IsNullOrWhiteSpace($Destination)) {
  $pagesReleaseName = $pagesEnvironment + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
  $Destination = Join-Path $PSScriptRoot ('.pages-build\' + $pagesReleaseName)
}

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
if ($pagesOutputRoot.TrimEnd('\') -eq (Join-Path $pagesSourceRoot 'assets').TrimEnd('\') -or
    $pagesOutputRoot.StartsWith((Join-Path $pagesSourceRoot 'assets') + '\', [StringComparison]::OrdinalIgnoreCase)) {
  throw 'The deployment destination cannot be inside source assets.'
}
if (Test-Path -LiteralPath ($pagesOutputRoot.TrimEnd('\') + '.release.json')) {
  throw 'Use a new destination to avoid replacing existing release metadata.'
}
if (Test-Path -LiteralPath $pagesOutputRoot) {
  if (@(Get-ChildItem -LiteralPath $pagesOutputRoot -Force).Count -gt 0) {
    throw 'Use an empty destination directory to avoid deploying stale files.'
  }
}

$pagesRootFiles = @(Get-ChildItem -LiteralPath $pagesSourceRoot -File |
  Where-Object { $_.Extension -in '.html', '.css', '.js' })
$pagesAssetExtensions = @('.js', '.mjs', '.css', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.cur', '.woff', '.woff2', '.ttf', '.otf', '.txt', '.json', '.mp3', '.m4a', '.ogg', '.wav', '.flac')
$pagesAssetFiles = @(Get-ChildItem -LiteralPath (Join-Path $pagesSourceRoot 'assets') -File -Recurse |
  Where-Object { ($_.Extension -in $pagesAssetExtensions) -or ($_.Name -ieq 'SKILL.md') })
$pagesFiles = @($pagesRootFiles) + @($pagesAssetFiles)
if (-not ($pagesRootFiles.Name -contains 'index.html')) { throw 'index.html is missing.' }
if ($pagesFiles.Count + 3 -gt 20000) { throw 'Cloudflare Pages file count limit exceeded.' }
$pagesOversize = @($pagesFiles | Where-Object { $_.Length -gt 25MB })
if ($pagesOversize.Count) { throw ('Cloudflare Pages 25 MiB limit exceeded: ' + ($pagesOversize.Name -join ', ')) }

$pagesTrackSizes = [ordered]@{}
foreach ($pagesAudioFile in ($pagesAssetFiles | Where-Object { $_.Extension -in '.mp3', '.m4a', '.ogg', '.wav', '.flac' })) {
  $pagesAudioPath = '/' + $pagesAudioFile.FullName.Substring($pagesSourceRoot.Length).TrimStart('\').Replace('\', '/')
  $pagesTrackSizes[$pagesAudioPath] = $pagesAudioFile.Length
}
$pagesWorkerTemplate = Get-Content -LiteralPath $pagesWorkerTemplatePath -Raw
foreach ($pagesPlaceholder in @('__TRACK_SIZES__', '__SUNE_RELEASE_TARGET__')) {
  if ([regex]::Matches($pagesWorkerTemplate, [regex]::Escape($pagesPlaceholder)).Count -ne 1) {
    throw 'Gateway template must contain exactly one copy of each required release placeholder.'
  }
}
$pagesGatewayTarget = [ordered]@{
  environment = $pagesEnvironment
  canonicalOrigin = $pagesTargetEnvironment.canonicalOrigin
  apiService = $pagesTargetEnvironment.apiService
}
$pagesWorker = $pagesWorkerTemplate.Replace('__TRACK_SIZES__', ($pagesTrackSizes | ConvertTo-Json -Compress))
$pagesWorker = $pagesWorker.Replace('__SUNE_RELEASE_TARGET__', ($pagesGatewayTarget | ConvertTo-Json -Compress))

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
[IO.File]::WriteAllText((Join-Path $pagesOutputRoot '_worker.js'), $pagesWorker, (New-Object Text.UTF8Encoding($false)))
$pagesRoutes = '{"version":1,"include":["/assets/music/*","/auth/*","/api/*","/mcp/*","/oauth/*","/.well-known/oauth-protected-resource/*","/.well-known/oauth-authorization-server/*","/healthz","/readyz"],"exclude":[]}'
[IO.File]::WriteAllText((Join-Path $pagesOutputRoot '_routes.json'), $pagesRoutes, (New-Object Text.UTF8Encoding($false)))
# Release metadata stays OUTSIDE the upload directory and contains no credentials.
$pagesMetadataPath = $pagesOutputRoot.TrimEnd('\') + '.release.json'
$pagesHasher = [Security.Cryptography.SHA256]::Create()
try {
  $pagesGatewayHash = ([BitConverter]::ToString($pagesHasher.ComputeHash([IO.File]::ReadAllBytes((Join-Path $pagesOutputRoot '_worker.js'))))).Replace('-', '').ToLowerInvariant()
} finally { $pagesHasher.Dispose() }
$pagesReleaseMetadata = [ordered]@{
  format = 'sune.pages-release/1'
  environment = $pagesEnvironment
  canonicalOrigin = $pagesTargetEnvironment.canonicalOrigin
  apiService = $pagesTargetEnvironment.apiService
  gatewaySha256 = $pagesGatewayHash
  fileCount = $pagesFiles.Count + 3
}
[IO.File]::WriteAllText($pagesMetadataPath, ($pagesReleaseMetadata | ConvertTo-Json) + "`n", (New-Object Text.UTF8Encoding($false)))
Write-Output ('Pages environment: ' + $pagesEnvironment)
Write-Output ('Release metadata: ' + $pagesMetadataPath)
Write-Output ('Pages bundle: ' + $pagesOutputRoot)
Write-Output ('Files: ' + ($pagesFiles.Count + 3))
Write-Output ('Total MiB: ' + [Math]::Round(($pagesFiles | Measure-Object Length -Sum).Sum / 1MB, 2))
