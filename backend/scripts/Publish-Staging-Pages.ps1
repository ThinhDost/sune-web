param(
  [switch]$PrepareOnly
)
$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$repoRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '..'))
$previewRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot 'sune-preview'))
$localRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '.local'))

$stamp = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$buildDir = Join-Path $localRoot ('pages-staging-' + $stamp)
$controlDir = Join-Path $localRoot 'pages-staging-control'

New-Item -ItemType Directory -Path $controlDir -Force | Out-Null

$prepareScript = Join-Path $previewRoot 'Prepare-Pages.ps1'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $prepareScript -Environment 'staging' -Destination $buildDir
if ($LASTEXITCODE -ne 0) {
  throw 'Prepare-Pages.ps1 failed for staging.'
}

$stagingWrangler = [ordered]@{
  name                   = 'sune-web-staging'
  pages_build_output_dir = $buildDir
  compatibility_date     = '2026-10-01'
  services               = @(
    [ordered]@{
      binding = 'SUNE_API'
      service = 'sune-api-staging'
    }
  )
  env                    = [ordered]@{
    preview = [ordered]@{
      services = @()
    }
  }
}
[IO.File]::WriteAllText((Join-Path $controlDir 'wrangler.jsonc'), ($stagingWrangler | ConvertTo-Json -Depth 10) + "`n", $utf8NoBom)

if ($PrepareOnly) {
  Write-Output "Prepared staging Pages bundle at: $buildDir"
  exit 0
}

$wranglerCmd = Join-Path $backendRoot 'node_modules\.bin\wrangler.cmd'
if (-not (Test-Path -LiteralPath $wranglerCmd)) {
  Write-Output 'Installing backend dependencies (wrangler) first...'
  & npm.cmd --prefix $backendRoot ci --ignore-scripts
  if ($LASTEXITCODE -ne 0) {
    throw 'npm ci failed in backend.'
  }
}

Write-Output 'Publishing updated frontend UI to https://sune-web-staging.pages.dev ...'
& $wranglerCmd --cwd $controlDir pages deploy $buildDir --project-name 'sune-web-staging' --branch 'main'
if ($LASTEXITCODE -ne 0) {
  throw 'Wrangler Pages deploy failed. Make sure wrangler is logged in (..\backend\node_modules\.bin\wrangler.cmd login).'
}
Write-Output 'Done! Refresh https://sune-web-staging.pages.dev in your browser.'
