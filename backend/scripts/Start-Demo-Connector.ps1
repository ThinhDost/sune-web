param(
  [string]$EnrollmentCode = '',
  [string]$Origin = 'https://sune-web-staging.pages.dev',
  [switch]$ReadOnly,
  [switch]$RecoverLock,
  [switch]$Rotate,
  [switch]$Once
)
$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$repoRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '..'))
$demoRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '.local\minecraft-demo'))
$demoConfigPath = Join-Path $demoRoot 'config.private.json'
$connectorSettingsPath = Join-Path $demoRoot 'connector-settings.json'
$connectorMjs = Join-Path $repoRoot 'sune-preview\assets\connector\sune-connector.mjs'

if (-not (Test-Path -LiteralPath $demoConfigPath)) {
  throw 'Missing backend\.local\minecraft-demo\config.private.json. Start the local Minecraft world first with Start-Demo-Minecraft.ps1.'
}
if (-not (Test-Path -LiteralPath $connectorMjs)) {
  throw 'Missing sune-preview\assets\connector\sune-connector.mjs.'
}

$mcConfig = Get-Content -LiteralPath $demoConfigPath -Raw | ConvertFrom-Json
$allowWrites = -not $ReadOnly

if ((-not (Test-Path -LiteralPath $connectorSettingsPath)) -or (-not [string]::IsNullOrWhiteSpace($EnrollmentCode))) {
  if ([string]::IsNullOrWhiteSpace($EnrollmentCode)) {
    Write-Output 'Connector is not enrolled yet.'
    Write-Output "1. Sign in at $Origin/#/connect"
    Write-Output '2. Create a connector draft and click Issue enrollment code'
    Write-Output '3. Run: .\backend\scripts\Start-Demo-Connector.ps1 -EnrollmentCode "<ONE_TIME_CODE>"'
    exit 1
  }
  $newSettings = [ordered]@{
    origin              = $Origin.TrimEnd('/')
    rconHost            = [string]$mcConfig.rconHost
    rconPort            = [int]$mcConfig.rconPort
    rconPassword        = [string]$mcConfig.rconPassword
    enrollmentCode      = $EnrollmentCode.Trim()
    allowApprovedWrites = [bool]$allowWrites
  }
  [IO.File]::WriteAllText($connectorSettingsPath, ($newSettings | ConvertTo-Json -Depth 10), $utf8NoBom)
  Write-Output "Prepared new connector enrollment settings for $($newSettings.origin) (allowApprovedWrites=$allowWrites)."
} else {
  $existingObj = Get-Content -LiteralPath $connectorSettingsPath -Raw | ConvertFrom-Json
  $existingObj.rconHost = [string]$mcConfig.rconHost
  $existingObj.rconPort = [int]$mcConfig.rconPort
  $existingObj.rconPassword = [string]$mcConfig.rconPassword
  if ($existingObj.PSObject.Properties['allowApprovedWrites']) {
    $existingObj.allowApprovedWrites = [bool]$allowWrites
  } else {
    $existingObj | Add-Member -NotePropertyName 'allowApprovedWrites' -NotePropertyValue ([bool]$allowWrites)
  }
  [IO.File]::WriteAllText($connectorSettingsPath, ($existingObj | ConvertTo-Json -Depth 10), $utf8NoBom)
  Write-Output "Loaded enrolled connector settings for $($existingObj.origin) (allowApprovedWrites=$allowWrites)."
}

$nodeArgs = @($connectorMjs, $connectorSettingsPath)
if ($RecoverLock) { $nodeArgs += '--recover-lock' }
if ($Rotate) { $nodeArgs += '--rotate' }
if ($Once) { $nodeArgs += '--once' }

Write-Output '============================================================'
Write-Output 'Sune Outbound Connector Running (10s observation & approved-job poll)'
Write-Output 'Remember to enable Approval for Messages & World Saves in Sune Dashboard -> Permissions!'
Write-Output 'Press Ctrl+C to stop the connector.'
Write-Output '============================================================'

& node @nodeArgs
