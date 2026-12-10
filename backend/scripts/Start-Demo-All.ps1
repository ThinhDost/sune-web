param(
  [switch]$AcceptEula,
  [switch]$ResetWorld,
  [string]$EnrollmentCode = '',
  [string]$Endpoint = '',
  [switch]$RecoverLock,
  [switch]$NoPlayers
)
# Chay toan bo demo trong MOT cua so PowerShell:
#   Minecraft + nguoi choi ao + connector chay nen (log o backend\.local\demo-logs),
#   Agent chay o cua so nay. Nhan Ctrl+C de tat tat ca.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$logDir = Join-Path $here '..\.local\demo-logs'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logDir = (Resolve-Path $logDir).Path
$ps = (Get-Command powershell.exe).Source
$procs = @()

function Start-Child([string]$Name, [string]$Script, [string[]]$ScriptArgs) {
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $here $Script)) + $ScriptArgs
  $p = Start-Process -FilePath $ps -ArgumentList $argList -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $logDir "$Name.log") `
    -RedirectStandardError (Join-Path $logDir "$Name.err.log")
  Write-Output "[$Name] da chay nen (log: backend\.local\demo-logs\$Name.log)"
  return $p
}

function Stop-Tree($p) {
  if ($p -and -not $p.HasExited) { & taskkill.exe /PID $p.Id /T /F 2>&1 | Out-Null }
}

function Wait-Port([int]$Port, [int]$TimeoutSec, $Proc) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if ($Proc.HasExited) { return $false }
    try {
      $c = New-Object Net.Sockets.TcpClient
      $c.Connect('127.0.0.1', $Port); $c.Close(); return $true
    } catch { Start-Sleep -Seconds 2 }
  }
  return $false
}

try {
  # 1. Minecraft
  $mcArgs = @(); if ($AcceptEula) { $mcArgs += '-AcceptEula' }; if ($ResetWorld) { $mcArgs += '-ResetWorld' }
  $mc = Start-Child 'minecraft' 'Start-Demo-Minecraft.ps1' $mcArgs
  $procs += $mc
  Write-Output 'Dang cho Minecraft khoi dong (lan dau co the mat vai phut de tai Java/server)...'
  if (-not (Wait-Port 25565 900 $mc)) {
    throw 'Minecraft khong khoi dong duoc. Xem backend\.local\demo-logs\minecraft.log (da dong y EULA bang -AcceptEula chua?)'
  }
  Start-Sleep -Seconds 5

  # 2. Nguoi choi ao
  if (-not $NoPlayers) { $procs += Start-Child 'players' 'Start-Demo-Players.ps1' @() }

  # 3. Connector (can -EnrollmentCode o lan dau)
  $cArgs = @(); if ($EnrollmentCode) { $cArgs += @('-EnrollmentCode', $EnrollmentCode) }; if ($RecoverLock) { $cArgs += '-RecoverLock' }
  $procs += Start-Child 'connector' 'Start-Demo-Connector.ps1' $cArgs
  Start-Sleep -Seconds 5
  if ($procs[-1].HasExited) { throw 'Connector dung ngay. Xem backend\.local\demo-logs\connector.log (lan dau can -EnrollmentCode).' }

  # 4. Agent (cua so hien tai, tuong tac)
  if (-not $Endpoint) {
    Write-Output ''
    Write-Output 'Minecraft + nguoi choi ao + connector dang chay.'
    Write-Output 'Viec con lai: o web Sune, kich hoat MCP roi dan URL Endpoint de chay Agent.'
    $Endpoint = Read-Host 'Dan Endpoint MCP (Enter de bo qua Agent va giu demo chay)'
  }
  if ($Endpoint) {
    & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here 'Start-Demo-Agent.ps1') -Endpoint $Endpoint
  } else {
    Write-Output 'Nhan Ctrl+C de dung demo.'
    while ($true) { Start-Sleep -Seconds 5 }
  }
} finally {
  Write-Output 'Dang dung demo...'
  [array]::Reverse($procs)
  foreach ($p in $procs) { Stop-Tree $p }
}
