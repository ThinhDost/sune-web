param(
  [int]$Port = 4300,
  [switch]$Reset
)
$ErrorActionPreference = 'Stop'
$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Push-Location $backendRoot
try {
  Write-Output 'Building backend TypeScript...'
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }

  $nodeArgs = @('dist\scripts\dev-studio.js', '--port', [string]$Port)
  if ($Reset) { $nodeArgs += '--reset' }

  Write-Output "Starting Sune Local Full-Stack Studio on http://127.0.0.1:$Port ..."
  & node @nodeArgs
} finally {
  Pop-Location
}
