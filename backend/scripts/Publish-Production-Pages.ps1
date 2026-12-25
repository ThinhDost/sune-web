param(
  [switch]$PrepareOnly
)
$ErrorActionPreference = 'Stop'

$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$repoRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '..'))
$previewRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot 'sune-preview'))
$localRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '.local'))

$stamp = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$buildDir = Join-Path $localRoot ('pages-production-' + $stamp)

$prepareScript = Join-Path $previewRoot 'Prepare-Pages.ps1'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $prepareScript -Environment 'production' -Destination $buildDir
if ($LASTEXITCODE -ne 0) {
  throw 'Prepare-Pages.ps1 failed for production.'
}

if ($PrepareOnly) {
  Write-Output "Prepared production Pages bundle at: $buildDir"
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

Write-Output 'Publishing updated frontend UI to https://sune-web.pages.dev ...'
& $wranglerCmd --cwd $previewRoot pages deploy $buildDir --project-name 'sune-web' --branch 'main'
if ($LASTEXITCODE -ne 0) {
  throw 'Wrangler Pages deploy failed. Make sure wrangler is logged in (.\backend\node_modules\.bin\wrangler.cmd login --device --scopes account:read user:read pages:write).'
}
Write-Output 'Done! Hard-refresh (Ctrl+Shift+R) https://sune-web.pages.dev in your browser.'
