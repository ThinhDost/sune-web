param(
  [string]$EnrollmentCode = '',
  [string]$Origin = 'https://sune-web.pages.dev',
  [switch]$LocalStudio,
  [int]$StudioPort = 4300,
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
$connectorV2 = Join-Path $repoRoot 'sune-v2\assets\connector\sune-connector.mjs'
$connectorFallback = Join-Path $repoRoot 'sune-preview\assets\connector\sune-connector.mjs'
$connectorMjs = if (Test-Path -LiteralPath $connectorV2) { $connectorV2 } else { $connectorFallback }

if ($LocalStudio) {
  $Origin = "http://127.0.0.1:$StudioPort"
  # Loopback HTTP is only permitted by sune-connector.mjs when this test flag is explicitly enabled.
  $env:SUNE_CONNECTOR_LOCAL_TEST = 'true'
}

# Keep Local Studio credentials separate from production enrollment state.
$settingsFileName = if ($LocalStudio) { 'connector-settings.studio.json' } else { 'connector-settings.json' }
$connectorSettingsPath = Join-Path $demoRoot $settingsFileName

if (-not (Test-Path -LiteralPath $demoConfigPath)) {
  throw 'Missing backend\.local\minecraft-demo\config.private.json. Start the local Minecraft world first with Start-Demo-Minecraft.ps1.'
}
if (-not (Test-Path -LiteralPath $connectorMjs)) {
  throw 'Missing sune-connector.mjs in sune-v2 or sune-preview.'
}

$mcConfig = Get-Content -LiteralPath $demoConfigPath -Raw | ConvertFrom-Json
$allowWrites = -not $ReadOnly
$allowedTiers = if ($allowWrites) { @('world', 'moderation', 'operator') } else { @() }
$logFilePath = Join-Path $demoRoot 'logs\latest.log'
$pluginsDir = Join-Path $demoRoot 'plugins'
$eventsLogPath = Join-Path $demoRoot 'agent-events.jsonl'

function Set-JsonProp($Obj, [string]$Name, $Value) {
  if ($Obj.PSObject.Properties[$Name]) {
    $Obj.$Name = $Value
  } else {
    $Obj | Add-Member -NotePropertyName $Name -NotePropertyValue $Value
  }
}

if ((-not (Test-Path -LiteralPath $connectorSettingsPath)) -or (-not [string]::IsNullOrWhiteSpace($EnrollmentCode))) {
  if ([string]::IsNullOrWhiteSpace($EnrollmentCode)) {
    Write-Output 'Connector is not enrolled yet.'
    Write-Output "1. Sign in at $($Origin.TrimEnd('/'))/#/connect"
    Write-Output '2. Create a connector draft and click Issue enrollment code'
    $studioHint = if ($LocalStudio) { ' -LocalStudio' } else { '' }
    Write-Output "3. Run: .\backend\scripts\Start-Demo-Connector.ps1$studioHint -EnrollmentCode `"<ONE_TIME_CODE>`""
    exit 1
  }
  $newSettings = [ordered]@{
    origin              = $Origin.TrimEnd('/')
    rconHost            = [string]$mcConfig.rconHost
    rconPort            = [int]$mcConfig.rconPort
    rconPassword        = [string]$mcConfig.rconPassword
    enrollmentCode      = $EnrollmentCode.Trim()
    allowApprovedWrites = [bool]$allowWrites
    allowedCommandTiers = $allowedTiers
    collectDiagnostics  = $true
    logFilePath         = $logFilePath
    pluginsDir          = $pluginsDir
    serverDir           = $demoRoot
    eventsLogPath       = $eventsLogPath
    inGameFeedback      = $true
  }
  [IO.File]::WriteAllText($connectorSettingsPath, ($newSettings | ConvertTo-Json -Depth 10), $utf8NoBom)
  Write-Output "Prepared Goi A connector enrollment settings for $($newSettings.origin) (writes=$allowWrites, diagnostics=true)."
} else {
  $existingObj = Get-Content -LiteralPath $connectorSettingsPath -Raw | ConvertFrom-Json
  Set-JsonProp $existingObj 'rconHost' ([string]$mcConfig.rconHost)
  Set-JsonProp $existingObj 'rconPort' ([int]$mcConfig.rconPort)
  Set-JsonProp $existingObj 'rconPassword' ([string]$mcConfig.rconPassword)
  Set-JsonProp $existingObj 'allowApprovedWrites' ([bool]$allowWrites)
  Set-JsonProp $existingObj 'allowedCommandTiers' $allowedTiers
  Set-JsonProp $existingObj 'collectDiagnostics' $true
  Set-JsonProp $existingObj 'logFilePath' $logFilePath
  Set-JsonProp $existingObj 'pluginsDir' $pluginsDir
  Set-JsonProp $existingObj 'serverDir' $demoRoot
  Set-JsonProp $existingObj 'eventsLogPath' $eventsLogPath
  Set-JsonProp $existingObj 'inGameFeedback' $true
  [IO.File]::WriteAllText($connectorSettingsPath, ($existingObj | ConvertTo-Json -Depth 10), $utf8NoBom)
  Write-Output "Loaded Goi A enrolled connector settings for $($existingObj.origin) (writes=$allowWrites, diagnostics=true)."
}

$nodeArgs = @($connectorMjs, $connectorSettingsPath)
if ($RecoverLock) { $nodeArgs += '--recover-lock' }
if ($Rotate) { $nodeArgs += '--rotate' }
if ($Once) { $nodeArgs += '--once' }

Write-Output '============================================================'
Write-Output "Sune Outbound Connector Running -> $($Origin.TrimEnd('/'))"
Write-Output 'AI Eyes diagnostics (TPS/MSPT/Logs/Plugins) & in-game Actionbar feedback enabled.'
Write-Output 'Press Ctrl+C to stop the connector.'
Write-Output '============================================================'

& node @nodeArgs
