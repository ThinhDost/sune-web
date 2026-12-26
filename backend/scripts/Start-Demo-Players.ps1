param(
  [ValidateSet('classic', 'sora-shiro')]
  [string]$Cast = 'classic',
  [string]$Players = '',
  [int]$GamePort = 0,
  [switch]$Silent,
  [switch]$Calm
)
$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$backendRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$localRoot = [IO.Path]::GetFullPath((Join-Path $backendRoot '.local'))
$botRoot = [IO.Path]::GetFullPath((Join-Path $localRoot 'demo-bots'))
$demoConfig = Join-Path $localRoot 'minecraft-demo\config.private.json'

New-Item -ItemType Directory -Path $botRoot -Force | Out-Null
$botPkg = Join-Path $botRoot 'package.json'
if (-not (Test-Path -LiteralPath $botPkg)) {
  [IO.File]::WriteAllText($botPkg, '{"name":"sune-demo-bots","private":true}' + "`n", $utf8NoBom)
}

$mineflayerDir = Join-Path $botRoot 'node_modules\mineflayer'
if (-not (Test-Path -LiteralPath $mineflayerDir)) {
  Write-Output 'Installing isolated mineflayer@4.39.0 into backend\.local\demo-bots (first run only)...'
  & npm.cmd --prefix $botRoot install --no-audit --no-fund --save-exact 'mineflayer@4.39.0'
  if ($LASTEXITCODE -ne 0) {
    throw 'Failed to install mineflayer into backend\.local\demo-bots'
  }
}

if ($GamePort -le 0) {
  if (Test-Path -LiteralPath $demoConfig) {
    $cfg = Get-Content -LiteralPath $demoConfig -Raw | ConvertFrom-Json
    $GamePort = [int]$cfg.gamePort
  } else {
    $GamePort = 25565
  }
}

$resolvedPlayers = if (-not [string]::IsNullOrWhiteSpace($Players)) {
  $Players
} elseif ($Cast -eq 'sora-shiro') {
  'Sora,Shiro'
} else {
  'Linh_Builder,Minh_Explorer,RedstoneFox'
}

$argsList = @(
  (Join-Path $PSScriptRoot 'demo-virtual-players.mjs'),
  '--port', [string]$GamePort,
  '--cast', $Cast,
  '--players', $resolvedPlayers
)
if ($Silent) { $argsList += '--silent' }
if ($Calm) { $argsList += '--calm' }

& node @argsList
