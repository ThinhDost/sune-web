param(
  [switch]$AcceptEula,
  [switch]$ResetWorld,
  [string]$EnrollmentCode = '',
  [string]$Endpoint = '',
  [switch]$RecoverLock,
  [switch]$NoPlayers
)
# Chạy toàn bộ demo trong MỘT cửa sổ PowerShell:
#   Minecraft + người chơi ảo + connector chạy nền (log ở backend\.local\demo-logs),
#   Agent chạy ở cửa sổ này. Nhấn Ctrl+C để tắt tất cả.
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
  Write-Output "[$Name] đã chạy nền (log: backend\.local\demo-logs\$Name.log)"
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
  Write-Output 'Đang chờ Minecraft khởi động (lần đầu có thể mất vài phút để tải Java/server)...'
  if (-not (Wait-Port 25565 900 $mc)) {
    throw 'Minecraft không khởi động được. Xem backend\.local\demo-logs\minecraft.log (đã đồng ý EULA bằng -AcceptEula chưa?)'
  }
  Start-Sleep -Seconds 5

  # 2. Người chơi ảo
  if (-not $NoPlayers) { $procs += Start-Child 'players' 'Start-Demo-Players.ps1' @() }

  # 3. Connector (cần -EnrollmentCode ở lần đầu)
  $cArgs = @(); if ($EnrollmentCode) { $cArgs += @('-EnrollmentCode', $EnrollmentCode) }; if ($RecoverLock) { $cArgs += '-RecoverLock' }
  $procs += Start-Child 'connector' 'Start-Demo-Connector.ps1' $cArgs
  Start-Sleep -Seconds 5
  if ($procs[-1].HasExited) { throw 'Connector dừng ngay. Xem backend\.local\demo-logs\connector.log (lần đầu cần -EnrollmentCode).' }

  # 4. Agent (cửa sổ hiện tại, tương tác)
  if (-not $Endpoint) {
    Write-Output ''
    Write-Output 'Minecraft + người chơi ảo + connector đang chạy.'
    Write-Output 'Việc còn lại: ở web Sune, kích hoạt MCP rồi dán URL Endpoint để chạy Agent.'
    $Endpoint = Read-Host 'Dán Endpoint MCP (Enter để bỏ qua Agent và giữ demo chạy)'
  }
  if ($Endpoint) {
    & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here 'Start-Demo-Agent.ps1') -Endpoint $Endpoint
  } else {
    Write-Output 'Nhấn Ctrl+C để dừng demo.'
    while ($true) { Start-Sleep -Seconds 5 }
  }
} finally {
  Write-Output 'Đang dừng demo...'
  [array]::Reverse($procs)
  foreach ($p in $procs) { Stop-Tree $p }
}
