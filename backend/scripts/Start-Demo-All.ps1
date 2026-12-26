param(
  [switch]$AcceptEula,
  [switch]$ResetWorld,
  [switch]$LocalStudio,
  [int]$StudioPort = 4300,
  [switch]$ResetStudio,
  [switch]$DualAI,
  [string]$EnrollmentCode = '',
  [string]$Endpoint = '',
  [switch]$RecoverLock,
  [switch]$NoPlayers
)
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
  Write-Host "[$Name] da chay nen (log: backend\.local\demo-logs\$Name.log)"
  return ,$p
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
  if ($LocalStudio) {
    $studioArgs = @('-Port', [string]$StudioPort)
    if ($ResetStudio) { $studioArgs += '-Reset' }
    $studio = Start-Child 'studio' 'Start-Demo-Studio.ps1' $studioArgs
    $procs += $studio
    Write-Output "Dang khoi dong Sune Local Full-Stack Studio tai http://127.0.0.1:$StudioPort ..."
    if (-not (Wait-Port $StudioPort 120 $studio)) {
      throw 'Local Studio khong khoi dong duoc. Xem backend\.local\demo-logs\studio.log va studio.err.log'
    }
    Write-Output "Local Studio san sang: http://127.0.0.1:$StudioPort/auth/login"
  }

  $mcArgs = @(); if ($AcceptEula) { $mcArgs += '-AcceptEula' }; if ($ResetWorld) { $mcArgs += '-ResetWorld' }
  $mc = Start-Child 'minecraft' 'Start-Demo-Minecraft.ps1' $mcArgs
  $procs += $mc
  Write-Output 'Dang cho Minecraft khoi dong (lan dau co the mat vai phut de tai Java/server)...'
  if (-not (Wait-Port 25565 900 $mc)) {
    throw 'Minecraft khong khoi dong duoc. Xem backend\.local\demo-logs\minecraft.log (da dong y EULA bang -AcceptEula chua?)'
  }
  Start-Sleep -Seconds 5

  if (-not $NoPlayers) {
    $pArgs = @()
    if ($DualAI) { $pArgs += @('-Cast', 'sora-shiro') }
    $procs += Start-Child 'players' 'Start-Demo-Players.ps1' $pArgs
  }

  $cArgs = @()
  if ($LocalStudio) { $cArgs += @('-LocalStudio', '-StudioPort', [string]$StudioPort) }
  if ($EnrollmentCode) { $cArgs += @('-EnrollmentCode', $EnrollmentCode) }
  if ($RecoverLock) { $cArgs += '-RecoverLock' }
  $procs += Start-Child 'connector' 'Start-Demo-Connector.ps1' $cArgs
  Start-Sleep -Seconds 5
  if ($procs[-1].HasExited) {
    $targetOrigin = if ($LocalStudio) { "http://127.0.0.1:$StudioPort/auth/login" } else { 'https://sune-web.pages.dev/#/connect' }
    Write-Output "Connector chua duoc enroll hoac da dung. Hay mo $targetOrigin -> tao Connector -> lay ma EnrollmentCode."
    $EnrollmentCode = Read-Host 'Dan EnrollmentCode mot lan (Enter de tiep tuc khong chay Connector)'
    if (-not [string]::IsNullOrWhiteSpace($EnrollmentCode)) {
      $cArgs = @('-EnrollmentCode', $EnrollmentCode.Trim())
      if ($LocalStudio) { $cArgs += @('-LocalStudio', '-StudioPort', [string]$StudioPort) }
      if ($RecoverLock) { $cArgs += '-RecoverLock' }
      $procs += Start-Child 'connector' 'Start-Demo-Connector.ps1' $cArgs
      Start-Sleep -Seconds 5
      if ($procs[-1].HasExited) { throw 'Connector van dung ngay. Xem backend\.local\demo-logs\connector.log.' }
    }
  }

  if (-not $Endpoint) {
    Write-Output ''
    Write-Output 'Ha tang demo dang chay on dinh.'
    Write-Output 'O web Sune, dang ky Server + bat MCP Instance (Ready), sau do dan URL Endpoint (/mcp/<UUID>).'
    $Endpoint = Read-Host 'Dan Endpoint MCP (Enter de giu he thong chay ma khong bat Agent)'
  }
  if ($Endpoint) {
    $agentScript = if ($DualAI) { 'Start-Demo-Dual-Agents.ps1' } else { 'Start-Demo-Agent.ps1' }
    & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here $agentScript) -Endpoint $Endpoint
  } else {
    Write-Output 'Nhan Ctrl+C de dung toan bo demo.'
    while ($true) { Start-Sleep -Seconds 5 }
  }
} finally {
  Write-Output 'Dang dung demo...'
  [array]::Reverse($procs)
  foreach ($p in $procs) { Stop-Tree $p }
}
